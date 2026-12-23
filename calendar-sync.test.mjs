import { test } from "node:test";
import assert from "node:assert/strict";
import { actualDay } from "./day.mjs";
import { calendarFile, googleCalendarCopies, publicationDiff, publicationSource, publishableDay, publishToGoogle } from "./calendar-sync.mjs";

const date = "2031-07-02";
const source = "a".repeat(32);
const googleSession = { value: "fixture", expires: Infinity };
const [wanted, later] = publishableDay({
  ...actualDay(date),
  blocks: [{ id: "reading", title: "Read, revise", start: 540, end: 570 },
    { id: "review", title: "Review the questions", start: 600, end: 645 }],
});
const previous = { ...wanted, title: "Read", id: "remote1", version: '"first"', locked: false };
const removed = { ...later, id: "remote2", version: '"second"', locked: false };
const row = (event, tag = `${source}:${date}`) => ({
  id: event.id, summary: event.title, etag: event.version,
  start: { dateTime: new Date(event.start).toISOString() }, end: { dateTime: new Date(event.end).toISOString() },
  extendedProperties: { private: { tbBlock: event.key, tbDay: tag } },
});
const json = data => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });

test("publication identity stays with its planner and day", () => {
  const memory = new Map();
  const storage = { getItem: key => memory.get(key), setItem: (key, value) => memory.set(key, value) };
  const id = publicationSource(storage);
  assert.match(id, /^[a-f\d]{32}$/);
  assert.equal(publicationSource(storage), id);
  const title = "Read 🌿".repeat(15) + ", then tidy;\nEND:VEVENT";
  const content = calendarFile(date, id, [{ ...wanted, title }], wanted.start);
  assert.ok(content.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  const unfolded = content.replace(/\r\n /g, "");
  assert.match(unfolded, /SUMMARY:Read/);
  assert.ok(unfolded.includes(String.raw`\, then tidy\;\nEND:VEVENT`));
  assert.equal(unfolded.split("\r\n").filter(line => line === "END:VEVENT").length, 1);
  assert.equal(unfolded.match(/^UID:.*$/m)[0], calendarFile(date, id, [wanted]).replace(/\r\n /g, "").match(/^UID:.*$/m)[0]);
});

test("the export includes live planner blocks only", () => {
  const live = { ...actualDay(date), blocks: [{ id: "reading", title: wanted.title, start: 540, end: 570 }],
    external: [{ id: "meeting", title: "Avoid exporting", start: 650, end: 670 }] };
  assert.deepEqual(publishableDay(live), [wanted]);
  assert.throws(() => publishableDay({ ...live, scenario: "demo" }), /live day/);
  assert.throws(() => publishableDay({ ...live, blocks: [...live.blocks, { id: "overlap", title: "Overlap", start: 550, end: 650 }] }),
    /overlapping/);
});

test("publication compares only its copies and protects events converted into meetings", () => {
  assert.deepEqual(publicationDiff([wanted], [previous, removed]).map(row => row.type), ["update", "remove"]);
  assert.deepEqual(publicationDiff([wanted], [{ ...wanted, locked: true }]), []);
  assert.throws(() => publicationDiff([], [{ ...previous, locked: true }]), /now a meeting/);
  assert.throws(() => publicationDiff([wanted, wanted], []), /Duplicate/);
});

test("a calendar update patches and removes only tagged copies after confirmation", async () => {
  const actions = [];
  const fetcher = async (value, options) => {
    const url = new URL(value);
    actions.push([url, options]);
    if (options.method === "PATCH") return json({});
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    if (url.searchParams.has("privateExtendedProperty")) {
      return json({ items: [row(previous), row(removed), row({ ...removed, id: "someone-elses-event" }, "other")] });
    }
    return json({ items: [] });
  };
  const count = await publishToGoogle(googleSession, "calendar@example.test", source, date, { desired: [wanted], remote: [previous, removed] }, fetcher);
  assert.equal(count, 2);
  assert.equal(actions[0][0].searchParams.get("privateExtendedProperty"), `tbDay=${source}:${date}`);
  assert.equal(actions[1][0].searchParams.get("singleEvents"), "true");
  assert.equal(actions[2][0].pathname.endsWith("/remote1"), true);
  assert.equal(actions[2][1].headers["If-Match"], previous.version);
  assert.equal(actions[3][0].pathname.endsWith("/remote2"), true);
  assert.equal(actions[3][1].headers["If-Match"], removed.version);
});

test("Google publication stops before writing if a copy changed or a new meeting overlaps", async () => {
  let tagged = [{ ...previous, version: '"other"' }];
  const fetcher = async (value, options) => {
    const url = new URL(value);
    assert.equal(options.method, undefined);
    if (url.searchParams.has("privateExtendedProperty")) return json({ items: tagged.map(event => row(event)) });
    return json({ items: [row({ ...wanted, id: "meeting" }, "unrelated")] });
  };
  const draft = { desired: [wanted], remote: [previous] };
  await assert.rejects(publishToGoogle(googleSession, "dest", source, date, draft, fetcher), /destination changed/);
  tagged = [previous];
  await assert.rejects(publishToGoogle(googleSession, "dest", source, date, draft, fetcher), /overlaps a busy event/);
});

test("rechecking a partially successful Google publish only retries missing copies", async () => {
  const entries = [];
  let failSecond = true;
  const fetcher = async (value, options) => {
    const url = new URL(value);
    if (options.method === "POST") {
      const item = JSON.parse(options.body);
      assert.match(item.id, /^tb[0-9a-f]{64}$/);
      if (failSecond && item.extendedProperties.private.tbBlock === later.key) return new Response(null, { status: 503 });
      entries.push({ ...item, etag: '"created"' });
      return json(item);
    }
    return json({ items: url.searchParams.has("privateExtendedProperty") ? entries : [] });
  };
  await assert.rejects(publishToGoogle(googleSession, "dest", source, date, {
    desired: [wanted, later], remote: [],
  }, fetcher), /1 of 2 changes applied/);
  failSecond = false;
  const remote = await googleCalendarCopies(googleSession, "dest", source, date, fetcher);
  assert.equal(await publishToGoogle(googleSession, "dest", source, date, { desired: [wanted, later], remote }, fetcher), 1);
  assert.deepEqual(entries.map(event => event.extendedProperties.private.tbBlock), ["reading", "review"]);
});
