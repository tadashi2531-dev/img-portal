import { useCallback, useEffect, useRef, useState } from "react";
import {
  browserDraftStorage,
  draftToRestore,
  fieldDraftKey,
  flushFieldDraft,
  readDraftText,
  removeDraftText,
  sealDraft,
  sealedDraft,
  unsealDraft,
} from "../lib/fieldDraftStore.ts";

const SAVE_DELAY_MS = 1000;

export function useFieldDraft({
  userId,
  scope,
  field,
  value,
  persisted,
  onRestore,
  allowRestore = true,
}: {
  userId: string | null | undefined;
  scope: string;
  field: string;
  value: string;
  persisted: string | null;
  onRestore: (text: string) => void;
  allowRestore?: boolean;
}) {
  const key = userId ? fieldDraftKey(userId, scope, field) : "";
  const [restored, setRestored] = useState(false);
  const keyRef = useRef(key);
  const valueRef = useRef(value);
  const baselineRef = useRef<string | null>(null);
  keyRef.current = key;
  const touchedRef = useRef(false);
  const pendingRestoreRef = useRef(false);
  const appliedKeyRef = useRef("");
  const onRestoreRef = useRef(onRestore);
  const timerRef = useRef<number | null>(null);
  const latestByKey = useRef(new Map<string, string>());
  valueRef.current = value;
  onRestoreRef.current = onRestore;
  if (key && persisted !== null) latestByKey.current.set(key, value);

  const cancelTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const flushKey = (boundKey: string) => {
    const storage = browserDraftStorage();
    if (!storage || !boundKey) return;
    const text = latestByKey.current.get(boundKey) ?? "";
    const sealedText = sealedDraft(boundKey);
    if (sealedText !== undefined && text === sealedText) baselineRef.current = sealedText;
    flushFieldDraft(storage, boundKey, text, baselineRef.current, touchedRef.current);
    if (sealedDraft(boundKey) === undefined && text === baselineRef.current) touchedRef.current = false;
  };

  useEffect(() => {
    if (!key || persisted === null) return;
    baselineRef.current = persisted;
    const keyChanged = appliedKeyRef.current !== key;
    if (!keyChanged) {
      if (!pendingRestoreRef.current && valueRef.current === persisted) setRestored(false);
      return;
    }
    appliedKeyRef.current = key;
    touchedRef.current = false;
    const storage = browserDraftStorage();
    const stored = storage ? readDraftText(storage, key) : null;
    const next = draftToRestore(stored, persisted, allowRestore);
    if (next == null) {
      if (storage && stored != null && stored === persisted) removeDraftText(storage, key);
      pendingRestoreRef.current = false;
      setRestored(false);
      return;
    }
    pendingRestoreRef.current = true;
    setRestored(true);
    if (valueRef.current !== next) onRestoreRef.current(next);
  }, [allowRestore, key, persisted]);

  useEffect(() => {
    if (!pendingRestoreRef.current || !key) return;
    const storage = browserDraftStorage();
    const stored = storage ? readDraftText(storage, key) : null;
    if (stored == null || value === stored) pendingRestoreRef.current = false;
  }, [key, value]);

  useEffect(() => {
    if (!key || persisted === null || baselineRef.current === null) return;
    if (pendingRestoreRef.current) return;
    const sealedText = sealedDraft(key);
    if (sealedText !== undefined) {
      if (value !== sealedText) return;
      baselineRef.current = sealedText;
      unsealDraft(key);
      touchedRef.current = false;
      setRestored(false);
      const storage = browserDraftStorage();
      if (storage) removeDraftText(storage, key);
      return;
    }
    cancelTimer();
    if (value === baselineRef.current) {
      if (touchedRef.current) flushKey(key);
      return;
    }
    touchedRef.current = true;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      flushKey(key);
    }, SAVE_DELAY_MS);
    return cancelTimer;
  }, [key, persisted, value]);

  useEffect(() => {
    if (!key) return;
    const boundKey = key;
    const flush = () => flushKey(boundKey);
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onHide);
      if (!pendingRestoreRef.current) flush();
    };
  }, [key]);

  const commit = useCallback((next?: string) => {
    const keyNow = keyRef.current;
    if (!keyNow) return;
    const text = next ?? latestByKey.current.get(keyNow) ?? valueRef.current;
    sealDraft(keyNow, text);
    baselineRef.current = text;
    const storage = browserDraftStorage();
    if (storage) removeDraftText(storage, keyNow);
    cancelTimer();
    touchedRef.current = false;
    pendingRestoreRef.current = false;
    setRestored(false);
  }, []);

  const discard = useCallback(() => {
    const keyNow = keyRef.current;
    const baseline = baselineRef.current;
    if (!keyNow || baseline === null) return;
    unsealDraft(keyNow);
    const storage = browserDraftStorage();
    if (storage) removeDraftText(storage, keyNow);
    cancelTimer();
    touchedRef.current = false;
    pendingRestoreRef.current = false;
    setRestored(false);
    latestByKey.current.set(keyNow, baseline);
    onRestoreRef.current(baseline);
  }, []);

  return { restored, discard, commit };
}

export function DraftRestored({ active, onDiscard }: { active: boolean; onDiscard: () => void }) {
  if (!active) return null;
  return (
    <p className="fine draft-note">
      <span>前回の入力途中の内容を復元しました</span>
      <button className="btn quiet" type="button" onClick={onDiscard}>
        破棄
      </button>
    </p>
  );
}
