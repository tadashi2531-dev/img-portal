import assert from "node:assert/strict";
import test from "node:test";
import { costMath, defaultCostSheet } from "./estimateCost.ts";
import { parseEstimateSpeech } from "./estimateVoice.ts";
import { quoteTotals } from "./quoteMath.ts";
import { sellingUnitPrice } from "./estimateCost.ts";

test("消費税は切り捨て、調整値引を引いてからかける", () => {
  const totals = quoteTotals([{ rowType: "item", quantity: 1, unitPrice: 1001 }], 0, 0.1);
  assert.equal(totals.tax, 100);
  assert.equal(totals.total, 1101);
  const discounted = quoteTotals([{ rowType: "item", quantity: 1, unitPrice: 500000 }], 100000, 0.1);
  assert.equal(discounted.net, 400000);
  assert.equal(discounted.tax, 40000);
});

test("材料の㎡単価と売価の切り上げ", () => {
  const sheet = defaultCostSheet();
  sheet.areas = [{ key: "a", part: "外壁", perPiece: "1", count: "398" }];
  const math = costMath(sheet);
  assert.equal(math.totalArea, 398);
  const mp = math.materials[0];
  assert.ok(mp);
  assert.ok(Math.abs(mp.unitPerSqm - 230000 / (34 * 11)) < 0.01);
  assert.equal(sellingUnitPrice(614.973, 800, 4), Math.ceil((614.973 + 3200) / 10) * 10);
});

test("マイクの指示を読む", () => {
  assert.equal(parseEstimateSpeech("宛名を株式会社青葉に変えて").kind, "addressee");
  assert.equal(parseEstimateSpeech("宮城営業所にして").kind, "branch");
  assert.equal(parseEstimateSpeech("面積を450平米にして").kind, "area");
  const discount = parseEstimateSpeech("調整値引を10万円にして");
  assert.equal(discount.kind, "discount");
  if (discount.kind === "discount") assert.equal(discount.yen, 100000);
  const labor = parseEstimateSpeech("手間を800円の4回にして");
  assert.equal(labor.kind, "labor");
  const day = parseEstimateSpeech("1人工を3万5千円にして");
  assert.equal(day.kind, "dayRate");
  if (day.kind === "dayRate") assert.equal(day.yen, 35000);
  assert.equal(parseEstimateSpeech("これで作る").kind, "confirm");
});
