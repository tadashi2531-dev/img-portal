export type VoiceIntent =
  | { kind: "estimate"; customerName: string; keyword: string }
  | { kind: "job_day"; date: string; content: string }
  | { kind: "text"; text: string };

type RecognitionCtor = new () => SpeechRecognitionLike;

export type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };

export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};

export const SPEECH_UNSUPPORTED = "このブラウザは音声入力に対応していません。Chrome または iPhone の Safari で開いてください。";

export function speechErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "マイクの使用が許可されていません。アドレスバーのマイク許可を確認して、もう一度押してください。";
    case "audio-capture":
      return "マイクが見つかりません。接続と、他のアプリがマイクを使っていないかを確認してください。";
    case "network":
      return "音声認識にネット接続が必要です。接続を確認して、もう一度押してください。";
    case "no-speech":
      return "声が聞き取れませんでした。マイクに向かってもう一度話してください。";
    case "language-not-supported":
      return "このブラウザは日本語の音声認識に対応していません。";
    default:
      return "音声認識を開始できませんでした。もう一度マイクを押してください。";
  }
}

export function speechRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  return speechRecognitionCtor() != null;
}

export function extractCompanyName(text: string): string {
  const patterns = [
    /([^\s、。]{1,40}株式会社)/,
    /(株式会社[^\s、。宛の]{1,40})/,
    /([^\s、。]{1,40}有限会社)/,
    /(有限会社[^\s、。宛の]{1,40})/,
    /([^\s、。]{1,40}合同会社)/,
    /(合同会社[^\s、。宛の]{1,40})/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].replace(/宛$/, "");
  }
  const addressed = text.match(/(.+?)宛/);
  if (addressed?.[1]) return addressed[1].replace(/^[、。\s]+/, "").trim();
  return "";
}

export function interpretSpeech(text: string, today = new Date()): VoiceIntent {
  const raw = text.trim();
  if (!raw) return { kind: "text", text: "" };
  // 長い聞き取りは命令ではなく本文。短い「見積を作って」だけをコマンドにする。
  if (raw.length > 80) return { kind: "text", text: raw };
  if (raw.includes("工程") && (raw.includes("追加") || raw.includes("入れ"))) {
    const content = raw
      .replace(/^.*工程に/, "")
      .replace(/(を追加して|を追加|追加して|追加|入れて|入れ).*$/, "")
      .trim();
    const date = new Date(today);
    if (raw.includes("明日")) date.setDate(date.getDate() + 1);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return { kind: "job_day", date: `${date.getFullYear()}-${month}-${day}`, content: content || raw };
  }
  if (raw.includes("見積")) {
    const customerName = extractCompanyName(raw);
    const keyword = raw
      .replace(customerName, " ")
      .replace(/宛に|宛の|宛|前の|以前の|前回の|見積を作って|の見積で|の見積|見積で|見積|を作って|作って|して/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return { kind: "estimate", customerName, keyword };
  }
  return { kind: "text", text: raw };
}

export function describeIntent(intent: VoiceIntent): string {
  if (intent.kind === "estimate") {
    const customer = intent.customerName ? `宛先 ${intent.customerName}` : "宛先は未抽出";
    const keyword = intent.keyword ? `検索 ${intent.keyword}` : "検索語は未抽出";
    return `見積の流用: ${customer} / ${keyword}`;
  }
  if (intent.kind === "job_day") return `工程の追加: ${intent.date} ${intent.content}`;
  return "聞き取った文章を、開いている画面の欄に足します。保存はしません。";
}

export function appendDictation(current: string, chunk: string, separator: "\n" | " " | "" = "\n"): string {
  const piece = chunk.replace(/\s+/g, " ").trim();
  if (!piece) return current;
  if (!current) return piece;
  if (separator === "" || current.endsWith(separator) || current.endsWith("\n")) return `${current}${piece}`;
  return `${current}${separator}${piece}`;
}

export function joinDictation(base: string, spoken: string, separator: "\n" | " " | "" = "\n"): string {
  if (!spoken) return base;
  if (!base) return spoken;
  if (separator === "" || base.endsWith(separator) || base.endsWith("\n")) return `${base}${spoken}`;
  return `${base}${separator}${spoken}`;
}
