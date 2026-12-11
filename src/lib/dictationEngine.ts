import {
  SPEECH_UNSUPPORTED,
  speechErrorMessage,
  speechRecognitionCtor,
  type SpeechRecognitionLike,
} from "./speech.ts";

const RESTART_MS = 300;
const HANDOFF_MS = 800;

export type DictationPhase = "idle" | "starting" | "listening";

export type DictationStatus = {
  phase: DictationPhase;
  interim: string;
  message: string;
};

export type DictationHandlers = {
  onSession: (finalText: string) => void;
  onStatus: (status: DictationStatus) => void;
};

type RecognitionCtor = new () => SpeechRecognitionLike;

const idle: DictationStatus = { phase: "idle", interim: "", message: "" };

function isFatal(code: string): boolean {
  return code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture" || code === "network" || code === "language-not-supported";
}

function errorName(error: unknown): string {
  if (typeof error === "object" && error !== null && "name" in error && typeof error.name === "string") return error.name;
  return "";
}

export function createDictationController(deps: {
  getCtor: () => RecognitionCtor | null;
  schedule: (fn: () => void, ms: number) => number;
  cancel: (id: number) => void;
}) {
  let nextId = 0;
  let epoch = 0;
  const subs = new Map<number, DictationHandlers>();
  const status = new Map<number, DictationStatus>();
  let activeId: number | null = null;
  let pendingId: number | null = null;
  let recognition: SpeechRecognitionLike | null = null;
  let stopRequested = false;
  let restartTimer = 0;
  let sessionFinal = "";
  let startFailures = 0;

  function emit(id: number, next: DictationStatus) {
    status.set(id, next);
    subs.get(id)?.onStatus(next);
  }

  function clearRestart() {
    if (restartTimer) deps.cancel(restartTimer);
    restartTimer = 0;
  }

  function endRecognition(rec: SpeechRecognitionLike) {
    try {
      if (rec.abort) rec.abort();
      else rec.stop();
    } catch {
      /* すでに終わっている */
    }
  }

  function absorb(finalText: string): string {
    if (finalText.startsWith(sessionFinal) || sessionFinal.startsWith(finalText)) {
      return finalText.length >= sessionFinal.length ? finalText : sessionFinal;
    }
    return finalText ? sessionFinal + finalText : sessionFinal;
  }

  function begin(id: number) {
    if (!subs.has(id)) return;
    if (recognition) {
      pendingId = id;
      return;
    }
    pendingId = null;
    const Ctor = deps.getCtor();
    if (!Ctor) {
      activeId = null;
      stopRequested = true;
      emit(id, { phase: "idle", interim: "", message: SPEECH_UNSUPPORTED });
      return;
    }
    stopRequested = false;
    activeId = id;
    sessionFinal = "";
    const kept = status.get(id)?.message === speechErrorMessage("no-speech") ? speechErrorMessage("no-speech") : "";
    const rec = new Ctor();
    rec.lang = "ja-JP";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onstart = () => markListening(id);
    rec.onaudiostart = () => markListening(id);
    rec.onresult = (event) => {
      if (activeId !== id || recognition !== rec) return;
      let finals = "";
      let pending = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finals += transcript;
        else pending += transcript;
      }
      const nextFinal = absorb(finals);
      if (nextFinal !== sessionFinal) {
        sessionFinal = nextFinal;
        if (nextFinal.trim()) subs.get(id)?.onSession(nextFinal);
      }
      emit(id, { phase: "listening", interim: pending, message: "" });
    };
    rec.onerror = (event) => {
      if (recognition !== rec && activeId !== id) return;
      const code = event?.error ?? "";
      if (code === "aborted") return;
      if (code === "no-speech") {
        emit(id, { phase: status.get(id)?.phase === "listening" ? "listening" : "starting", interim: "", message: speechErrorMessage(code) });
        return;
      }
      if (isFatal(code)) {
        stopRequested = true;
        pendingId = null;
        clearRestart();
        emit(id, { phase: "idle", interim: "", message: speechErrorMessage(code) });
      }
    };
    rec.onend = () => {
      if (recognition !== rec) return;
      recognition = null;
      epoch += 1;
      clearRestart();
      const next = pendingId;
      pendingId = null;
      if (next != null && subs.has(next)) {
        if (next !== id) emit(id, idle);
        activeId = null;
        begin(next);
        return;
      }
      if (!subs.has(id)) {
        if (activeId === id) activeId = null;
        return;
      }
      if (stopRequested || activeId !== id) {
        if (activeId === id) activeId = null;
        const current = status.get(id);
        emit(id, { phase: "idle", interim: "", message: current?.message ?? "" });
        return;
      }
      restartTimer = deps.schedule(() => {
        restartTimer = 0;
        if (!stopRequested && activeId === id && pendingId == null && subs.has(id)) begin(id);
      }, RESTART_MS);
    };
    recognition = rec;
    emit(id, { phase: "starting", interim: "", message: kept });
    try {
      rec.start();
    } catch (error) {
      if (recognition === rec) recognition = null;
      epoch += 1;
      if (errorName(error) === "InvalidStateError" && startFailures < 2) {
        startFailures += 1;
        pendingId = id;
        activeId = id;
        restartTimer = deps.schedule(() => {
          restartTimer = 0;
          pendingId = null;
          if (activeId === id && subs.has(id)) begin(id);
        }, RESTART_MS);
        return;
      }
      stopRequested = true;
      activeId = null;
      pendingId = null;
      emit(id, { phase: "idle", interim: "", message: speechErrorMessage("start-failed") });
    }
  }

  function markListening(id: number) {
    if (activeId !== id || stopRequested) return;
    startFailures = 0;
    const current = status.get(id);
    emit(id, { phase: "listening", interim: current?.interim ?? "", message: "" });
  }

  function armHandoff(rec: SpeechRecognitionLike) {
    const token = epoch;
    const timer = deps.schedule(() => {
      if (restartTimer === timer) restartTimer = 0;
      if (epoch !== token || recognition !== rec) return;
      recognition = null;
      epoch += 1;
      const next = pendingId;
      pendingId = null;
      if (activeId != null && activeId !== next) emit(activeId, idle);
      activeId = null;
      if (next != null && subs.has(next)) begin(next);
    }, HANDOFF_MS);
    if (epoch !== token) {
      deps.cancel(timer);
      return;
    }
    restartTimer = timer;
  }

  function stop(id: number) {
    if (activeId !== id && pendingId !== id) return;
    if (pendingId === id) pendingId = null;
    stopRequested = true;
    clearRestart();
    emit(id, idle);
    if (activeId === id && recognition) endRecognition(recognition);
    else if (activeId === id) activeId = null;
  }

  return {
    acquire(): number {
      nextId += 1;
      status.set(nextId, idle);
      return nextId;
    },
    listen(id: number, handlers: DictationHandlers) {
      subs.set(id, handlers);
      handlers.onStatus(status.get(id) ?? idle);
    },
    release(id: number) {
      subs.delete(id);
      if (pendingId === id) pendingId = null;
      if (activeId === id) stop(id);
      status.delete(id);
    },
    owns(id: number): boolean {
      return activeId === id || pendingId === id;
    },
    start(id: number) {
      if (!subs.has(id)) return;
      if ((activeId === id || pendingId === id) && recognition && !stopRequested) return;
      clearRestart();
      if (activeId != null && activeId !== id) emit(activeId, idle);
      pendingId = id;
      emit(id, { phase: "starting", interim: "", message: "" });
      if (recognition) {
        stopRequested = true;
        const rec = recognition;
        endRecognition(rec);
        armHandoff(rec);
        return;
      }
      begin(id);
    },
    stop,
  };
}

let shared: ReturnType<typeof createDictationController> | null = null;

export function dictationController() {
  if (!shared) {
    shared = createDictationController({
      getCtor: speechRecognitionCtor,
      schedule: (fn, ms) => window.setTimeout(fn, ms),
      cancel: (id) => window.clearTimeout(id),
    });
  }
  return shared;
}
