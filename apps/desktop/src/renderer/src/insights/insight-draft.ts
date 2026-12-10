/**
 * @purpose Extract readable report prose from incomplete JSON chunks.
 * @role    Presentation-only projection for the live report draft.
 * @deps    The insight report's JSON field names.
 * @gotcha  Only the sidecar validates the final object and its evidence.
 */

const PROSE_FIELDS = new Set([
  "summary",
  "title",
  "observation",
  "interpretation",
  "limitation",
  "action",
])

export function insightDraftLines(json: string): string[] {
  // Match a JSON string as a unit, including a final string whose closing quote
  // has yet to arrive. Keep incomplete escape sequences out of the visible text.
  const strings = [
    ...json.matchAll(/"((?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*)(")?/g),
  ]
  const lines: string[] = []
  for (let index = 0; index + 1 < strings.length; index++) {
    const key = strings[index]
    const value = strings[index + 1]
    if (!key[2] || !PROSE_FIELDS.has(key[1])) continue
    const separator = json.slice(key.index + key[0].length, value.index)
    if (!/^\s*:\s*$/.test(separator)) continue

    const decoded: string = JSON.parse('"' + value[1] + '"')
    const text = decoded.replace(/[\ud800-\udbff]$/, "")
    if (text.trim()) lines.push(text)
    index++
  }
  return lines
}
