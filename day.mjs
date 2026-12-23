export function localDayKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) => index ? String(part).padStart(2, "0") : part).join("-");
}

export function nextDayKey(key, offset) {
  const [year, month, day] = key.split("-").map(Number);
  return localDayKey(new Date(year, month - 1, day + offset, 12));
}

export function liveMinute(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

export function actualDay(dayKey = localDayKey(), date = new Date()) {
  const [year, month, day] = dayKey.split("-").map(Number);
  const label = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" });
  return {
    scenario: "live", dayKey, date: label.format(new Date(year, month - 1, day, 12)),
    now: dayKey === localDayKey(date) ? liveMinute(date) : 0, start: 9 * 60, stop: 17 * 60,
    blocks: [], inbox: [], deferred: [], external: [], light: false,
  };
}

export function timerElapsed(timer, now = Date.now()) {
  const running = timer.started == null ? 0 : Math.max(0, now - timer.started) * (timer.rate ?? 1);
  return Math.min(timer.total, timer.elapsed + running);
}

export function timerText(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function isUnavailable(plan, start, end) {
  return (plan.external || []).find(event => !event.allDay && start < event.end && end > event.start);
}

export function dayOrdinal(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || "")) return null;
  const day = new Date(`${key}T00:00:00Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== key ? null : day.getTime() / 86_400_000;
}

export function timelineGaps(plan) {
  const occupied = [...plan.blocks, ...(plan.external || []).filter(event => !event.allDay)];
  const gaps = [];
  let cursor = plan.start;
  for (const block of occupied.sort((a, b) => a.start - b.start)) {
    if (block.end <= cursor) continue;
    if (block.start >= plan.stop) break;
    if (block.start > cursor) gaps.push({ start: cursor, end: block.start });
    cursor = Math.max(cursor, block.end);
  }
  if (cursor < plan.stop) gaps.push({ start: cursor, end: plan.stop });
  return gaps;
}

export function calendarLayout(blocks) {
  const entries = [];
  let group = [];
  let edges = [];
  let end = -1;
  const flush = () => {
    const groupIndex = entries.length;
    entries.push(...group.map(entry => ({ ...entry, columns: edges.length, groupIndex })));
    group = [];
    edges = [];
  };
  for (const block of [...blocks].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (block.start >= end) {
      flush();
      end = -1;
    }
    let lane = edges.findIndex(edge => edge <= block.start);
    if (lane < 0) lane = edges.length;
    edges[lane] = block.end;
    end = Math.max(end, block.end);
    group.push({ block, lane });
  }
  flush();
  return entries;
}
