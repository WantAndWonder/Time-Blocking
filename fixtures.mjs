import { parseTime } from "./planner.mjs";

export const defaults = { snap: true, sound: false, buffer: 10, focus: 45, small: 20, studio: 60, reset: 25,
  dailyReview: false, breakSuggestions: false };

function block(id, title, start, end, category, options = {}) {
  return {
    id, title, start: parseTime(start), end: parseTime(end), category, kind: "flex",
    project: "", action: "", duration: parseTime(end) - parseTime(start),
    deadline: null, priority: false, optional: false, done: false, ...options,
  };
}

// Fictional workshop scenarios are used only by the examples and tests.
export const scenarios = {
  overrun: {
    label: "Workshop overrun", date: "Tuesday, April 8",
    now: parseTime("12:45"), start: parseTime("12:00"), stop: parseTime("16:00"), suggestedEnd: "13:35",
    blocks: [
      block("welcome", "Room walkthrough", "12:00", "12:20", "client", { kind: "fixed" }),
      block("agenda", "Draft the workshop agenda", "12:30", "13:00", "client", { project: "Community workshop", action: "Choose the opening activity.", priority: true }),
      block("quiz", "Write quiz questions", "13:00", "13:45", "studio", { project: "Community workshop", action: "Write the first round.", priority: true }),
      block("break", "Take a break", "13:50", "14:15", "rest", { kind: "protected" }),
      block("briefing", "Volunteer briefing", "14:15", "14:45", "client", { kind: "fixed" }),
      block("reminder", "Send the reminder", "15:00", "15:45", "admin", { action: "Include the room number.", priority: true }),
    ],
  },
  late: {
    label: "Late start", date: "Wednesday, April 9",
    now: parseTime("10:40"), start: parseTime("10:00"), stop: parseTime("16:00"),
    blocks: [
      block("supplies", "Count activity kits", "11:00", "11:20", "admin", { priority: true }),
      block("meeting", "Volunteer orientation", "12:00", "12:30", "client", { kind: "fixed" }),
      block("transition", "Take a walk", "12:30", "12:45", "rest", { kind: "protected" }),
      block("cards", "Design activity cards", "13:00", "13:45", "studio", { priority: true }),
      block("reset", "Tidy the supply shelf", "14:15", "14:40", "rest", { optional: true }),
    ],
  },
  conflict: {
    label: "Deadline conflict", date: "Thursday, April 10",
    now: parseTime("14:20"), start: parseTime("14:00"), stop: parseTime("16:00"),
    blocks: [block("lock", "Run a reading circle", "14:30", "16:00", "client", { kind: "protected" })],
    inbox: [{ id: "outline", title: "Send the session outline", project: "Reading circle", action: "Share the questions.", category: "admin", duration: 45, deadline: parseTime("15:30"), priority: true }],
  },
  weekend: {
    label: "Light weekend", date: "Saturday, April 12",
    now: parseTime("10:00"), start: parseTime("10:00"), stop: parseTime("15:00"), light: true,
    blocks: [
      block("puzzle", "Try a new puzzle", "10:30", "11:30", "rest", { priority: true }),
      block("lunch", "Lunch", "12:00", "12:40", "rest", { kind: "protected" }),
      block("shelf", "Sort the book shelf", "13:15", "13:35", "admin", { optional: true }),
    ],
  },
};

export function sampleDay(name = "overrun") {
  return structuredClone({ inbox: [], deferred: [], light: false, ...scenarios[name], scenario: name });
}

export function demoDay() {
  const afternoon = sampleDay();
  return {
    ...afternoon, scenario: "demo", start: parseTime("08:30"), external: [], dayStarted: true,
    blocks: [
      block("room-list", "Check the room list", "08:30", "08:50", "admin", { done: true }),
      block("activities", "Choose activity cards", "09:00", "09:35", "studio", { done: true }),
      block("tea", "Tea break", "09:35", "09:50", "rest", { kind: "protected", done: true }),
      block("setup", "Set up the welcome table", "10:00", "10:30", "client", { done: true }),
      block("kit", "Pack the quiz kit", "10:40", "11:05", "studio", { done: true }),
      block("directions", "Post room directions", "11:05", "11:20", "admin", { done: true }),
      block("lunch", "Lunch", "11:25", "11:55", "rest", { kind: "protected", routine: "lunch", done: true }),
      ...afternoon.blocks,
      block("supper", "Community supper", "17:00", "17:45", "rest", { kind: "protected", routine: "dinner" }),
    ],
  };
}
