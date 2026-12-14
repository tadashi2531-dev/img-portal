import type { BranchProfile } from "./branches.ts";
import type { CostSheet } from "./estimateCost.ts";
import { lineAmount } from "./money.ts";
import type { RowType } from "./quoteMath.ts";
import { estimateWorkbook, type SheetCell } from "./xlsxStore.ts";

const BANNER = 2;
const AMOUNT = 3;
const HEADER = 4;
const RED = 5;
const ZEBRA = 6;
const INPUT = 1;

export type WorkbookRow = {
  rowType: RowType;
  name: string;
  quantity: number;
  unitPrice: number;
  quantityLabel: string;
};

export function buildEstimateXlsx(input: {
  customerName: string;
  estimateNo: string;
  issueDateLabel: string;
  expiryLabel: string;
  branch: BranchProfile;
  rows: WorkbookRow[];
  discount: number;
  taxRate: number;
  notes: string;
  notesRed: boolean;
  cost: CostSheet;
}): Uint8Array {
  const cells: SheetCell[] = [
    { ref: "A1", text: "見 積 書", style: BANNER },
    { ref: "F1", text: "", style: BANNER },
    { ref: "A3", text: `${input.customerName || ""} 様` },
    { ref: "A4", text: "下記の通りお見積り申し上げます。" },
    { ref: "A5", text: `＜有効期限＞ ${input.expiryLabel}` },
    { ref: "A6", text: "お見積金額（税込）", style: AMOUNT },
    { ref: "F6", formula: "F32", style: AMOUNT },
    { ref: "E7", text: `No. ${input.estimateNo}` },
    { ref: "E8", text: `発行日 ${input.issueDateLabel}` },
    { ref: "E9", text: input.branch.companyName },
  ];
  input.branch.lines.forEach((line, index) => cells.push({ ref: `E${10 + index}`, text: line }));
  cells.push(
    { ref: "A15", text: "商品名", style: HEADER },
    { ref: "D15", text: "数量", style: HEADER },
    { ref: "E15", text: "単価", style: HEADER },
    { ref: "F15", text: "金額", style: HEADER },
  );
  const lineCount = 12;
  for (let index = 0; index < lineCount; index += 1) {
    const line = 16 + index;
    const row = input.rows[index];
    const zebra = index % 2 === 1 ? ZEBRA : undefined;
    if (!row) {
      cells.push({ ref: `A${line}`, text: "", style: zebra }, { ref: `F${line}`, text: "", style: zebra });
      continue;
    }
    if (row.rowType !== "item") {
      cells.push({ ref: `A${line}`, text: row.name, style: row.rowType === "note" ? RED : zebra });
      continue;
    }
    cells.push(
      { ref: `A${line}`, text: row.name, style: zebra },
      { ref: `D${line}`, text: row.quantityLabel, style: zebra },
      { ref: `E${line}`, number: row.unitPrice, style: zebra },
      { ref: `F${line}`, number: lineAmount(row.quantity, row.unitPrice), style: zebra },
    );
  }
  cells.push(
    { ref: "A28", text: "小計" },
    { ref: "F28", formula: "SUM(F16:F27)" },
    { ref: "A29", text: "調整値引" },
    { ref: "F29", number: input.discount },
    { ref: "A30", text: "値引後小計" },
    { ref: "F30", formula: "F28-F29" },
    { ref: "A31", text: `消費税【${Math.round(input.taxRate * 100)}％】` },
    { ref: "F31", formula: `FLOOR(F30*${input.taxRate},1)` },
    { ref: "A32", text: "合計" },
    { ref: "F32", formula: "F30+F31" },
    { ref: "A34", text: "備考", style: input.notesRed ? RED : undefined },
    { ref: "A35", text: input.notes, style: input.notesRed ? RED : undefined },
  );

  cells.push({ ref: "H1", text: "原価計算表（印刷範囲外）" });
  cells.push({ ref: "H3", text: "部材" }, { ref: "I3", text: "1本あたり㎡" }, { ref: "J3", text: "本数" }, { ref: "K3", text: "面積㎡" });
  input.cost.areas.slice(0, 6).forEach((row, index) => {
    const line = 4 + index;
    cells.push(
      { ref: `H${line}`, text: row.part },
      { ref: `I${line}`, number: Number(row.perPiece) || 0, style: INPUT },
      { ref: `J${line}`, number: Number(row.count) || 0, style: INPUT },
      { ref: `K${line}`, formula: `I${line}*J${line}` },
    );
  });
  cells.push({ ref: "H10", text: "合計面積㎡" }, { ref: "K10", formula: "SUM(K4:K9)" });
  ["材料名", "工程", "仕入価格", "重量kg", "㎡/kg", "回数", "1回㎡単価", "延べ面積", "材料代（面積）", "必要kg", "セット数", "材料代（セット）"].forEach((label, index) => {
    const column = ["H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S"][index] ?? "H";
    cells.push({ ref: `${column}12`, text: label });
  });
  input.cost.materials.slice(0, 6).forEach((row, index) => {
    const line = 13 + index;
    cells.push(
      { ref: `H${line}`, text: row.name },
      { ref: `I${line}`, text: row.process },
      { ref: `J${line}`, number: Number(row.price) || 0, style: INPUT },
      { ref: `K${line}`, number: Number(row.weight) || 0, style: INPUT },
      { ref: `L${line}`, number: Number(row.coverage) || 0, style: INPUT },
      { ref: `M${line}`, number: Number(row.coats) || 0, style: INPUT },
      { ref: `N${line}`, formula: `IF(K${line}*L${line}=0,0,J${line}/(K${line}*L${line}))` },
      { ref: `O${line}`, formula: `$K$10*M${line}` },
      { ref: `P${line}`, formula: `N${line}*O${line}` },
      { ref: `Q${line}`, formula: `IF(L${line}=0,0,O${line}/L${line})` },
      { ref: `R${line}`, formula: `IF(K${line}=0,0,ROUNDUP(Q${line}/K${line},0))` },
      { ref: `S${line}`, formula: `R${line}*J${line}` },
    );
  });
  cells.push(
    { ref: "H20", text: "手間単価（円/㎡）" },
    { ref: "I20", number: Number(input.cost.laborUnit) || 800, style: INPUT },
    { ref: "H21", text: "手間の回数" },
    { ref: "I21", number: Number(input.cost.laborCoats) || 4, style: INPUT },
    { ref: "H22", text: "1人工（円）" },
    { ref: "I22", number: Number(input.cost.dayRate) || 35000, style: INPUT },
    { ref: "H23", text: "手間合計" },
    { ref: "I23", formula: "K10*I20*I21" },
    { ref: "H24", text: "人工数" },
    { ref: "I24", formula: "IF(I22=0,0,I23/I22)" },
    { ref: "H26", text: "追加原価" },
    { ref: "I26", text: "金額" },
  );
  input.cost.extras.slice(0, 6).forEach((row, index) => {
    const line = 27 + index;
    cells.push({ ref: `H${line}`, text: row.label }, { ref: `I${line}`, number: Number(row.amount) || 0, style: INPUT });
  });
  cells.push(
    { ref: "H34", text: "追加原価合計" },
    { ref: "I34", formula: "SUM(I27:I32)" },
    { ref: "H36", text: "材料代（面積）" },
    { ref: "I36", formula: "SUM(P13:P18)" },
    { ref: "H37", text: "材料代（セット）" },
    { ref: "I37", formula: "SUM(S13:S18)" },
    { ref: "H38", text: "原価合計（面積・税抜）" },
    { ref: "I38", formula: "I36+I23+I34" },
    { ref: "H39", text: "原価合計（セット・税抜）" },
    { ref: "I39", formula: "I37+I23+I34" },
    { ref: "H40", text: "見積 値引後小計（税抜）" },
    { ref: "I40", formula: "F30" },
    { ref: "H41", text: "利益（面積）" },
    { ref: "I41", formula: "I40-I38" },
    { ref: "H42", text: "利益率（面積）" },
    { ref: "I42", formula: "IF(I40=0,0,I41/I40)" },
    { ref: "H43", text: "利益（セット）" },
    { ref: "I43", formula: "I40-I39" },
    { ref: "H44", text: "利益率（セット）" },
    { ref: "I44", formula: "IF(I40=0,0,I43/I40)" },
  );
  return estimateWorkbook(cells);
}

export function downloadEstimateXlsx(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
