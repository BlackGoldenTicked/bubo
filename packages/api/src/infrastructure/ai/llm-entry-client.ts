/**
 * @purpose Request structured JSON from an OpenAI-compatible chat model.
 * @role    OpenAI-compatible adapter for voice entry and streamed financial reports.
 * @deps    The official OpenAI Node SDK configured with a per-provider base URL.
 * @gotcha  DeepSeek requires the word "json" in the prompt when `response_format` is json_object;
 *          keep the relevant JSON prompt next to the request.
 *          Bailian pool models that reject json_object fail here and the caller moves to the next.
 */

import OpenAI from "openai"

export interface VoiceLlmConfig {
  apiKey: string
  baseUrl: string
  model: string
  timeoutMs?: number
  /**
   * Extra top-level body fields forwarded verbatim (e.g. Bailian's
   * `enable_thinking: false`, which keeps reasoning models from spending
   * seconds on hidden thinking before the JSON answer).
   */
  extraBody?: Record<string, unknown>
}

export interface VoiceLlmRequest {
  system: string
  user: string
}

export interface VoiceLlmResult {
  payload: unknown
  model: string
  /** The model's answer exactly as it arrived, kept for the voice trace log. */
  raw: string
  /** Prompt-cache accounting when the provider reports it. */
  usage?: {
    promptTokens: number
    cachedTokens: number
  }
}

/**
 * Read cached-token accounting from either shape providers use:
 * DeepSeek's `prompt_cache_hit_tokens` or the OpenAI-style
 * `prompt_tokens_details.cached_tokens`.
 */
function readUsage(usage: unknown): VoiceLlmResult["usage"] {
  if (!usage || typeof usage !== "object") return undefined
  const record = usage as Record<string, unknown>
  const details = (record.prompt_tokens_details ?? {}) as Record<string, unknown>
  const promptTokens = Number(record.prompt_tokens)
  const cachedRaw = record.prompt_cache_hit_tokens ?? details.cached_tokens
  const cachedTokens = Number(cachedRaw)
  if (!Number.isFinite(promptTokens) || !Number.isFinite(cachedTokens)) return undefined
  return { promptTokens, cachedTokens }
}

function createClient(config: VoiceLlmConfig) {
  if (!config.apiKey) throw new Error("未配置该模型的 API Key")
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    timeout: config.timeoutMs ?? 30_000,
    maxRetries: 0,
  })
}

function jsonCompletionParams(config: VoiceLlmConfig, request: VoiceLlmRequest) {
  return {
    model: config.model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: request.system },
      { role: "user", content: request.user },
    ],
    ...config.extraBody,
  } satisfies OpenAI.ChatCompletionCreateParams
}

export async function parseEntryJson(
  config: VoiceLlmConfig,
  request: VoiceLlmRequest,
): Promise<VoiceLlmResult> {
  const completion = await createClient(config).chat.completions.create({
    ...jsonCompletionParams(config, request),
    stream: false,
  })

  const content = completion.choices?.[0]?.message?.content
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("模型没有返回记账结果")
  }

  try {
    return {
      payload: JSON.parse(content),
      model: config.model,
      raw: content,
      usage: readUsage((completion as { usage?: unknown }).usage),
    }
  } catch {
    throw new Error("模型返回的内容不是合法 JSON")
  }
}

export type LlmTextDelta = { kind: "reasoning" | "content"; text: string }

export async function streamEntryJson(
  config: VoiceLlmConfig,
  request: VoiceLlmRequest,
  onDelta?: (delta: LlmTextDelta) => void,
): Promise<unknown> {
  const stream = await createClient(config).chat.completions.create(
    { ...jsonCompletionParams(config, request), stream: true },
    { signal: AbortSignal.timeout(config.timeoutMs ?? 120_000) },
  )

  let content = ""
  let finishReason: string | null = null
  for await (const chunk of stream) {
    const choice = chunk.choices[0]
    if (!choice) continue
    const delta = choice.delta
    if (
      "reasoning_content" in delta &&
      typeof delta.reasoning_content === "string" &&
      delta.reasoning_content
    ) {
      onDelta?.({ kind: "reasoning", text: delta.reasoning_content })
    }
    if (delta.content) {
      content += delta.content
      onDelta?.({ kind: "content", text: delta.content })
    }
    if (choice.finish_reason) finishReason = choice.finish_reason
  }

  if (finishReason === "length") throw new Error("模型达到输出上限，报告未生成完整")
  if (finishReason !== "stop") throw new Error("模型输出在报告完成前中断")
  if (!content.trim()) throw new Error("模型没有返回解读结果")
  try {
    return JSON.parse(content)
  } catch {
    throw new Error("模型返回的报告不是合法 JSON")
  }
}
