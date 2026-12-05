import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  appendDictation,
  describeIntent,
  interpretSpeech,
  joinDictation,
  speechRecognitionCtor,
  speechSupported,
  type SpeechRecognitionLike,
  type VoiceIntent,
} from "../lib/speech.ts";

const RESTART_MS = 300;

export function useDictation(onChunk: (chunk: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [blocked, setBlocked] = useState("");
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;
  const stopRequested = useRef(false);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const restartTimer = useRef(0);
  const sessionFinal = useRef("");

  function publish(finalText: string, interimText: string) {
    let nextFinal = finalText;
    if (finalText.startsWith(sessionFinal.current) || sessionFinal.current.startsWith(finalText)) {
      nextFinal = finalText.length >= sessionFinal.current.length ? finalText : sessionFinal.current;
    } else if (finalText) {
      nextFinal = sessionFinal.current + finalText;
    }
    if (nextFinal !== sessionFinal.current) {
      sessionFinal.current = nextFinal;
      if (nextFinal.trim()) onChunkRef.current(nextFinal);
    }
    setInterim(interimText);
  }

  function arm() {
    if (stopRequested.current) return;
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return;
    const next = new Ctor();
    next.lang = "ja-JP";
    next.continuous = true;
    next.interimResults = true;
    sessionFinal.current = "";
    next.onresult = (event) => {
      let finals = "";
      let pending = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finals += transcript;
        else pending += transcript;
      }
      publish(finals, pending);
    };
    next.onerror = (event) => {
      const code = event?.error ?? "";
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") {
        stopRequested.current = true;
        setBlocked("マイクを使えません。ブラウザの許可を確認してください。");
      }
    };
    next.onend = () => {
      setInterim("");
      recognition.current = null;
      if (stopRequested.current) {
        setListening(false);
        return;
      }
      window.clearTimeout(restartTimer.current);
      restartTimer.current = window.setTimeout(arm, RESTART_MS);
    };
    recognition.current = next;
    try {
      next.start();
      setListening(true);
      setBlocked("");
    } catch {
      if (!stopRequested.current) {
        window.clearTimeout(restartTimer.current);
        restartTimer.current = window.setTimeout(arm, RESTART_MS);
      }
    }
  }

  function start() {
    if (!speechRecognitionCtor()) return;
    stopRequested.current = false;
    window.clearTimeout(restartTimer.current);
    try {
      recognition.current?.stop();
    } catch {
      /* まだ始まっていない */
    }
    arm();
  }

  function stop() {
    stopRequested.current = true;
    window.clearTimeout(restartTimer.current);
    setInterim("");
    try {
      recognition.current?.stop();
    } catch {
      setListening(false);
    }
  }

  useEffect(
    () => () => {
      stopRequested.current = true;
      window.clearTimeout(restartTimer.current);
      try {
        recognition.current?.stop();
      } catch {
        /* 終了済み */
      }
    },
    [],
  );

  return {
    supported: speechSupported(),
    listening,
    interim,
    blocked,
    start,
    stop,
    toggle: () => (listening ? stop() : start()),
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
    [dictation.supported, dictation.listening, dictation.interim, dictation.blocked, dictation.start, dictation.stop, transcript, intent],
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

export function VoiceBar() {
  const voice = useVoice();
  return (
    <section className="voice-bar no-print">
      <div className="row-actions">
        <button type="button" className="btn" disabled={!voice.supported} onClick={voice.listening ? voice.stop : voice.start}>
          {voice.listening ? "聞き取りを停止" : "マイク"}
        </button>
        <button type="button" className="btn quiet" disabled={!voice.transcript && !voice.interim} onClick={voice.apply}>
          画面に反映
        </button>
      </div>
      {voice.supported ? <p className="fine">停止するまで聞き続け、文章は足していきます。反映しても保存はしません。</p> : <p className="fine">このブラウザは音声入力に対応していません。iPhone の Safari では使えます。</p>}
      {voice.blocked ? <p className="fine">{voice.blocked}</p> : null}
      {voice.transcript ? <p className="meta">聞き取り: {voice.transcript}</p> : null}
      {voice.interim ? <p className="fine">聞き取り中: {voice.interim}</p> : null}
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
    <div className="field-mic">
      <button type="button" className="btn quiet" disabled={!dictation.supported} onClick={dictation.toggle}>
        {dictation.listening ? "聞き取りを停止" : "この欄をマイクで"}
      </button>
      {!dictation.supported ? <p className="fine">このブラウザは音声入力に対応していません。</p> : null}
      {dictation.blocked ? <p className="fine">{dictation.blocked}</p> : null}
      {dictation.listening ? <p className="fine">停止するまで聞き続け、この欄の末尾に足します。保存はまだです。</p> : null}
      {dictation.interim ? <p className="fine">聞き取り中: {dictation.interim}</p> : null}
    </div>
  );
}
