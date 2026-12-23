import { parseTime } from "./planner.mjs";

export function normalizeAvailability(windows) {
  if (!Array.isArray(windows) || windows.length > 96) throw new Error("Send up to 96 busy time ranges.");
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const ranges = windows.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || pair.some(value => typeof value !== "string")
        || !clock.test(pair[0]) || (!clock.test(pair[1]) && pair[1] !== "24:00")) {
      throw new Error("Use local time in 24-hour format for each busy range.");
    }
    const start = parseTime(pair[0]);
    const end = parseTime(pair[1]);
    if (end <= start) throw new Error("Each busy range needs an end after its start.");
    return { start, end };
  }).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push(range);
  }
  return merged;
}

export function withAgentAvailability(plan, ranges) {
  const holds = ranges.map(({ start, end }) => ({
    id: `agent-busy:${plan.dayKey}:${start}:${end}`, title: "Busy", start, end,
    category: "client", kind: "fixed", source: "Shared by your agent", agentAvailability: true,
  }));
  return { ...plan, external: [...(plan.external || []).filter(event => !event.agentAvailability), ...holds] };
}
