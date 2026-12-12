import type { BranchProfile } from "./branches.ts";
import type { CostSheet } from "./estimateCost.ts";
import { estimateWorkbook, type SheetCell } from "./xlsxStore.ts";

export function buildEstimateXlsx(input: {
  customerName: string;
  estimateNo: string;
  issueDateLabel: string;
  expiryLabel: string;
  branch: BranchProfile;
  rows: { name: string; quantityLabel: string; priceLabel: string; amount: number }[];
  gross: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
  notes: string;
  cost: CostSheet;
}): Uint8Array {
  const cells: SheetCell[] = [
    { ref: "A1", text: "見積書" },
    { ref: "A3", text: `${input.customerName} 様` },
    { ref: "A4", text: "下記の通りお見積り申し上げます。" },
    { ref: "A5", text: `＜有効期限＞ ${input.expiryLabel}` },
    { ref: "A6", text: "お見積金額（税込）" },
    { ref: "C6", number: input.total },
    { ref: "E3", text: `No. ${input.estimateNo}` },
    { ref: "E4", text: input.issueDateLabel },
    { ref: "E5", text: input.branch.companyName },
  ];
  input.branch.lines.forEach((line, index) => cells.push({ ref: `E${6 + index}`, text: line }));
  ["商品名", "数量", "単価", "金額"].forEach((label, index) => {
    const column = ["A", "C", "D", "E"][index] ?? "A";
    cells.push({ ref: `${column}12`, text: label });
  });
  input.rows.slice(0, 12).forEach((row, index) => {
    const line = 13 + index;
    cells.push({ ref: `A${line}`, text: row.name }, { ref: `C${line}`, text: row.quantityLabel }, { ref: `D${line}`, text: row.priceLabel }, { ref: `E${line}`, number: row.amount });
  });
  cells.push({ ref: "A28", text: "小計" }, { ref: "E28", number: input.gross });
  cells.push({ ref: "A29", text: "調整値引" }, { ref: "E29", number: input.discount });
  cells.push({ ref: "A30", text: "値引後小計" }, { ref: "E30", formula: "E28-E29" });
  cells.push({ ref: "A31", text: "消費税" }, { ref: "E31", number: input.tax });
  cells.push({ ref: "A32", text: "合計" }, { ref: "E32", formula: "E30+E31" });
  cells.push({ ref: "A34", text: "備考" }, { ref: "A35", text: input.notes });
  cells.push({ ref: "H1", text: "原価計算（印刷範囲外）" });
  cells.push({ ref: "H3", text: "部材" }, { ref: "I3", text: "1本あたり㎡" }, { ref: "J3", text: "本数" }, { ref: "K3", text: "面積" });
  input.cost.areas.slice(0, 6).forEach((row, index) => {
    const line = 4 + index;
    cells.push(
      { ref: `H${line}`, text: row.part },
      { ref: `I${line}`, number: Number(row.perPiece) || 0, style: 1 },
      { ref: `J${line}`, number: Number(row.count) || 0, style: 1 },
      { ref: `K${line}`, formula: `I${line}*J${line}` },
    );
  });
  cells.push({ ref: "H11", text: "合計面積" }, { ref: "K11", formula: "SUM(K4:K9)" });
  ["材料名", "工程", "仕入価格", "重量kg", "塗布量", "回数", "㎡単価", "延べ面積", "面積金額", "必要kg", "セット", "セット金額"].forEach((label, index) => {
    const column = ["H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S"][index] ?? "H";
    cells.push({ ref: `${column}13`, text: label });
  });
  input.cost.materials.slice(0, 6).forEach((row, index) => {
    const line = 14 + index;
    cells.push(
      { ref: `H${line}`, text: row.name },
      { ref: `I${line}`, text: row.process },
      { ref: `J${line}`, number: Number(row.price) || 0, style: 1 },
      { ref: `K${line}`, number: Number(row.weight) || 0, style: 1 },
      { ref: `L${line}`, number: Number(row.coverage) || 0, style: 1 },
      { ref: `M${line}`, number: Number(row.coats) || 0, style: 1 },
      { ref: `N${line}`, formula: `IF(K${line}*L${line}=0,0,J${line}/(K${line}*L${line}))` },
      { ref: `O${line}`, formula: `$K$11*M${line}` },
      { ref: `P${line}`, formula: `N${line}*O${line}` },
      { ref: `Q${line}`, formula: `IF(L${line}=0,0,O${line}/L${line})` },
      { ref: `R${line}`, formula: `IF(K${line}=0,0,ROUNDUP(Q${line}/K${line},0))` },
      { ref: `S${line}`, formula: `R${line}*J${line}` },
    );
  });
  cells.push(
    { ref: "H22", text: "手間単価" },
    { ref: "I22", number: Number(input.cost.laborUnit) || 0, style: 1 },
    { ref: "H23", text: "手間の回数" },
    { ref: "I23", number: Number(input.cost.laborCoats) || 0, style: 1 },
    { ref: "H24", text: "1人工単価" },
    { ref: "I24", number: Number(input.cost.dayRate) || 0, style: 1 },
    { ref: "H25", text: "手間合計" },
    { ref: "I25", formula: "K11*I22*I23" },
    { ref: "H26", text: "人工数" },
    { ref: "I26", formula: "IF(I24=0,0,I25/I24)" },
    { ref: "H28", text: "追加原価" },
    { ref: "I28", text: "金額" },
  );
  input.cost.extras.slice(0, 6).forEach((row, index) => {
    const line = 29 + index;
    cells.push({ ref: `H${line}`, text: row.label }, { ref: `I${line}`, number: Number(row.amount) || 0, style: 1 });
  });
  cells.push({ ref: "H36", text: "追加原価合計" }, { ref: "I36", formula: "SUM(I29:I34)" });
  cells.push({ ref: "H38", text: "原価合計（面積）" }, { ref: "I38", formula: "SUM(P14:P19)+I25+I36" });
  cells.push({ ref: "H39", text: "原価合計（セット）" }, { ref: "I39", formula: "SUM(S14:S19)+I25+I36" });
  cells.push({ ref: "H40", text: "利益（面積）" }, { ref: "I40", formula: "E30-I38" });
  return estimateWorkbook(cells);
}
