import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { dictationController, type DictationStatus } from "../lib/dictationEngine.ts";
import {
  appendDictation,
  describeIntent,
  interpretSpeech,
  joinDictation,
  SPEECH_UNSUPPORTED,
  speechSupported,
  type VoiceIntent,
} from "../lib/speech.ts";

const idleStatus: DictationStatus = { phase: "idle", interim: "", message: "" };

export function useDictation(onChunk: (chunk: string) => void) {
  const [status, setStatus] = useState<DictationStatus>(idleStatus);
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;
  const idRef = useRef(0);

  useEffect(() => {
    const engine = dictationController();
    const id = engine.acquire();
    idRef.current = id;
    engine.listen(id, {
      onSession: (text) => onChunkRef.current(text),
      onStatus: setStatus,
    });
    return () => engine.release(id);
  }, []);

  const start = useCallback(() => dictationController().start(idRef.current), []);
  const stop = useCallback(() => dictationController().stop(idRef.current), []);
  const toggle = useCallback(() => {
    const engine = dictationController();
    const id = idRef.current;
    if (engine.owns(id)) engine.stop(id);
    else engine.start(id);
  }, []);

  return {
    supported: speechSupported(),
    listening: status.phase === "listening",
    starting: status.phase === "starting",
    interim: status.interim,
    blocked: status.message,
    start,
    stop,
    toggle,
  };
}

export function useFieldDictation(value: string, onChange: (next: string) => void, separator: "\n" | " " | "" = "\n") {
  const applied = useRef(value);
  const base = useRef<string | null>(null);
  const lastSession = useRef("");
  const dictation = useDictation((sessionText) => {
    if (base.current === null || sessionText.length < lastSession.current.length) base.current = applied.current;
    lastSession.current = sessionText;
    const next = joinDictation(base.current, sessionText, separator);
    applied.current = next;
    onChange(next);
  });

  useEffect(() => {
    if (value !== applied.current) {
      applied.current = value;
      if (!dictation.listening) {
        base.current = null;
        lastSession.current = "";
      }
    }
  }, [dictation.listening, value]);

  return dictation;
}

type ApplyHandler = (input: { transcript: string; intent: VoiceIntent }) => void;

type VoiceValue = {
  supported: boolean;
  listening: boolean;
  starting: boolean;
  transcript: string;
  interim: string;
  blocked: string;
  intent: VoiceIntent | null;
  summary: string;
  start: () => void;
  stop: () => void;
  apply: () => void;
  register: (handler: ApplyHandler) => () => void;
};

const VoiceContext = createContext<VoiceValue | null>(null);

export function VoiceProvider({ children }: { children: ReactNode }) {
  const [transcript, setTranscript] = useState("");
  const [intent, setIntent] = useState<VoiceIntent | null>(null);
  const transcriptRef = useRef("");
  const handler = useRef<ApplyHandler | null>(null);
  const dictation = useFieldDictation(transcript, (next) => {
    transcriptRef.current = next;
    setTranscript(next);
    setIntent(interpretSpeech(next));
  });

  function apply() {
    const spoken = `${transcriptRef.current}${dictation.interim ? appendDictation("", dictation.interim, "") : ""}`.trim();
    if (!spoken) return;
    handler.current?.({ transcript: spoken, intent: interpretSpeech(spoken) });
  }

  const value = useMemo<VoiceValue>(
    () => ({
      supported: dictation.supported,
      listening: dictation.listening,
      starting: dictation.starting,
      transcript,
      interim: dictation.interim,
      blocked: dictation.blocked,
      intent,
      summary: intent ? describeIntent(intent) : "",
      start: dictation.start,
      stop: dictation.stop,
      apply,
      register: (next) => {
        handler.current = next;
        return () => {
          if (handler.current === next) handler.current = null;
        };
      },
    }),
    [dictation.supported, dictation.listening, dictation.starting, dictation.interim, dictation.blocked, dictation.start, dictation.stop, transcript, intent],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceValue {
  const value = useContext(VoiceContext);
  if (!value) throw new Error("音声入力はログイン後の画面だけで使えます。");
  return value;
}

export function useVoiceApply(onApply: ApplyHandler) {
  const { register } = useVoice();
  useEffect(() => register(onApply), [onApply, register]);
}

export function MicMessages({
  listening,
  starting,
  blocked,
  interim,
  supported,
}: {
  listening: boolean;
  starting: boolean;
  blocked: string;
  interim: string;
  supported: boolean;
}) {
  return (
    <>
      {supported ? null : (
        <p className="mic-error" role="alert">
          {SPEECH_UNSUPPORTED}
        </p>
      )}
      {blocked ? (
        <p className="mic-error" role="alert">
          {blocked}
        </p>
      ) : null}
      {listening ? (
        <p className="mic-live" role="status">
          聞き取り中
        </p>
      ) : null}
      {starting ? (
        <p className="fine" role="status">
          マイクを準備しています
        </p>
      ) : null}
      {interim ? <p className="fine">聞き取り中: {interim}</p> : null}
    </>
  );
}

export function VoiceBar() {
  const voice = useVoice();
  return (
    <section className={`voice-bar no-print${voice.listening ? " live" : ""}`}>
      <div className="row-actions">
        <button type="button" className="btn" disabled={!voice.supported} onClick={voice.listening || voice.starting ? voice.stop : voice.start}>
          {voice.listening ? "聞き取りを停止" : voice.starting ? "準備中（停止）" : "マイク"}
        </button>
        <button type="button" className="btn quiet" disabled={!voice.transcript && !voice.interim} onClick={voice.apply}>
          画面に反映
        </button>
      </div>
      <MicMessages listening={voice.listening} starting={voice.starting} blocked={voice.blocked} interim={voice.interim} supported={voice.supported} />
      {voice.supported && !voice.listening && !voice.starting ? <p className="fine">停止するまで聞き続け、文章は足していきます。反映しても保存はしません。</p> : null}
      {voice.transcript ? <p className="meta">聞き取り: {voice.transcript}</p> : null}
      {voice.summary ? <p className="fine">{voice.summary}</p> : null}
    </section>
  );
}

export function FieldMic({
  value,
  onChange,
  separator = "\n",
}: {
  value: string;
  onChange: (next: string) => void;
  separator?: "\n" | " " | "";
}) {
  const dictation = useFieldDictation(value, onChange, separator);
  return (
    <div className={`field-mic${dictation.listening ? " live" : ""}`}>
      <button type="button" className="btn quiet" disabled={!dictation.supported} aria-pressed={dictation.listening} onClick={dictation.toggle}>
        {dictation.listening ? "聞き取りを停止" : dictation.starting ? "準備中（停止）" : "この欄をマイクで"}
      </button>
      <MicMessages listening={dictation.listening} starting={dictation.starting} blocked={dictation.blocked} interim={dictation.interim} supported={dictation.supported} />
      {dictation.listening ? <p className="fine">停止するまで聞き続け、この欄の末尾に足します。保存はまだです。</p> : null}
    </div>
  );
}
