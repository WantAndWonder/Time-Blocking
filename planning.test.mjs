import { test } from "node:test";
import assert from "node:assert/strict";
import { actualDay, timelineGaps } from "./day.mjs";
import { defaults, demoDay } from "./fixtures.mjs";
import { parseTime, repairDay, validate } from "./planner.mjs";
import {
  addOpenMoment, carryoverDayTasks, habitsDue, learnFromPlan, modelDayTasks, morningDraftReady, normalizeProfile, previewDailyPlan,
  profileDefaults, readDayNotes, suggestedMinutes, suggestedPriorities,
} from "./planning.mjs";

const dayKey = "2031-07-02";
const day = (hours = 8, minutes = 0) => actualDay(dayKey, new Date(2031, 6, 2, hours, minutes));
const task = (id, fields = {}) => ({ id, title: id, area: "studio", minutes: 45, time: "", ...fields });
const appointment = { id: "cal:check-in", title: "Room check-in", start: 13 * 60, end: 13 * 60 + 30, kind: "fixed", category: "client" };

test("open time respects overlapping appointments and clips to the working day", () => {
  const plan = { ...day(8, 15), start: 480, stop: 585,
    external: [{ ...appointment, start: 520, end: 545 }, { ...appointment, start: 540, end: 560 },
      { ...appointment, start: 580, end: 610 }, { ...appointment, start: 0, end: 1440, allDay: true }] };
  const [first, second] = timelineGaps(plan);
  assert.deepEqual([first, second], [{ start: 480, end: 520 }, { start: 560, end: 580 }]);
  assert.match(addOpenMoment(plan, first, "read", 30).error, /no longer open/);
  const result = addOpenMoment(plan, second, "read", 15);
  assert.equal(result.error, "");
  assert.equal(result.plan.blocks[0].start, 560);
  assert.equal(result.plan.blocks[0].habit, "read");
  assert.match(addOpenMoment(result.plan, second, "break", 5).error, /no longer open/);
});

test("optional habits repeat on local days and fit only after required work", () => {
  const profile = normalizeProfile({ ...profileDefaults(), ready: true, start: "08:00", stop: "10:30",
    habits: { meditate: { minutes: 30, frequency: "alternate", anchor: "2031-03-07" },
      read: { minutes: 15, frequency: "daily", anchor: dayKey } } });
  assert.deepEqual(habitsDue(profile, "2031-03-08").map(([id]) => id), ["read"]);
  assert.deepEqual(habitsDue(profile, "2031-03-09").map(([id]) => id), ["meditate", "read"]);
  const choices = { routines: false, breaks: false };
  const original = { ...day(), external: [{ ...appointment, start: 545, end: 605 }] };
  const notes = [task("Required work", { priority: true, time: "08:00", minutes: 60 })];
  const draft = previewDailyPlan(original, profile, notes, defaults, choices);
  assert.equal(draft.error, "");
  assert.deepEqual(draft.plan.blocks.map(block => block.title), ["Required work", "Reading"]);
  assert.equal(previewDailyPlan(draft.plan, profile, [], defaults, choices).additions.length, 0);
  assert.equal(previewDailyPlan(original, profile, notes, defaults, { ...choices, habits: false }).additions.length, 1);
});

test("an AI deadline holds and a deferred AI task stays in the inbox", () => {
  const profile = normalizeProfile({ ...profileDefaults(), start: "08:00", stop: "10:30" });
  const tasks = modelDayTasks([
    { action: "add", title: "Work due early", category: "client", minutes: 45, due: "08:30", reason: "Before the call.", priority: true },
    { action: "inbox", title: "Wait for reply", category: "admin", minutes: 15, reason: "Depends on an answer." },
  ], profile).map((item, id) => ({ ...item, id }));
  const draft = previewDailyPlan(day(), profile, tasks, defaults, { routines: false, breaks: false, habits: false });
  assert.equal(tasks[0].reason, "Before the call.");
  assert.equal(draft.plan.blocks.length, 0);
  assert.deepEqual(draft.plan.inbox.map(task => task.title), ["Work due early", "Wait for reply"]);
});

test("the isolated demo fills the day and its repair preserves commitments and an after-hours activity", () => {
  const demo = demoDay();
  assert.equal(validate(demo), "");
  assert.ok(demo.blocks.length >= 14);
  assert.equal(demo.blocks.filter(item => item.priority).length, 3);
  const repair = repairDay(demo, { mode: "late", settings: defaults, until: parseTime("13:35") });
  assert.equal(repair.plan.stop, parseTime("16:00"));
  for (const id of ["briefing", "supper", "lunch"]) {
    assert.deepEqual(repair.plan.blocks.find(block => block.id === id), demo.blocks.find(block => block.id === id));
  }
  assert.equal(repair.plan.blocks.find(block => block.id === "quiz").start, parseTime("14:45"));
  assert.equal(repair.plan.deferred[0].id, "reminder");
});

test("an imported Markdown timetable respects noon and afternoon with no AM/PM", () => {
  const report = `# Today\n| Time | Block | Done when |
| --- | --- | --- |
| **8:10–8:35** | Breakfast | Ready |
| 12:10–12:45 | Lunch | Break |
| 12:50–1:20 | Scheduled volunteer meeting | Calendar |
| 1:30–2:20 | Design activity cards | Finished |
| 6:15–6:50 | Dinner | Rest |
## Optional research
| Topic | Next step |
| Sample | Send a short note |`;
  const tasks = readDayNotes(report, profileDefaults(), defaults);
  assert.deepEqual(tasks.map(({ time, minutes }) => [time, minutes]), [
    ["08:10", 25], ["12:10", 35], ["12:50", 30], ["13:30", 50], ["18:15", 35],
  ]);
  assert.ok(tasks[0].protect && tasks[1].protect && tasks[4].protect);
  assert.ok(tasks[2].possibleMeeting);
  assert.equal(tasks[3].area, "studio");
});

test("spoken plans keep each time with the right task and leave an ambiguous time for review", () => {
  const tasks = readDayNotes("Draft a checklist for 45 minutes, lunch at noon, then gym at 6 PM. Call a volunteer at 4.", profileDefaults(), defaults);
  assert.deepEqual(tasks.map(({ title, time, minutes, uncertain }) => [title, time, minutes, uncertain]), [
    ["Draft a checklist", "", 45, false],
    ["Lunch", "12:00", 30, false],
    ["Gym", "18:00", 60, false],
    ["Call a volunteer", "", 45, true],
  ]);
});

test("the day draft honors selected priorities, timing, breaks, meals and the work stop", () => {
  const profile = profileDefaults();
  const draft = normalizeProfile({ ...profile, ready: true, focus: 45, start: "09:00", stop: "16:00",
    breakAfter: 60, breakMinutes: 15, areas: ["freelance", "studio"], order: ["studio", "freelance"],
    routines: { ...profile.routines, lunch: { enabled: true, time: "12:05", minutes: 30 }, dinner: { enabled: true, time: "18:15", minutes: 45 } } });
  const original = { ...day(), external: [appointment] };
  const result = previewDailyPlan(original, draft, [
    task("Design activity cards", { priority: true, minutes: 60 }),
    task("Session outline", { area: "freelance", minutes: 45 }),
    task("Overlap", { time: "13:00", minutes: 30 }),
  ], defaults);
  assert.equal(result.error, "");
  assert.equal(result.plan.stop, parseTime("16:00"));
  assert.equal(result.plan.blocks.find(block => block.title === "Design activity cards").start, parseTime("09:00"));
  assert.equal(result.plan.blocks.find(block => block.title === "Lunch").start, parseTime("12:05"));
  assert.equal(result.plan.blocks.find(block => block.title === "Dinner").start, parseTime("18:15"));
  assert.equal(result.plan.blocks.find(block => block.title === "Break").start, parseTime("10:00"));
  assert.match(result.results.Overlap.reason, /overlaps Room check-in/i);
  assert.deepEqual(result.plan.external, [appointment]);
  assert.equal(original.blocks.length, 0);
});

test("draft planning leaves tentative items in the inbox and skips already imported events", () => {
  const profile = normalizeProfile({ ...profileDefaults(), ready: true });
  const result = previewDailyPlan({ ...day(11), external: [appointment] }, profile, [
    task("x", { title: "Room check-in", possibleMeeting: true, time: "13:00", minutes: 30, area: "freelance" }),
    task("y", { title: "Room setup if confirmed", coordination: true, time: "14:00" }),
    task("z", { title: "Share the checklist", uncertain: true }),
  ], defaults);
  assert.equal(result.results.x.state, "existing");
  assert.match(result.results.y.reason, /Waiting/);
  assert.match(result.results.z.reason, /Choose a start time/);
  assert.equal(result.plan.inbox.length, 2);
  assert.equal(result.plan.inbox[0].waiting, true);
});

test("three priorities favor work rank after true deadlines and ignore optional work", () => {
  const profile = normalizeProfile({ areas: ["personal", "studio", "freelance"], order: ["personal", "studio", "freelance"] });
  const priorities = suggestedPriorities([
    task("cards", { area: "studio" }),
    task("client", { area: "freelance", deadline: parseTime("13:00") }),
    task("reading", { area: "personal" }),
    task("conditional", { area: "personal", coordination: true }),
    task("newsletter", { area: "freelance" }),
  ], profile);
  assert.deepEqual(priorities, ["client", "reading", "cards"]);
});

test("only approved edits with learning enabled inform future block lengths", () => {
  const profile = { ...profileDefaults(), learn: true };
  const approved = task("Plan edits", { minutes: 60, originalMinutes: 45, learnable: true });
  const once = learnFromPlan(profile, [approved]);
  const twice = learnFromPlan(once, [{ ...approved, minutes: 70 }]);
  assert.equal(suggestedMinutes(once, "studio"), 45);
  assert.equal(suggestedMinutes(twice, "studio"), 65);
  assert.equal(suggestedMinutes({ ...twice, learn: false }, "studio"), 45);
  assert.deepEqual(profile.learned, {});
});

test("an opt-in new morning can draft parked work while leaving yesterday and today's calendar untouched", () => {
  const yesterday = { deferred: [
    { id: "open", title: "Gather activity cards", duration: 20, category: "studio" },
    { id: "expired", title: "Yesterday's deadline", duration: 20, category: "studio", deadline: 1000 },
    { id: "wait", title: "Waiting on an answer", duration: 20, category: "admin", waiting: true },
  ] };
  const current = day();
  const days = { "2031-07-01": yesterday };
  const profile = { ...profileDefaults(), ready: true, morningDraft: true };
  assert.equal(morningDraftReady(current, days, profile), true);
  assert.deepEqual(carryoverDayTasks(current, days).map(item => item.title), ["Gather activity cards"]);
  assert.equal(morningDraftReady({ ...current, dayStarted: true }, days, profile), false);
  assert.equal(current.blocks.length, 0);
  assert.equal(yesterday.deferred.length, 3);
});

test("first run begins with an empty live day, empty preferences, and opt-in routines and habits", () => {
  for (const profile of [profileDefaults(), normalizeProfile({})]) {
    assert.deepEqual([profile.areas, profile.order, profile.projects, profile.learned, profile.notes], [[], [], {}, {}, ""]);
    assert.deepEqual([profile.ready, profile.learn, profile.morningDraft, profile.lightWeekend, profile.provider], [false, false, false, false, "local"]);
    assert.ok(Object.values(profile.routines).every(routine => !routine.enabled));
    assert.ok(Object.values(profile.habits).every(habit => habit.frequency === "off"));
  }
  const live = day();
  assert.deepEqual([live.blocks, live.inbox, live.deferred, live.external], [[], [], [], []]);
  const sample = demoDay();
  sample.blocks[0].title = "A local edit";
  assert.notEqual(demoDay().blocks[0].title, sample.blocks[0].title);
  assert.equal(live.blocks.length, 0);
});
