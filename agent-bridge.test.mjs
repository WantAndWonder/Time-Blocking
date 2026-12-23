import { test } from "node:test";
import assert from "node:assert/strict";
import { createAgentBridge } from "./agent-bridge.mjs";

const date = "2031-07-22";
const context = { date, mode: "day", timeZone: "UTC", openings: [["09:15", "10:30"]], busy: [["08:30", "09:00"]], blocks: [] };
const change = { action: "add", title: "Check the sample quiz", id: "", time: "09:15", minutes: 30,
  category: "studio", urgent: false, priority: true, due: "10:30", reason: "Before review" };

test("sharing a day yields a draft for review and leaves the original schedule untouched", () => {
  const agent = createAgentBridge();
  assert.throws(() => agent.read(), /share a day/);
  agent.share(context);
  const { snapshotId, day } = agent.read();
  assert.equal(day.timeZone, "UTC");
  assert.deepEqual(day.openings, context.openings);
  const proposal = agent.propose({ snapshotId, changes: [change] });
  assert.deepEqual(proposal, { status: "ready-for-review", draftId: agent.status().draft.id, date, count: 1 });
  assert.equal(agent.check(proposal.draftId).status, "awaiting-review");
  assert.equal(agent.status().draft.changes[0].due, "10:30");
  assert.equal(context.blocks.length, 0);
  agent.finish("another-draft");
  assert.equal(agent.status().draft.date, date);
  agent.finish(agent.status().draft.id);
  assert.equal(agent.check(proposal.draftId).status, "approved-in-planner");
  assert.throws(() => agent.read(), /share a day/);
});

test("a calendar-only draft merges times without carrying event details", () => {
  const agent = createAgentBridge();
  agent.share(context);
  const { snapshotId } = agent.read();
  agent.propose({ snapshotId, changes: [], busyWindows: [["09:00", "10:00"], ["09:45", "10:30"]] });
  assert.deepEqual(agent.status().draft.busyRanges, [{ start: 540, end: 630 }]);
  assert.throws(() => agent.propose({ snapshotId, changes: [], busyWindows: [["09:00", "Event title"]] }), /24-hour format/);
  const id = agent.status().draft.id;
  agent.stop();
  assert.deepEqual(agent.check(id), { status: "unavailable" });
});

test("changing a snapshot or letting it expire prevents stale agent drafts", () => {
  let clock = 0;
  const agent = createAgentBridge(() => clock);
  agent.share(context);
  const first = agent.read().snapshotId;
  assert.throws(() => agent.propose({ snapshotId: first, changes: [{ ...change, action: "done" }] }), /Update existing blocks/);
  agent.share({ ...context, mode: "update" });
  assert.throws(() => agent.propose({ snapshotId: first, changes: [change] }), /has expired or changed/);
  const second = agent.read().snapshotId;
  clock = 3_600_001;
  assert.throws(() => agent.propose({ snapshotId: second, changes: [change] }), /has expired or changed/);
  assert.equal(agent.status().draft, null);
});
