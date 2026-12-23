import test from "node:test";
import assert from "node:assert/strict";
import { advanceDemoGuide } from "./journey.mjs";
import { timerElapsed } from "./day.mjs";

test("the demo guide advances with actual planner actions in sequence", () => {
  let step = "start";
  for (const [event, next] of [
    ["started", "pause"], ["paused", "resume"], ["resumed", "wait"], ["finishing", "choose"],
    ["extending", "repair"], ["repaired", "undo"], ["undone", "capture"],
    ["capturing", "review"], ["updated", "complete"],
  ]) {
    step = advanceDemoGuide(step, event);
    assert.equal(step, next);
  }
});

test("the guide supports finishing early and leaves a hidden guide hidden", () => {
  assert.equal(advanceDemoGuide("pause", "finishing"), "choose");
  assert.equal(advanceDemoGuide("choose", "completed"), "undo");
  assert.equal(advanceDemoGuide("repair", "finishing"), "choose");
  assert.equal(advanceDemoGuide("off", "started"), "off");
  assert.equal(advanceDemoGuide("pause", "extending"), "pause");
});

test("demo countdowns can run faster without changing ordinary or paused timers", () => {
  const timer = { elapsed: 500, started: 1000, total: 10_000 };
  assert.equal(timerElapsed(timer, 2000), 1500);
  assert.equal(timerElapsed({ ...timer, rate: 8 }, 2000), 8500);
  assert.equal(timerElapsed({ ...timer, rate: 8, started: null }, 2000), 500);
  assert.equal(timerElapsed({ ...timer, rate: 8 }, 4000), 10_000);
});
