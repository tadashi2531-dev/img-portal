import { lineAmount } from "./money.ts";

export const ROW_TYPES = ["item", "heading", "section", "note"] as const;
export type RowType = (typeof ROW_TYPES)[number];

export function isRowType(value: unknown): value is RowType {
  return ROW_TYPES.some((rowType) => rowType === value);
}

export type QuoteLine = {
  rowType: RowType;
  quantity: number;
  unitPrice: number;
};

export type QuoteTotals = {
  gross: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
};

export function quoteTotals(lines: QuoteLine[], discount: number, taxRate: number): QuoteTotals {
  const gross = lines.reduce((sum, line) => {
    if (line.rowType !== "item") return sum;
    return sum + lineAmount(line.quantity, line.unitPrice);
  }, 0);
  const safeDiscount = Math.max(0, Math.round(discount));
  const net = gross - safeDiscount;
  const tax = Math.floor(net * taxRate);
  return { gross, discount: safeDiscount, net, tax, total: net + tax };
}

export function formatQuantityLabel(quantity: number, unit: string): string {
  if (!Number.isFinite(quantity)) return unit;
  const rounded = Math.round(quantity * 1000) / 1000;
  const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
  return `${text}${unit}`;
}

export function formatSheetNumber(value: number): string {
  const rounded = Math.round(value);
  const digits = Math.abs(rounded).toLocaleString("ja-JP");
  return rounded < 0 ? `▲${digits}` : digits;
}

export function formatManYen(value: number): string {
  return formatSheetNumber(value);
}
