/**
 * @purpose Verify readable live prose when provider chunks split JSON strings and escapes.
 * @role    Unit coverage for the report draft projection.
 * @deps    Vitest and the renderer draft helper.
 * @gotcha  Strict JSON and evidence validation belongs to the sidecar.
 */

import { expect, it } from "vitest"
import { insightDraftLines } from "./insight-draft"

it("renders partial values without exposing JSON keys or evidence IDs", () => {
  expect(insightDraftLines('{"summary":"消费')).toEqual(["消费"])
  expect(
    insightDraftLines('{"summary":"消费","findings":[{"evidence":["E1.1"],"observation":"本周'),
  ).toEqual(["消费", "本周"])
})

it("decodes complete escapes without rendering incomplete unicode or forged keys in text", () => {
  expect(insightDraftLines(String.raw`{"title":"餐饮\u`)).toEqual(["餐饮"])
  expect(
    insightDraftLines(
      String.raw`{"summary":"这里有 \"title\": \"示例\"","action":"回顾\n消费\u0021"}`,
    ),
  ).toEqual(['这里有 "title": "示例"', "回顾\n消费!"])
  expect(insightDraftLines(String.raw`{"title":"餐饮\uD83D`)).toEqual(["餐饮"])
  expect(insightDraftLines(String.raw`{"title":"餐饮\uD83D\uDE03"}`)).toEqual(["餐饮😃"])
})
