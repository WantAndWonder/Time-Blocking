import { isUnavailable } from "./day.mjs";

export const categories = {
  client: "Client work",
  studio: "Studio",
  admin: "Admin",
  rest: "Rest",
};

export function parseTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function clockValue(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(part => String(part).padStart(2, "0")).join(":");
}

export function timeLabel(minutes) {
  const hours = Math.floor(minutes / 60) % 24;
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}

export function rangeLabel(start, end) {
  const from = timeLabel(start);
  const to = timeLabel(end);
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from}–${to}`;
}

const order = (a, b) => a.start - b.start || a.end - b.end;
const overlaps = (start, end, block) => start < block.end && end > block.start;
const immovable = block => block.kind !== "flex" || block.done;
export const snapTime = (minute, settings) => settings.snap ? Math.round(minute / 15) * 15 : minute;

export function validate(plan, original = plan) {
  for (const pinned of original.blocks.filter(immovable)) {
    const match = plan.blocks.find(block => block.id === pinned.id);
    if (!match || match.start !== pinned.start || match.end !== pinned.end || match.kind !== pinned.kind) {
      return `${pinned.title} must stay at ${rangeLabel(pinned.start, pinned.end)}.`;
    }
  }
  const blocks = [...plan.blocks].sort(order);
  for (const [index, block] of blocks.entries()) {
    const limit = block.kind === "protected" && block.routine ? 1440 : plan.stop;
    if (!Number.isInteger(block.start) || !Number.isInteger(block.end) || block.start < 0 || block.start >= block.end || block.end > limit) {
      return `${block.title} falls outside the available day.`;
    }
    if (block.deadline != null && block.end > block.deadline && !block.done) {
      return `${block.title} would finish after its ${timeLabel(block.deadline)} deadline.`;
    }
    const event = block.kind === "flex" && !block.done && block.end > plan.now ? isUnavailable(plan, block.start, block.end) : null;
    const previous = original.blocks.find(item => item.id === block.id);
    if (event && (!previous || previous.start !== block.start || previous.end !== block.end)) return `${block.title} overlaps ${event.title}.`;
    if (index && blocks[index - 1].end > block.start) {
      return `${blocks[index - 1].title} overlaps ${block.title}.`;
    }
  }
  const ids = [...plan.blocks, ...plan.inbox, ...plan.deferred].map(item => item.id);
  return new Set(ids).size === ids.length ? "" : "A task appears more than once.";
}

export function findSlot(occupied, earliest, latest, duration, settings) {
  const step = settings.snap ? 15 : 1;
  const blocked = occupied.map(block => ({
    start: block.start - (block.kind === "flex" ? settings.buffer : 0),
    end: block.end + (block.kind === "flex" ? settings.buffer : 0),
  }));
  for (let start = Math.ceil(earliest / step) * step; start + duration <= latest; start += step) {
    if (!blocked.some(block => overlaps(start, start + duration, block))) return start;
  }
  return null;
}

export function scheduleTask(plan, id, settings) {
  const item = [...plan.inbox, ...plan.deferred].find(task => task.id === id);
  if (!item || item.waiting) return { error: "This item is still waiting for a next action." };
  const latest = Math.min(plan.stop, item.deadline ?? plan.stop);
  const start = findSlot([...plan.blocks, ...(plan.external || []).filter(event => !event.allDay)], Math.max(plan.now, plan.start), latest, item.duration, settings);
  if (start === null) return { error: `There’s no ${item.duration}-minute opening for ${item.title} before ${timeLabel(latest)}.` };
  const next = {
    ...plan,
    blocks: [...plan.blocks, { ...item, start, end: start + item.duration, kind: "flex", done: false }].sort(order),
    inbox: plan.inbox.filter(task => task.id !== id),
    deferred: plan.deferred.filter(task => task.id !== id),
  };
  return { plan: next, error: validate(next, plan) };
}

export function moveBlock(plan, id, requestedStart, settings) {
  const block = plan.blocks.find(item => item.id === id);
  if (!block || immovable(block) || block.start <= plan.now) return { error: "Only upcoming flexible blocks can move." };
  const start = snapTime(requestedStart, settings);
  if (!Number.isInteger(start) || start < plan.now) return { error: "Choose a time after the current time." };
  const replacement = { ...block, start, end: start + (block.end - block.start) };
  const next = { ...plan, blocks: plan.blocks.map(item => item.id === id ? replacement : item).sort(order) };
  return { plan: next, error: validate(next, plan) };
}

export function setBlockLock(plan, id, locked) {
  const block = plan.blocks.find(item => item.id === id);
  if (!block || block.done || block.end <= plan.now || (locked ? block.kind !== "flex" : !block.userLocked)) {
    return { error: "This block’s lock can’t be changed." };
  }
  const replacement = { ...block, kind: locked ? "protected" : "flex", userLocked: locked };
  const next = { ...plan, blocks: plan.blocks.map(item => item.id === id ? replacement : item) };
  return { plan: next, error: validate(next) };
}

export function repairDay(plan, { mode, until, shortStop, settings, blockId }) {
  const active = plan.blocks.find(block => !immovable(block) && (blockId ? block.id === blockId : block.start <= plan.now && block.end > plan.now));
  const external = (plan.external || []).filter(event => !event.allDay);
  const targetStop = mode === "shorter" ? shortStop : plan.stop;
  const changes = [];
  const conflicts = [];

  if (mode === "shorter" && (!Number.isInteger(targetStop) || targetStop <= plan.now || targetStop > plan.stop)) {
    return { changes, conflicts: ["Choose a stop time between now and the current stop."] };
  }
  if (mode === "late" && (!active || !Number.isInteger(until) || until <= active.end)) {
    return { changes, conflicts: [active ? "Choose a time after the current block’s planned end." : "Choose another repair option. There’s no flexible block in progress."] };
  }

  const kept = plan.blocks.filter(block => block.id !== active?.id && (immovable(block) || block.end <= plan.now));
  const deferred = [...plan.deferred];
  let candidates = plan.blocks.filter(block => !immovable(block) && block.end > plan.now && block.id !== active?.id);
  const beyondStop = kept.find(block => !block.routine && block.end > targetStop);
  if (beyondStop) {
    return { changes, conflicts: [`The earlier stop would cut into ${beyondStop.title} (${rangeLabel(beyondStop.start, beyondStop.end)}). Choose a later stop or cancel the repair.`] };
  }

  if (mode === "late") {
    const barrier = [...kept, ...external].find(block => overlaps(active.start, until, block));
    const limit = Math.min(targetStop, active.deadline ?? targetStop);
    if (until > limit || barrier) {
      const boundary = barrier ? `${barrier.title} at ${timeLabel(barrier.start)}` : timeLabel(limit);
      return { changes, conflicts: [`The extension would run into ${boundary}. Choose an earlier end or cancel the repair.`] };
    }
    kept.push({ ...active, end: until, duration: until - active.start });
    changes.push({ type: "extended", block: active, start: active.start, end: until, reason: "Give the work in progress the time you requested." });
  } else if (active) {
    if (mode === "stop") candidates.push(active);
    else if (active.end <= targetStop) kept.push(active);
    else return { changes, conflicts: [`${active.title} is still in progress. Choose a stop at or after ${timeLabel(active.end)}, or use Stop for today.`] };
  }

  candidates = candidates.sort((a, b) =>
    (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || Number(b.priority) - Number(a.priority)
    || Number(a.optional) - Number(b.optional) || order(a, b));
  for (const block of candidates) {
    const duration = block.end - block.start;
    const latest = Math.min(targetStop, block.deadline ?? targetStop);
    const earliest = Math.max(plan.now, block.start);
    const keepTime = block.start >= plan.now && block.end <= latest
      && ![...kept, ...external].some(item => item.kind === "flex"
        ? overlaps(block.start, block.end, { start: item.start - settings.buffer, end: item.end + settings.buffer })
        : overlaps(block.start, block.end, item));
    const omit = mode === "stop" || (plan.light && block.optional && block.deadline == null && !block.priority);
    let start = null;
    if (!omit) {
      start = keepTime ? block.start : findSlot([...kept, ...external], earliest, latest, duration, settings);
      if (start === null && block.deadline != null && earliest > plan.now) {
        start = findSlot([...kept, ...external], plan.now, latest, duration, settings);
      }
    }

    if (start === null) {
      const deadlineConflict = block.deadline != null;
      const reason = mode === "stop" ? "You chose to stop working for today."
        : omit ? "The light day leaves this time open."
        : `No ${duration}-minute opening before ${timeLabel(latest)}.`;
      deferred.push({ ...block, duration });
      changes.push({ type: "deferred", block, reason, deadlineConflict });
      if (deadlineConflict) conflicts.push(`${block.title} cannot fit before its ${timeLabel(block.deadline)} deadline. Choose whether to defer it or revise the plan.`);
    } else {
      const end = start + duration;
      kept.push({ ...block, start, end });
      if (start !== block.start) {
        changes.push({ type: "moved", block, start, end, reason: "Use an open slot around your commitments and buffer." });
      }
    }
  }

  if (targetStop !== plan.stop) changes.push({
    type: "stop", block: { title: "Stop time" }, reason: "End the day at the time you chose.",
    before: timeLabel(plan.stop), after: timeLabel(targetStop),
  });

  const next = { ...plan, stop: targetStop, blocks: kept.sort(order), deferred };
  const error = validate(next, plan);
  if (error) return { changes: [], conflicts: [error] };
  return { plan: next, changes, conflicts };
}

function explicitDeadline(note) {
  const match = note.match(/\b(?:due(?:\s+by|\s+at)?|by)\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/i);
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  const period = match[3]?.toLowerCase();
  if (period && hours >= 1 && hours <= 12) {
    return clockValue((hours % 12 + (period === "pm" ? 12 : 0)) * 60 + minutes);
  }
  return !period && match[2] && hours >= 13 && hours < 24 ? clockValue(hours * 60 + minutes) : "";
}

function estimate(note, defaults) {
  const match = note.match(/\b(\d{1,3})[ -]?(?:minutes?|mins?|min)\b/i);
  if (match) return Number(match[1]);
  if (/\b(quick|email)\b/i.test(note)) return defaults.small;
  if (/\b(reset|cleanup|clean up)\b/i.test(note)) return defaults.reset;
  if (/\b(studio|design|paint|sketch)\b/i.test(note)) return defaults.studio;
  return defaults.focus;
}

export function parseCapture(note, settings, projects = {}) {
  return note.split(/\n+|;\s*|,\s+|[.!?]\s+|\s+and\s+(?=(?:send|draft|check|sketch|work|review|call|reset|pack|apply|prep|stop)\b)/i)
    .map(part => part.trim().replace(/^[-•]\s*|[.!?]+$/g, "").replace(/^(?:(?:I )?need to|and)\s+/i, ""))
    .filter(Boolean)
    .map(part => {
      const timeOnly = /^(?:(?:it[’']?s|now)\s+\d|(?:the |my )?[\w -]{1,50} ran (?:long|over)\b|stop at\b)/i.test(part);
      const waiting = /^(?:waiting (?:on|for)|follow up when)\b/i.test(part);
      const hasDeadline = /\b(?:due(?:\s+by|\s+at)?|by)\s+(?:\d{1,2}(?=[:\s]|$)|noon\b|midnight\b)/i.test(part);
      const deadline = explicitDeadline(part);
      const category = /\b(studio|design|paint|sketch|illustration)\b/i.test(part) ? "studio"
        : /\b(reset|lunch|break|walk)\b/i.test(part) ? "rest"
        : /\b(application|email|invoice|admin)\b/i.test(part) ? "admin" : "client";
      const action = part.match(/\s+next action\s*:\s*(.+)$/i)?.[1] || "";
      const explicitProject = part.match(/\s+project\s*:\s*(.+?)(?=\s+next action\s*:|$)/i)?.[1] || "";
      const title = part.replace(/\s+(?:project|next action)\s*:.*$/i, "")
        .replace(/\s+(?:for|in)\s+\d{1,3}[ -]?(?:minutes?|mins?|min)\b/i, "")
        .replace(/\s+(?:due(?:\s+by|\s+at)?|by)\s+\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)?$/i, "").trim();
      const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      const phrase = " " + words.join(" ") + " ";
      const matches = [...new Set(Object.values(projects).flat())].filter(name => {
        const tokens = name.toLowerCase().match(/[\p{L}\p{N}]+/gu);
        return tokens && phrase.includes(" " + tokens.join(" ") + " ");
      });
      const project = explicitProject || (matches.length === 1 ? matches[0] : "");
      return {
        title: title.charAt(0).toUpperCase() + title.slice(1),
        action,
        duration: Math.min(240, Math.max(1, estimate(part, settings))),
        deadline,
        category,
        project,
        waiting: timeOnly || waiting || (hasDeadline && !deadline),
        source: part,
      };
    });
}
