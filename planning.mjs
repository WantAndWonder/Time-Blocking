import { dayOrdinal, localDayKey, nextDayKey, timelineGaps } from "./day.mjs";
import { clockValue, findSlot, parseCapture, parseTime, rangeLabel, timeLabel, validate } from "./planner.mjs";

export const workAreas = {
  inhouse: { label: "In-house / W-2", category: "client" },
  freelance: { label: "Client / freelance", category: "client" },
  studio: { label: "Studio / creative", category: "studio" },
  personal: { label: "Personal projects", category: "rest" },
  career: { label: "Career / job search", category: "admin" },
  admin: { label: "Business / admin", category: "admin" },
};

export const routineTypes = {
  breakfast: { title: "Breakfast", time: "07:30", minutes: 30 },
  shower: { title: "Shower and get ready", time: "07:00", minutes: 20 },
  lunch: { title: "Lunch", time: "12:00", minutes: 30 },
  gym: { title: "Gym", time: "18:00", minutes: 60 },
  dinner: { title: "Dinner", time: "18:30", minutes: 45 },
};

export const habitTypes = {
  meditate: { title: "Meditation", minutes: 15 },
  read: { title: "Reading", minutes: 15 },
  tidy: { title: "Tidy up", minutes: 15 },
  friend: { title: "Reach out to a friend", minutes: 15 },
};

export function profileDefaults() {
  return {
    areas: [], order: [], projects: {}, focus: 45, start: "09:00", stop: "17:00",
    weekendStart: "09:00", weekendStop: "17:00", lightWeekend: false,
    breakAfter: 90, breakMinutes: 15, morningDraft: false, learn: false,
    notes: "", provider: "local", learned: {}, ready: false,
    habits: Object.fromEntries(Object.entries(habitTypes).map(([id, habit]) =>
      [id, { minutes: habit.minutes, frequency: "off", anchor: localDayKey() }])),
    routines: Object.fromEntries(Object.entries(routineTypes).map(([id, routine]) =>
      [id, { ...routine, enabled: false, days: "daily" }])),
  };
}

function numeric(value, minimum, maximum, fallback) {
  if (value === "" || value == null) return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number >= minimum && number <= maximum ? number : fallback;
}

function inputClock(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
}

export function normalizeProfile(value = {}) {
  const profile = profileDefaults();
  const uniqueAreas = values => [...new Set((Array.isArray(values) ? values : []).filter(id => Object.hasOwn(workAreas, id)))];
  const areas = uniqueAreas(value.areas);
  const order = uniqueAreas(value.order).filter(id => areas.includes(id)).slice(0, 3);
  const projects = Object.fromEntries(areas.flatMap(id => {
    const names = Array.isArray(value.projects?.[id])
      ? value.projects[id].map(name => String(name).trim().slice(0, 60)).filter(Boolean).slice(0, 6) : [];
    return names.length ? [[id, names]] : [];
  }));
  const start = inputClock(value.start) || profile.start;
  const stop = inputClock(value.stop) || profile.stop;
  const weekendStart = inputClock(value.weekendStart) || profile.weekendStart;
  const weekendStop = inputClock(value.weekendStop) || profile.weekendStop;
  const routines = Object.fromEntries(Object.entries(profile.routines).map(([id, routine]) => {
    const entry = value.routines?.[id] || routine;
    return [id, {
      ...routine, enabled: entry.enabled === true, time: inputClock(entry.time) || routine.time,
      minutes: numeric(entry.minutes, 5, 180, routine.minutes),
      days: ["daily", "weekdays", "weekends"].includes(entry.days) ? entry.days : "daily",
    }];
  }));
  const habits = Object.fromEntries(Object.entries(profile.habits).map(([id, habit]) => {
    const saved = value.habits?.[id] || habit;
    return [id, {
      minutes: Number(saved.minutes) === 30 ? 30 : 15,
      frequency: ["daily", "alternate"].includes(saved.frequency) ? saved.frequency : "off",
      anchor: dayOrdinal(saved.anchor) == null ? habit.anchor : saved.anchor,
    }];
  }));
  const learned = Object.fromEntries(Object.keys(workAreas).flatMap(id => {
    const entry = value.learned?.[id];
    const count = numeric(entry?.count, 1, 5, 0);
    const minutes = numeric(entry?.minutes, 5, 240, 0);
    return count && minutes ? [[id, { count, minutes }]] : [];
  }));
  return {
    ...profile, areas, order, projects, routines, habits, learned,
    start: start < stop ? start : profile.start, stop: start < stop ? stop : profile.stop,
    weekendStart: weekendStart < weekendStop ? weekendStart : profile.weekendStart,
    weekendStop: weekendStart < weekendStop ? weekendStop : profile.weekendStop,
    focus: numeric(value.focus, 10, 240, profile.focus),
    breakAfter: numeric(value.breakAfter, 0, 180, profile.breakAfter),
    breakMinutes: numeric(value.breakMinutes, 5, 45, profile.breakMinutes),
    lightWeekend: value.lightWeekend === true,
    morningDraft: value.morningDraft === true, learn: value.learn === true, ready: value.ready === true,
    notes: String(value.notes || "").slice(0, 500),
    provider: ["openai", "anthropic"].includes(value.provider) ? value.provider : "local",
  };
}

function weekendOf(plan) {
  if (!plan.dayKey) return Boolean(plan.light);
  const [year, month, day] = plan.dayKey.split("-").map(Number);
  const weekday = new Date(year, month - 1, day, 12).getDay();
  return weekday === 0 || weekday === 6;
}

export function applyProfileWindow(plan, profile) {
  if (!profile.ready || plan.blocks.length || plan.scenario !== "live" || plan.windowSet) return plan;
  const weekend = profile.lightWeekend && weekendOf(plan);
  return {
    ...plan, start: parseTime(weekend ? profile.weekendStart : profile.start),
    stop: parseTime(weekend ? profile.weekendStop : profile.stop),
    light: weekend, windowSet: true,
  };
}

function workAreaFor(title, category, profile) {
  const projectAreas = Object.entries(profile?.projects || {}).filter(([, names]) =>
    names.some(name => title.toLowerCase().includes(name.toLowerCase())));
  if (projectAreas.length === 1) return projectAreas[0][0];
  if (/\b(job|resume|résumé|interview|application|career|recruiter)\b/i.test(title)) return "career";
  if (/\b(w-?2|in.house|day job|team|internal|staff)\b/i.test(title)) return "inhouse";
  if (/\b(freelance|client|commission)\b/i.test(title)) return "freelance";
  if (/\b(gym|shower|breakfast|lunch|dinner|walk|personal|laundry|recovery|break|family|meal)\b/i.test(title)) return "personal";
  if (/\b(studio|design|paint\w*|sketch|illustration|artwork)\b/i.test(title) || category === "studio") return "studio";
  if (category === "admin") return "admin";
  return "freelance";
}

export function suggestedMinutes(profile, area) {
  const learned = profile.learn && profile.learned[area]?.count >= 2 ? profile.learned[area].minutes : null;
  return learned ?? profile.focus;
}

export function learnFromPlan(profile, tasks) {
  if (!profile.learn) return profile;
  const learned = { ...profile.learned };
  for (const task of tasks) {
    if (!task.area || !Object.hasOwn(workAreas, task.area) || !task.learnable
      || task.minutes === task.originalMinutes || task.minutes < 5 || task.minutes > 240) continue;
    const previous = learned[task.area];
    const count = Math.min(previous?.count || 0, 4);
    const minutes = Math.round(((previous?.minutes || 0) * count + task.minutes) / (count + 1));
    learned[task.area] = { count: count + 1, minutes };
  }
  return { ...profile, learned };
}

function localClockCandidates(value) {
  if (/^noon$/i.test(value)) return [720];
  if (/^midnight$/i.test(value)) return [0];
  const clean = value.toLowerCase().replace(/[.\s]/g, "");
  const parts = clean.match(/^(\d{1,2})(?::([0-5]\d))?(am|pm)?$/);
  if (!parts) return [];
  const hour = Number(parts[1]);
  const minute = Number(parts[2] || 0);
  const period = parts[3];
  if (period) return hour >= 1 && hour <= 12 ? [(hour % 12 + (period === "pm" ? 12 : 0)) * 60 + minute] : [];
  if (hour > 23) return [];
  if (hour === 0 || hour >= 13) return [hour * 60 + minute];
  if (hour === 12) return [0 + minute, 720 + minute];
  return [hour * 60 + minute, (hour + 12) * 60 + minute];
}

function readReport(report, profile) {
  let cursor = Math.max(0, parseTime(profile.start) - 120);
  const tasks = [];
  const time = "(?:\\d{1,2}(?::[0-5]\\d)?\\s*(?:[ap]\\.?m\\.?)?|noon|midnight)";
  const interval = new RegExp(`^(${time})\\s*(?:–|—|-|to)\\s*(${time})$`, "i");
  for (const line of report.split("\n")) {
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.replace(/[*_`]/g, "").trim());
    if (cells.length < 2) continue;
    const match = cells[0].match(interval);
    if (!match || !cells[1]) continue;
    const starts = localClockCandidates(match[1]);
    const ends = localClockCandidates(match[2]);
    const start = starts.length === 1 ? starts[0] : starts.find(candidate => candidate >= cursor - 30);
    const end = ends.find(candidate => candidate > start && candidate - start <= 360);
    if (start == null || end == null) continue;
    const title = cells[1].slice(0, 140);
    const area = workAreaFor(title, undefined, profile);
    const protectedTime = area === "personal" && /\b(breakfast|lunch|dinner|gym|shower|break|recovery|rest)\b/i.test(title);
    cursor = Math.max(cursor, end);
    tasks.push({
      title, area, time: clockValue(start), minutes: end - start, originalMinutes: end - start,
      learnable: false, urgent: false, deadline: null, waiting: false, protect: protectedTime,
      possibleMeeting: /\b(calendar|meeting|appointment|commitment|scheduled|check.in)\b/i.test(title),
      coordination: /\b(if confirmed|tentative|unconfirmed|pending confirmation|optional)\b/i.test(title),
    });
  }
  return tasks.slice(0, 24);
}

export function readDayNotes(note, profile, settings) {
  const report = readReport(note, profile);
  if (report.length) return report;
  const lines = note.replace(/\s+\b(?:and then|then|also|and(?=\s+(?:lunch|dinner|breakfast|gym|shower|call|send|review|finish|check|draft|work)\b))\b[ ,]+/gi, "\n")
    .split(/\n+|[;,]\s*|[.!?](?=\s|$)/).map(line => line.trim()).filter(Boolean);
  return lines.flatMap(line => {
    const timePhrase = line.match(/\s+at\s+(\d{1,2}(?::[0-5]\d)?\s*(?:[ap]\.?m\.?)?|noon|midnight)(?=\s|$)/i);
    const candidates = timePhrase ? localClockCandidates(timePhrase[1]) : [];
    const lineWithoutTime = timePhrase ? line.replace(timePhrase[0], "") : line;
    const explicitDuration = /\b\d{1,3}[ -]?(?:minutes?|mins?|min)\b/i.test(line);
    const hours = line.match(/\b(\d(?:\.5)?)\s*(?:hours?|hrs?)\b/i);
    const parsed = parseCapture(lineWithoutTime.replace(/^\s*(?:(?:I (?:need|want) to)|(?:please )?(?:add|schedule|block))\s+/i, ""), { ...settings, focus: profile.focus });
    return parsed.map(item => {
      const title = item.title.replace(/\s+(?:for\s+)?\d(?:\.5)?\s*(?:hours?|hrs?)\b/i, "").trim();
      const area = workAreaFor(title, item.category, profile);
      const routine = Object.values(routineTypes).find(entry => new RegExp(`\\b${entry.title.split(" ")[0]}\\b`, "i").test(title));
      const learnable = !explicitDuration && !hours && !routine && area !== "personal";
      const minutes = hours ? Math.min(240, Number(hours[1]) * 60) :
        explicitDuration ? item.duration : routine ? routine.minutes : suggestedMinutes(profile, area);
      return {
        title, area, minutes, originalMinutes: minutes, learnable, protect: Boolean(routine),
        time: candidates.length === 1 ? clockValue(candidates[0]) : "",
        uncertain: Boolean(timePhrase && candidates.length !== 1), urgent: /\burgent\b/i.test(line),
        deadline: item.deadline ? parseTime(item.deadline) : null, waiting: item.waiting,
        coordination: /\b(if confirmed|tentative|unconfirmed|pending confirmation|optional)\b/i.test(line),
      };
    });
  }).filter(task => task.title).slice(0, 16);
}

export function modelDayTasks(changes, profile) {
  return changes.filter(change => change.action === "add" || change.action === "inbox").map(change => {
    const area = workAreaFor(change.title, change.category, profile);
    const minutes = numeric(change.minutes, 1, 240, suggestedMinutes(profile, area));
    return {
      title: change.title, area, minutes, originalMinutes: minutes,
      time: change.time, urgent: change.urgent, priority: change.priority, waiting: change.action === "inbox",
      deadline: change.due ? parseTime(change.due) : null, reason: change.reason,
      protect: false, learnable: false,
    };
  });
}

export function inboxDayTasks(plan) {
  return plan.inbox.filter(item => !item.waiting).map(item => {
    const area = item.area || workAreaFor(item.title, item.category);
    return {
      id: item.id, title: item.title, area, minutes: item.duration, originalMinutes: item.duration,
      time: "", deadline: item.deadline, urgent: Boolean(item.urgent), priority: Boolean(item.priority),
    };
  });
}

export function suggestedPriorities(tasks, profile, existing = 0) {
  const room = Math.max(0, 3 - existing);
  const ranked = tasks.filter(task => !task.protect && !task.waiting && !task.coordination && !task.possibleMeeting && !task.park);
  const rankOf = area => profile.order.includes(area) ? profile.order.indexOf(area) : Number.MAX_SAFE_INTEGER;
  const urgency = (a, b) => (a.deadline ?? 1440) - (b.deadline ?? 1440)
    || Number(Boolean(b.urgent)) - Number(Boolean(a.urgent));
  return [...ranked].sort((a, b) =>
    Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || urgency(a, b) || rankOf(a.area) - rankOf(b.area))
    .slice(0, room).map(task => task.id);
}

function protectedRoutines(plan, profile) {
  const weekend = weekendOf(plan);
  return Object.entries(profile.routines).flatMap(([id, routine]) => {
    const start = parseTime(routine.time);
    const end = start + routine.minutes;
    if (!routine.enabled || end <= plan.now || routine.days === (weekend ? "weekdays" : "weekends")) return [];
    return [{ id: `routine:${id}`, title: routine.title, start, end, category: "rest", kind: "protected", routine: id,
      duration: routine.minutes, done: false, area: "personal", priority: false }];
  });
}

function exceedsDay(plan, block) {
  return block.start < Math.max(plan.now, plan.start) || block.end > Math.min(plan.stop, block.deadline ?? plan.stop);
}

export function addOpenMoment(plan, { start, end }, choice, minutes) {
  const preset = Object.hasOwn(habitTypes, choice) ? habitTypes[choice] : null;
  const title = preset?.title || (choice === "break" ? "Protected break" : choice === "admin" ? "Quick tasks" : null);
  const allowed = preset ? [15, 30] : [5, 10, 15, 30];
  if (!title || !allowed.includes(minutes)) return { error: "Choose a moment and a length that fits." };
  const open = timelineGaps(plan).find(gap => gap.start === start && gap.end === end);
  const begin = Math.max(start, plan.now);
  if (!open || begin + minutes > end) return { error: "That time is no longer open. Choose another slot." };
  const block = {
    id: `moment:${crypto.randomUUID()}`, title, start: begin, end: begin + minutes, duration: minutes,
    category: choice === "admin" ? "admin" : "rest", kind: choice === "break" ? "protected" : "flex",
    done: false, optional: choice !== "break", ...(preset ? { habit: choice } : {}),
    ...(choice === "break" ? { routine: "break" } : {}),
  };
  const next = { ...plan, blocks: [...plan.blocks, block].sort((a, b) => a.start - b.start) };
  return { plan: next, error: validate(next, plan) };
}

export function habitsDue(profile, dayKey) {
  const today = dayOrdinal(dayKey);
  if (today == null) return [];
  return Object.entries(profile.habits || {}).filter(([id, choice]) => {
    if (!Object.hasOwn(habitTypes, id)) return false;
    const anchor = dayOrdinal(choice.anchor);
    return choice.frequency === "daily" || (choice.frequency === "alternate" && anchor != null && today >= anchor && (today - anchor) % 2 === 0);
  });
}

export function previewDailyPlan(original, profile, tasks, settings, choices = {}) {
  const current = applyProfileWindow(original, profile);
  const blocks = [...current.blocks];
  const external = (current.external || []).filter(event => !event.allDay);
  const inbox = [...current.inbox];
  const additions = [];
  const results = {};
  const notices = [];
  const allOccupied = () => [...blocks, ...external];
  const overlapWith = (start, end) => allOccupied().find(block => start < block.end && end > block.start);
  const equivalent = (title, start, end) => allOccupied().find(block =>
    block.title.toLowerCase() === title.toLowerCase() && start < block.end && end > block.start);

  if (choices.routines !== false) {
    for (const routine of protectedRoutines(current, profile)) {
      if (blocks.some(item => item.id === routine.id) || equivalent(routine.title, routine.start, routine.end)) continue;
      const conflict = overlapWith(routine.start, routine.end);
      if (conflict || routine.end > 1440 || routine.start < current.now) {
        const reason = conflict ? `overlaps ${conflict.title}` : routine.start < current.now ? "already started today" : "ends after midnight";
        notices.push(`${routine.title} (${rangeLabel(routine.start, routine.end)}) was left open because it ${reason}.`);
        continue;
      }
      blocks.push(routine);
      additions.push(routine);
    }
  }

  const spacing = choices.breaks !== false && profile.breakAfter > 0
    ? { ...settings, buffer: Math.max(settings.buffer, profile.breakMinutes) } : settings;
  const priorityCount = tasks.filter(task => task.priority && !task.skip && !task.park && !task.protect).length +
    current.blocks.filter(block => block.kind === "flex" && block.priority).length;
  const rank = area => profile.order.includes(area) ? profile.order.indexOf(area) : 100;
  const sorted = [...tasks].sort((a, b) => Number(Boolean(b.time)) - Number(Boolean(a.time))
    || (a.deadline ?? 1440) - (b.deadline ?? 1440) || Number(Boolean(b.priority)) - Number(Boolean(a.priority))
    || Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)) || rank(a.area) - rank(b.area));

  for (const task of sorted) {
    if (task.skip) continue;
    const base = {
      id: task.id, title: task.title, duration: task.minutes, area: task.area,
      category: task.protect ? "rest" : workAreas[task.area]?.category || "client",
      deadline: task.deadline ?? null, priority: Boolean(task.priority && !task.park && !task.protect),
      urgent: Boolean(task.urgent), waiting: Boolean(task.waiting), project: "", action: "", done: false,
    };
    if (!base.title || !Number.isInteger(base.duration) || base.duration < 1 || base.duration > 360) {
      results[task.id] = { state: "error", reason: "Enter a task name and a duration from 1 to 360 minutes." };
      continue;
    }
    const start = inputClock(task.time) ? parseTime(task.time) : findSlot(allOccupied(), Math.max(current.start, current.now), Math.min(current.stop, task.deadline ?? current.stop), task.minutes, spacing);
    const end = start == null ? -1 : start + task.minutes;
    const same = !task.time ? allOccupied().find(block => block.title.toLowerCase() === base.title.toLowerCase())
      : start == null ? null : equivalent(base.title, start, end);
    const conflict = start == null ? null : overlapWith(start, end);
    const reason = task.coordination && !task.confirmed ? "Waiting for confirmation."
      : task.waiting && !task.confirmed ? "Needs a clear next action."
      : task.uncertain && !task.time && !task.confirmed ? "Choose a start time or let the planner find one."
      : task.possibleMeeting && !same && !task.confirmed ? "Check your calendar before adding this commitment."
      : task.park ? "Kept for later."
      : same ? "Already on the calendar."
      : start == null ? `No ${task.minutes}-minute opening before ${timeLabel(Math.min(current.stop, task.deadline ?? current.stop))}.`
      : conflict ? `Overlaps ${conflict.title}.`
      : task.protect && task.time ? (start < current.now || end > 1440 ? "Choose remaining time today." : "")
      : exceedsDay(current, { ...base, start, end }) ? "Outside the remaining work window or due time." : "";

    if (reason) {
      if (!same && !inbox.some(item => item.id === base.id) && !blocks.some(item => item.id === base.id)) {
        inbox.push({ ...base, priority: false, waiting: !task.confirmed && Boolean(task.waiting || task.coordination || task.possibleMeeting) });
      }
      results[task.id] = { state: same ? "existing" : "park", reason };
      continue;
    }
    const protectedBlock = task.protect;
    const block = {
      ...base, start, end, waiting: false, kind: protectedBlock ? "protected" : "flex",
      ...(protectedBlock ? { routine: "personal" } : {}),
    };
    const index = inbox.findIndex(item => item.id === base.id);
    if (index >= 0) inbox.splice(index, 1);
    if (!blocks.some(item => item.id === base.id)) {
      blocks.push(block);
      additions.push(block);
      results[task.id] = { state: "placed", reason: rangeLabel(start, end) };
    } else results[task.id] = { state: "existing", reason: "Already on the calendar." };
  }

  if (choices.breaks !== false && profile.breakAfter > 0) {
    const sequence = allOccupied().filter(item => !item.allDay && item.end > current.now).sort((a, b) => a.start - b.start);
    let effort = 0;
    for (const [index, block] of sequence.entries()) {
      if (block.category === "rest" || block.routine) effort = 0;
      else effort += block.end - Math.max(block.start, current.now);
      const upcoming = sequence[index + 1];
      if (!upcoming) break;
      const gap = upcoming.start - block.end;
      if (gap < profile.breakMinutes) continue;
      if (effort >= profile.breakAfter && upcoming.category !== "rest" && block.end + profile.breakMinutes <= current.stop) {
        const shortBreak = { id: `routine:break:${block.end}`, title: "Break", start: block.end,
          end: block.end + profile.breakMinutes, category: "rest", kind: "protected", routine: "break",
          duration: profile.breakMinutes, done: false, area: "personal" };
        if (!overlapWith(shortBreak.start, shortBreak.end) && !blocks.some(item => item.id === shortBreak.id)) {
          additions.push(shortBreak);
          blocks.push(shortBreak);
        }
      }
      effort = 0;
    }
  }

  if (choices.habits !== false) {
    const titles = new Set(blocks.map(block => block.title.toLowerCase()));
    for (const [id, habit] of habitsDue(profile, current.dayKey)) {
      const { title } = habitTypes[id];
      if (blocks.some(block => block.habit === id) || titles.has(title.toLowerCase())) continue;
      const start = findSlot(allOccupied(), Math.max(current.start, current.now), current.stop, habit.minutes, spacing);
      if (start == null) {
        notices.push(`${title} can wait. No ${habit.minutes}-minute opening fits today.`);
        continue;
      }
      const block = {
        id: `habit:${id}`, title, start, end: start + habit.minutes, duration: habit.minutes,
        kind: "flex", category: "rest", area: "personal", habit: id, optional: true, done: false,
      };
      blocks.push(block);
      additions.push(block);
    }
  }

  const next = { ...current, blocks: blocks.sort((a, b) => a.start - b.start), inbox, dayStarted: true };
  return {
    plan: next, additions: additions.sort((a, b) => a.start - b.start), results, notices,
    error: priorityCount > 3 ? "Choose up to three outcomes, including priorities already on the calendar."
      : Object.values(results).find(row => row.state === "error")?.reason || validate(next, original),
  };
}

export function templateForChat(profile) {
  const preference = {
    planningWindow: [profile.start, profile.stop], lighterWeekend: profile.lightWeekend,
    weekendWindow: [profile.weekendStart, profile.weekendStop],
    priorityOrder: profile.order.map(area => workAreas[area].label),
    workAreas: profile.areas.map(area => workAreas[area].label),
    projects: Object.fromEntries(Object.entries(profile.projects).map(([id, names]) => [workAreas[id].label, names])),
    focusMinutes: profile.focus, breakAfterMinutes: profile.breakAfter, breakDuration: profile.breakMinutes,
    protectedRoutines: Object.values(profile.routines).filter(routine => routine.enabled)
      .map(({ title, time, minutes, days }) => ({ title, time, minutes, days })),
    optionalHabits: Object.entries(profile.habits || {}).filter(([, habit]) => habit.frequency !== "off")
      .map(([id, { minutes, frequency }]) => ({ title: habitTypes[id].title, minutes, frequency })),
    preferences: profile.notes,
  };
  return preference;
}

export function morningDraftReady(plan, days, profile) {
  if (!profile.ready || !profile.morningDraft || plan.scenario !== "live" || plan.dayStarted) return false;
  const prior = days[nextDayKey(plan.dayKey, -1)];
  return Boolean(plan.inbox.some(item => !item.waiting)
    || prior?.deferred.some(item => !item.waiting && item.deadline == null)
    || Object.values(profile.routines).some(routine => routine.enabled)
    || habitsDue(profile, plan.dayKey).length);
}

export function carryoverDayTasks(plan, days) {
  if (!plan.dayKey) return [];
  const prior = days[nextDayKey(plan.dayKey, -1)];
  const seen = new Set([...plan.blocks, ...plan.inbox].map(item => item.title.toLowerCase()));
  return (prior?.deferred || []).filter(item => !item.waiting && item.deadline == null && !seen.has(item.title.toLowerCase()))
    .map(item => inboxDayTasks({ inbox: [{ ...item, id: `carry:${item.id}`, priority: false }] })[0]);
}
