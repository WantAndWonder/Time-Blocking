import { test } from "node:test";
import assert from "node:assert/strict";
import { createBackup, readBackup } from "./backup.mjs";
import { actualDay } from "./day.mjs";
import { demoDay } from "./fixtures.mjs";
import { profileDefaults } from "./planning.mjs";

const today = "2031-07-22";
const next = "2031-07-23";
const locked = { id: "locked", title: "Protected room booking", category: "studio", start: 540, end: 570, kind: "protected", userLocked: true, done: false };
const inbox = { id: "later", title: "Read the room checklist", category: "admin", duration: 20, urgent: true };
const state = {
  plan: { ...actualDay(today), blocks: [locked], inbox: [inbox], external: [{ title: "A private external appointment" }] },
  days: { [next]: actualDay(next), "sample:demo": demoDay() },
  profile: { ...profileDefaults(), notes: "Focus before lunch", morningDraft: true },
  timer: { total: 2400 }, undo: { title: "Unsaved edit" },
  settings: { snap: false, buffer: 15, alerts: true, calendar: true, calendarIDs: ["private-account"] },
};

test("a backup round trip preserves planner work and excludes connected events and transient state", () => {
  const encoded = JSON.stringify(createBackup(state));
  assert.doesNotMatch(encoded, /private external appointment|private-account|Unsaved edit|"timer"|"alerts"|"external"/);
  const restored = readBackup(encoded);
  assert.deepEqual(Object.keys(restored.days), [next, today]);
  assert.equal(restored.plan.dayKey, today);
  assert.equal(restored.plan.blocks[0].userLocked, true);
  assert.equal(restored.plan.inbox[0].urgent, true);
  assert.equal(restored.profile.notes, "Focus before lunch");
  assert.equal(restored.profile.morningDraft, true);
  assert.equal(restored.settings.buffer, 15);
});

test("backup import rejects unsupported data and overlapping blocks before restoring anything", () => {
  const data = createBackup(state);
  assert.throws(() => readBackup(JSON.stringify({ ...data, version: 99 })), /supported Time Blocking backup/);
  data.days[today].blocks.push({ ...locked, id: "copy", title: "Conflicting slot" });
  assert.throws(() => readBackup(JSON.stringify(data)), /overlaps/);
  assert.equal(state.plan.blocks.length, 1);
});
