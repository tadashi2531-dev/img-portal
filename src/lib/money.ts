export function normalizeQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function lineAmount(quantity: number, unitPrice: number): number {
  return Math.round(normalizeQuantity(quantity) * Math.round(unitPrice));
}

export function percentToRate(percent: number): number {
  return Math.round(percent * 100) / 10000;
}

export function rateToPercentInput(rate: number): string {
  const percent = Math.round(rate * 10000) / 100;
  return String(percent);
}

export function formatYen(value: number): string {
  const rounded = Math.round(value);
  const digits = Math.abs(rounded).toLocaleString("ja-JP");
  return rounded < 0 ? `△${digits}円` : `${digits}円`;
}

export function isDiscount(value: number): boolean {
  return Math.round(value) < 0;
}

export function formatPercentLabel(rate: number): string {
  const percent = Math.round(rate * 10000) / 100;
  return `${percent}%`;
}

export function parseDecimal(value: string): number | null {
  const trimmed = value.trim().replace(/,/g, "").replace(/\s/g, "");
  if (trimmed === "") return 0;
  const normalized = trimmed.replace(/^[−－ー―-]/, "-");
  if (normalized === "-") return null;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseYen(value: string): number | null {
  const parsed = parseDecimal(value);
  if (parsed == null) return null;
  return Math.round(parsed);
}

export function parsePercent(value: string): number | null {
  const parsed = parseDecimal(value);
  if (parsed == null || parsed > 100) return null;
  return parsed;
}

export function summarize(
  lines: { quantity: number; unitPrice: number }[],
  taxRate: number,
): { subtotal: number; tax: number; total: number } {
  const subtotal = lines.reduce((sum, line) => sum + lineAmount(line.quantity, line.unitPrice), 0);
  const tax = Math.round(subtotal * taxRate);
  return { subtotal, tax, total: subtotal + tax };
}

export function resolveDayParam(value: string | undefined, today = new Date()): string {
  const fallback = todayISO(today);
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return fallback;
  return value;
}

export function weekdayJa(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return "日月火水木金土"[new Date(year, (month || 1) - 1, day || 1).getDay()] ?? "";
}

export function todayISO(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysISO(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year || 1970, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function formatDateJa(iso: string | null | undefined): string {
  if (!iso) return "未設定";
  const [year, month, day] = iso.split("-");
  if (!year || !month || !day) return iso;
  return `${year}年${Number(month)}月${Number(day)}日`;
}

export function asNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}
