import assert from "node:assert/strict";
import test from "node:test";
import { createDictationController, type DictationStatus } from "./dictationEngine.ts";
import { SPEECH_UNSUPPORTED, type SpeechRecognitionLike } from "./speech.ts";

class Fake implements SpeechRecognitionLike {
  static live: Fake | null = null;
  static deferEnd = false;
  lang = "";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onaudiostart: (() => void) | null = null;
  onresult: SpeechRecognitionLike["onresult"] = null;
  onerror: SpeechRecognitionLike["onerror"] = null;
  onend: (() => void) | null = null;
  ended = false;

  start() {
    if (Fake.live && !Fake.live.ended) {
      const error = new Error("already started");
      error.name = "InvalidStateError";
      throw error;
    }
    Fake.live = this;
    this.onstart?.();
  }

  stop() {
    this.finish();
  }

  abort() {
    this.finish();
  }

  finish() {
    if (this.ended) return;
    if (Fake.deferEnd) return;
    this.browserEnd();
  }

  browserEnd() {
    if (this.ended) return;
    this.ended = true;
    if (Fake.live === this) Fake.live = null;
    this.onend?.();
  }
}

function harness(getCtor: () => (new () => SpeechRecognitionLike) | null = () => Fake) {
  const timers = new Map<number, () => void>();
  let seq = 0;
  const engine = createDictationController({
    getCtor,
    schedule: (fn) => {
      seq += 1;
      timers.set(seq, fn);
      return seq;
    },
    cancel: (id) => timers.delete(id),
  });
  return {
    engine,
    flush() {
      const queued = [...timers.values()];
      timers.clear();
      for (const fn of queued) fn();
    },
  };
}

function watch() {
  const phases: DictationPhaseList = [];
  const sessions: string[] = [];
  return {
    phases,
    sessions,
    handlers: {
      onSession: (text: string) => sessions.push(text),
      onStatus: (status: DictationStatus) => phases.push(status),
    },
  };
}

type DictationPhaseList = DictationStatus[];

test("別の欄のマイクは、先の認識を止めてから一つだけ始める", () => {
  Fake.live = null;
  Fake.deferEnd = false;
  const { engine, flush } = harness();
  const first = watch();
  const second = watch();
  const a = engine.acquire();
  const b = engine.acquire();
  engine.listen(a, first.handlers);
  engine.listen(b, second.handlers);

  engine.start(a);
  assert.equal(first.phases.at(-1)?.phase, "listening");
  assert.equal(second.phases.at(-1)?.phase, "idle");
  const rec = Fake.live;
  rec?.onresult?.({
    resultIndex: 0,
    results: [{ 0: { transcript: "外壁の塗装" }, isFinal: true, length: 1 }],
  });
  assert.deepEqual(first.sessions, ["外壁の塗装"]);

  engine.start(b);
  assert.equal(first.phases.at(-1)?.phase, "idle");
  assert.equal(second.phases.at(-1)?.phase, "listening");
  assert.equal(engine.owns(a), false);
  assert.equal(engine.owns(b), true);
  assert.equal(Fake.live === rec, false);
  assert.deepEqual(first.sessions, ["外壁の塗装"]);

  flush();
  assert.equal(engine.owns(b), true);
  assert.equal(engine.owns(a), false);
  assert.deepEqual(first.sessions, ["外壁の塗装"]);
});

test("停止と画面を離れたあとは自動では再開しない", () => {
  Fake.live = null;
  Fake.deferEnd = false;
  const { engine, flush } = harness();
  const field = watch();
  const id = engine.acquire();
  engine.listen(id, field.handlers);
  engine.start(id);
  engine.stop(id);
  flush();
  assert.equal(Fake.live, null);
  assert.equal(field.phases.at(-1)?.phase, "idle");

  engine.start(id);
  assert.equal(field.phases.at(-1)?.phase, "listening");
  engine.release(id);
  flush();
  assert.equal(Fake.live, null);
});

test("無音で認識が終わっても、同じ欄だけ聞き直す", () => {
  Fake.live = null;
  Fake.deferEnd = false;
  const { engine, flush } = harness();
  const field = watch();
  const id = engine.acquire();
  engine.listen(id, field.handlers);
  engine.start(id);
  const firstRec = Fake.live;
  assert.ok(firstRec);
  firstRec.browserEnd();
  assert.equal(Fake.live, null);
  flush();
  assert.notEqual(Fake.live, null);
  assert.notEqual(Fake.live, firstRec);
  assert.equal(engine.owns(id), true);
});

test("onend が遅れても、待ってから次の欄を始める", () => {
  Fake.live = null;
  Fake.deferEnd = true;
  const { engine, flush } = harness();
  const first = watch();
  const second = watch();
  const a = engine.acquire();
  const b = engine.acquire();
  engine.listen(a, first.handlers);
  engine.listen(b, second.handlers);
  engine.start(a);
  const rec = Fake.live;
  assert.ok(rec);
  engine.start(b);
  assert.equal(second.phases.at(-1)?.phase, "starting");
  assert.equal(Fake.live, rec);
  rec.browserEnd();
  assert.equal(second.phases.at(-1)?.phase, "listening");
  assert.equal(first.phases.at(-1)?.phase, "idle");
  assert.notEqual(Fake.live, rec);
  flush();
  assert.equal(engine.owns(a), false);
  assert.equal(engine.owns(b), true);
});

test("許可がないときは日本語で知らせ、再開しない", () => {
  Fake.live = null;
  Fake.deferEnd = false;
  const { engine, flush } = harness();
  const field = watch();
  const id = engine.acquire();
  engine.listen(id, field.handlers);
  engine.start(id);
  const rec = Fake.live;
  rec?.onerror?.({ error: "not-allowed" });
  rec?.browserEnd();
  flush();
  assert.match(field.phases.at(-1)?.message ?? "", /許可/);
  assert.equal(field.phases.at(-1)?.phase, "idle");
  assert.equal(Fake.live, null);
});

test("音声認識がないブラウザでは、その旨を出す", () => {
  const { engine } = harness(() => null);
  const field = watch();
  const id = engine.acquire();
  engine.listen(id, field.handlers);
  engine.start(id);
  assert.equal(field.phases.at(-1)?.message, SPEECH_UNSUPPORTED);
  assert.equal(field.phases.at(-1)?.phase, "idle");
});
