import assert from "node:assert/strict";
import test from "node:test";
import { resolveDayParam, weekdayJa } from "./money.ts";

const monday = new Date(2026, 11, 14);

test("日付がない、または不正なら今日にする", () => {
  assert.equal(resolveDayParam(undefined, monday), "2026-12-14");
  assert.equal(resolveDayParam("2026-02-31", monday), "2026-12-14");
  assert.equal(resolveDayParam("12/14", monday), "2026-12-14");
  assert.equal(resolveDayParam("2026-12-14", monday), "2026-12-14");
});

test("曜日を付ける", () => {
  assert.equal(weekdayJa("2026-12-14"), "月");
  assert.equal(weekdayJa("2026-12-13"), "日");
});
