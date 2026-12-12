export type PdfDocument = {
  heading: "御見積書" | "御請求書";
  numberLabel: string;
  number: string;
  customer: string;
  title: string;
  site: string;
  dateLabel: string;
  date: string;
  lines: { name: string; spec: string; qty: string; unit: string; price: string; amount: string }[];
  subtotal: string;
  tax: string;
  total: string;
  notes: string;
  issuer?: string;
};

export async function renderDocumentPdf(input: PdfDocument): Promise<Uint8Array> {
  const width = 794;
  const lineHeight = 28;
  const height = Math.max(1120, 520 + input.lines.length * lineHeight);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PDFを描けませんでした。");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#111111";
  context.font = "bold 36px sans-serif";
  context.textAlign = "center";
  context.fillText(input.heading, width / 2, 64);
  context.textAlign = "left";
  context.font = "18px sans-serif";
  let y = 120;
  const rows = [
    `${input.customer || "（得意先未設定）"} 御中`,
    `${input.numberLabel}：${input.number}`,
    `件名：${input.title || "未設定"}`,
    `現場名：${input.site || "未設定"}`,
    `${input.dateLabel}：${input.date}`,
    input.issuer || "",
  ];
  for (const row of rows) {
    context.fillText(row, 48, y);
    y += 32;
  }
  y += 12;
  context.font = "bold 16px sans-serif";
  context.fillText("品名 / 仕様 / 数量 / 単位 / 単価 / 金額", 48, y);
  y += 28;
  context.font = "16px sans-serif";
  for (const line of input.lines) {
    const text = `${line.name} ${line.spec}  ${line.qty}${line.unit}  ${line.price}  ${line.amount}`;
    context.fillStyle = isNegativeMoney(line.amount) || isNegativeMoney(line.price) ? "#b91c1c" : "#111111";
    context.fillText(text.slice(0, 70), 48, y);
    y += lineHeight;
  }
  y += 16;
  context.font = "bold 18px sans-serif";
  context.fillStyle = isNegativeMoney(input.subtotal) ? "#b91c1c" : "#111111";
  context.fillText(`小計 ${input.subtotal}`, 48, y);
  y += 30;
  context.fillStyle = isNegativeMoney(input.tax) ? "#b91c1c" : "#111111";
  context.fillText(`消費税 ${input.tax}`, 48, y);
  y += 30;
  context.fillStyle = isNegativeMoney(input.total) ? "#b91c1c" : "#111111";
  context.fillText(`合計 ${input.total}`, 48, y);
  context.fillStyle = "#111111";
  y += 40;
  context.font = "16px sans-serif";
  context.fillText(`備考：${(input.notes || "特になし").slice(0, 80)}`, 48, y);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("PDFを描けませんでした。");
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return jpegToPdf(jpeg, width, height);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

function isNegativeMoney(value: string): boolean {
  return value.startsWith("△") || value.startsWith("-") || value.startsWith("−");
}

function jpegToPdf(jpeg: Uint8Array, pixelWidth: number, pixelHeight: number): Uint8Array {
  const pageWidth = 595;
  const pageHeight = Math.max(1, Math.round((pageWidth * pixelHeight) / pixelWidth));
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [0];
  let cursor = 0;
  const push = (bytes: Uint8Array) => {
    parts.push(bytes);
    cursor += bytes.length;
  };
  const pushText = (value: string) => push(encoder.encode(value));
  pushText("%PDF-1.4\n");
  const startObject = (body: string) => {
    offsets.push(cursor);
    pushText(body);
  };
  startObject("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  startObject("2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n");
  startObject(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>\nendobj\n`,
  );
  const content = `q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`;
  startObject(`4 0 obj\n<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);
  offsets.push(cursor);
  pushText(
    `5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
  );
  push(jpeg);
  pushText("\nendstream\nendobj\n");
  const xref = cursor;
  let table = `xref\n0 6\n0000000000 65535 f \n`;
  for (let index = 1; index <= 5; index += 1) {
    table += `${String(offsets[index] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  table += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  pushText(table);
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(length);
  let position = 0;
  for (const part of parts) {
    output.set(part, position);
    position += part.length;
  }
  return output;
}

export type QuotePdfInput = {
  customerName: string;
  expiryLabel: string;
  total: number;
  estimateNo: string;
  issueDateLabel: string;
  companyName: string;
  companyLines: string[];
  rows: { rowType: string; name: string; quantityLabel: string; priceLabel: string; amountLabel: string }[];
  gross: number;
  discount: number;
  net: number;
  tax: number;
  taxPercentLabel: string;
  notes: string;
  notesRed: boolean;
};

export async function renderQuotePdf(input: QuotePdfInput): Promise<Uint8Array> {
  const width = 794;
  const height = 1123;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("PDFを描けませんでした。");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#3C81BA";
  context.fillRect(36, 28, width - 72, 46);
  context.fillStyle = "#ffffff";
  context.font = "bold 28px sans-serif";
  context.textAlign = "center";
  context.fillText("見 積 書", width / 2, 60);
  context.textAlign = "left";
  context.fillStyle = "#111111";
  context.font = "bold 20px sans-serif";
  context.fillText(`${input.customerName || "　　　　"} 様`, 40, 110);
  context.strokeStyle = "#111111";
  context.beginPath();
  context.moveTo(40, 116);
  context.lineTo(280, 116);
  context.stroke();
  context.font = "14px sans-serif";
  context.fillText("下記の通りお見積り申し上げます。", 40, 142);
  context.fillText(`＜有効期限＞ ${input.expiryLabel}`, 40, 164);
  context.fillStyle = "#436784";
  context.fillRect(40, 180, 360, 46);
  context.fillStyle = "#ffffff";
  context.font = "14px sans-serif";
  context.fillText("お見積金額（税込）", 52, 200);
  context.font = "bold 22px sans-serif";
  context.textAlign = "right";
  context.fillText(`${Math.round(input.total).toLocaleString("ja-JP")} 円`, 388, 214);
  context.textAlign = "left";
  context.fillStyle = "#111111";
  context.font = "13px sans-serif";
  context.fillText(`No. ${input.estimateNo}`, 430, 110);
  context.fillText(`発行日 ${input.issueDateLabel}`, 430, 130);
  context.font = "bold 14px sans-serif";
  context.fillText(input.companyName, 450, 160);
  context.font = "12px sans-serif";
  input.companyLines.slice(0, 4).forEach((line, index) => context.fillText(line, 450, 180 + index * 16));
  context.strokeStyle = "#c0392b";
  context.lineWidth = 2;
  context.strokeRect(640, 150, 70, 70);
  context.fillStyle = "#c0392b";
  context.font = "bold 14px sans-serif";
  context.fillText(input.companyName.slice(0, 4), 648, 190);
  let y = 250;
  const columns = [40, 430, 520, 640];
  context.fillStyle = "#0F546C";
  context.fillRect(36, y, width - 72, 26);
  context.fillStyle = "#12BABE";
  context.fillRect(36, y, width - 72, 3);
  context.fillStyle = "#ffffff";
  context.font = "bold 13px sans-serif";
  ["商品名", "数量", "単価", "金額"].forEach((label, index) => context.fillText(label, columns[index] ?? 40, y + 18));
  y += 26;
  const body = input.rows.slice(0, 12);
  body.forEach((row, index) => {
    context.fillStyle = index % 2 === 0 ? "#ffffff" : "#D7E5F2";
    context.fillRect(36, y, width - 72, 28);
    context.fillStyle = "#111111";
    context.font = "13px sans-serif";
    if (row.rowType === "item") {
      context.fillText(row.name.slice(0, 28), columns[0] ?? 40, y + 18);
      context.fillText(row.quantityLabel, columns[1] ?? 430, y + 18);
      context.fillText(row.priceLabel, columns[2] ?? 520, y + 18);
      context.fillText(row.amountLabel, columns[3] ?? 640, y + 18);
    } else {
      context.fillText(row.name.slice(0, 42), 44, y + 18);
    }
    y += 28;
  });
  const sums: [string, string][] = [
    ["小計", Math.round(input.gross).toLocaleString("ja-JP")],
    ["調整値引", input.discount > 0 ? `▲${Math.round(input.discount).toLocaleString("ja-JP")}` : "0"],
    ["値引後小計", Math.round(input.net).toLocaleString("ja-JP")],
  ];
  for (const [label, value] of sums) {
    context.fillStyle = "#D7E5F2";
    context.fillRect(36, y, width - 72, 24);
    context.fillStyle = "#111111";
    context.fillText(label, 44, y + 16);
    context.fillText(value, 640, y + 16);
    y += 24;
  }
  y += 10;
  context.strokeRect(430, y, 320, 72);
  context.fillText(`小計 ${Math.round(input.net).toLocaleString("ja-JP")}`, 444, y + 20);
  context.fillText(`消費税【${input.taxPercentLabel}】 ${Math.round(input.tax).toLocaleString("ja-JP")}`, 444, y + 42);
  context.font = "bold 14px sans-serif";
  context.fillText(`合計 ${Math.round(input.total).toLocaleString("ja-JP")}`, 444, y + 64);
  y += 90;
  context.fillStyle = input.notesRed ? "#c0392b" : "#111111";
  context.font = "13px sans-serif";
  context.fillText(`備考 ${input.notes.slice(0, 80) || ""}`, 40, y);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("PDFを描けませんでした。");
  return jpegToPdf(new Uint8Array(await blob.arrayBuffer()), width, height);
}
