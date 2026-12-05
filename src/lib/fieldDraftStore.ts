export type DraftStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const PREFIX = "img-portal:draft:";
const sealed = new Map<string, string>();

export function fieldDraftKey(userId: string, scope: string, field: string): string {
  return `${PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(scope)}:${encodeURIComponent(field)}`;
}

export function browserDraftStorage(): DraftStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readDraftText(storage: DraftStorage, key: string): string | null {
  try {
    const raw = storage.getItem(key);
    if (raw == null) return null;
    const parsed = JSON.parse(raw) as { text?: unknown };
    return typeof parsed.text === "string" ? parsed.text : null;
  } catch {
    return null;
  }
}

export function writeDraftText(storage: DraftStorage, key: string, text: string) {
  try {
    storage.setItem(key, JSON.stringify({ text }));
  } catch {
    // 容量不足やプライベートモードでは、下書きが残せなくても入力自体は続ける。
  }
}

export function removeDraftText(storage: DraftStorage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    // 消せなくても、次の保存で上書きする。
  }
}

export function sealDraft(key: string, savedText: string) {
  sealed.set(key, savedText);
}

export function unsealDraft(key: string) {
  sealed.delete(key);
}

export function sealedDraft(key: string): string | undefined {
  return sealed.has(key) ? sealed.get(key) : undefined;
}

export function clearSealedDrafts() {
  sealed.clear();
}

export function draftToRestore(stored: string | null, persisted: string, allowRestore: boolean): string | null {
  if (!allowRestore || stored == null || stored === persisted) return null;
  return stored;
}

export function commitFieldDraft(userId: string | undefined, scope: string, field: string, value: string) {
  if (!userId) return;
  const key = fieldDraftKey(userId, scope, field);
  sealDraft(key, value);
  const storage = browserDraftStorage();
  if (storage) removeDraftText(storage, key);
}

export type FlushResult = "wrote" | "removed" | "skipped";

export function flushFieldDraft(
  storage: DraftStorage,
  key: string,
  text: string,
  baseline: string | null,
  touched: boolean,
): FlushResult {
  const sealedText = sealedDraft(key);
  if (sealedText !== undefined) {
    if (text !== sealedText) return "skipped";
    unsealDraft(key);
    removeDraftText(storage, key);
    return "removed";
  }
  if (baseline == null) return "skipped";
  if (text === baseline) {
    if (!touched) {
      const stored = readDraftText(storage, key);
      if (stored != null && stored !== text) return "skipped";
    }
    removeDraftText(storage, key);
    return "removed";
  }
  writeDraftText(storage, key, text);
  return "wrote";
}
