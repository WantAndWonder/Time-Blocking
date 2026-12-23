import { actualDay, dayOrdinal, localDayKey } from "./day.mjs";
import { defaults } from "./fixtures.mjs";
import { categories, validate } from "./planner.mjs";
import { normalizeProfile } from "./planning.mjs";

export const backupLimit = 8_000_000;
const format = "time-blocking";
const backupVersion = 1;
const types = ["flex", "fixed", "protected"];
const textFields = ["id", "title", "project", "action", "area", "habit", "routine"];
const booleanFields = ["done", "priority", "urgent", "waiting", "optional", "userLocked"];
const timingSetting = { buffer: 30, focus: 240, small: 240, studio: 240, reset: 240 };

function integerIn(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function backupSettings(raw = {}) {
  const settings = { snap: typeof raw.snap === "boolean" ? raw.snap : defaults.snap,
    dailyReview: raw.dailyReview === true, breakSuggestions: raw.breakSuggestions === true };
  for (const [name, max] of Object.entries(timingSetting)) {
    settings[name] = integerIn(raw[name], name === "buffer" ? 0 : 1, max) ? raw[name] : defaults[name];
  }
  return settings;
}

function backupTask(raw, scheduled) {
  const validTitle = typeof raw?.title === "string" && raw.title.trim() && raw.title.length <= 4000;
  const validID = typeof raw?.id === "string" && raw.id.trim() && raw.id.length <= 200;
  if (!validTitle || !validID || !Object.hasOwn(categories, raw.category)) throw new Error("One of the tasks has an invalid title or category.");
  const task = { category: raw.category };
  for (const field of textFields) if (typeof raw[field] === "string") task[field] = raw[field].slice(0, 4000);
  for (const field of booleanFields) if (typeof raw[field] === "boolean") task[field] = raw[field];
  if (raw.deadline != null && !integerIn(raw.deadline, 0, 1440)) throw new Error("One of the tasks has an invalid deadline.");
  task.deadline = raw.deadline ?? null;

  if (scheduled) {
    if (!types.includes(raw.kind) || !integerIn(raw.start, 0, 1439) || !integerIn(raw.end, raw.start + 1, 1440)) {
      throw new Error("One of the blocks has an invalid time or status.");
    }
    return { ...task, kind: raw.kind, start: raw.start, end: raw.end, duration: raw.end - raw.start };
  }
  if (!integerIn(raw.duration, 1, 1440)) throw new Error("One of the unscheduled tasks has an invalid length.");
  return { ...task, duration: raw.duration };
}

function backupDay(date, raw) {
  if (dayOrdinal(date) == null || raw?.dayKey !== date || raw.scenario !== "live" ||
      !integerIn(raw.start, 0, 1439) || !integerIn(raw.stop, raw.start + 1, 1440)) {
    throw new Error("The backup contains an invalid day or work window.");
  }
  const day = { ...actualDay(date), start: raw.start, stop: raw.stop, external: [],
    windowSet: raw.windowSet === true, dayStarted: raw.dayStarted === true, light: raw.light === true };
  for (const key of ["blocks", "inbox", "deferred"]) {
    if (!Array.isArray(raw[key])) throw new Error("The backup is missing a task list.");
    day[key] = raw[key].map(task => backupTask(task, key === "blocks"));
  }
  const problem = validate(day);
  if (problem) throw new Error(`${date} · ${problem}`);
  return day;
}

export function createBackup(state, date = localDayKey()) {
  const days = { ...state.days, ...(state.plan.dayKey ? { [state.plan.dayKey]: state.plan } : {}) };
  const selectedDate = state.plan.scenario === "live" && state.plan.dayKey ? state.plan.dayKey : date;
  if (days[selectedDate]?.scenario !== "live") days[selectedDate] = actualDay(selectedDate);
  const saved = Object.fromEntries(Object.entries(days).filter(([, day]) => day?.scenario === "live").map(([key, day]) => {
    const snapshot = backupDay(key, day);
    delete snapshot.external;
    delete snapshot.now;
    return [key, snapshot];
  }));
  return { format, version: backupVersion, selectedDate, days: saved, profile: normalizeProfile(state.profile), settings: backupSettings(state.settings) };
}

export function readBackup(contents) {
  if (typeof contents !== "string" || contents.length > backupLimit) throw new Error("Choose a backup under 8 MB.");
  let parsed;
  try { parsed = JSON.parse(contents); } catch { throw new Error("Choose a valid Time Blocking JSON backup."); }
  if (parsed?.format !== format || parsed.version !== backupVersion || !parsed.days || Array.isArray(parsed.days) ||
      typeof parsed.days !== "object" || !Object.hasOwn(parsed.days, parsed.selectedDate)) {
    throw new Error("Choose a supported Time Blocking backup.");
  }
  const days = Object.fromEntries(Object.entries(parsed.days).map(([date, day]) => [date, backupDay(date, day)]));
  const profile = normalizeProfile(parsed.profile || {});
  return { plan: days[parsed.selectedDate], days, profile, settings: backupSettings(parsed.settings || {}) };
}
