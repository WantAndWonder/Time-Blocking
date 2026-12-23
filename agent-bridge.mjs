import { randomBytes, randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { dayOrdinal } from "./day.mjs";
import { normalizeAvailability } from "./agent-availability.mjs";
import { readPairedDraft } from "./updates.mjs";

const lease = 60 * 60 * 1000;
const modes = ["day", "update"];

export function createAgentBridge(now = Date.now) {
  let snapshot = null;
  let draft = null;
  let receipt = null;

  function active() {
    if (snapshot?.expires <= now()) {
      snapshot = null;
      draft = null;
    }
    if (receipt?.expires <= now()) receipt = null;
    return snapshot;
  }

  return {
    share(context) {
      if (dayOrdinal(context?.date) == null || !modes.includes(context.mode)) {
        throw new Error("Choose a live date and planning mode before sharing.");
      }
      const { date, mode, time, timeZone, focus, preferences, shownWorkWindow, busy, openings, blocks } = context;
      let zone;
      if (typeof timeZone === "string" && timeZone.length <= 80) {
        try { zone = new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone; } catch {}
      }
      snapshot = { id: randomUUID(), expires: now() + lease,
        context: { date, mode, time, timeZone: zone, focus, preferences, shownWorkWindow, busy, openings, blocks } };
      draft = null;
    },
    status() {
      const current = active();
      return current ? { date: current.context.date, mode: current.context.mode, expires: current.expires, draft }
        : { date: null, mode: null, expires: null, draft: null };
    },
    stop() {
      snapshot = null;
      draft = null;
      receipt = null;
    },
    read() {
      const current = active();
      if (!current) throw new Error("Open Time Blocking and share a day from the local agent connection.");
      return { snapshotId: current.id, expiresAt: new Date(current.expires).toISOString(), day: current.context };
    },
    propose(input) {
      const current = active();
      if (!current || current.id !== input?.snapshotId) {
        throw new Error("That shared day has expired or changed. Read the latest shared day again.");
      }
      const hasAvailability = Object.hasOwn(input, "busyWindows");
      if (!Array.isArray(input.changes) || input.changes.length > 12 || (!input.changes.length && !hasAvailability)) {
        throw new Error("Propose up to twelve changes, busy ranges, or both.");
      }
      const { mode, date } = current.context;
      const prepared = readPairedDraft(JSON.stringify({ changes: input.changes, mode, date }), date, mode);
      draft = { ...prepared, date, id: randomUUID(),
        ...(hasAvailability ? { busyRanges: normalizeAvailability(input.busyWindows) } : {}) };
      return { status: "ready-for-review", draftId: draft.id, date, count: draft.changes.length };
    },
    finish(id) {
      if (active() && draft?.id === id) {
        receipt = { id, date: draft.date, expires: now() + 15 * 60 * 1000 };
        snapshot = null;
        draft = null;
      }
    },
    check(id) {
      active();
      if (receipt && receipt.id === id) return { status: "approved-in-planner", date: receipt.date };
      if (draft && draft.id === id) return { status: "awaiting-review", date: draft.date };
      return { status: "unavailable" };
    },
  };
}

export function localPlannerPort() {
  const port = Number(process.env.TIME_BLOCKING_PORT || process.env.PORT || 4273);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Use a valid local port for Time Blocking.");
  return port;
}

export async function readLocalAgentToken() {
  const dir = resolve(process.env.TIME_BLOCKING_AGENT_DIR || join(homedir(), ".time-blocking-standalone-agent"));
  const filename = join(dir, "connection");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const directory = await lstat(dir);
  if (!directory.isDirectory() || (process.platform !== "win32" && (directory.mode & 0o077))) {
    throw new Error("Give the Time Blocking agent folder access for your user only.");
  }
  try {
    await lstat(filename);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const candidate = join(dir, `connection-${randomUUID()}`);
    await writeFile(candidate, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
    try {
      await link(candidate, filename);
    } catch (failure) {
      if (failure.code !== "EEXIST") throw failure;
    } finally {
      await unlink(candidate);
    }
  }
  const file = await lstat(filename);
  if (!file.isFile() || (process.platform !== "win32" && (file.mode & 0o077))) {
    throw new Error("The local agent connection file needs private permissions.");
  }
  const token = await readFile(filename, "utf8");
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("The local agent connection file is invalid.");
  return token;
}
