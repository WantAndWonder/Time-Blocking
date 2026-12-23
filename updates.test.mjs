import { test } from "node:test";
import assert from "node:assert/strict";
import { actualDay, calendarLayout, localDayKey, nextDayKey, timerElapsed } from "./day.mjs";
import { defaults, sampleDay } from "./fixtures.mjs";
import { parseTime, repairDay } from "./planner.mjs";
import { normalizeChanges, pairedPrompt, previewChanges, readPairedDraft, readUpdateLocally } from "./updates.mjs";

const change = fields => ({ action: "add", token: "new", title: "Write instructions", id: "", time: "", minutes: 30, category: "studio", urgent: false, ...fields });
const key = "2031-07-02";
const pinned = { id: "google-1", title: "Google meeting", start: 480, end: 540, kind: "fixed", category: "client" };

test("the paired prompt asks follow-ups and its draft must match the selected day and mode", () => {
  const context = { mode: "day", date: key, busy: [["09:00", "10:00"]], preferences: { notes: "Focus early" } };
  const prompt = pairedPrompt(context);
  assert.match(prompt, /up to three short questions/);
  assert.match(prompt, /Focus early/);
  assert.match(prompt, /09:00/);
  const prepared = { date: key, mode: "day", changes: [change({ due: "11:00", priority: true, reason: "Due before lunch" })] };
  const fenced = "```json\n" + JSON.stringify(prepared) + "\n```";
  assert.equal(readPairedDraft(fenced, key, "day").changes[0].due, "11:00");
  assert.throws(() => readPairedDraft(fenced, "2031-07-03", "day"), /different day/);
  assert.throws(() => readPairedDraft(fenced, key, "update"), /draft mode/);
  assert.throws(() => readPairedDraft(JSON.stringify({ ...prepared, changes: [change({ action: "done" })] }), key, "day"),
    /Update existing blocks/);
});

test("the live clock uses local time, and dates cross month boundaries", () => {
  const date = new Date(2031, 6, 2, 11, 8);
  assert.equal(localDayKey(date), key);
  assert.equal(actualDay(key, date).now, parseTime("11:08"));
  assert.equal(nextDayKey("2031-07-31", 1), "2031-08-01");
});

test("elapsed time keeps paused time and caps at the timer duration", () => {
  const timer = { total: 60_000, elapsed: 2_000, started: 15_000 };
  assert.equal(timerElapsed(timer, 23_000), 10_000);
  assert.equal(timerElapsed({ ...timer, elapsed: 10_000, started: null }, 80_000), 10_000);
  assert.equal(timerElapsed(timer, 100_000), 60_000);
});

test("an AI draft cannot move a fixed appointment or use an invalid ID", () => {
  const plan = sampleDay();
  const result = previewChanges(plan, {}, [
    change({ action: "tomorrow", id: "briefing" }),
    change({ action: "done", id: "missing" }),
  ], defaults);
  assert.equal(result.plan, plan);
  assert.ok(result.rows.every(row => row.error));
  assert.throws(() => normalizeChanges({ changes: [{ action: "delete-calendar" }] }));
});

test("moving to tomorrow is reviewable and schedules around an imported Google event", () => {
  let plan = actualDay(key, new Date(2031, 6, 2, 12, 10));
  plan = previewChanges(plan, {}, [change({ time: "13:00" })], defaults).plan;
  const tomorrowKey = nextDayKey(key, 1);
  const tomorrow = { ...actualDay(tomorrowKey), external: [pinned] };
  const stored = { [tomorrowKey]: tomorrow };
  const result = previewChanges(plan, stored, [change({ action: "tomorrow", id: "new" })], defaults);
  assert.equal(result.error, "");
  assert.equal(result.plan.blocks.length, 0);
  assert.equal(result.days[tomorrowKey].blocks[0].start, 540);
  assert.deepEqual(result.days[tomorrowKey].external, [pinned]);
  assert.equal(stored[tomorrowKey].blocks.length, 0);
  assert.equal(plan.blocks.length, 1);
});

test("extending a finished timer cannot cross an imported meeting", () => {
  const plan = { ...sampleDay(), now: parseTime("13:02"), external: [{ ...pinned, start: parseTime("13:12"), end: parseTime("13:28") }] };
  const result = repairDay(plan, { mode: "late", settings: defaults, blockId: "agenda", until: parseTime("13:15") });
  assert.match(result.conflicts[0], /Google meeting/);
  assert.equal(result.plan, undefined);
  const safe = repairDay(plan, { mode: "late", settings: defaults, blockId: "agenda", until: parseTime("13:10") });
  assert.equal(safe.plan.blocks.find(block => block.id === "agenda").end, parseTime("13:10"));
  assert.deepEqual(safe.plan.external, plan.external);
});

test("overlapping imported calendar meetings get separate lanes", () => {
  const overlap = { ...pinned, id: "apple-1", start: 515, end: 550 };
  const after = { ...pinned, id: "apple-2", start: 550, end: 570 };
  assert.deepEqual(calendarLayout([pinned, overlap, after]).map(({ lane, columns }) => [lane, columns]), [[0, 2], [1, 2], [0, 1]]);
});

test("local dictation wording drafts completed, urgent and tomorrow actions", () => {
  const plan = sampleDay();
  const result = readUpdateLocally("I finished the agenda. Move the quiz to tomorrow. Mark the reminder urgent.", plan, defaults);
  assert.deepEqual(result.map(item => [item.action, item.id]), [
    ["done", "agenda"], ["tomorrow", "quiz"], ["urgent", "reminder"],
  ]);
});
