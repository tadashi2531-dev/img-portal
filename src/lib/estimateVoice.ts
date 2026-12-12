import type { BranchKey } from "./branches.ts";
import type { CostSheet } from "./estimateCost.ts";
import { parseDecimal } from "./money.ts";
import type { RowType } from "./quoteMath.ts";

export type SpeechCommand =
  | { kind: "addressee"; name: string; label: string }
  | { kind: "branch"; branch: BranchKey; label: string }
  | { kind: "area"; sqm: number; label: string }
  | { kind: "discount"; yen: number; label: string }
  | { kind: "setLine"; name: string; yen: number; label: string }
  | { kind: "addLine"; name: string; unit: string; yen: number; label: string }
  | { kind: "labor"; unit: number; coats: number; label: string }
  | { kind: "dayRate"; yen: number; label: string }
  | { kind: "extra"; name: string; yen: number; label: string }
  | { kind: "confirm"; label: string }
  | { kind: "unknown" };

function yenOf(source: string): number | null {
  const text = source.replace(/,/g, "").replace(/\s/g, "");
  const man = text.match(/(\d+(?:\.\d+)?)万(\d+(?:\.\d+)?)?千?円?/);
  if (man?.[1]) {
    const thousands = man[2] ? Number(man[2]) : 0;
    return Math.round(Number(man[1]) * 10000 + thousands * (text.includes("千") ? 1000 : man[2] ? 1000 : 0));
  }
  const sen = text.match(/(\d+(?:\.\d+)?)千円/);
  if (sen?.[1]) return Math.round(Number(sen[1]) * 1000);
  const yen = text.match(/(\d+(?:\.\d+)?)円/);
  if (yen?.[1]) return Math.round(Number(yen[1]));
  const plain = parseDecimal(text);
  return plain == null ? null : Math.round(plain);
}

export function parseEstimateSpeech(raw: string): SpeechCommand {
  const text = raw.replace(/\s+/g, "").trim();
  if (!text) return { kind: "unknown" };
  if (/^(これで作る|これにする|これにします|ok|オーケー)$/i.test(text) || /これで作る$|これにする$/.test(text)) {
    return { kind: "confirm", label: "選んだ見積で下書きを作ります。" };
  }
  if (/宮城営業所/.test(text) || (/宮城/.test(text) && /して|に変え/.test(text))) {
    return { kind: "branch", branch: "miyagi", label: "拠点を宮城営業所にしました。" };
  }
  if ((/島根本社/.test(text) || /本社にして/.test(text)) && /島根|本社/.test(text)) {
    return { kind: "branch", branch: "shimane", label: "拠点を島根本社にしました。" };
  }
  const addressee = text.match(/宛名を(.+?)に(?:変え|変更|して)/);
  if (addressee?.[1]) return { kind: "addressee", name: addressee[1], label: `宛名を${addressee[1]}にしました。` };
  const area = text.match(/面積を(\d+(?:\.\d+)?)(?:平米|㎡|m2|ｍ2)/i);
  if (area?.[1]) {
    const sqm = Number(area[1]);
    return { kind: "area", sqm, label: `面積を${sqm}㎡にしました。` };
  }
  const discount = text.match(/調整値引を(.+?)に/);
  if (discount?.[1]) {
    const yen = yenOf(discount[1]);
    if (yen != null) return { kind: "discount", yen, label: `調整値引を${yen.toLocaleString("ja-JP")}円にしました。` };
  }
  const labor = text.match(/手間を(\d+(?:\.\d+)?)円の(\d+(?:\.\d+)?)回/);
  if (labor?.[1] && labor[2]) {
    return { kind: "labor", unit: Number(labor[1]), coats: Number(labor[2]), label: `手間を${labor[1]}円の${labor[2]}回にしました。` };
  }
  const day = text.match(/1人工を(.+?)に/);
  if (day?.[1]) {
    const yen = yenOf(day[1]);
    if (yen != null) return { kind: "dayRate", yen, label: `1人工を${yen.toLocaleString("ja-JP")}円にしました。` };
  }
  const extra = text.match(/追加原価の(.+?)を(.+?)に/);
  if (extra?.[1] && extra[2]) {
    const yen = yenOf(extra[2]);
    if (yen != null) return { kind: "extra", name: extra[1], yen, label: `追加原価「${extra[1]}」を${yen.toLocaleString("ja-JP")}円にしました。` };
  }
  const added = text.match(/(.+?)を(\d*式)?(.+?)で追加/);
  if (added?.[1] && added[3]) {
    const yen = yenOf(added[3]);
    const unit = added[2]?.replace(/\d/g, "") || "式";
    if (yen != null) return { kind: "addLine", name: added[1], unit, yen, label: `「${added[1]}」を1${unit}${yen.toLocaleString("ja-JP")}円で追加しました。` };
  }
  const named = text.match(/(.+?)を(.+?)に(?:して|する|変え)/);
  if (named?.[1] && named[2] && !named[1].includes("宛名") && !named[1].includes("面積")) {
    const yen = yenOf(named[2]);
    if (yen != null) return { kind: "setLine", name: named[1], yen, label: `「${named[1]}」を${yen.toLocaleString("ja-JP")}円にしました。` };
  }
  return { kind: "unknown" };
}

export type VoiceForm = {
  customerId: string;
  createCustomer: boolean;
  newCustomerName: string;
  branchKey: BranchKey;
  discount: string;
  lines: { key: string; id?: string; rowType: RowType; itemName: string; spec: string; quantity: string; unit: string; unitPrice: string }[];
  cost: CostSheet;
};

export function applySpeechCommand<T extends VoiceForm>(form: T, command: SpeechCommand): T | null {
  if (command.kind === "unknown" || command.kind === "confirm") return null;
  if (command.kind === "addressee") {
    return { ...form, createCustomer: true, customerId: "", newCustomerName: command.name };
  }
  if (command.kind === "branch") return { ...form, branchKey: command.branch };
  if (command.kind === "discount") return { ...form, discount: String(command.yen) };
  if (command.kind === "labor") return { ...form, cost: { ...form.cost, laborUnit: String(command.unit), laborCoats: String(command.coats) } };
  if (command.kind === "dayRate") return { ...form, cost: { ...form.cost, dayRate: String(command.yen) } };
  if (command.kind === "extra") {
    const extras = form.cost.extras.some((row) => row.label.includes(command.name))
      ? form.cost.extras.map((row) => (row.label.includes(command.name) ? { ...row, amount: String(command.yen) } : row))
      : [...form.cost.extras, { key: crypto.randomUUID(), label: command.name, amount: String(command.yen) }];
    return { ...form, cost: { ...form.cost, extras } };
  }
  if (command.kind === "area") {
    const areas = [{ key: form.cost.areas[0]?.key ?? crypto.randomUUID(), part: form.cost.areas[0]?.part || "施工面積", perPiece: "1", count: String(command.sqm) }];
    const lines = form.lines.map((line) => (line.rowType === "item" && line.unit.includes("㎡") ? { ...line, quantity: String(command.sqm) } : line));
    return { ...form, cost: { ...form.cost, areas }, lines };
  }
  if (command.kind === "setLine") {
    const index = form.lines.findIndex((line) => line.itemName.includes(command.name));
    if (index < 0) {
      return {
        ...form,
        lines: [...form.lines, { key: crypto.randomUUID(), rowType: "item", itemName: command.name, spec: "", quantity: "1", unit: "式", unitPrice: String(command.yen) }],
      };
    }
    return { ...form, lines: form.lines.map((line, lineIndex) => (lineIndex === index ? { ...line, quantity: "1", unit: line.unit || "式", unitPrice: String(command.yen) } : line)) };
  }
  if (command.kind === "addLine") {
    return {
      ...form,
      lines: [...form.lines, { key: crypto.randomUUID(), rowType: "item", itemName: command.name, spec: "", quantity: "1", unit: command.unit || "式", unitPrice: String(command.yen) }],
    };
  }
  return null;
}
