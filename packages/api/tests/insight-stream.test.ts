// @vitest-environment node

/**
 * @purpose Verify the OpenAI SDK reads DeepSeek SSE reasoning and content incrementally.
 * @role    Provider protocol regression coverage with a synthetic fetch response.
 * @deps    Vitest, the SDK and a controlled ReadableStream.
 * @gotcha  The fixture never contacts the model provider or uses real financial data.
 */

import { afterEach, expect, it, vi } from "vitest"
import { streamEntryJson } from "../src/infrastructure/ai/llm-entry-client"

const config = { apiKey: "fixture", baseUrl: "https://api.deepseek.com", model: "deepseek-flash" }
const request = { system: "Return JSON", user: "{}" }
const encoder = new TextEncoder()

function event(delta: object, finish_reason: string | null = null) {
  return `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`
}

afterEach(() => vi.unstubAllGlobals())

it("passes reasoning to the app before the report finishes", async () => {
  let send = (_text: string) => {}
  let close = () => {}
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      send = (text) => controller.enqueue(encoder.encode(text))
      close = () => controller.close()
    },
  })
  const fetch = vi.fn(
    async (_url: unknown, _init: RequestInit) =>
      new Response(body, { headers: { "content-type": "text/event-stream" } }),
  )
  vi.stubGlobal("fetch", fetch)
  const onDelta = vi.fn()
  const report = streamEntryJson(config, request, onDelta)
  send(event({ reasoning_content: "先检查证据。" }))
  await vi.waitFor(() =>
    expect(onDelta).toHaveBeenLastCalledWith({ kind: "reasoning", text: "先检查证据。" }),
  )
  send(event({ content: '{"summary":"本期' }))
  await vi.waitFor(() =>
    expect(onDelta).toHaveBeenLastCalledWith({ kind: "content", text: '{"summary":"本期' }),
  )
  send(event({ content: '数据较少"}' }, "stop") + "data: [DONE]\n\n")
  close()
  await expect(report).resolves.toEqual({ summary: "本期数据较少" })
  expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({
    model: "deepseek-flash",
    stream: true,
    response_format: { type: "json_object" },
  })
})

it.each([
  ["length", "输出上限"],
  [null, "中断"],
  ["stop", "不是合法 JSON"],
])("rejects an incomplete report when the finish reason is %s", async (reason, message) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(event({ content: '{"summary":"开头' }, reason) + "data: [DONE]\n\n", {
          headers: { "content-type": "text/event-stream" },
        }),
    ),
  )
  await expect(streamEntryJson(config, request)).rejects.toThrow(message)
})
