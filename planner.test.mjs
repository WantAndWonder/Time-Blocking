import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, sampleDay, scenarios } from "./fixtures.mjs";
import { moveBlock, parseCapture, parseTime, repairDay, scheduleTask, setBlockLock, validate } from "./planner.mjs";

const options = (mode, fields = {}) => ({ mode, settings: defaults, ...fields });
const read = (plan, id) => plan.blocks.find(block => block.id === id);

test("the fixtures are valid and the late start keeps the appointment and its transition", () => {
  for (const scenario of Object.keys(scenarios)) assert.equal(validate(sampleDay(scenario)), "");
  const plan = sampleDay("late");
  assert.ok(plan.blocks.every(block => block.start >= plan.now));
  const result = repairDay(plan, options("shorter", { shortStop: parseTime("15:30") }));
  assert.deepEqual(read(result.plan, "meeting"), read(plan, "meeting"));
  assert.deepEqual(read(result.plan, "transition"), read(plan, "transition"));
  assert.equal(result.plan.stop, parseTime("15:30"));
});

test("an overrun leaves appointments, breaks, and stop intact, while preserving deferred work", () => {
  const plan = sampleDay();
  const before = structuredClone(plan);
  const result = repairDay(plan, options("late", { until: parseTime("13:35") }));
  assert.equal(validate(result.plan, plan), "");
  assert.deepEqual(plan, before);
  assert.equal(result.plan.stop, plan.stop);
  for (const id of ["welcome", "break", "briefing"]) assert.deepEqual(read(result.plan, id), read(plan, id));
  assert.equal(read(result.plan, "agenda").end, parseTime("13:35"));
  assert.equal(read(result.plan, "quiz").start, parseTime("14:45"));
  assert.equal(read(result.plan, "quiz").end, parseTime("15:30"));
  assert.equal(result.plan.deferred[0].id, "reminder");
  assert.equal(result.plan.deferred[0].duration, 45);
  assert.equal(result.plan.deferred[0].done, false);
});

test("extension and earlier stop reject an overlap with a protected block", () => {
  const plan = sampleDay();
  const late = repairDay(plan, options("late", { until: parseTime("13:55") }));
  assert.match(late.conflicts[0], /Take a break/);
  assert.equal(late.plan, undefined);
  const short = repairDay(plan, options("shorter", { shortStop: parseTime("14:00") }));
  assert.match(short.conflicts[0], /Take a break/);
  assert.equal(short.plan, undefined);
});

test("a user lock preserves an exact block and can be removed explicitly", () => {
  const plan = sampleDay();
  const locked = setBlockLock(plan, "quiz", true).plan;
  const blocked = repairDay(locked, options("late", { until: parseTime("13:35") }));
  assert.match(blocked.conflicts[0], /Write quiz questions/);
  assert.equal(blocked.plan, undefined);
  assert.match(setBlockLock(locked, "break", false).error, /can’t be changed/);
  const unlocked = setBlockLock(locked, "quiz", false).plan;
  assert.equal(read(unlocked, "quiz").kind, "flex");
  assert.equal(read(unlocked, "quiz").start, read(plan, "quiz").start);
});

test("an inbox deadline cannot displace locked time or hide an infeasible task", () => {
  const plan = sampleDay("conflict");
  const result = scheduleTask(plan, "outline", defaults);
  assert.match(result.error, /no 45-minute opening.*3:30 PM/);
  assert.equal(result.plan, undefined);
  assert.equal(plan.inbox[0].deadline, parseTime("15:30"));
  assert.equal(read(plan, "lock").end, parseTime("16:00"));
});

test("a light weekend leaves optional work out and preserves lunch", () => {
  const plan = sampleDay("weekend");
  const result = repairDay(plan, options("shorter", { shortStop: parseTime("14:30") }));
  assert.deepEqual(read(result.plan, "lunch"), read(plan, "lunch"));
  assert.deepEqual(read(result.plan, "puzzle"), read(plan, "puzzle"));
  assert.equal(result.plan.deferred[0].id, "shelf");
  assert.equal(validate(result.plan, plan), "");
});

test("quarter-hour snapping applies to movable blocks and validates both valid and invalid drops", () => {
  const plan = sampleDay();
  const snapped = moveBlock(plan, "reminder", parseTime("14:51"), defaults);
  assert.equal(snapped.error, "");
  assert.equal(read(snapped.plan, "reminder").start, parseTime("14:45"));
  assert.deepEqual(read(snapped.plan, "welcome"), read(plan, "welcome"));
  const exact = moveBlock(plan, "reminder", parseTime("14:51"), { ...defaults, snap: false });
  assert.equal(read(exact.plan, "reminder").start, parseTime("14:51"));
  assert.match(moveBlock(plan, "reminder", parseTime("14:15"), defaults).error, /overlaps/);
  assert.match(moveBlock(plan, "welcome", parseTime("13:00"), defaults).error, /Only upcoming/);
});

test("stopping for today keeps future commitments and preserves the unfinished tasks", () => {
  const plan = sampleDay();
  const result = repairDay(plan, options("stop"));
  assert.equal(validate(result.plan, plan), "");
  assert.deepEqual(result.plan.blocks.map(block => block.id), ["welcome", "break", "briefing"]);
  assert.equal(result.plan.stop, plan.stop);
  assert.deepEqual(new Set(result.plan.deferred.map(block => block.id)), new Set(["agenda", "reminder", "quiz"]));
  assert.ok(result.plan.deferred.every(block => !block.done));
});

test("capture keeps explicit details and leaves ambiguous times for review", () => {
  const items = parseCapture("Review quiz questions for 20 minutes\nSend the outline for 10 minutes by 3:50 PM\nEmail a volunteer by 2:15\nWaiting on a reply", defaults);
  assert.deepEqual(items.map(item => [item.title, item.duration, item.deadline, item.waiting]), [
    ["Review quiz questions", 20, "", false],
    ["Send the outline", 10, "15:50", false],
    ["Email a volunteer", 20, "", true],
    ["Waiting on a reply", 45, "", true],
  ]);
  assert.equal(items[0].project, "");
  const [note] = parseCapture("Prepare handouts project: Workshop next action: Read the instructions", defaults);
  assert.equal(note.project, "Workshop");
  assert.equal(note.action, "Read the instructions");
});

test("quick capture recognizes only the projects in the current profile or explicitly named in a note", () => {
  const projects = { personal: ["Book Club", "Picnic"] };
  const capture = title => parseCapture(title, defaults, projects)[0].project;
  assert.equal(capture("Gather book club questions"), "Book Club");
  assert.equal(capture("Gather book club questions project: Other"), "Other");
  assert.equal(capture("Gather Book Club and Picnic ideas"), "");
  assert.equal(capture("Order picnicware"), "");
  assert.equal(parseCapture("Gather book club questions", defaults)[0].project, "");
});
