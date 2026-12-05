import assert from "node:assert/strict";
import test from "node:test";
import {
  clearSealedDrafts,
  draftToRestore,
  fieldDraftKey,
  flushFieldDraft,
  readDraftText,
  removeDraftText,
  sealDraft,
  type DraftStorage,
} from "./fieldDraftStore.ts";

function memory(): DraftStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: (key) => items.delete(key),
  };
}

test("編集中の文章だけを復元する", () => {
  assert.equal(draftToRestore("途中", "保存済", true), "途中");
  assert.equal(draftToRestore("保存済", "保存済", true), null);
  assert.equal(draftToRestore(null, "", true), null);
  assert.equal(draftToRestore("途中", "", false), null);
});

test("保存済みと同じ文章は残さず、違う文章は残す", () => {
  clearSealedDrafts();
  const storage = memory();
  const key = fieldDraftKey("user", "inquiry:new", "details");
  assert.equal(flushFieldDraft(storage, key, "保存済", "保存済", false), "removed");
  assert.equal(readDraftText(storage, key), null);
  assert.equal(flushFieldDraft(storage, key, "途中の依頼", "", false), "wrote");
  assert.equal(readDraftText(storage, key), "途中の依頼");
  assert.equal(flushFieldDraft(storage, key, "", "", false), "skipped");
  assert.equal(readDraftText(storage, key), "途中の依頼");
  assert.equal(flushFieldDraft(storage, key, "", "", true), "removed");
  assert.equal(readDraftText(storage, key), null);
});

test("保存した直後の古い文章は書き戻さない", () => {
  clearSealedDrafts();
  const storage = memory();
  const key = fieldDraftKey("user", "job:1", "notes");
  flushFieldDraft(storage, key, "長いメモ", "", true);
  sealDraft(key, "長いメモ");
  removeDraftText(storage, key);
  assert.equal(readDraftText(storage, key), null);
  assert.equal(flushFieldDraft(storage, key, "長いメモ", "", true), "removed");
  assert.equal(readDraftText(storage, key), null);
});
