import { actualDay, nextDayKey } from "./day.mjs";
import { moveBlock, parseCapture, parseTime, rangeLabel, scheduleTask, validate } from "./planner.mjs";

export const operations = {
  add: "Add block", inbox: "Save to inbox", done: "Mark done", urgent: "Mark urgent",
  tomorrow: "Move to tomorrow", move: "Move today",
};

export const operationSchema = {
  type: "object",
  additionalProperties: false,
  required: ["changes"],
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["action", "id", "title", "time", "minutes", "category", "urgent", "priority", "due", "reason"],
        properties: {
          action: { type: "string", enum: Object.keys(operations) },
          id: { type: "string" }, title: { type: "string" }, time: { type: "string" },
          minutes: { type: "integer" },
          category: { type: "string", enum: ["client", "studio", "admin", "rest"] },
          urgent: { type: "boolean" },
          priority: { type: "boolean" }, due: { type: "string" }, reason: { type: "string" },
        },
      },
    },
  },
};

export const assistantInstruction = `Draft changes to a user's daily time-blocking planner. Output the structured JSON only. Never claim you saved anything.
Today is the displayed date. When referring to an existing local task, use its exact provided ID and keep the title. If uncertain, leave ID empty so the user can choose. Use add for requested new blocks and inbox for unclear or unconfirmed work. Use done only for explicitly completed work, urgent only for urgency, tomorrow for moving to the next day, and move for moving an existing block today. Set time to a clear requested HH:MM in the user's local time or the empty string. Never guess AM or PM. Use the default focus duration when no duration is supplied; minutes must be between 1 and 240. Use urgent true for new urgent work.
When mode is day, draft work with add or inbox only. Respect the supplied work window, busy times, breaks, habits, and ranked preferences. Leave existing commitments and recurring routines to the planner. Mark up to three essential outcomes with priority: true. Use due as HH:MM only for a confirmed deadline on this date, otherwise use an empty string. Give a short reason for each suggestion. Return at most 12 entries. The planner validates every change and the user approves it before saving.`;

export function pairedPrompt(context) {
  const example = {
    date: context.date, mode: context.mode, changes: [
      { action: "add", id: "", title: "Draft the client outline", time: "", minutes: 45,
        category: "client", urgent: false, priority: true, due: "", reason: "It is the first outcome you chose." },
    ],
  };
  return `Help me plan in Time Blocking. I’ll paste the final draft into the planner to review it.

First ask up to three short questions, one at a time, for anything the preferences below don’t already answer:
1. What outcomes matter most today, or what changed?
2. Is there anything due today, a fixed commitment, or a change to when I need to stop?
3. How much focus time do I have, and what should I leave for later?

Use my answers to rank work, estimate realistic lengths, and suggest times that fit. If you've helped me before, reuse what you know about how I work and use this latest schedule. If I change the work window, remind me to update it in Planner settings. Let the app fill in the habits and protected routines I've chosen. If it won't fit, use the inbox. Never move a busy time or assume I finished something.

After I answer, return one JSON object with the date, mode and changes, using this shape:
${JSON.stringify(example, null, 2)}

${assistantInstruction}

My saved preferences and schedule:
${JSON.stringify(context, null, 2)}`;
}

export function readPairedDraft(raw, selectedDate, selectedMode = null) {
  const parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ""));
  if (!parsed || typeof parsed !== "object") throw new Error("Paste the JSON draft from your chat.");
  if (selectedMode && !parsed.date) throw new Error("The draft needs a date. Copy the planner prompt and try again.");
  if (parsed.date && parsed.date !== selectedDate) throw new Error("This draft is for a different day. Open that date or copy a fresh prompt.");
  if ((parsed.mode && !["day", "update"].includes(parsed.mode)) || (selectedMode && parsed.mode !== selectedMode)) {
    throw new Error("The draft mode needs to match your choice above. Copy a fresh prompt.");
  }
  const changes = normalizeChanges(parsed);
  if (selectedMode === "day" && changes.some(change => change.action !== "add" && change.action !== "inbox")) {
    throw new Error("Use Update existing blocks for changes to work already on the calendar.");
  }
  return { mode: parsed.mode, changes };
}

function findMention(note, blocks) {
  const text = note.toLowerCase().replace(/[^\w\s]/g, "").trim();
  const words = text.split(/\s+/).filter(word => word.length >= 4 && !["move", "done", "mark", "today", "tomorrow", "urgent", "finished", "finish", "push", "shift", "complete", "completed"].includes(word));
  const exact = blocks.filter(block => text.includes(block.title.toLowerCase()));
  if (exact.length === 1) return exact[0].id;
  const matches = blocks.filter(block => words.some(word => block.title.toLowerCase().split(/\W+/).includes(word)));
  return matches.length === 1 ? matches[0].id : "";
}

function inputTime(text) {
  const match = text.match(/\b(?:at|to)\s+(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\b/i);
  if (!match) return "";
  const hours = Number(match[1]);
  const period = match[3]?.toLowerCase();
  if (period && hours < 1 || period && hours > 12 || !period && (hours < 13 || hours > 23 || !match[2])) return "";
  const hour = period ? hours % 12 + (period === "pm" ? 12 : 0) : hours;
  return `${String(hour).padStart(2, "0")}:${match[2] || "00"}`;
}

export function readUpdateLocally(note, plan, settings) {
  const editable = plan.blocks.filter(block => block.kind === "flex" && !block.done);
  const lines = note.split(/\n+|;\s*|[.!?](?=\s|$)/).map(line => line.trim()).filter(Boolean);
  const drafts = [];
  for (const line of lines) {
    const id = findMention(line, editable);
    const block = editable.find(block => block.id === id);
    const action = /\btomorrow\b/i.test(line) && /\b(move|push|shift|bump|reschedule|put)\b/i.test(line) ? "tomorrow"
      : /\b(done|finished|completed)\b/i.test(line) && !/\b(not|haven['’]t|wasn['’]t|isn['’]t)\b/i.test(line) ? "done"
      : /\burgent\b/i.test(line) && (id || /\bmark\b/i.test(line)) ? "urgent"
      : /\b(move|push|shift|reschedule)\b/i.test(line) ? "move" : null;
    if (action) {
      drafts.push({ action, id, title: block?.title || "", time: inputTime(line), minutes: settings.focus, category: block?.category || "client", urgent: false });
    } else {
      for (const item of parseCapture(line.replace(/^\s*(?:please\s+)?(?:add|schedule|block)\s+/i, ""), settings)) {
        drafts.push({ action: item.waiting ? "inbox" : "add", id: "", title: item.title, time: inputTime(line), minutes: item.duration, category: item.category, urgent: /\burgent\b/i.test(line) });
      }
    }
  }
  return drafts.slice(0, 12);
}

export function normalizeChanges(payload) {
  if (!Array.isArray(payload?.changes)) throw new Error("Use the planner update format with a changes list.");
  return payload.changes.slice(0, 12).map(change => {
    if (!change || !Object.hasOwn(operations, change.action)) throw new Error("This draft contains an unsupported change.");
    return {
      action: change.action,
      id: String(change.id || "").slice(0, 160),
      title: String(change.title || "").trim().slice(0, 140),
      time: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(change.time) ? change.time : "",
      minutes: Number.isInteger(change.minutes) && change.minutes >= 1 && change.minutes <= 240 ? change.minutes : 45,
      category: ["client", "studio", "admin", "rest"].includes(change.category) ? change.category : "client",
      urgent: change.urgent === true, priority: change.priority === true,
      due: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(change.due) ? change.due : "",
      reason: typeof change.reason === "string" ? change.reason.trim().slice(0, 160) : "",
    };
  });
}

function addOrPlace(plan, item, time, settings, place) {
  const withItem = { ...plan, inbox: [...plan.inbox, item] };
  if (!place) return { plan: withItem, label: "Inbox", error: validate(withItem, plan) };
  if (!time) {
    const placed = scheduleTask(withItem, item.id, settings);
    const block = placed.plan?.blocks.find(block => block.id === item.id);
    return { ...placed, label: block ? rangeLabel(block.start, block.end) : "" };
  }
  const start = parseTime(time);
  if (start < Math.max(plan.now, plan.start)) return { error: "Choose a time within the remaining day." };
  const block = { ...item, start, end: start + item.duration, kind: "flex", done: false };
  const next = { ...plan, blocks: [...plan.blocks, block].sort((a, b) => a.start - b.start) };
  return { plan: next, label: rangeLabel(block.start, block.end), error: validate(next, plan) };
}

export function previewChanges(original, knownDays, changes, settings) {
  let plan = original;
  const days = { ...knownDays };
  const rows = [];
  for (const change of changes) {
    const { action, id, time } = change;
    let error = "";
    let label = "";
    let title = change.title;
    if (action === "add" || action === "inbox") {
      const item = { id: change.token, title, duration: change.minutes, category: change.category,
        priority: change.priority || change.urgent, urgent: change.urgent, deadline: change.due ? parseTime(change.due) : null,
        project: "", action: "", waiting: false, optional: false };
      const collection = action === "inbox" ? plan.inbox : plan.blocks;
      const duplicate = title && collection.some(existing => existing.title.toLowerCase() === title.toLowerCase()
        && (existing.duration ?? existing.end - existing.start) === item.duration
        && (!time || existing.start === parseTime(time)));
      const result = !title ? { error: "Enter a title." }
        : !Number.isInteger(item.duration) || item.duration < 1 || item.duration > 240 ? { error: "Enter 1 to 240 minutes." }
        : duplicate ? { plan, label: "Already included" }
        : addOrPlace(plan, item, time, settings, action === "add");
      ({ label, error } = result);
      if (!error) plan = result.plan;
    } else {
      const block = plan.blocks.find(item => item.id === id && item.kind === "flex" && !item.done);
      title = block?.title || title || "Choose a block";
      if (!block) error = "Choose an editable block.";
      else if (action === "move") {
        const result = time ? moveBlock(plan, id, parseTime(time), settings) : { error: "Choose a start time." };
        error = result.error;
        if (!error) {
          plan = result.plan;
          const moved = plan.blocks.find(item => item.id === id);
          label = `${rangeLabel(block.start, block.end)} → ${rangeLabel(moved.start, moved.end)}`;
        }
      } else if (action === "tomorrow") {
        if (!plan.dayKey) error = "Switch to your live calendar to move work to tomorrow.";
        else if (block.deadline != null) error = "This block has a deadline today. Keep it here or change the deadline first.";
        else {
          const key = nextDayKey(plan.dayKey, 1);
          const target = days[key] || actualDay(key);
          const item = { ...block, id: block.id, duration: block.end - block.start };
          const result = addOrPlace(target, item, time, settings, true);
          error = result.error;
          if (!error) {
            days[key] = result.plan;
            plan = { ...plan, blocks: plan.blocks.filter(item => item.id !== id) };
            label = `Tomorrow, ${result.label}`;
          }
        }
      } else if (action === "done" || action === "urgent") {
        const update = action === "done" ? { done: true } : { priority: true, urgent: true };
        plan = { ...plan, blocks: plan.blocks.map(item => item.id === id ? { ...item, ...update } : item) };
        label = action === "done" ? "Done" : "Urgent";
      }
    }
    rows.push({ title, label, error, reason: change.reason || "" });
  }
  return { plan, days, rows, error: validate(plan, original) };
}
