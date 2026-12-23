import { defaults, demoDay, sampleDay, scenarios } from "./fixtures.mjs";
import { actualDay, calendarLayout, liveMinute, localDayKey, nextDayKey, timelineGaps, timerElapsed, timerText } from "./day.mjs";
import { normalizeChanges, operations, pairedPrompt, previewChanges, readPairedDraft, readUpdateLocally } from "./updates.mjs";
import {
  addOpenMoment, applyProfileWindow, carryoverDayTasks, habitsDue, habitTypes, inboxDayTasks, learnFromPlan, modelDayTasks, morningDraftReady,
  normalizeProfile, previewDailyPlan, profileDefaults, readDayNotes, routineTypes, suggestedPriorities, templateForChat, workAreas,
} from "./planning.mjs";
import { advanceDemoGuide, captureControls, guideHint, setupForm, setupHeading, taskReviewRows, walkThroughMarkup } from "./journey.mjs";
import { createVoiceCapture } from "./voice.mjs";
import { backupLimit, createBackup, readBackup } from "./backup.mjs";
import { withAgentAvailability } from "./agent-availability.mjs";
import {
  calendarFile, checkGoogleAvailability, googleCalendarCopies, googleCalendars, googleToken, publicationDiff,
  publicationFingerprint, publicationSource, publishableDay, publishToGoogle,
} from "./calendar-sync.mjs";
import { googleClientId, serverAssistant } from "./web-config.mjs";
import {
  categories, clockValue, moveBlock, parseCapture, parseTime, rangeLabel,
  repairDay, scheduleTask, setBlockLock, snapTime, timeLabel, validate,
} from "./planner.mjs";

const paths = {
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="var(--paper)"/><circle cx="15" cy="17" r="2" fill="var(--paper)"/>',
  repair: '<path d="M3 7h12a4 4 0 0 1 0 8h-3M6 4 3 7l3 3m9 2-3 3 3 3"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  lock: '<rect x="6" y="10" width="12" height="10" rx="2"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
  calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 3v6m8-6v6M4 11h16"/>',
  client: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M9 8V5h6v3M4 13h16"/>',
  studio: '<path d="m14 5 5 5-9 9-6 1 1-6 9-9Zm0 0 2-2a1 1 0 0 1 1 0l4 4a1 1 0 0 1 0 1l-2 2"/>',
  admin: '<path d="M8 3h8l3 3v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h2Zm0 8h8m-8 4h8m-8 3h4"/>',
  rest: '<path d="M5 7h12v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V7Zm12 1h2a2 2 0 0 1 0 4h-2M3 21h18"/>',
  mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6"/>',
  inbox: '<path d="m3 13 3-8h12l3 8v6H3v-6Zm0 0h5l2 3h4l2-3h5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  flag: '<path d="M5 21V4m0 1 6-1 4 2 5-1v10l-5 1-4-2-6 1"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h1m-1 6h1m-1 6h1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="m9 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
};

function icon(name) {
  return `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;
}

const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);
const key = "time-blocking-standalone-v1";
const page = document.querySelector("#page");
const dialog = document.querySelector("#dialog");
const dialogBody = document.querySelector("#dialog-body");
const toast = document.querySelector("#toast");
const main = document.querySelector("#main");
const timerDock = document.querySelector("#timer-dock");
const fresh = () => ({ plan: actualDay(), profile: profileDefaults(), settings: { ...defaults, alerts: false }, days: {}, undo: null, timer: null });

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (data?.plan && !validate(data.plan)) {
      const base = fresh();
      const plan = data.plan.scenario === "live" && !data.plan.dayKey ? base.plan : data.plan;
      const profile = normalizeProfile(data.profile);
      return { ...base, ...data, plan: applyProfileWindow(plan, profile), profile,
        timer: data.timer?.total ? data.timer : null, settings: { ...base.settings, ...data.settings } };
    }
  } catch {
    // The sample remains usable when storage is unavailable.
  }
  return fresh();
}

let state = load();
const requestedView = new URL(location.href).searchParams.get("view");
let view = ["desk", "calendar", "today", "demo"].includes(requestedView) ? requestedView
  : matchMedia("(max-width: 680px)").matches && (state.profile.ready || state.plan.blocks.length) ? "calendar" : "today";
if (["today", "desk"].includes(view) && state.plan.dayKey && state.plan.dayKey !== localDayKey()) {
  state = withLiveDay(state, localDayKey());
}
let listView = false;
let parkingOpen = false;
let captureOpen = false;
let draft = "";
let drag = null;
let lastOpened = null;
let toastTimer;
let audio;
let revision = 0;
let pendingTimerPrompt = false;
let lastClock = new Date();
let timerButtons = "";
let calendarPosition = null;
let updateDraft = [];
let availableProviders = [];
let calendarStatus = "";
let calendarSources = [];
let upcomingSignature = "";
let demoBackup = null;
let demoStep = "intro";
let demoExtraMinutes = 30;
let setupDraft = null;
let setupProgress = 0;
let dailyDraft = [];
let voiceTarget = null;
let voicePrefix = "";
let sessionProviders = [];
let providerOnline = false;
let connectionsFromSetup = false;
let googleSession = null;
let googleScript = null;
let publication = null;
let publicationApplying = false;
let lastCalendarDestination = null;
let backupDraft = null;
const native = window.webkit?.messageHandlers?.planner;
const voice = createVoiceCapture({
  native,
  text: words => {
    if (!voiceTarget?.isConnected) return;
    voiceTarget.value = [voicePrefix, words].filter(Boolean).join(voicePrefix.endsWith(".") ? " " : "\n").slice(0, 12_000);
  },
  status: paintVoiceControls,
  transcribe: async (audio, signal) => {
    const response = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": audio.type }, body: audio, signal });
    if (!response.ok) throw new Error("Transcription unavailable");
    return (await response.json()).text || "";
  },
});
document.querySelector(".settings-button").innerHTML = icon("settings");

function persist() {
  if (demoBackup) return;
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Keep the current session usable when storage is unavailable.
  }
  scheduleUpcomingAlerts();
}

function notify(message, { undo = false, keep = false, breakMoment } = {}) {
  window.clearTimeout(toastTimer);
  document.querySelector("#toast-message").textContent = message;
  toast.querySelector('[data-action="undo"]').hidden = !undo;
  const breakButton = toast.querySelector('[data-moment="break"]');
  breakButton.hidden = !breakMoment;
  if (breakMoment) {
    breakButton.dataset.start = breakMoment.start;
    breakButton.dataset.end = breakMoment.end;
  }
  toast.hidden = false;
  if (!keep && !undo) toastTimer = window.setTimeout(() => { toast.hidden = true; }, 7000);
}

function announce(message) {
  document.querySelector("#announcement").textContent = message;
}

function snapshotBlocks() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return new Map();
  return new Map([...page.querySelectorAll(".block[data-flex='true']")]
    .map(node => [node.dataset.id, node.getBoundingClientRect()])
    .filter(([, bounds]) => bounds.bottom > 0 && bounds.top < window.innerHeight));
}

function animateBlocks(previous, doneId) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const groups = new Set();
  const moving = [];
  for (const node of page.querySelectorAll(".block[data-flex='true']")) {
    const from = previous.get(node.dataset.id);
    if (!from) continue;
    const to = node.getBoundingClientRect();
    const lift = from.top - to.top;
    const group = node.closest(".overlap-group");
    if (group && (Math.abs(lift) > 2 || Math.abs(from.height - to.height) > 2)) groups.add(group);
    if (!group && Math.abs(lift) > 2) moving.push({ node, lift });
  }
  for (const { node, lift } of moving) {
    node.animate([
      { transform: `translate3d(0,${lift}px,0)` },
      { transform: "translate3d(0,0,0)" },
    ], { duration: Math.min(420, 250 + Math.abs(lift) * .42), easing: "cubic-bezier(.2,.68,.24,1)" });
  }
  for (const group of groups) group.animate({ opacity: [.69, 1] }, { duration: 205, easing: "ease-out" });
  if (doneId) page.querySelector(`.block[data-id="${CSS.escape(doneId)}"]`)?.classList.add("settle");
}

function feedback(kind = "move") {
  if (!state.settings.sound) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    const wave = audio.createOscillator();
    const level = audio.createGain();
    const now = audio.currentTime;
    wave.type = "triangle";
    wave.frequency.setValueAtTime(kind === "done" ? 530 : 790, now);
    wave.frequency.exponentialRampToValueAtTime(190, now + .045);
    level.gain.setValueAtTime(.055, now);
    level.gain.exponentialRampToValueAtTime(.001, now + .055);
    wave.connect(level).connect(audio.destination);
    wave.start(now);
    wave.stop(now + .06);
  } catch {
    // Sound is optional feedback.
  }
}

function alertUser(title, body, options = {}) {
  if (state.settings.sound && !(native && state.settings.alerts && options.timer)) {
    feedback("done");
    if (options.timer) window.setTimeout(() => feedback("move"), 150);
  }
  if (!state.settings.alerts) return;
  if (native) {
    if (!options.timer) native.postMessage({ action: "alert", title, body, sound: state.settings.sound }).catch(() => {});
  } else if (window.Notification?.permission === "granted") {
    try { new Notification(title, { body, silent: true }); } catch {}
  }
  if (!options.timer && !dialog.open) notify(`${title}: ${body}`);
}

function updateNativeTimerAlert() {
  if (!native || demoBackup) return;
  const timer = state.timer;
  const end = state.settings.alerts && timer && !timer.finished && timer.started != null
    ? timer.started + timer.total - timer.elapsed : null;
  native.postMessage({ action: "timer", end, body: timer?.title || "", sound: state.settings.sound }).catch(() => {});
}

function scheduleUpcomingAlerts(force = false) {
  if (!native || demoBackup) return;
  const schedules = [];
  if (state.settings.alerts) {
    const today = localDayKey();
    for (const key of [today, nextDayKey(today, 1)]) {
      const plan = state.plan.dayKey === key ? state.plan : state.days[key];
      if (!plan) continue;
      const [year, month, date] = key.split("-").map(Number);
      for (const block of [...plan.blocks, ...(plan.external || [])]) {
        if (block.done || block.allDay) continue;
        const start = new Date(year, month - 1, date, 0, block.start - 2).getTime();
        if (start > Date.now()) schedules.push({ start, body: block.title });
      }
    }
  }
  const list = schedules.sort((a, b) => a.start - b.start).slice(0, 48);
  const signature = JSON.stringify([state.settings.sound, list]);
  if (!force && signature === upcomingSignature) return;
  upcomingSignature = signature;
  native.postMessage({ action: "upcoming", schedules: list, sound: state.settings.sound }).catch(() => {});
}

async function syncAlertPermission() {
  if (!state.settings.alerts) return updateNativeTimerAlert();
  try {
    const allowed = native ? await native.postMessage({ action: "notification-permission" })
      : window.Notification?.requestPermission ? await Notification.requestPermission() === "granted" : false;
    if (!allowed) notify("System notifications are unavailable here. Timer prompts still appear in the planner.");
  } catch {
    notify("System notifications are unavailable here. Timer prompts still appear in the planner.");
  }
  updateNativeTimerAlert();
  scheduleUpcomingAlerts(true);
}

function restoreFocus(trigger) {
  if (!trigger) return;
  if (trigger.isConnected) {
    trigger.focus({ preventScroll: true });
    return;
  }
  const selector = ["action", "id", "view"].filter(key => trigger.dataset?.[key])
    .map(key => `[data-${key}="${CSS.escape(trigger.dataset[key])}"]`).join("");
  (selector && document.querySelector(selector) || main).focus({ preventScroll: true });
}

function commit(next, message, options = {}) {
  const previous = snapshotBlocks();
  const trigger = dialog.open ? lastOpened : document.activeElement;
  const timerChanged = options.timer !== undefined && options.timer !== state.timer;
  state = {
    ...state, undo: { plan: state.plan, days: state.days, profile: state.profile, message,
      ...(timerChanged ? { timer: state.timer } : {}) }, plan: next,
    profile: options.profile ?? state.profile,
    days: options.days ?? state.days, timer: options.timer === undefined ? state.timer : options.timer,
  };
  revision++;
  closeDialog(false);
  persist();
  render();
  animateBlocks(previous, options.done);
  if (options.feedback) feedback(options.feedback);
  if (options.restore !== false) restoreFocus(trigger);
  if (demoBackup && demoStep === "undo") {
    toast.hidden = true;
    announce(message);
    page.querySelector('#demo-coach [data-action="undo"]')?.focus({ preventScroll: true });
  } else notify(message, { undo: true, breakMoment: options.breakMoment });
}

function undo() {
  if (!state.undo) return;
  const previous = snapshotBlocks();
  const { undo: points } = state;
  if (planKey(points.plan) !== planKey()) {
    calendarPosition = null;
    page.querySelector(".calendar-scroll")?.remove();
  }
  const restoreTimer = Object.hasOwn(points, "timer");
  state = { ...state, plan: points.plan, days: points.days || state.days, profile: points.profile || state.profile,
    timer: restoreTimer ? points.timer : state.timer, undo: null };
  if (restoreTimer) pendingTimerPrompt = false;
  demoAdvance("undone");
  syncPlanClock();
  revision++;
  persist();
  render();
  animateBlocks(previous);
  notify("Previous plan restored.");
  if (restoreTimer) updateNativeTimerAlert();
  (page.querySelector("#demo-coach .button") || page.querySelector('[data-action="repair"]'))?.focus({ preventScroll: true });
}

function condition(block) {
  if (block.done) return ["Done", "check"];
  if (block.kind === "fixed") return ["Fixed", "calendar"];
  if (block.kind === "protected") return ["Protected", "lock"];
  if (block.urgent) return ["Urgent", "flag"];
  return ["Flexible", "clock"];
}

function description(block) {
  return [block.project || categories[block.category], condition(block)[0]].join(" · ");
}

function currentBlocks(plan) {
  const blocks = [...plan.blocks, ...(plan.external || []).filter(block => !block.allDay)].sort((a, b) => a.start - b.start);
  const now = blocks.find(block => block.start <= plan.now && block.end > plan.now && !block.done);
  const next = blocks.find(block => block.start > plan.now && !block.done);
  return { now, next };
}

function entryButton(block, side = false, lane = 0, columns = 1) {
  const [status, symbol] = condition(block);
  const label = `${block.title}, ${rangeLabel(block.start, block.end)}, ${description(block)}`;
  if (side) return `<button type="button" class="priority-button" data-action="block" data-id="${escape(block.id)}" data-category="${block.category}" aria-label="${escape(label)}">
    <span class="swatch" aria-hidden="true"></span><span class="priority-copy"><strong>${escape(block.title)}</strong><small>${escape(rangeLabel(block.start, block.end))} · ${escape(block.project || categories[block.category])}</small></span>
    ${block.urgent && !block.done ? '<mark class="urgent-highlight">Urgent</mark>' : icon("chevron")}</button>`;

  const { plan } = state;
  const start = boardStart(plan);
  const isActive = block.start <= plan.now && block.end > plan.now && !block.done;
  const canDrag = block.kind === "flex" && !block.done && block.start > plan.now;
  return `<button type="button" class="block${isActive ? " is-active" : ""}${block.done ? " is-done" : ""}${block.end - block.start < 18 ? " is-short" : ""}"
    data-action="block" data-id="${escape(block.id)}" data-category="${block.category}" data-flex="${block.kind === "flex"}" draggable="${canDrag}"
    style="--at:${block.start - start};--duration:${block.end - block.start};--lane:${lane};--columns:${columns}" aria-label="${escape(label)}" title="${escape(label)}">
    <span class="block-fill" aria-hidden="true"></span>
    ${canDrag ? '<span class="block-grip" aria-hidden="true"></span>' : ""}
    <span class="block-copy"><strong>${escape(block.title)}</strong><span class="block-meta">${escape(rangeLabel(block.start, block.end))} · ${escape(block.project || categories[block.category])}</span></span>
    ${status === "Urgent" ? `<mark class="block-status urgent-highlight">${icon(symbol)}Urgent</mark>`
      : block.done || block.kind !== "flex" ? `<span class="block-status">${icon(symbol)}${status}</span>` : ""}</button>`;
}

function boardStart(plan) {
  const earliest = Math.min(plan.start, ...plan.blocks.map(block => block.start), ...(plan.external || []).filter(block => !block.allDay).map(block => block.start));
  return Math.min(earliest, plan.now ? Math.floor(plan.now / 60) * 60 : earliest);
}

function renderBoard(plan) {
  const events = plan.external || [];
  const entries = calendarLayout([...plan.blocks, ...events.filter(block => !block.allDay)]);
  const allDay = events.filter(block => block.allDay);
  const allDayMarkup = allDay.length ? `<div class="all-day"><span>All day</span>${allDay.map(block =>
    `<button class="button subtle" type="button" data-action="block" data-id="${escape(block.id)}" title="${escape(block.title)}"><span class="one-line">${escape(block.title)}</span></button>`).join("")}</div>` : "";
  if (listView) {
    const items = entries.map(({ block }) => `<li>${entryButton(block, true)}${condition(block)[0] === "Urgent" ? "" : `<span class="caption">${condition(block)[0]}</span>`}</li>`).join("");
    return `${allDayMarkup}<ol class="accessible-board">${items}</ol>`;
  }
  const start = boardStart(plan);
  const boardEnd = Math.min(1440, Math.max(plan.stop, plan.now > plan.stop ? Math.ceil((plan.now + 10) / 60) * 60 : 0, ...entries.map(({ block }) => block.end)));
  const showNow = plan.scenario !== "live" || plan.dayKey === localDayKey();
  const ticks = [];
  for (let tick = Math.ceil(start / 60) * 60; tick < boardEnd; tick += 60) {
    if (tick === plan.stop) continue;
    const label = Math.abs(tick - plan.stop) >= 10
      ? `<span class="tick-label"${showNow && Math.abs(tick - plan.now) < 10 ? " hidden" : ""}>${timeLabel(tick).replace(":00", "")}</span>`
      : "";
    ticks.push(`<div class="hour" data-tick="${tick}" style="--at:${tick - start}">${label}</div>`);
  }
  const groups = new Map();
  for (const { block, lane, columns, groupIndex } of entries) {
    const group = groups.get(groupIndex) || [];
    group.push(entryButton(block, false, lane, columns));
    groups.set(groupIndex, group);
  }
  const blocks = [...groups.values()].map(group => group.length === 1 ? group[0] : `<div class="overlap-group">${group.join("")}</div>`).join("");
  const gaps = timelineGaps(plan).map(({ start: begin, end }) => {
    const length = end - begin;
    const label = `Open time, ${rangeLabel(begin, end)}`;
    const available = end - Math.max(begin, plan.now) >= 5 && (plan.scenario !== "live" || plan.dayKey >= localDayKey());
    const style = `--at:${begin - start};--duration:${length}`;
    if (available && length >= 11) return `<button type="button" class="open-slot${length < 15 ? " short-slot" : ""}" style="${style}"
      data-action="open-moment" data-start="${begin}" data-end="${end}" aria-label="${label}" title="${label}">
      <span class="open-slot-label">${icon("plus")} Open time <small data-gap-minutes>${end - Math.max(begin, plan.now)} min</small></span></button>`;
    return `<div class="open-slot quiet-slot" style="${style}" title="${label}" aria-hidden="true"></div>`;
  }).join("");
  return `${allDayMarkup}<div class="timeline" data-start="${start}" style="--span:${boardEnd - start}">
    <div class="ruler">
      <div aria-hidden="true">${ticks.join("")}
        <div class="stop-line" data-tick="${plan.stop}" style="--at:${plan.stop - start}"><span class="tick-label"${showNow && Math.abs(plan.stop - plan.now) < 10 ? " hidden" : ""}>${timeLabel(plan.stop)}</span></div>
        ${showNow ? `<div class="now-line" style="--at:${plan.now - start}"><span class="tick-label">${timeLabel(plan.now)}</span></div>` : ""}
      </div>
      <div class="blocks">${gaps}${blocks}</div>
      <div class="drop-marker" hidden></div>
    </div>
  </div>`;
}

function scheduledWork(plan) {
  return plan.blocks.filter(block => !block.routine && (block.kind === "flex" || block.userLocked || block.done));
}

function workProgress(plan) {
  const work = scheduledWork(plan);
  const review = demoBackup || state.settings.dailyReview;
  if (!work.length && !(review && (plan.inbox.length || plan.deferred.length))) return "";
  const done = work.filter(block => block.done);
  const tiles = work.length <= 14 ? work.map(block => `<span class="progress-piece${block.done ? " complete" : ""}" data-category="${escape(block.category)}"></span>`).join("")
    : `<span class="progress-piece complete" data-category="client" style="--fill:${done.length / work.length}"></span>`;
  return `<section class="work-progress" aria-label="Day progress">
    <div class="progress-heading">${work.length ? `<p><strong>${done.length} of ${work.length}</strong> blocks done</p>` : '<p>Work parked for later</p>'}
      ${review ? '<button type="button" class="text-button" data-action="day-review">Review day</button>' : ""}</div>
    ${tiles ? `<div class="progress-pieces" style="--count:${work.length <= 14 ? work.length : 1}" aria-hidden="true">${tiles}</div>` : ""}
  </section>`;
}

function showDayReview(trigger) {
  const { plan } = state;
  const work = scheduledWork(plan);
  const done = work.filter(block => block.done);
  const open = work.filter(block => !block.done).map(block => ({ ...block, duration: block.end - block.start }));
  const lists = [
    ["Done", done.map(block => ({ ...block, duration: block.end - block.start }))],
    ["On the calendar", open],
    ["Parked for later", [...plan.inbox, ...plan.deferred]],
  ];
  showDialog(`${heading("Review your day", plan.date)}
    <div class="day-review-summary">${lists.filter(([, tasks]) => tasks.length).map(([label, tasks]) => `<section>
      <h3>${label} <span>${tasks.length}</span></h3><ul>${tasks.map(task => `<li><strong>${escape(task.title)}</strong><span>${task.duration} min planned</span></li>`).join("")}</ul>
    </section>`).join("")}</div>
    <div class="form-actions"><button type="button" class="button primary" data-action="close">Close review</button></div>`, trigger);
}

function summary(plan) {
  const { now, next } = currentBlocks(plan);
  return `<div class="summary">
    <section class="current"><h2 class="eyebrow"><span class="dot" aria-hidden="true"></span> Now</h2>
      <p class="summary-title" data-now-title>${escape(now?.title || "Open time")}</p>
      <p class="summary-meta" data-now-note>${now ? `Until ${timeLabel(now.end)} · ${escape(categories[now.category])}` : `As of ${timeLabel(plan.now)}`}</p>
    </section>
    <section><h2 class="eyebrow">${icon("arrow")} Next</h2><p class="summary-title" data-next-title>${escape(next?.title || "Open time")}</p>
      <p class="summary-meta" data-next-note>${next ? `${timeLabel(next.start)} · ${escape(categories[next.category])}` : "Nothing else scheduled"}</p>
    </section>
    <section><h2 class="eyebrow">${icon("flag")} Stop</h2><p class="summary-title">${timeLabel(plan.stop)}</p><p class="summary-meta">End of workday</p></section>
  </div>`;
}

function syncPlanClock(date = new Date()) {
  if (state.plan.scenario === "live") state.plan.now = state.plan.dayKey === localDayKey(date) ? liveMinute(date) : 0;
}

function renderTimer() {
  const slot = page.querySelector("[data-demo-clock]") || main;
  if (timerDock.parentElement !== slot) slot.append(timerDock);
  const timer = state.timer;
  const ready = state.plan.blocks.find(block => block.kind === "flex" && !block.done && block.end > state.plan.now);
  const phase = timer ? timer.finished ? "finished" : timer.started == null ? "paused" : "running" : "idle";
  const id = timer?.id || ready?.id;
  const duration = timer?.total ?? (ready ? (ready.end - Math.max(ready.start, state.plan.now)) * 60_000 : 0);
  const title = timer?.title || ready?.title || "";
  const controls = `${view}:${planKey()}:${id || ""}:${phase}:${title}:${duration}`;
  if (controls !== timerButtons) {
    const focused = timerDock.contains(document.activeElement);
    timerButtons = controls;
    timerDock.hidden = !id;
    document.body.classList.toggle("has-timer", Boolean(id) && !demoBackup);
    if (id) {
      const primary = phase === "idle" ? ["start-block", "play", "Start block"] :
        phase === "running" ? ["pause-timer", "pause", "Pause"] :
        phase === "paused" ? ["resume-timer", "play", "Resume"] : ["timer-check", "check", "Review finish"];
      const phaseLabel = { idle: "Up next", running: "In focus", paused: "Paused", finished: "Time’s up" }[phase];
      timerDock.innerHTML = `<section class="timer-dock" data-phase="${phase}" aria-label="Block timer">
        <div class="timer-copy"><span class="timer-phase">${phaseLabel}</span><strong>${escape(title)}</strong></div>
        <span class="timer-digits" role="timer" aria-label="Time remaining" data-timer-count>${timerText(duration)}</span>
        <div class="timer-controls"><button type="button" class="button timer-button timer-primary${phase === "running" ? " timer-pause" : " primary"}"
          data-action="${primary[0]}" data-id="${escape(id)}">${icon(primary[1])}${primary[2]}</button>
        ${timer && phase !== "finished" ? `<button type="button" class="button timer-button timer-end" data-action="timer-check">${icon("stop")} Finish</button>` : ""}</div>
        ${timer ? '<div class="timer-meter" aria-hidden="true"><span></span></div>' : ""}
        </section>`;
      if (focused) timerDock.querySelector(".timer-primary").focus({ preventScroll: true });
    } else {
      timerDock.replaceChildren();
    }
    markDemoTarget();
  }
  if (!timer) return;
  const elapsed = timerElapsed(timer);
  const countdown = timerDock.querySelector("[data-timer-count]");
  const remaining = timerText(timer.total - elapsed);
  if (countdown && countdown.textContent !== remaining) countdown.textContent = remaining;
  const worked = timer.worked ?? 0;
  const progress = ((worked + elapsed) / (worked + timer.total)).toFixed(5);
  const meter = timerDock.querySelector(".timer-meter");
  if (meter && meter.style.getPropertyValue("--progress") !== progress) meter.style.setProperty("--progress", progress);
  const block = page.querySelector(`.block[data-id="${CSS.escape(timer.id)}"]`);
  if (block && timer.day === planKey()) {
    if (block.style.getPropertyValue("--progress") !== progress) block.style.setProperty("--progress", progress);
    block.classList.toggle("is-timed", !block.classList.contains("is-done"));
  }
}

function calendarScroll() {
  const calendar = page.querySelector(".calendar-scroll");
  if (!calendar) return;
  const marker = calendar.querySelector(".now-line");
  if (calendarPosition != null) calendar.scrollTop = calendarPosition;
  else if (marker && (state.plan.scenario === "live" || demoBackup)) calendar.scrollTop = Math.max(0, marker.offsetTop - 100);
}

function demoState() {
  const profile = normalizeProfile({ ...profileDefaults(), areas: ["personal", "studio", "admin"], order: ["personal", "studio", "admin"] });
  return { ...fresh(), profile, plan: demoDay(), settings: { ...defaults, sound: demoBackup?.settings.sound ?? false, alerts: false } };
}

function enterDemo() {
  if (!demoBackup) demoBackup = state;
  state = demoState();
  demoStep = "intro";
  demoExtraMinutes = 30;
  pendingTimerPrompt = false;
  calendarPosition = null;
  parkingOpen = false;
  page.querySelector(".calendar-scroll")?.remove();
}

function renderDemo() {
  const plan = state.plan;
  page.innerHTML = `<div class="demo-header"><div class="demo-heading"><h1>Try a day</h1></div>
    <div class="demo-actions"><button class="button" type="button" data-action="demo-welcome">Replay guide</button></div></div>
    <div class="demo-grid">
      <section class="panel demo-board" aria-labelledby="demo-board-title">
        <div class="board-head"><div><h2 id="demo-board-title">${escape(plan.date.split(",")[0])}</h2><p class="caption">Work stops at ${timeLabel(plan.stop)}</p></div>
          <div class="board-tools"><button class="button subtle" type="button" data-action="demo-morning">Morning</button>
          <button class="button subtle" type="button" data-action="demo-now">Now</button>
          <button class="button subtle" type="button" data-action="demo-evening">Evening</button></div></div>
        ${plan.deferred.length ? `<div class="demo-park">${icon("inbox")} <strong>Parking list</strong> <span>${escape(plan.deferred.map(block => block.title).join(" · "))}</span></div>` : ""}
        <div class="calendar-scroll demo-scroll" aria-label="Sample calendar">${renderBoard(plan)}</div>
      </section>
      <div class="demo-rail">
        <div data-demo-clock></div>${workProgress(plan)}<div id="demo-coach" aria-live="polite"></div>
        <div class="demo-extras">
          <button type="button" class="text-button" data-action="demo-sound" aria-pressed="${state.settings.sound}">Sound ${state.settings.sound ? "on" : "off"}</button>
          <button type="button" class="text-button" data-action="setup">Preview setup</button>
          <button type="button" class="text-button" data-action="demo-example">Try an update</button>
        </div>
      </div>
    </div>`;
  calendarScroll();
  renderTimer();
  renderDemoCoach();
}

function markDemoTarget() {
  for (const item of page.querySelectorAll("[data-coached]")) item.removeAttribute("data-coached");
  if (!demoBackup) return;
  const target = { start: "start-block", pause: "pause-timer", resume: "resume-timer" }[demoStep];
  if (target) timerDock.querySelector(`[data-action="${target}"]`)?.setAttribute("data-coached", "");
}

function renderDemoCoach() {
  const coach = page.querySelector("#demo-coach");
  if (!coach) return;
  coach.innerHTML = walkThroughMarkup(demoStep, icon);
  coach.hidden = !coach.childElementCount;
  markDemoTarget();
}

function demoAdvance(event) {
  if (!demoBackup) return;
  const next = advanceDemoGuide(demoStep, event);
  if (next === demoStep) return;
  demoStep = next;
  renderDemoCoach();
}

function showDemoWelcome(trigger) {
  showDialog(`<div class="demo-intro" data-demo-intro>
    ${heading("Try a day.")}
    <div class="intro-tiles" aria-hidden="true">
      <span data-category="client">${icon("clock")}</span><span data-category="studio">${icon("studio")}</span><span data-category="rest">${icon("rest")}</span>
    </div>
    <p>Run a focus block, give it more time, and see what moves around a fixed appointment. The sample clock runs faster so you can see the block fill.</p>
    <div class="intro-actions"><button class="button primary timer-button" type="button" data-action="demo-begin" autofocus>${icon("play")} Start guided demo</button>
      <button class="button ghost" type="button" data-action="demo-hide-guide">Explore on my own</button></div>
    </div>`, trigger);
}

function finishDemoGuide() {
  showDialog(`<div class="demo-intro">
    ${heading("Walkthrough complete")}
    <div class="guide-complete-icon" data-category="rest" aria-hidden="true">${icon("check")}</div>
    <p>You ran the timer, handled a change, and approved an update. Try filling an open moment or pair a chat with your own plan.</p>
    <div class="intro-actions"><button class="button primary timer-button" type="button" data-action="demo-exit-setup">${icon("arrow")} Set up my planner</button>
      <button class="button" type="button" data-action="demo-moments">${icon("plus")} Try a habit</button>
      <button class="button ghost" type="button" data-action="pair-ai">Pair an AI</button></div></div>`);
}

function parking(plan) {
  const items = [
    ...plan.inbox.map(task => ({ ...task, label: task.waiting ? "Waiting for review" : "Inbox" })),
    ...plan.deferred.map(task => ({ ...task, label: "Deferred" })),
  ];
  return `<section class="panel side-panel parking">
    <details${parkingOpen ? " open" : ""}><summary>${icon("inbox")} Parking list <span class="count">${items.length}</span>${icon("chevron")}</summary>
    ${items.length ? `<ul class="parking-list">${items.map(item => `<li>
      <strong>${escape(item.title)}</strong><p class="caption">${item.label} · ${item.duration} min${item.deadline != null ? ` · Due ${timeLabel(item.deadline)}` : ""}</p>
      <div class="parking-actions"><button type="button" class="text-button" data-id="${escape(item.id)}" data-action="edit-task">Edit</button>
      ${item.waiting ? "" : `<button type="button" class="text-button" data-id="${escape(item.id)}" data-action="place-task">Find time</button>`}</div>
    </li>`).join("")}</ul>` : '<p class="caption parking-empty">Captured and deferred tasks appear here.</p>'}
    </details>
  </section>`;
}

function render() {
  const previousCalendar = page.querySelector(".calendar-scroll");
  if (previousCalendar) calendarPosition = previousCalendar.scrollTop;
  syncPlanClock();
  const { plan, settings } = state;
  document.body.dataset.view = view;
  for (const button of document.querySelectorAll("[data-view]")) {
    if (button.dataset.view === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (view === "demo") {
    renderDemo();
    return;
  }
  const date = `<p class="sample-meta">${escape(plan.date)}${plan.scenario === "live" ? "" : ` <span class="sample-tag">Sample day${plan.light ? " · Light" : ""}</span>`}</p>`;
  const header = (title, button) => `<div class="page-header"><div>${date}<h1>${title}</h1></div>${button}</div>`;
  const repair = `<button type="button" class="button primary" data-action="repair">${icon("repair")} Repair day</button>`;
  if (view === "desk") {
    page.innerHTML = `<div class="desk">${header("Focus", '<button type="button" class="button" data-view="calendar">Open calendar</button>')}
      ${workProgress(plan)}${summary(plan)}</div>`;
    renderTimer();
    return;
  }
  if (view === "calendar") {
    const title = plan.scenario === "live" ? (plan.dayKey === localDayKey() ? "Today" : plan.date.split(",")[0]) : "Calendar";
    page.innerHTML = `<div class="calendar-heading"><div>${date}<h1>${escape(title)}</h1></div>
      <div class="calendar-actions">
      ${plan.scenario === "live" ? `<button type="button" class="icon-button previous-day" data-action="day-back" aria-label="Previous day">${icon("chevron")}</button>
      <button type="button" class="icon-button" data-action="day-next" aria-label="Next day">${icon("chevron")}</button>
      ${plan.dayKey !== localDayKey() ? `<button class="button subtle" type="button" data-action="day-today">Today</button>` : ""}` : ""}
      ${plan.dayKey ? `<button type="button" class="button calendar-publish" data-action="calendar-publish">${icon("calendar")} Publish</button>` : ""}
      <button type="button" class="icon-button calendar-update" data-action="assistant" aria-label="Add an update">${icon("plus")}</button></div></div>
      <section class="calendar-scroll" aria-label="Daily calendar">${renderBoard(plan)}</section>`;
    calendarScroll();
    renderTimer();
    return;
  }
  const priorities = plan.blocks.filter(block => block.priority).slice(0, 3);
  const morning = morningDraftReady(plan, state.days, state.profile);
  const todayActions = `<div class="today-actions"><button type="button" class="button${plan.blocks.length ? "" : " primary"}" data-action="${morning ? "morning-draft" : "plan-day"}">${icon("plus")} ${morning ? "Morning draft" : "Plan today"}</button>
    ${plan.dayKey && plan.blocks.length ? `<button type="button" class="button" data-action="calendar-publish">${icon("calendar")} Publish</button>` : ""}</div>`;
  if (plan.scenario === "live" && !plan.blocks.length && !plan.external?.length && !plan.inbox.length && !plan.deferred.length) {
    page.innerHTML = `${header("Today", "")}
      <section class="empty-day" aria-labelledby="empty-day-title"><div>
        <h2 id="empty-day-title">${morning ? "Your morning draft is ready." : "Make a plan."}</h2>
        <p>${morning ? "Review your routines and unfinished work before adding them to today."
          : "Start with a task or a deadline, then give it a place in your day."}</p>
        <div class="empty-actions">
          ${todayActions}
          <button type="button" class="button" data-action="assistant-dictate" data-compose="day">${icon("mic")} Dictate</button>
          <button type="button" class="text-button" data-action="pair-ai">Pair an AI</button>
        </div>
      </div><div class="day-start-options">
        <button type="button" class="home-route" data-action="setup"><span class="heading-icon">${icon("settings")}</span>
          <span><strong>${state.profile.ready ? "Planning preferences" : "Set up my planner"}</strong><small>Work, routines, and connections</small></span>${icon("chevron")}</button>
        <button type="button" class="home-route" data-view="demo"><span class="heading-icon">${icon("calendar")}</span>
          <span><strong>Try the demo</strong><small>See a full sample day</small></span>${icon("chevron")}</button>
      </div></section>`;
    renderTimer();
    return;
  }
  page.innerHTML = `${header("Today", todayActions)}${summary(plan)}
    <div class="today-grid">
      <section class="panel board" aria-labelledby="board-title">
        <div class="board-head"><h2 id="board-title">Timeline</h2><div class="board-tools">
          ${plan.blocks.some(block => block.kind === "flex" && !block.done) ? repair.replace("button primary", "button subtle") : ""}
          <details class="timeline-options"><summary>View options</summary><div>
            <button type="button" class="button subtle" data-action="toggle-list" aria-pressed="${listView}">${icon("list")} List view</button>
            <button type="button" class="button subtle" data-action="snap" aria-pressed="${settings.snap}">${icon("clock")} Snap ${settings.snap ? "15 min" : "off"}</button>
          </div></details></div></div>
        ${workProgress(plan)}${renderBoard(plan)}
      </section>
      <aside class="side" aria-label="Tasks">
        <section class="panel side-panel capture-panel" aria-labelledby="capture-title">
          <div class="panel-heading"><h2 id="capture-title">Capture</h2><button type="button" class="text-button" data-action="pair-ai">Pair an AI</button></div>
          <details class="quick-capture"${captureOpen ? " open" : ""}><summary>Quick capture</summary>
          <form data-form="capture">
            <label class="sr-only" for="note">What’s on your mind?</label>
            <textarea class="capture-note" id="note" name="note" placeholder="What’s on your mind? Speak or type an update…" required>${escape(draft)}</textarea>
            <div class="capture-actions"><button type="submit" class="button">Review capture ${icon("arrow")}</button>
              <button type="button" class="button" data-action="assistant-dictate">${icon("mic")} Dictate</button></div>
          </form></details>
        </section>
        <section class="panel side-panel" aria-labelledby="priorities-title">
          <div class="panel-heading"><h2 id="priorities-title">Priorities</h2>
          ${priorities.length ? `<span class="caption priority-count">${priorities.filter(block => block.done).length}/${priorities.length} done</span>` : ""}
          <button type="button" class="text-button" data-action="priorities">Edit</button></div>
          ${priorities.length ? `<ol class="priority-list">${priorities.map(block => `<li>${entryButton(block, true)}</li>`).join("")}</ol>` : '<p class="caption">No priorities in the remaining plan.</p>'}
        </section>
        ${parking(plan)}
      </aside>
    </div>`;
  page.querySelector(".parking details").addEventListener("toggle", event => { parkingOpen = event.target.open; });
  page.querySelector(".quick-capture").addEventListener("toggle", event => { captureOpen = event.target.open; });
  renderTimer();
}

function showDialog(content, trigger) {
  if (!dialog.open) lastOpened = trigger || document.activeElement;
  voice.cancel();
  voiceTarget = null;
  dialogBody.innerHTML = `<div class="dialog-content">${content}</div>`;
  if (!dialog.open) dialog.showModal();
  dialogBody.querySelector("[autofocus]")?.focus();
}

function closeDialog(restore = true) {
  if (!dialog.open) return;
  if (demoStep === "intro" && dialogBody.querySelector("[data-demo-intro]")) {
    demoStep = "off";
    renderDemoCoach();
  }
  voice.cancel();
  voiceTarget = null;
  dialog.close();
  dialogBody.replaceChildren();
  if (restore) restoreFocus(lastOpened);
}

function heading(title, detail = "") {
  return `<div class="dialog-header"><div><h2 id="dialog-title">${escape(title)}</h2>${detail ? `<p class="caption">${escape(detail)}</p>` : ""}</div>
    <button type="button" class="icon-button" data-action="close" aria-label="Close">${icon("close")}</button></div>`;
}

function errors() {
  return '<p class="form-error" data-error role="alert" hidden></p>';
}

function setError(message) {
  const place = dialog.open ? dialogBody.querySelector("[data-error]") : null;
  if (!place) return notify(message, { keep: true });
  place.hidden = false;
  place.textContent = message;
}

function actions(label, extra = "") {
  return `<div class="form-actions"><button type="button" class="button ghost" data-action="close">Cancel</button>${extra}<button type="submit" class="button primary">${escape(label)}</button></div>`;
}

function field(label, name, value, type = "text", options = "") {
  return `<label>${label}<input name="${name}" type="${type}" value="${escape(value)}" ${options}></label>`;
}

function categoryField(item) {
  return `<label>Category<select name="category">${Object.entries(categories).map(([id, label]) =>
    `<option value="${id}"${id === item.category ? " selected" : ""}>${label}</option>`).join("")}</select></label>`;
}

function taskFields(item) {
  const deadline = typeof item.deadline === "number" ? clockValue(item.deadline) : item.deadline;
  return `<div class="fields">
    ${field("Task", "title", item.title, "text", 'required maxlength="140"')}
    ${field("Next action", "action", item.action, "text", 'maxlength="160"')}
    <div class="pair">${field("Minutes", "duration", item.duration, "number", 'required min="1" max="240"')}${field("Due time", "deadline", deadline, "time")}</div>
    <div class="pair">${categoryField(item)}${field("Project", "project", item.project, "text", 'maxlength="100"')}</div>
    <div class="pair"><label class="check"><input name="priority" type="checkbox"${item.priority ? " checked" : ""}> Priority</label>
    <label class="check"><input name="waiting" type="checkbox"${item.waiting ? " checked" : ""}> Keep in review</label></div>
  </div>`;
}

function showCapture(trigger) {
  const items = parseCapture(draft, state.settings, state.profile.projects);
  const fallback = { title: "", action: "", duration: state.settings.focus, deadline: "", category: "client", project: "", waiting: false };
  const taskItems = items.length ? items : [fallback];
  showDialog(`${heading("Review capture", "Check the suggested tasks before saving them to your inbox.")}${errors()}
    <form data-form="save-capture">
      ${taskItems.map((item, index) => `<fieldset class="task-editor"><legend>Task ${index + 1}</legend>${item.source ? `<p class="caption">From your note: ${escape(item.source)}</p><input type="hidden" name="source" value="${escape(item.source)}">` : ""}${taskFields(item)}</fieldset>`).join("")}
      ${actions("Save to inbox")}
    </form>`, trigger);
}

function readTask(group) {
  const input = name => group.querySelector(`[name="${name}"]`);
  return {
    title: input("title").value.trim(),
    action: input("action").value.trim(),
    duration: Number(input("duration").value),
    deadline: input("deadline").value ? parseTime(input("deadline").value) : null,
    category: input("category").value,
    project: input("project").value.trim(),
    priority: input("priority").checked,
    waiting: input("waiting").checked,
  };
}

function taskInfo(item) {
  return `${item.duration} min · ${categories[item.category]}${item.deadline != null ? ` · Due ${timeLabel(item.deadline)}` : ""}`;
}

function showEditTask(id, trigger) {
  const item = [...state.plan.inbox, ...state.plan.deferred].find(task => task.id === id);
  if (!item) return;
  showDialog(`${heading("Edit task")}${errors()}<form data-form="edit-task" data-id="${escape(id)}">
    ${item.source ? `<p class="caption">From your note: ${escape(item.source)}</p>` : ""}
    ${taskFields(item)}${actions("Save task")}</form>`, trigger);
}

function showBlock(id, trigger) {
  const block = [...state.plan.blocks, ...(state.plan.external || [])].find(item => item.id === id);
  if (!block) return;
  const active = currentBlocks(state.plan).now?.id === id;
  const flexible = block.kind === "flex" && !block.done;
  const canMove = flexible && block.start > state.plan.now;
  const canLock = flexible && block.end > state.plan.now;
  const activeTimer = state.timer?.id === id && state.timer.day === planKey();
  showDialog(`${heading(block.title, taskInfo({ ...block, duration: block.end - block.start }))}
    ${errors()}<div class="block-info" data-category="${block.category}"><strong>${block.allDay ? "All day" : rangeLabel(block.start, block.end)} · ${block.source || condition(block)[0]}</strong>
      ${block.action ? `<p>${escape(block.action)}</p>` : ""}</div>
    ${flexible && !state.timer && block.end > state.plan.now ? `<button class="button primary block-start timer-button" type="button" data-id="${escape(id)}" data-action="start-block">${icon("play")} Start block</button>` : ""}
    ${flexible ? `<div class="block-controls">
      <button class="button" type="button" data-id="${escape(id)}" data-action="done">${icon("check")} Done</button>
      <button class="button" type="button" data-id="${escape(id)}" data-action="defer">${icon("inbox")} Defer</button>
      ${active ? `<button class="button" type="button" data-action="repair">${icon("repair")} Extend</button>` : ""}
      ${!activeTimer && (active || canMove) ? `<button class="button" type="button" data-id="${escape(id)}" data-action="starter">${icon("clock")} Start 10 minutes</button>` : ""}
      ${canLock ? `<button class="button" type="button" data-id="${escape(id)}" data-action="lock-block">${icon("lock")} Lock block</button>` : ""}
      ${state.plan.scenario === "live" ? `<button class="button" type="button" data-id="${escape(id)}" data-action="send-tomorrow">Tomorrow</button>` : ""}
      <button class="button ghost" type="button" data-id="${escape(id)}" data-action="remove-block">Remove</button>
    </div>` : ""}
    ${block.userLocked && block.end > state.plan.now ? `<div class="block-controls"><button class="button" type="button" data-id="${escape(id)}" data-action="unlock-block">Unlock block</button></div>` : ""}
    ${activeTimer ? `<button type="button" class="button timer-button timer-end" data-action="timer-check">${icon("stop")} ${state.timer.finished ? "Review finish" : "Finish"}</button>` : ""}
    ${canMove ? `<form data-form="move" data-id="${escape(id)}"><div class="fields">
      ${field("New start time", "start", clockValue(block.start), "time", "required")}</div>
      <div class="form-actions"><button class="button primary" type="submit">Move block</button></div></form>` : ""}`, trigger);
}

function showPlaceTask(id, trigger) {
  const item = [...state.plan.inbox, ...state.plan.deferred].find(task => task.id === id);
  if (!item) return;
  const result = scheduleTask(state.plan, id, state.settings);
  const slot = result.plan?.blocks.find(block => block.id === id);
  showDialog(`${heading("Find time", item.title)}${errors()}
    ${result.error ? `<p class="conflict">${escape(result.error)} Review the duration or due time, or keep the task here.</p>
      <div class="form-actions"><button type="button" class="button" data-action="close">Keep in parking list</button><button type="button" class="button primary" data-id="${escape(id)}" data-action="edit-task">Edit task</button></div>`
    : `<form data-form="place-task" data-id="${escape(id)}" data-revision="${revision}">
      <p class="block-info" data-category="${item.category}"><strong>${rangeLabel(slot.start, slot.end)}</strong> · ${escape(taskInfo(item))}</p>${actions("Add to timeline")}</form>`}`, trigger);
}

function showRepair(trigger, preset = {}) {
  const { plan } = state;
  const active = preset.blockId ? plan.blocks.find(block => block.id === preset.blockId) : currentBlocks(plan).now;
  const late = active?.kind === "flex";
  const end = preset.until != null ? clockValue(preset.until) : late ? plan.suggestedEnd && parseTime(plan.suggestedEnd) > active.end ? plan.suggestedEnd : clockValue(Math.min(1439, active.end + 15)) : "";
  const stop = clockValue(Math.min(plan.stop, Math.max(plan.now + 1, plan.stop - 30)));
  showDialog(`${heading("Repair day", `Start from ${timeLabel(plan.now)}. Review the changes before applying them.`)}
    ${demoBackup && demoStep === "repair" ? guideHint("repair") : ""}
    <form data-form="repair" data-revision="${revision}" data-block-id="${escape(preset.blockId || "")}" data-timer-extension="${Boolean(preset.blockId)}">
      <div class="option-row" role="group" aria-label="What changed?">
        <label><input type="radio" name="mode" value="late"${late ? " checked" : " disabled"}> Running late</label>
        <label><input type="radio" name="mode" value="shorter"${late ? "" : " checked"}> Need a shorter day</label>
        <label><input type="radio" name="mode" value="stop"> Stop for today</label>
      </div>
      <div class="fields">
        <div data-repair-field="late">${field("New end for the current block", "until", end, "time")}</div>
        <div data-repair-field="shorter">${field("New stop time", "stop", stop, "time")}</div>
      </div>
      ${errors()}<div data-preview></div>
      <div class="form-actions"><button class="button ghost" type="button" data-action="close">Cancel</button>
        <button class="button primary timer-button repair-apply" type="submit" data-preview-button disabled>Apply repair</button></div>
    </form>`, trigger);
  updatePreview();
}

function repairOptions(form) {
  const data = new FormData(form);
  return {
    mode: data.get("mode"),
    until: parseTime(data.get("until") || ""),
    shortStop: parseTime(data.get("stop") || ""),
    blockId: data.get("mode") === "late" ? form.dataset.blockId || undefined : undefined,
    settings: state.settings,
  };
}

function updatePreview() {
  const form = dialogBody.querySelector('[data-form="repair"]');
  if (!form) return;
  const options = repairOptions(form);
  for (const field of form.querySelectorAll("[data-repair-field]")) field.hidden = field.dataset.repairField !== options.mode;
  form.querySelector("[data-error]").hidden = true;
  const result = repairDay(state.plan, options);
  form.dataset.previewSignature = JSON.stringify([result.changes, result.conflicts]);
  const typeLabels = { extended: "Extended", moved: "Moved", deferred: "Deferred", stop: "Earlier stop" };
  form.querySelector("[data-preview]").innerHTML = `
    ${result.conflicts.map(line => `<p class="conflict" role="status">${escape(line)}</p>`).join("")}
    ${result.changes.length ? `<ol class="preview" aria-label="Proposed changes">${result.changes.map(change => {
      const from = change.before || rangeLabel(change.block.start, change.block.end);
      const to = change.after || (change.type === "deferred" ? "Parking list" : rangeLabel(change.start, change.end));
      return `<li data-category="${escape(change.block.category || "")}" data-change="${change.type}"><p class="preview-title"><strong>${escape(change.block.title)}</strong><span class="change-type">${typeLabels[change.type]}</span></p>
        <p class="preview-times"><span>Before ${escape(from)}</span>${icon("arrow")}<span>After ${escape(to)}</span></p><p class="caption">${escape(change.reason)}</p></li>`;
    }).join("")}</ol>` : (!result.conflicts.length ? '<p class="caption preview">Everything already fits.</p>' : "")}
    ${result.plan && result.changes.length ? `<p class="caption preview">Fixed and protected blocks stay in place. The day ends at ${timeLabel(result.plan.stop)}.</p>` : ""}
    ${result.plan && result.conflicts.length ? '<label class="check"><input name="accept-conflicts" type="checkbox"> Defer work with an unmet deadline</label>' : ""}`;
  form.querySelector("[data-preview-button]").disabled = !result.plan || !result.changes.length || Boolean(result.conflicts.length);
}

function showSettings(trigger) {
  if (demoBackup) return showSetup(trigger);
  const { plan, settings } = state;
  showDialog(`${heading("Planner settings")}${errors()}
    <form class="fields" data-form="settings">
      <div class="pair"><label>Calendar<select name="scenario"><option value="live"${plan.scenario === "live" ? " selected" : ""}>Live calendar</option>${Object.entries(scenarios).map(([id, item]) =>
        `<option value="${id}"${id === plan.scenario ? " selected" : ""}>${escape(item.label)}</option>`).join("")}</select></label>
        <div data-clock-setting${plan.scenario === "live" ? " hidden" : ""}>${field("Sample clock", "now", clockValue(plan.now), "time", "required")}</div></div>
      <div data-stop-setting${plan.scenario !== "live" ? " hidden" : ""}>${field("Default stop for this day", "stop", clockValue(plan.stop), "time", "required")}</div>
      <div class="pair"><label class="check"><input name="sound" type="checkbox"${settings.sound ? " checked" : ""}> Sound Effects</label>
        <label class="check"><input name="snap" type="checkbox"${settings.snap ? " checked" : ""}> Snap to 15 minutes</label></div>
      <label class="check"><input name="alerts" type="checkbox"${settings.alerts ? " checked" : ""}> Timer and upcoming block alerts</label>
      <details class="productivity-options"${settings.dailyReview || settings.breakSuggestions ? " open" : ""}>
        <summary>Productivity options</summary>
        <label class="check"><input name="dailyReview" type="checkbox"${settings.dailyReview ? " checked" : ""}> Show daily review</label>
        <label class="check"><input name="breakSuggestions" type="checkbox"${settings.breakSuggestions ? " checked" : ""}> Suggest a break after focus</label>
      </details>
      <div class="connection-buttons"><button class="button" type="button" data-action="setup">${icon("settings")} Planning preferences</button>
      <button class="button" type="button" data-action="connections">${icon("calendar")} Connections</button></div>
      <button type="button" class="text-button settings-backup" data-action="backup">Back up or restore</button>
      <div class="pair">${field("Buffer (minutes)", "buffer", settings.buffer, "number", 'required min="0" max="30"')}
        ${field("Default focus (minutes)", "focus", settings.focus, "number", 'required min="1" max="240"')}</div>
      <div class="pair">${field("Default small task (minutes)", "small", settings.small, "number", 'required min="1" max="240"')}
        ${field("Default studio (minutes)", "studio", settings.studio, "number", 'required min="1" max="240"')}</div>
      <div class="pair">${field("Default reset (minutes)", "reset", settings.reset, "number", 'required min="1" max="240"')}</div>
      <p class="caption">The planner follows your device’s Reduce Motion setting.</p>
      ${actions("Save settings", plan.scenario === "live" ? "" : '<button type="button" class="button" data-action="reset-sample">Reload sample</button>')}
    </form>`, trigger);
}

function planKey(plan = state.plan) {
  return plan.dayKey || `sample:${plan.scenario}`;
}

function withLiveDay(snapshot, key) {
  const days = { ...snapshot.days, [snapshot.plan.dayKey]: snapshot.plan };
  return { ...snapshot, days, undo: null, plan: applyProfileWindow(days[key] || actualDay(key), snapshot.profile) };
}

function switchDay(key) {
  if (key === planKey()) return;
  state = withLiveDay(state, key);
  revision++;
  calendarPosition = null;
  page.querySelector(".calendar-scroll")?.remove();
  toast.hidden = true;
  persist();
  render();
  refreshCalendar();
}

function startTimer(id, minutes) {
  const block = state.plan.blocks.find(item => item.id === id);
  if (!block || block.done || block.kind !== "flex" || block.end <= state.plan.now) return;
  if (state.timer) {
    setError("End the current timer before starting another.");
    return;
  }
  const duration = minutes ?? block.end - Math.max(block.start, state.plan.now);
  state.timer = {
    id, day: planKey(), title: minutes ? block.action || block.title : block.title, total: duration * 60_000,
    elapsed: 0, started: Date.now(), finished: false, ...(demoBackup ? { rate: 8 } : {}),
  };
  pendingTimerPrompt = false;
  focusAudio();
  closeDialog(false);
  demoAdvance("started");
  persist();
  render();
  timerDock.querySelector(".timer-primary")?.focus({ preventScroll: true });
  updateNativeTimerAlert();
  announce("Timer started.");
}

function focusAudio() {
  if (!state.settings.sound) return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch {}
}

function pauseTimer(fromControl = false) {
  if (!state.timer || state.timer.finished || state.timer.started == null) return;
  state.timer = { ...state.timer, elapsed: timerElapsed(state.timer), started: null };
  if (fromControl) {
    demoAdvance("paused");
    announce("Timer paused.");
  }
  persist();
  renderTimer();
  updateNativeTimerAlert();
}

function resumeTimer() {
  if (!state.timer || state.timer.finished || state.timer.started != null) return;
  state.timer = { ...state.timer, started: Date.now() };
  focusAudio();
  demoAdvance("resumed");
  persist();
  renderTimer();
  updateNativeTimerAlert();
  announce("Timer resumed.");
}

function clearTimer() {
  state.timer = null;
  pendingTimerPrompt = false;
  for (const block of page.querySelectorAll(".block.is-timed")) block.classList.remove("is-timed");
  persist();
  renderTimer();
  updateNativeTimerAlert();
}

function showTimerCheck(trigger) {
  const timer = state.timer;
  if (!timer) return;
  if (timer.day !== planKey()) switchDay(timer.day);
  const block = state.plan.blocks.find(item => item.id === timer.id);
  if (!block || block.done) return clearTimer();
  pendingTimerPrompt = false;
  demoAdvance("finishing");
  showDialog(`<div class="timer-finish" data-category="${block.category}">
    ${heading("Did you finish?", block.title)}
    ${demoBackup && demoStep === "choose" ? guideHint("choose") : ""}
    <div class="timer-choice"><button class="button timer-button timer-done" type="button" data-action="timer-done" data-id="${escape(timer.id)}">${icon("check")} Mark done</button>
    <button class="button timer-button timer-more" type="button" data-action="timer-extend" data-minutes="15">+15 min</button>
    <button class="button primary timer-button" type="button" data-action="timer-extend" data-minutes="30"${demoBackup && demoStep === "choose" ? " data-coached" : ""}>+30 min</button></div>
    <p class="caption">More time opens a preview of the changes to your day.</p>
    ${timer.finished ? '<button class="text-button" type="button" data-action="timer-clear">Dismiss timer</button>' : ""}</div>`, trigger);
}

function expireTimer() {
  const timer = state.timer;
  if (!timer || timer.finished) return;
  state.timer = { ...timer, finished: true, started: null, elapsed: timer.total };
  pendingTimerPrompt = true;
  if (demoBackup && timer.day === planKey()) {
    const block = state.plan.blocks.find(item => item.id === timer.id);
    if (block && state.plan.now < block.end) {
      state.plan = { ...state.plan, now: block.end };
      render();
    }
  }
  persist();
  alertUser("Block time is up", timer.title, { timer: true });
}

function showTimerExtension(minutes, trigger) {
  const block = state.plan.blocks.find(item => item.id === state.timer?.id && state.timer.day === planKey());
  if (!block) return;
  const until = Math.min(1439, Math.max(block.end, state.plan.now) + minutes);
  if (demoBackup) demoExtraMinutes = minutes;
  demoAdvance("extending");
  showRepair(trigger, { blockId: block.id, until });
}

function tick() {
  const date = new Date();
  const previous = state.plan.now;
  const previousDate = localDayKey(lastClock);
  const followToday = previousDate === state.plan.dayKey && previousDate !== localDayKey(date);
  lastClock = date;
  if (followToday) switchDay(localDayKey(date));
  syncPlanClock(date);
  const { plan, timer } = state;
  if (plan.now !== previous && plan.scenario === "live") {
    const marker = page.querySelector(".now-line");
    const start = boardStart(plan);
    const timeline = page.querySelector(".timeline");
    const wasStart = timeline ? Number(timeline.dataset.start) : start;
    const span = timeline ? Number(timeline.style.getPropertyValue("--span")) : 0;
    if (marker && (wasStart !== start || plan.now > start + span)) render();
    else if (marker) {
      marker.style.setProperty("--at", plan.now - start);
      marker.querySelector(".tick-label").textContent = timeLabel(plan.now);
    }
    for (const line of page.querySelectorAll("[data-tick] .tick-label")) {
      line.hidden = Math.abs(Number(line.parentElement.dataset.tick) - plan.now) < 10;
    }
    for (const gap of page.querySelectorAll("button.open-slot:not(:disabled)")) {
      const available = Number(gap.dataset.end) - Math.max(Number(gap.dataset.start), plan.now);
      if (available < 5) {
        gap.disabled = true;
        gap.classList.add("quiet-slot");
        gap.replaceChildren();
      } else gap.querySelector("[data-gap-minutes]").textContent = `${available} min`;
    }
    const { now, next } = currentBlocks(plan);
    for (const [selector, text] of [
      ["[data-now-title]", now?.title || "Open time"],
      ["[data-now-note]", now ? `Until ${timeLabel(now.end)} · ${categories[now.category]}` : `As of ${timeLabel(plan.now)}`],
      ["[data-next-title]", next?.title || "Open time"],
      ["[data-next-note]", next ? `${timeLabel(next.start)} · ${categories[next.category]}` : "Nothing else scheduled"],
    ]) {
      const element = page.querySelector(selector);
      if (element) element.textContent = text;
    }
    for (const upcoming of [...plan.blocks, ...(plan.external || [])].filter(block => !block.done && !block.allDay && block.start - 2 === plan.now)) {
      if (plan.now - previous === 1 && !(native && state.settings.alerts)) alertUser("Starting in 2 minutes", upcoming.title);
    }
  }
  if (timer && !timer.finished && timer.started != null && timerElapsed(timer) >= timer.total) {
    expireTimer();
  }
  renderTimer();
  if (pendingTimerPrompt && !dialog.open && !document.hidden && state.timer?.day === planKey()) {
    pendingTimerPrompt = false;
    showTimerCheck();
  }
}

function finishBlock(id, action) {
  const block = state.plan.blocks.find(item => item.id === id);
  if (!block || block.kind !== "flex" || block.done) return;
  const next = action === "done" ? {
    ...state.plan, blocks: state.plan.blocks.map(item => item.id === id ? { ...item, done: true } : item),
  } : {
    ...state.plan,
    blocks: state.plan.blocks.filter(item => item.id !== id),
    deferred: action === "defer" ? [...state.plan.deferred, { ...block, duration: block.end - block.start }] : state.plan.deferred,
  };
  const timer = state.timer?.id === id && state.timer.day === planKey() ? null : state.timer;
  const offerBreak = action === "done" && timer === null && state.timer && !demoBackup && state.settings.breakSuggestions
    && next.dayKey === localDayKey();
  const breakMoment = offerBreak ? timelineGaps(next).find(gap => gap.start <= next.now + state.settings.buffer
    && gap.end - Math.max(gap.start, next.now) >= 5) : null;
  const message = action === "done" ? "Task marked done." : action === "defer" ? "Task deferred to the parking list." : "Block removed.";
  if (action === "done" && !timer && state.timer?.id === id) demoAdvance("completed");
  commit(next, message,
    { timer, breakMoment, ...(action === "done" ? { done: id, feedback: "done" } : {}) });
  updateNativeTimerAlert();
}

function changeView(next) {
  if (view === next) {
    if (next === "today" && state.plan.dayKey) switchDay(localDayKey());
    return;
  }
  closeDialog(false);
  if (next === "demo") enterDemo();
  else if (demoBackup) {
    state = demoBackup;
    demoBackup = null;
    pendingTimerPrompt = false;
    revision++;
    calendarPosition = null;
    page.querySelector(".calendar-scroll")?.remove();
    toast.hidden = true;
  }
  view = next;
  if (["today", "desk"].includes(view) && state.plan.dayKey && state.plan.dayKey !== localDayKey()) {
    state = withLiveDay(state, localDayKey());
    revision++;
    calendarPosition = null;
    page.querySelector(".calendar-scroll")?.remove();
    toast.hidden = true;
    persist();
  }
  const url = new URL(location.href);
  url.searchParams.set("view", view);
  try { history.replaceState(null, "", url); } catch {}
  render();
  if (!demoBackup) refreshCalendar();
  main.focus({ preventScroll: true });
  if (view === "demo") showDemoWelcome(document.querySelector('[data-view="demo"]'));
}

function updateSettings(form, reset = false) {
  const data = new FormData(form);
  const scenario = data.get("scenario");
  const isNewDay = scenario !== state.plan.scenario || reset;
  const settings = { ...state.settings, snap: data.has("snap"), sound: data.has("sound"), alerts: data.has("alerts") };
  for (const name of ["dailyReview", "breakSuggestions"]) settings[name] = data.has(name);
  for (const name of ["buffer", "focus", "small", "studio", "reset"]) settings[name] = Number(data.get(name));

  if (isNewDay) {
    state = { ...state, settings };
    parkingOpen = false;
    const key = scenario === "live" ? localDayKey() : `sample:${scenario}`;
    const days = { ...state.days, [planKey()]: state.plan };
    const next = applyProfileWindow((!reset && days[key]) || (scenario === "live" ? actualDay() : sampleDay(scenario)), state.profile);
    calendarPosition = null;
    page.querySelector(".calendar-scroll")?.remove();
    commit(next, scenario === "live" ? "Live calendar opened." : "Sample day loaded.", { days });
    syncAlertPermission();
    refreshCalendar();
    return;
  }

  const now = scenario === "live" ? state.plan.now : parseTime(data.get("now"));
  const stop = scenario === "live" ? parseTime(data.get("stop")) : state.plan.stop;
  if (scenario !== "live" && now >= stop) {
    setError("Choose a simulated time before the stop time.");
    return;
  }
  const next = { ...state.plan, now, stop };
  const problem = stop <= next.start ? "Choose a stop time after the day begins." : validate(next, state.plan);
  if (problem) return setError(problem);
  state = { ...state, settings, plan: { ...next, windowSet: true }, profile: normalizeProfile({ ...state.profile, focus: settings.focus }), undo: null };
  revision++;
  closeDialog(false);
  persist();
  render();
  restoreFocus(lastOpened);
  notify("Settings saved.");
  syncAlertPermission();
}

function saveCapture(form) {
  const tasks = [...form.querySelectorAll("fieldset")].map(group => ({
    ...readTask(group), source: group.querySelector('[name="source"]')?.value || "",
  }));
  if (tasks.some(task => !task.title)) return setError("Enter a title for each task.");
  const sameTask = (first, second) => first.title.toLowerCase() === second.title.toLowerCase()
    && first.duration === second.duration && first.deadline === second.deadline && first.project === second.project;
  const inbox = [...state.plan.inbox];
  const added = [];
  for (const task of tasks) {
    if (inbox.some(existing => sameTask(existing, task))) continue;
    const item = { ...task, id: crypto.randomUUID(), optional: false };
    inbox.push(item);
    added.push(item);
  }
  if (!added.length) return setError("This capture is already in the inbox.");
  draft = "";
  parkingOpen = true;
  commit({ ...state.plan, inbox }, `${added.length} ${added.length === 1 ? "task" : "tasks"} saved to the inbox.`);
}

function saveEdit(form) {
  const edited = readTask(form);
  if (!edited.title) return setError("Enter a task title.");
  const update = task => task.id === form.dataset.id ? { ...task, ...edited } : task;
  commit({
    ...state.plan,
    inbox: state.plan.inbox.map(update),
    deferred: state.plan.deferred.map(update),
  }, "Task updated.");
}

function applyRepair(form) {
  const result = repairDay(state.plan, repairOptions(form));
  if (form.dataset.previewSignature !== JSON.stringify([result.changes, result.conflicts])) {
    updatePreview();
    return setError("The proposed times changed. Review them before applying.");
  }
  if (!result.plan || !result.changes.length) return setError("Review the current plan before applying a repair.");
  if (result.conflicts.length && !new FormData(form).has("accept-conflicts")) {
    return setError("Choose whether to defer the deadline before applying.");
  }
  if (result.changes.some(item => item.type === "deferred")) parkingOpen = true;
  let timer = state.timer;
  const extension = result.changes.find(item => item.type === "extended" && item.block.id === timer?.id);
  if (form.dataset.timerExtension === "true" && extension) {
    const remaining = extension.end - Math.max(state.plan.now, extension.block.end);
    if (remaining < 1) return setError("Choose an end time after now.");
    timer = { ...timer, total: remaining * 60_000, worked: (timer.worked ?? 0) + timerElapsed(timer),
      elapsed: 0, started: Date.now(), finished: false };
    pendingTimerPrompt = false;
  }
  if (timer?.day === planKey() && !result.plan.blocks.some(block => block.id === timer.id)) timer = null;
  demoAdvance("repaired");
  commit(result.plan, "Day repaired.", { timer });
  updateNativeTimerAlert();
}

async function refreshCalendar() {
  if (!native || demoBackup || !state.settings.calendar || !state.plan.dayKey) return;
  const key = planKey();
  const nextKey = nextDayKey(key, 1);
  try {
    let source;
    try { source = publicationSource(localStorage); } catch {}
    const result = await native.postMessage({ action: "calendar-events", days: [key, nextKey],
      selected: state.settings.calendarIDs ?? null, source: source ?? null });
    if (demoBackup || !state.settings.calendar || key !== planKey()) return;
    const next = state.days[nextKey] || actualDay(nextKey);
    const external = [...result.events[key], ...(state.plan.external || []).filter(event => event.agentAvailability)];
    const nextExternal = [...result.events[nextKey], ...(next.external || []).filter(event => event.agentAvailability)];
    if (JSON.stringify(external) === JSON.stringify(state.plan.external)
      && JSON.stringify(nextExternal) === JSON.stringify(next.external)) return;
    state = {
      ...state, undo: null, plan: { ...state.plan, external },
      days: { ...state.days, [nextKey]: { ...next, external: nextExternal } },
    };
    revision++;
    persist();
    render();
  } catch {
    calendarStatus = "Calendar access is unavailable. Check Calendar in System Settings.";
  }
}

async function calendarSetup(trigger) {
  if (native && state.settings.calendar) {
    try { calendarSources = await native.postMessage({ action: "calendar-sources" }); }
    catch { calendarSources = []; }
  }
  showDialog(`${heading("Calendar accounts")}
    <p class="caption">${native ? "Read appointments from Apple Calendar, including Google and other accounts synced to your Mac. Imported events stay fixed during repairs."
      : "The Mac app reads Apple Calendar and Google calendars synced to your Mac. Open the Mac build to connect your accounts."}</p>
    ${calendarStatus ? `<p class="caption">${escape(calendarStatus)}</p>` : ""}
    ${calendarSources.length ? `<form data-form="calendar-selection" class="calendar-selection">
      ${calendarSources.map(source => `<label class="check"><input type="checkbox" name="calendar-id" value="${escape(source.id)}"
        ${!state.settings.calendarIDs || state.settings.calendarIDs.includes(source.id) ? "checked" : ""}> <span>${escape(source.title)} <small>${escape(source.account)}</small></span></label>`).join("")}
      <button class="button primary" type="submit">Save calendar choices</button>
    </form>` : ""}
    <div class="form-actions">${native ? `<button class="button primary" type="button" data-action="calendar-authorize">${state.settings.calendar ? "Refresh calendars" : "Connect calendars"}</button>` : ""}
      <button class="button" type="button" data-action="connections-back">Back to connections</button></div>`, trigger);
}

async function connectCalendar(button) {
  if (!native) return;
  button.disabled = true;
  try {
    const allowed = await native.postMessage({ action: "calendar-permission" });
    if (!button.isConnected) return;
    if (!allowed) throw new Error("permission denied");
    state.settings = { ...state.settings, calendar: true };
    calendarStatus = "Calendars connected.";
    persist();
    await refreshCalendar();
  } catch {
    calendarStatus = "Calendar access is unavailable. Check Calendar in System Settings.";
  }
  if (button.isConnected) calendarSetup(button);
}

function loadGoogleCalendarClient() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!googleScript) {
    googleScript = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        googleScript = null;
        reject(new Error("Google Calendar connection could not load."));
      };
      document.head.append(script);
    });
  }
  return googleScript;
}

function showCalendarPublish(trigger, chosen = lastCalendarDestination) {
  if (demoBackup || !state.plan.dayKey || state.plan.scenario !== "live") return;
  if (publicationApplying) return notify("Your calendar update is still saving.");
  publication = null;
  const connected = googleSession?.token.expires > Date.now();
  const connectLabel = native ? "Choose a calendar" : connected ? "Choose a Google calendar" : "Connect Google Calendar";
  showDialog(`${heading("Publish this day", state.plan.date)}${errors()}
    <form class="fields" data-form="calendar-publish-preview">
      <p class="caption">${native ? "Send your planner blocks to an Apple, Google, or other writable calendar on this Mac."
        : googleClientId ? "Send your planner blocks to a Google calendar, or export an .ics file for Apple Calendar and others."
          : "Download your planner blocks as an .ics file for any calendar. The Mac app also supports direct updates to connected calendars."}</p>
      ${native || googleClientId ? `<div class="publish-connect" data-calendar-destination>
        <button type="button" class="button primary" data-action="publish-connect" data-chosen="${escape(chosen || "")}"${!native && !connected ? " disabled" : ""}>${icon("calendar")} ${connectLabel}</button>
        <span class="caption" data-calendar-status role="status">${!native && !connected ? "Loading Google Calendar…" : ""}</span>
      </div>` : ""}
      <div class="form-actions">
        <button type="button" class="button" data-action="calendar-export">Download .ics</button>
        <button type="submit" class="button primary" data-publish-preview hidden>Preview changes</button>
      </div>
    </form>`, trigger);
  const form = dialogBody.querySelector('[data-form="calendar-publish-preview"]');
  if (native && state.settings.calendar) {
    loadPublishDestinations(form.querySelector("[data-action='publish-connect']"), chosen);
  } else if (!native && googleClientId) {
    if (connected) {
      showCalendarDestinations(form, googleSession.calendars, chosen);
    } else {
      const button = form.querySelector("[data-action='publish-connect']");
      const status = form.querySelector("[data-calendar-status]");
      loadGoogleCalendarClient().then(() => {
        button.disabled = false;
        status.textContent = "";
      }).catch(error => {
        status.textContent = error.message;
        button.disabled = false;
      });
    }
  }
}

function showCalendarDestinations(form, calendars, chosen) {
  const place = form.querySelector("[data-calendar-destination]");
  const ordered = [...calendars].sort((first, second) => first.title.localeCompare(second.title));
  const isCurrent = ordered.some(calendar => calendar.id === chosen);
  place.innerHTML = ordered.length ? `<label>Destination calendar
    <select name="calendar" required><option value="">Choose a calendar…</option>${ordered.map(calendar =>
      `<option value="${escape(calendar.id)}"${isCurrent && calendar.id === chosen ? " selected" : ""}>${escape(calendar.title)} · ${escape(calendar.account)}</option>`).join("")}
    </select></label>` : '<p class="caption" role="status">This account has no writable calendars.</p>';
  if (!native) place.insertAdjacentHTML("beforeend", '<button type="button" class="text-button" data-action="publish-connect">Reconnect Google Calendar</button>');
  form.calendarDestinations = ordered;
  form.querySelector("[data-publish-preview]").hidden = !ordered.length;
}

async function loadPublishDestinations(button, chosen = button?.dataset.chosen || lastCalendarDestination) {
  if (!button) return;
  const form = button.form;
  const before = button.innerHTML;
  button.disabled = true;
  button.textContent = "Connecting…";
  try {
    let calendars;
    if (native) {
      if (!state.settings.calendar) {
        const allowed = await native.postMessage({ action: "calendar-permission" });
        if (!allowed) throw new Error("Allow Calendar access in System Settings, then try again.");
        state.settings = { ...state.settings, calendar: true };
        persist();
        await refreshCalendar();
      }
      calendars = await native.postMessage({ action: "calendar-destinations" });
    } else {
      if (!window.google?.accounts?.oauth2) {
        if (googleSession) googleSession = null;
        await loadGoogleCalendarClient();
        button.textContent = "Connect Google Calendar";
        const status = form.querySelector("[data-calendar-status]");
        if (status) status.textContent = "Ready. Select Connect Google Calendar to sign in.";
        return;
      }
      const token = await googleToken(googleClientId);
      calendars = await googleCalendars(token);
      googleSession = { token, calendars };
    }
    if (form.isConnected) showCalendarDestinations(form, calendars, chosen);
  } catch (error) {
    if (form.isConnected) setError(error.message);
  } finally {
    if (button.isConnected) {
      if (button.textContent === "Connecting…") button.innerHTML = before;
      button.disabled = false;
    }
  }
}

function getPublicationSource() {
  try {
    return publicationSource(localStorage);
  } catch {
    throw new Error("Allow this planner to save locally so it can find its calendar copies again.");
  }
}

async function calendarCopies(target, date, source, desired) {
  if (native) return native.postMessage({ action: "calendar-publish-preview", calendar: target.id, date, source, desired });
  return googleCalendarCopies(googleSession?.token, target.id, source, date);
}

function copyTime(item) {
  const format = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const start = new Date(item.start);
  const end = new Date(item.end);
  return `${format.format(start)}–${format.format(end)}`;
}

async function previewCalendarPublication(form) {
  const button = form.querySelector("[data-publish-preview]");
  const target = form.calendarDestinations?.find(calendar => calendar.id === new FormData(form).get("calendar"));
  if (!target) return setError("Choose a destination calendar.");
  button.disabled = true;
  form.elements.calendar.disabled = true;
  const reconnect = form.querySelector('[data-action="publish-connect"]');
  if (reconnect) reconnect.disabled = true;
  try {
    const date = state.plan.dayKey;
    const version = revision;
    const desired = publishableDay(state.plan);
    const source = getPublicationSource();
    const remote = await calendarCopies(target, date, source, desired);
    const changes = publicationDiff(desired, remote);
    if (!native) await checkGoogleAvailability(googleSession?.token, target.id, source, date, changes);
    if (!form.isConnected) return;
    if (version !== revision || date !== state.plan.dayKey) throw new Error("The plan changed. Preview the latest day.");
    publication = { date, version, source, target, desired, remote };
    const counts = ["create", "update", "remove"].flatMap(type => {
      const count = changes.filter(change => change.type === type).length;
      return count ? [`${count} ${{ create: "to add", update: "to update", remove: "to remove" }[type]}`] : [];
    }).join(" · ");
    const rows = changes.map(({ type, wanted, previous }) => {
      const label = { create: "Add", update: "Update", remove: "Remove" }[type];
      const caption = type === "update" ? `${previous.title === wanted.title ? "" : previous.title + " · "}${copyTime(previous)} → ${copyTime(wanted)}`
        : copyTime(wanted || previous);
      return `<li><span class="publish-change" data-change="${type}">${label}</span>
        <span><strong>${escape((wanted || previous).title)}</strong><small>${escape(caption)}</small></span></li>`;
    }).join("");
    showDialog(`${heading("Review calendar changes", state.plan.date)}${errors()}
      <form data-form="calendar-publish-confirm" class="fields">
        <p class="publish-target"><strong>${escape(target.title)}</strong><span>${escape(target.account)}</span></p>
        ${rows ? `<p class="caption">${counts}. Updates and removals apply to this planner’s copies.</p><ul class="publish-list">${rows}</ul>`
          : '<p class="caption">This day is up to date. There are no changes to publish.</p>'}
        <div class="form-actions"><button type="button" class="button" data-action="publish-back">Change destination</button>
          ${rows ? `<button type="submit" class="button primary">${remote.length ? "Update calendar" : "Publish to calendar"}</button>` : ""}
        </div>
      </form>`);
  } catch (error) {
    if (form.isConnected) setError(error.message);
  } finally {
    button.disabled = false;
    if (form.elements.calendar) form.elements.calendar.disabled = false;
    if (reconnect) reconnect.disabled = false;
  }
}

async function applyCalendarPublication(form) {
  const draft = publication;
  if (!draft || publicationApplying) return;
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  publicationApplying = true;
  try {
    if (draft.version !== revision || draft.date !== state.plan.dayKey ||
      publicationFingerprint(publishableDay(state.plan)) !== publicationFingerprint(draft.desired)) {
      throw new Error("The plan changed. Review the latest day before publishing.");
    }
    button.textContent = "Saving…";
    const count = native
      ? (await native.postMessage({ action: "calendar-publish", calendar: draft.target.id, date: draft.date, source: draft.source,
        desired: draft.desired, expected: draft.remote })).applied
      : await publishToGoogle(googleSession?.token, draft.target.id, draft.source, draft.date, draft);
    lastCalendarDestination = draft.target.id;
    if (form.isConnected) closeDialog();
    const message = !count ? "Calendar is up to date." : `Updated ${draft.target.title} · ${count} ${count === 1 ? "change" : "changes"}`;
    notify(message, { keep: true });
  } catch (error) {
    if (form.isConnected) {
      form.querySelector("[data-action='publish-back']").textContent = "Review again";
      button.remove();
      setError(error.message);
    } else notify(error.message, { keep: true });
  } finally {
    publicationApplying = false;
  }
}

async function exportCalendarDay() {
  try {
    const blocks = publishableDay(state.plan);
    if (!blocks.length) return setError("Add a time block before downloading this day.");
    const date = state.plan.dayKey;
    const filename = `time-blocking-${date}.ics`;
    const contents = calendarFile(date, getPublicationSource(), blocks);
    if (native) {
      if (await native.postMessage({ action: "calendar-export", contents, filename })) notify("Calendar file saved.");
    } else {
      downloadFile(contents, filename, "text/calendar;charset=utf-8");
      notify("Calendar file ready.");
    }
  } catch (error) {
    setError(error.message);
  }
}

function downloadFile(contents, name, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function showBackup(trigger) {
  backupDraft = null;
  showDialog(`${heading("Back up or restore")}${errors()}
    <div class="fields">
      <p class="caption">Download your schedule, inbox, and planning preferences to a JSON file. Keep it somewhere you can find it.</p>
      ${native ? "" : '<input type="file" data-backup-file accept=".json,application/json" aria-label="Time Blocking backup" hidden>'}
      <div class="connection-buttons">
        <button type="button" class="button primary" data-action="backup-download">Download backup</button>
        <button type="button" class="button" data-action="backup-choose">Choose backup</button>
      </div>
      <details class="backup-paste">
        <summary>Paste a backup instead</summary>
        <form class="fields" data-form="preview-backup">
          <label>Backup JSON<textarea name="backup" data-backup-code maxlength="${backupLimit}" required></textarea></label>
          <button type="submit" class="button">Preview backup</button>
        </form>
      </details>
    </div>`, trigger);
}

async function exportBackup() {
  try {
    const contents = JSON.stringify(createBackup(state), null, 2);
    if (new Blob([contents]).size > backupLimit) throw new Error("This backup exceeds the 8 MB file limit.");
    const filename = `time-blocking-backup-${localDayKey()}.json`;
    if (native) {
      if (!await native.postMessage({ action: "backup-save", contents, filename })) return;
    } else downloadFile(contents, filename, "application/json");
    notify("Planner backup ready.");
  } catch (error) {
    setError(error.message);
  }
}

async function chooseBackup(button) {
  if (!native) return dialogBody.querySelector("[data-backup-file]").click();
  try {
    const contents = await native.postMessage({ action: "backup-open" });
    if (contents && button.isConnected) showBackupPreview(contents);
  } catch (error) {
    if (button.isConnected) setError(error.message);
  }
}

async function readBackupFile(input) {
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  try {
    if (file.size > backupLimit) throw new Error("Choose a backup under 8 MB.");
    const contents = await file.text();
    if (input.isConnected) showBackupPreview(contents);
  } catch (error) {
    if (input.isConnected) setError(error.message);
  }
}

function showBackupPreview(contents) {
  const imported = readBackup(contents);
  const days = Object.values(imported.days);
  const blocks = days.reduce((total, day) => total + day.blocks.length, 0);
  const tasks = days.reduce((total, day) => total + day.inbox.length + day.deferred.length, 0);
  backupDraft = imported;
  showDialog(`${heading("Review backup")}${errors()}
    <form class="fields" data-form="restore-backup" data-revision="${revision}">
      <p><strong>${days.length} ${days.length === 1 ? "day" : "days"} · ${blocks} ${blocks === 1 ? "block" : "blocks"} · ${tasks} in the inbox or parking list</strong></p>
      <p class="caption">Restoring replaces your saved planner days, tasks, and planning preferences. You can download your current planner first.</p>
      ${actions("Restore backup", '<button type="button" class="button" data-action="backup-download">Download current backup</button>')}
    </form>`);
}

function restoreBackup() {
  if (!backupDraft) return;
  const next = { ...state, ...backupDraft, settings: { ...state.settings, ...backupDraft.settings }, timer: null, undo: null };
  if (view !== "calendar" && next.plan.dayKey !== localDayKey()) {
    const today = withLiveDay(next, localDayKey());
    next.plan = today.plan;
    next.days = today.days;
  }
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    return setError("The planner couldn’t save this backup. Free up browser storage and try again.");
  }
  state = next;
  backupDraft = null;
  pendingTimerPrompt = false;
  calendarPosition = null;
  revision++;
  closeDialog(false);
  page.querySelector(".calendar-scroll")?.remove();
  render();
  restoreFocus(lastOpened);
  updateNativeTimerAlert();
  scheduleUpcomingAlerts(true);
  refreshCalendar();
  notify("Planner backup restored.");
}

function assistantContext(mode = "update", profile = state.profile) {
  const plan = state.plan;
  const busy = [...plan.blocks.filter(block => block.kind !== "flex" || block.done), ...(plan.external || []).filter(block => !block.allDay)];
  return {
    date: plan.dayKey || plan.date, time: clockValue(plan.now), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, focus: profile.focus,
    mode, preferences: templateForChat(profile),
    shownWorkWindow: [clockValue(plan.start), clockValue(plan.stop)],
    busy: busy.map(({ start, end }) => [clockValue(start), clockValue(end)]),
    openings: timelineGaps(plan).filter(gap => gap.end - Math.max(gap.start, plan.now) >= 5)
      .map(gap => [clockValue(Math.max(gap.start, plan.now)), clockValue(gap.end)]),
    blocks: plan.blocks.filter(block => block.kind === "flex" && !block.done)
      .map(block => ({ id: block.id, title: block.title, category: block.category,
        start: clockValue(block.start), end: clockValue(block.end), priority: Boolean(block.priority),
        urgent: Boolean(block.urgent), due: block.deadline == null ? "" : clockValue(block.deadline) })),
  };
}

function paintVoiceControls(phase, message) {
  const controls = dialogBody.querySelector("[data-voice-controls]");
  if (!controls) return;
  const button = controls.querySelector("[data-action='voice-toggle']");
  const recording = phase === "listening";
  button.querySelector("span").textContent = recording ? "Stop recording" : phase === "starting" ? "Cancel mic request" : phase === "finishing" ? "Finishing…" : "Dictate";
  button.disabled = phase === "finishing";
  button.dataset.active = String(recording || phase === "starting");
  const status = controls.querySelector("[data-voice-status]");
  status.textContent = message || (native ? "Speech is processed on this Mac." : "Your browser may use its speech service.");
  status.classList.toggle("voice-error", phase === "error");
  const form = controls.closest("form");
  const note = form.querySelector("#assistant-note");
  if (note) note.readOnly = ["listening", "starting", "finishing"].includes(phase);
  form.querySelector('[type="submit"]').disabled = ["listening", "starting", "finishing"].includes(phase);
  const other = form.querySelector("[data-action='voice-cloud']");
  if (other) other.disabled = ["listening", "starting", "finishing"].includes(phase);
}

function startDictation(mode = "direct") {
  if (voice.phase === "listening") return voice.stop();
  if (voice.phase === "starting") return voice.cancel("Dictation cancelled.");
  voiceTarget = dialogBody.querySelector("#assistant-note");
  if (!voiceTarget) return;
  voicePrefix = voiceTarget.value.trim();
  voice.start(mode);
}

function showAssistant(trigger, { mode = "update", note = "", dictate = false } = {}) {
  const isDay = mode === "day";
  const providers = demoBackup ? [] : availableProviders;
  const provider = providers.includes(state.profile.provider) ? state.profile.provider : "local";
  const hasInbox = isDay && (inboxDayTasks(state.plan).length || carryoverDayTasks(state.plan, state.days).length);
  showDialog(`${heading(isDay ? "Plan my day" : "Update my day")}${errors()}
    ${demoBackup && demoStep === "review" && !isDay ? '<p class="guide-hint">Read or edit the sample update. Select Review update to see the proposed change.</p>' : ""}
    <form class="fields assistant-form" data-form="assistant" data-compose="${mode}">
      <div class="composer-tabs" aria-label="What are you planning?">
        <button type="button" class="button subtle" data-action="composer-mode" data-compose="day" aria-pressed="${isDay}">Plan the day</button>
        <button type="button" class="button subtle" data-action="composer-mode" data-compose="update" aria-pressed="${!isDay}">Update the day</button>
      </div>
      <label for="assistant-note">${isDay ? "What needs your time today?" : "What changed?"}</label>
      <textarea id="assistant-note" name="note" maxlength="12000" placeholder="${isDay
        ? "Prepare a quiz for 30 minutes. Take a break at noon. Send the volunteer reminder."
        : "I finished the agenda. Move the quiz to tomorrow. Mark the reminder urgent."}">${escape(note)}</textarea>
      ${captureControls(icon, voice.cloud && providers.includes("openai"), Boolean(native))}
      ${hasInbox ? '<label class="check"><input type="checkbox" name="from-inbox" checked> Include unfinished work and inbox tasks</label>' : ""}
      <label>Draft with<select name="provider"><option value="local">On this device</option>
        ${providers.includes("openai") ? `<option value="openai"${provider === "openai" ? " selected" : ""}>OpenAI</option>` : ""}
        ${providers.includes("anthropic") ? `<option value="anthropic"${provider === "anthropic" ? " selected" : ""}>Claude</option>` : ""}
      </select></label>
      <p class="caption" data-provider-note${provider === "local" ? " hidden" : ""}>Drafting with a provider sends the note, saved preferences, editable blocks, and busy time ranges.</p>
      ${actions(isDay ? "Review my plan" : "Review update")}
    </form>
    <details class="assistant-import"><summary>Use a report or a chat</summary>
      <p class="caption">Paste a daily timetable from your assistant to review it. You can also copy your planning preferences into a ChatGPT or Claude chat.</p>
      <button type="button" class="button" data-action="pair-ai" data-compose="${mode}">Pair an AI</button>
      <form data-form="assistant-import" class="fields" data-compose="${mode}">
        <label>Paste a report or draft<textarea name="update" required maxlength="20000"></textarea></label>
        <button class="button" type="submit">Review pasted plan</button>
      </form>
    </details>`, trigger);
  if (dictate) startDictation();
}

async function copyAssistantPrompt(button) {
  const choice = button.closest("form")?.elements?.compose?.value || button.dataset.compose;
  const mode = choice === "update" ? "update" : "day";
  const profile = button.closest(".connection-section") && connectionsFromSetup && setupDraft
    ? normalizeProfile(setupDraft) : state.profile;
  syncPlanClock();
  const prompt = pairedPrompt(assistantContext(mode, profile));
  const preview = button.closest("[data-pair]")?.querySelector("[data-prompt-copy]");
  if (preview) preview.value = prompt;
  try {
    await navigator.clipboard.writeText(prompt);
    if (button.isConnected) button.textContent = "Copied";
  } catch {
    if (!button.isConnected) return;
    let copyField = button.parentElement.querySelector("[data-prompt-copy]");
    if (!copyField) {
      copyField = document.createElement("textarea");
      copyField.dataset.promptCopy = "";
      copyField.setAttribute("aria-label", "Planner prompt to copy");
      copyField.readOnly = true;
      button.after(copyField);
    }
    copyField.value = prompt;
    const details = copyField.closest("details");
    if (details) details.open = true;
    copyField.select();
  }
}

function showPairAI(trigger) {
  const mode = trigger?.dataset.compose === "update" ? "update" : "day";
  syncPlanClock();
  showDialog(`${heading("Pair ChatGPT or Claude", "Use the chat you already like. It drafts, and you decide what goes on the calendar.")}${errors()}
    <form class="fields pair-ai" data-form="assistant-import" data-pair>
      <label>What are you working on?<select name="compose"><option value="day">Plan the day</option>
        <option value="update"${mode === "update" ? " selected" : ""}>Update existing blocks</option></select></label>
      <div class="pair-instruction"><strong>1. Copy the prompt into your chat</strong>
        <p class="caption">It includes your saved work preferences, editable blocks, and busy time ranges. The AI can ask up to three questions before making a draft.</p>
        <button type="button" class="button primary" data-action="copy-assistant">Copy planner prompt</button>
        <details class="prompt-details"><summary>View prompt</summary>
          <textarea data-prompt-copy aria-label="Planner prompt to copy" readonly>${escape(pairedPrompt(assistantContext(mode)))}</textarea></details></div>
      <div class="pair-instruction"><strong>2. Bring back the draft</strong>
        <label class="sr-only" for="paired-draft">Paste the AI draft</label>
        <textarea id="paired-draft" name="update" placeholder="Paste the draft from ChatGPT or Claude…" required maxlength="20000"></textarea></div>
      ${!demoBackup && state.plan.dayKey && (native || serverAssistant) ? '<button type="button" class="text-button agent-link" data-action="agent">Connect Dot or an MCP agent</button>' : ""}
      ${actions("Review AI draft")}
    </form>`, trigger);
}

async function agentRequest(action, data = {}) {
  const request = { ...data, action };
  let result;
  try {
    if (native) result = await native.postMessage({ action: "assistant-agent", request });
    else {
      const response = await fetch("/api/agent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request), signal: AbortSignal.timeout(6000),
      });
      result = await response.json();
    }
  } catch {}
  if (result?.config) return result;
  if (result?.error) throw new Error(result.error);
  throw new Error("Start the local planner with npm start to connect an agent.");
}

function showAgent(trigger) {
  if (demoBackup || !state.plan.dayKey) return;
  const mode = trigger?.form?.elements?.compose?.value || (state.plan.blocks.length ? "update" : "day");
  const dotPrompt = "Read my shared day in Time Blocking. Use my connected calendar to find busy time for the date and time zone shown there. If you need my priorities or deadlines, ask first. Send only the busy time ranges and a proposed plan to Time Blocking for review. Leave calendar changes for me to approve.";
  showDialog(`${heading("Connect an agent", state.plan.date)}${errors()}
    <form class="fields" data-form="agent-share" data-revision="${revision}">
      <p class="caption">Share this day with your agent for one hour. You can review any proposed changes and shared busy times here.</p>
      <details class="agent-setup"><summary>ChatGPT Dot</summary>
        <p class="caption">Connect the private Time Blocking plugin in ChatGPT, then ask Dot to plan around your connected calendar.</p>
        <a class="text-button" href="https://developers.openai.com/api/docs/guides/secure-mcp-tunnels" target="_blank" rel="noopener noreferrer">Private tunnel setup</a>
        <button type="button" class="button" data-action="agent-copy" data-copy="dot">Copy Dot prompt</button>
        <textarea aria-label="Dot planning prompt" data-dot-prompt rows="5" readonly hidden>${dotPrompt}</textarea>
      </details>
      <details class="agent-setup"><summary>Claude Desktop, Codex, or other MCP clients</summary>
        <p class="caption">Use the configuration in your client’s MCP settings, then ask it to read your shared Time Blocking day.</p>
        <button type="button" class="button" data-action="agent-copy" disabled>Copy MCP config</button>
        <textarea aria-label="MCP configuration" data-agent-config rows="6" readonly hidden></textarea>
      </details>
      <label>What should the agent draft?<select name="mode"><option value="day">Plan the day</option>
        <option value="update"${mode === "update" ? " selected" : ""}>Update existing blocks</option></select></label>
      <p class="caption agent-status" data-agent-status role="status">Checking the local connection…</p>
      <div class="connection-buttons">
        <button type="submit" class="button primary" disabled>Share this day</button>
        <button type="button" class="button" data-action="agent-review" hidden>Review agent draft</button>
        <button type="button" class="button" data-action="agent-refresh" disabled>Check for drafts</button>
        <button type="button" class="text-button" data-action="agent-stop" hidden>Stop sharing</button>
      </div>
    </form>`, trigger);
  refreshAgent(dialogBody.querySelector('[data-form="agent-share"]'));
}

async function refreshAgent(form, action = "status", data) {
  const share = form.querySelector('[type="submit"]');
  const review = form.querySelector('[data-action="agent-review"]');
  const refresh = form.querySelector('[data-action="agent-refresh"]');
  const stop = form.querySelector('[data-action="agent-stop"]');
  const status = form.querySelector("[data-agent-status]");
  for (const button of [share, review, refresh, stop]) button.disabled = true;
  const error = dialogBody.querySelector("[data-error]");
  if (error) error.hidden = true;
  try {
    const result = await agentRequest(action, data);
    if (!form.isConnected) return;
    form.agentStatus = result;
    const sameDate = result.date === state.plan.dayKey;
    let message = "Choose what to share to get started.";
    if (result.date && !sameDate) message = `The agent is looking at ${result.date}. Share this day to switch dates.`;
    if (sameDate) message = result.draft ? "The agent sent a draft for review." : "This day is shared. Ask your agent for a draft.";
    status.textContent = message;
    form.querySelector("[data-agent-config]").value = JSON.stringify({ mcpServers: { "time-blocking": result.config } }, null, 2);
    form.querySelector("[data-action='agent-copy']:not([data-copy])").disabled = false;
    share.textContent = result.date ? "Share a fresh snapshot" : "Share this day";
    review.hidden = !sameDate || !result.draft;
    stop.hidden = !result.date;
    for (const button of [share, review, stop]) button.disabled = false;
  } catch (error) {
    if (!form.isConnected) return;
    status.textContent = "Local connection unavailable.";
    setError(error.message);
  } finally {
    refresh.disabled = false;
  }
}

function reviewPreparedDraft(changes, mode, trigger, agent) {
  if (mode === "update") return reviewUpdate(changes, trigger, agent);
  const tasks = modelDayTasks(changes, state.profile);
  if (tasks.length) reviewDailyDraft(tasks, trigger, agent);
  else setError("This draft has no work to add. Choose Update existing blocks for changes to your schedule.");
}

async function reviewAgent(button) {
  const form = button.form;
  await refreshAgent(form);
  const draft = form.agentStatus?.draft;
  if (!form.isConnected || !draft || button.hidden || button.disabled) return;
  if (draft.date !== state.plan.dayKey) return setError("Open the date this draft was made for.");
  if (draft.changes.length) return reviewPreparedDraft(draft.changes, draft.mode, button, draft);
  showDialog(`${heading("Review busy times", state.plan.date)}${errors()}
    <form class="fields" data-form="review-availability" data-revision="${revision}">
      ${availabilityDetails(draft.busyRanges)}
      ${actions("Apply busy times")}
    </form>`, button);
  bindAgentDraft(dialogBody.querySelector("[data-form='review-availability']"), draft);
}

function availabilityDetails(ranges) {
  if (!ranges) return "";
  const conflicts = state.plan.blocks.filter(block => !block.done && block.kind === "flex"
    && ranges.some(range => range.start < block.end && range.end > block.start));
  return `<details class="agent-setup" open><summary>${ranges.length} busy ${ranges.length === 1 ? "range" : "ranges"} from your agent</summary>
    ${ranges.length ? `<ul class="agent-availability">${ranges.map(range => `<li>${rangeLabel(range.start, range.end)}</li>`).join("")}</ul>`
      : '<p class="caption">Applying this clears previously shared busy times for this day.</p>'}
    ${conflicts.length ? `<p class="caption">These ranges overlap ${escape(conflicts.map(block => block.title).join(", "))}. You can move those blocks in the planner.</p>` : ""}
    </details>`;
}

function bindAgentDraft(form, agent) {
  if (!agent) return;
  form.dataset.agentDraft = agent.id;
  form.agentBusyRanges = agent.busyRanges;
}

function planWithAgentAvailability(form) {
  return form.agentBusyRanges ? withAgentAvailability(state.plan, form.agentBusyRanges) : state.plan;
}

async function copyAgentConfig(button) {
  const field = button.form.querySelector(button.dataset.copy === "dot" ? "[data-dot-prompt]" : "[data-agent-config]");
  try {
    await navigator.clipboard.writeText(field.value);
    if (button.isConnected) button.textContent = "Copied";
  } catch {
    if (!field.isConnected) return;
    field.hidden = false;
    field.select();
  }
}

function finishAgentDraft(form) {
  if (form.dataset.agentDraft) agentRequest("finish", { id: form.dataset.agentDraft }).catch(() => {});
}

function showOpenMoment(start, end, trigger) {
  const available = end - Math.max(start, state.plan.now);
  if (available < 5 || !timelineGaps(state.plan).some(gap => gap.start === start && gap.end === end)) {
    return notify("That slot is no longer open.");
  }
  showDialog(`${heading("Make time for a small thing", `${rangeLabel(Math.max(start, state.plan.now), end)} · ${available} min open`)}${errors()}
    <form class="fields" data-form="open-moment" data-revision="${revision}" data-start="${start}" data-end="${end}">
      <div class="moment-options">${Object.entries({ ...habitTypes, break: { title: "Protect a break" }, admin: { title: "Quick tasks" } })
        .filter(([id]) => available >= 15 || ["break", "admin"].includes(id)).map(([id, entry], index) => `<label data-category="${id === "admin" ? "admin" : "rest"}">
        <input type="radio" name="moment" value="${id}"${(trigger?.dataset.moment ? id === trigger.dataset.moment : index === 0) ? " checked" : ""}><span>${entry.title}</span></label>`).join("")}</div>
      <label>Length<select name="minutes"></select></label>
      ${actions("Add to calendar")}
    </form>`, trigger);
  syncMomentLengths();
}

function syncMomentLengths() {
  const form = dialogBody.querySelector('[data-form="open-moment"]');
  if (!form) return;
  const choice = new FormData(form).get("moment");
  const minutes = Number(form.elements.minutes.value);
  const available = Number(form.dataset.end) - Math.max(Number(form.dataset.start), state.plan.now);
  const habit = Object.hasOwn(habitTypes, choice);
  const lengths = (habit ? [15, 30] : [5, 10, 15, 30]).filter(length => length <= available);
  const preferred = lengths.includes(minutes) ? minutes : Number(state.profile.habits[choice]?.minutes);
  form.elements.minutes.innerHTML = lengths.map(length => `<option value="${length}"${length === preferred ? " selected" : ""}>${length} min</option>`).join("");
}

function showDemoMoments(trigger) {
  const choice = timelineGaps(state.plan).find(gap => gap.end - Math.max(gap.start, state.plan.now) >= 15);
  if (choice) showOpenMoment(choice.start, choice.end, trigger);
  else notify("There isn’t a 15-minute opening in this version of the sample day.");
}

async function generateUpdate(form) {
  const data = new FormData(form);
  const note = data.get("note").trim();
  const isDay = form.dataset.compose === "day";
  if (!note && !isDay) return setError("Say or type a short update.");
  const saved = isDay && data.has("from-inbox") ? [...inboxDayTasks(state.plan), ...carryoverDayTasks(state.plan, state.days)] : [];
  const provider = data.get("provider");
  const proceed = tasks => reviewDailyDraft([...saved, ...tasks]);
  if (provider === "local" || !note || (isDay && /\|\s*\d{1,2}[:\d]*\s*(?:[ap]m\s*)?[–—-]/i.test(note))) {
    return isDay ? proceed(readDayNotes(note, state.profile, state.settings)) : reviewUpdate(readUpdateLocally(note, state.plan, state.settings));
  }
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  button.textContent = "Preparing draft…";
  try {
    const request = { provider, note, context: assistantContext(isDay ? "day" : "update") };
    let result;
    if (native) result = await native.postMessage({ action: "assistant-draft", request });
    else {
      const response = await fetch("/api/draft", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
      });
      result = await response.json();
      if (!response.ok) throw new Error(result.error);
    }
    if (!form.isConnected) return;
    const changes = normalizeChanges(result);
    if (isDay) proceed(modelDayTasks(changes, state.profile));
    else reviewUpdate(changes);
  } catch {
    if (form.isConnected) setError("The provider couldn’t draft this update. You can still draft on this device.");
  } finally {
    if (form.isConnected) {
      button.disabled = false;
      button.innerHTML = `${isDay ? "Review my plan" : "Review update"}`;
    }
  }
}

function reviewUpdate(changes, trigger, agent) {
  if (!changes.length) return setError("There are no changes to review yet.");
  updateDraft = changes.map((item, index) => ({ ...item, token: `update-${Date.now()}-${index}-${Math.random().toString(36).slice(2)}` }));
  showDialog(`${heading("Review update", "Keep the changes you want and adjust the times before applying.")}${errors()}
    ${demoBackup && demoStep === "review" ? guideHint("review") : ""}
    <form data-form="apply-update" data-revision="${revision}">
      ${availabilityDetails(agent?.busyRanges)}
      ${updateDraft.map((change, index) => `<fieldset class="task-editor update-row" data-index="${index}"><legend>Change ${index + 1}</legend>
        <label class="check"><input type="checkbox" name="include" checked> Include this change</label>
        <div class="fields">
          <label>Change<select name="action">${Object.entries(operations).map(([id, title]) =>
            `<option value="${id}"${id === change.action ? " selected" : ""}>${title}</option>`).join("")}</select></label>
          <div data-new-task>${field("Title", "title", change.title, "text", 'maxlength="140"')}</div>
          <div data-existing-task><label>Block<select name="id">
            <option value="">Choose a block</option>${state.plan.blocks.filter(block => block.kind === "flex" && !block.done).map(block =>
              `<option value="${escape(block.id)}"${block.id === change.id ? " selected" : ""}>${escape(block.title)}</option>`).join("")}</select></label></div>
          <div class="pair"><div data-update-time>${field("Start time", "time", change.time, "time")}</div>
            <div data-update-length>${field("Minutes", "minutes", change.minutes, "number", 'min="1" max="240"')}</div></div>
          <div data-update-urgent class="pair"><label class="check"><input type="checkbox" name="urgent"${change.urgent ? " checked" : ""}> Urgent</label>
            ${field("Due by", "due", change.due || "", "time")}</div></div>
        ${change.reason ? `<p class="caption">${escape(change.reason)}</p>` : ""}
        <p class="caption update-result" data-update-result></p>
      </fieldset>`).join("")}
      ${actions("Apply changes")}
    </form>`, trigger);
  bindAgentDraft(dialogBody.querySelector("[data-form='apply-update']"), agent);
  showUpdatePreview();
}

function selectedChanges(form) {
  return [...form.querySelectorAll(".update-row")].flatMap(row => {
    const input = name => row.querySelector(`[name="${name}"]`);
    return input("include").checked ? [{
      ...updateDraft[Number(row.dataset.index)], action: input("action").value, title: input("title").value.trim(),
      id: input("id").value, time: input("time").value, minutes: Number(input("minutes").value), urgent: input("urgent").checked, due: input("due").value,
    }] : [];
  });
}

function showUpdatePreview() {
  const form = dialogBody.querySelector('[data-form="apply-update"]');
  if (!form) return;
  const changes = selectedChanges(form);
  const result = previewChanges(planWithAgentAvailability(form), state.days, changes, state.settings);
  form.dataset.previewSignature = JSON.stringify(result.rows);
  let index = 0;
  for (const row of form.querySelectorAll(".update-row")) {
    const action = row.querySelector('[name="action"]').value;
    const isNew = action === "add" || action === "inbox";
    const include = row.querySelector('[name="include"]').checked;
    row.querySelector("[data-new-task]").hidden = !isNew;
    row.querySelector("[data-existing-task]").hidden = isNew;
    row.querySelector("[data-update-length]").hidden = !isNew;
    row.querySelector("[data-update-urgent]").hidden = !isNew;
    row.querySelector("[data-update-time]").hidden = !["add", "move", "tomorrow"].includes(action);
    const line = row.querySelector("[data-update-result]");
    const item = include ? result.rows[index++] : null;
    line.textContent = item ? item.error || `${item.title} · ${item.label}` : "Skipped";
    line.classList.toggle("conflict", Boolean(item?.error));
  }
  form.querySelector('[type="submit"]').disabled = !changes.length || Boolean(result.error || result.rows.some(row => row.error));
}

function applyUpdate(form) {
  const changes = selectedChanges(form);
  const result = previewChanges(planWithAgentAvailability(form), state.days, changes, state.settings);
  if (form.dataset.previewSignature !== JSON.stringify(result.rows)) {
    showUpdatePreview();
    return setError("The proposed times changed. Review them before applying.");
  }
  if (result.error || result.rows.some(row => row.error)) return setError(result.error || "Review the flagged changes before applying.");
  if (!changes.length) return;
  const active = result.plan.blocks.find(block => block.id === state.timer?.id);
  const timer = state.timer?.day === planKey() && (!active || active.done) ? null : state.timer;
  if (changes.some(change => change.action === "inbox")) parkingOpen = true;
  const wasCompletingDemo = demoBackup && ["capture", "review"].includes(demoStep);
  if (wasCompletingDemo) demoAdvance("updated");
  commit(result.plan, "Day updated.", { days: result.days, timer });
  finishAgentDraft(form);
  updateNativeTimerAlert();
  if (wasCompletingDemo) finishDemoGuide();
}

function showSetup(trigger, step = 0, keep = false) {
  if (!keep || !setupDraft) setupDraft = normalizeProfile(state.profile);
  setupProgress = step;
  showDialog(`${heading(setupHeading(step))}${setupForm(step, setupDraft, demoBackup ? [] : availableProviders, icon, Boolean(demoBackup))}`, trigger);
  syncSetupChoices();
}

function syncSetupChoices() {
  const form = dialogBody.querySelector('[data-form="profile-setup"]');
  if (form?.dataset.step !== "0") return;
  const areas = new Set(new FormData(form).getAll("area"));
  for (const row of form.querySelectorAll("[data-project-area]")) row.hidden = !areas.has(row.dataset.projectArea);
  for (const select of form.querySelectorAll("select")) {
    for (const item of select.options) {
      if (!item.value) continue;
      item.disabled = !areas.has(item.value);
      if (item.disabled && item.selected) select.value = "";
    }
  }
}

function readSetup(form) {
  const data = new FormData(form);
  const step = Number(form.dataset.step);
  if (step === 0) {
    const areas = data.getAll("area");
    const projects = Object.fromEntries(areas.map(id => [id, String(data.get(`projects-${id}`) || "").split(",")]));
    setupDraft = { ...setupDraft, areas, projects,
      order: [0, 1, 2].map(index => data.get(`rank-${index}`)).filter(Boolean) };
  } else if (step === 1) {
    const routines = Object.fromEntries(Object.entries(routineTypes).map(([id, template]) => {
      return [id, { ...template, enabled: data.has(`${id}-enabled`), time: data.get(`${id}-time`),
        minutes: data.get(`${id}-minutes`), days: data.get(`${id}-days`) }];
    }));
    setupDraft = { ...setupDraft, routines, start: data.get("start"), stop: data.get("stop"),
      weekendStart: data.get("weekendStart"), weekendStop: data.get("weekendStop"),
      lightWeekend: data.has("lightWeekend"), breakAfter: data.get("breakAfter"), breakMinutes: data.get("breakMinutes"), focus: data.get("focus") };
    setupDraft.habits = Object.fromEntries(Object.keys(habitTypes).map(id => {
      const frequency = data.get(`habit-${id}-frequency`);
      return [id, { frequency, minutes: data.get(`habit-${id}-minutes`),
        anchor: setupDraft.habits[id]?.frequency === frequency ? setupDraft.habits[id].anchor : localDayKey() }];
    }));
  } else {
    setupDraft = { ...setupDraft, notes: data.get("notes"), provider: data.get("provider"),
      morningDraft: data.has("morningDraft"), learn: data.has("learn") };
  }
}

function saveSetup(form) {
  const step = Number(form.dataset.step);
  readSetup(form);
  if (step === 0 && new Set(setupDraft.order).size !== setupDraft.order.length) {
    return setError("Choose a different work type for each priority.");
  }
  if (step === 1 && (setupDraft.start >= setupDraft.stop
    || (setupDraft.lightWeekend && (!setupDraft.weekendStart || !setupDraft.weekendStop || setupDraft.weekendStart >= setupDraft.weekendStop)))) {
    return setError("Choose a stop time after the start.");
  }
  if (step === 1) {
    const invalid = Object.values(setupDraft.routines).find(routine => routine.enabled && (!routine.time
      || Number(routine.minutes) < 5 || parseTime(routine.time) + Number(routine.minutes) > 1440));
    if (invalid) return setError(`${invalid.title} needs a time and duration within the same day.`);
  }
  if (step < 2) return showSetup(null, step + 1, true);

  const profile = normalizeProfile({ ...setupDraft, ready: true });
  const base = !state.plan.dayStarted && !state.plan.blocks.length ? { ...state.plan, windowSet: false } : state.plan;
  state = { ...state, profile, settings: { ...state.settings, focus: profile.focus }, plan: applyProfileWindow(base, profile) };
  setupDraft = null;
  persist();
  if (demoBackup) {
    closeDialog();
    render();
    announce("Setup preview complete.");
  } else {
    render();
    showDialog(`${heading("Your planner is ready", "Tell the planner what needs your time today. Your routines will appear in the review.")}`
      + `<div class="form-actions"><button class="button ghost" type="button" data-action="close">Later</button>
        <button type="button" class="button primary" data-action="plan-day">${icon("arrow")} Plan today</button></div>`);
  }
}

function rememberProviders(data) {
  providerOnline = Boolean(data && Array.isArray(data.providers));
  availableProviders = providerOnline ? data.providers : [];
  sessionProviders = providerOnline && Array.isArray(data.sessionProviders) ? data.sessionProviders : [];
}

function showConnections(trigger, fromSetup = false) {
  connectionsFromSetup = fromSetup;
  if (demoBackup) {
    showDialog(`${heading("Connections", "Set these up in your own planner when you’re ready.")}
      <section class="connection-section"><h3>Apple and Google calendars</h3>
        <p class="caption">Open Planner settings → Connections → Calendar accounts in the Mac app. Choose the calendars your planner should protect.</p></section>
      <section class="connection-section"><h3>OpenAI or Claude</h3>
        <p class="caption">Open Planner settings → Connections and choose a provider. You can still plan on this device or paste a daily report from your own assistant.</p></section>
      <div class="form-actions"><button type="button" class="button" data-action="setup-return">Back to setup</button></div>`, trigger);
    return;
  }
  const names = { openai: "OpenAI", anthropic: "Claude" };
  showDialog(`${heading("Connections")}${errors()}
    <section class="connection-section"><h3>Calendars</h3>
      <p class="caption">${native ? "Choose the Apple, Google, and other calendars synced to this Mac."
        : "Send a day to Google Calendar when connected, or download a calendar file for Apple Calendar and others."}</p>
      <div class="connection-buttons">${native ? `<button type="button" class="button" data-action="calendar-connect">${icon("calendar")} Calendar accounts</button>` : ""}
        ${state.plan.dayKey ? `<button type="button" class="button" data-action="calendar-publish">${icon("calendar")} Publish this day</button>` : ""}</div>
    </section>
    <section class="connection-section"><h3>AI provider</h3>
      <p class="caption">${providerOnline ? "An API key connects your provider account to this local session. Typing and on-device planning work without a connection."
        : "Start the local planner server to connect a provider. You can still draft on this device or bring a plan from your chat."}</p>
      ${providerOnline ? Object.entries(names).map(([id, label]) => `<details class="provider-detail">
        <summary>${label} <span class="caption">${availableProviders.includes(id) ? "Connected" : "Available to connect"}</span></summary>
        ${!availableProviders.includes(id) || sessionProviders.includes(id) ? `<form data-form="provider-connect" data-id="${id}" class="fields">
          <label>${label} API key<input type="password" name="key" required minlength="16" maxlength="512" autocomplete="off" spellcheck="false"></label>
          <div class="connection-buttons"><button type="submit" class="button primary">Verify key</button>
          ${sessionProviders.includes(id) ? `<button type="button" class="button" data-action="provider-disconnect" data-id="${id}">Disconnect</button>` : ""}</div>
        </form>` : '<p class="caption">Connected through the planner server configuration.</p>'}
      </details>`).join("") : ""}
    </section>
    <section class="connection-section"><h3>ChatGPT, Claude, or another assistant</h3>
      <p class="caption">Bring in a daily report or share your planning preferences with a chat you already use.</p>
      <button type="button" class="button" data-action="pair-ai">Pair an AI with this planner</button>
    </section>
    <div class="form-actions"><button type="button" class="button" data-action="${fromSetup ? "setup-return" : "close"}">${fromSetup ? "Back to setup" : "Close"}</button></div>`, trigger);
}

async function connectProvider(button, request) {
  button.disabled = true;
  try {
    let result;
    if (native) result = await native.postMessage({ action: "assistant-connect", request });
    else {
      const response = await fetch("/api/provider-session", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request),
      });
      result = await response.json();
      if (!response.ok) throw new Error(result.error);
    }
    rememberProviders(result);
    if (button.isConnected) showConnections(button, connectionsFromSetup);
    announce(request.action === "connect" ? "Provider connected." : "Provider disconnected.");
  } catch (error) {
    if (button.isConnected) setError(error.message || "The provider couldn’t verify the key. Check it and try again.");
  } finally {
    if (button.isConnected) button.disabled = false;
  }
}

function showPriorities(trigger) {
  const eligible = state.plan.blocks.filter(block => block.kind === "flex" && (block.priority || (!block.done && block.end > state.plan.now)));
  showDialog(`${heading("Today’s priorities", "Choose up to three outcomes.")}${errors()}${eligible.length
    ? `<form data-form="priorities" data-revision="${revision}" class="fields">
      ${eligible.map(block => `<label class="priority-choice"><input type="checkbox" name="priority" value="${escape(block.id)}"
        ${block.priority ? "checked" : ""}><span><strong>${escape(block.title)}</strong>
        <small>${block.done ? "Done" : rangeLabel(block.start, block.end)}</small></span></label>`).join("")}
      ${actions("Save priorities")}</form>`
    : `<p class="caption">Add a work block to your day, then choose its priority.</p>
      <div class="form-actions"><button class="button primary" type="button" data-action="plan-day">Plan today</button></div>`}`, trigger);
}

function savePriorities(form) {
  const ids = new Set(new FormData(form).getAll("priority"));
  if (ids.size > 3) return setError("Choose up to three priorities.");
  commit({ ...state.plan, blocks: state.plan.blocks.map(block => block.kind === "flex"
    ? { ...block, priority: ids.has(block.id) } : block) }, "Priorities saved.");
}

function reviewDailyDraft(source, trigger, agent) {
  const ids = new Set();
  const suffix = Date.now();
  dailyDraft = source.slice(0, 24).flatMap((task, index) => {
    const id = task.id || `day-${suffix}-${index}`;
    if (ids.has(id)) return [];
    ids.add(id);
    return [{ ...task, id }];
  });
  const remaining = state.plan.blocks.filter(block => block.kind === "flex" && block.priority).length;
  const priorities = new Set(suggestedPriorities(dailyDraft, state.profile, remaining));
  dailyDraft = dailyDraft.map(task => ({ ...task, priority: priorities.has(task.id) }));
  showDialog(`${heading("Review your day", "Check which outcomes come first and where you want room to breathe.")}${errors()}
    <form data-form="daily-plan" data-revision="${revision}">
      ${availabilityDetails(agent?.busyRanges)}
      <div class="routine-choices"><label class="check"><input type="checkbox" name="include-routines" checked> Protect my routines</label>
        <label class="check"><input type="checkbox" name="include-breaks" checked> Make room for breaks</label>
        ${habitsDue(state.profile, state.plan.dayKey).length ? '<label class="check"><input type="checkbox" name="include-habits" checked> Suggest my habits</label>' : ""}</div>
      ${dailyDraft.length ? `<div class="day-review-list">${taskReviewRows(dailyDraft)}</div>` : '<p class="caption">This draft uses your saved routines. Add a note if you’d like to plan work blocks too.</p>'}
      <div class="day-preview" data-day-preview></div>
      ${actions("Apply plan")}
    </form>`, trigger);
  bindAgentDraft(dialogBody.querySelector("[data-form='daily-plan']"), agent);
  showDailyPreview();
}

function readDailyDraft(form) {
  const data = new FormData(form);
  const tasks = [...form.querySelectorAll("[data-day-row]")].map(row => {
    const inputs = name => row.querySelector(`[name="${name}"]`);
    const task = dailyDraft[Number(row.dataset.dayRow)];
    const placement = inputs("placement").value;
    const area = inputs("area").value;
    return { ...task, title: inputs("title").value.trim(), area,
      time: inputs("time").value, minutes: Number(inputs("minutes").value),
      priority: inputs("priority").checked, skip: placement === "skip", park: placement === "park",
      protect: Boolean(task.protect && area === "personal"), confirmed: Boolean(inputs("confirmed")?.checked) };
  });
  const result = previewDailyPlan(planWithAgentAvailability(form), state.profile, tasks, state.settings,
    { routines: data.has("include-routines"), breaks: data.has("include-breaks"), habits: data.has("include-habits") });
  return { result, tasks, signature: JSON.stringify([result.additions, result.results, result.notices, result.error]) };
}

function showDailyPreview() {
  const form = dialogBody.querySelector('[data-form="daily-plan"]');
  if (!form) return;
  const { result, signature, tasks } = readDailyDraft(form);
  form.dataset.previewSignature = signature;
  const labels = { placed: "", park: "Inbox · ", existing: "", error: "" };
  [...form.querySelectorAll("[data-day-row]")].forEach((row, index) => {
    const outcome = result.results[tasks[index].id];
    const status = row.querySelector("[data-day-result]");
    status.textContent = outcome ? `${labels[outcome.state]}${outcome.reason}` : "Skipped";
    status.classList.toggle("needs-review", outcome?.state === "park" || outcome?.state === "error");
  });
  const additions = result.additions;
  form.querySelector("[data-day-preview]").innerHTML = `<h3>Proposed blocks</h3>
    ${additions.length ? `<ol>${additions.map(item => `<li><span>${rangeLabel(item.start, item.end)}</span>
      <strong>${escape(item.title)}</strong>${item.kind === "protected" ? '<small>Protected</small>' : item.priority ? '<small>Priority</small>' : ""}</li>`).join("")}</ol>`
      : '<p class="caption">No new blocks in this draft.</p>'}
    ${result.notices.map(note => `<p class="caption review-notice">${escape(note)}</p>`).join("")}
    ${result.error ? `<p class="conflict" role="status">${escape(result.error)}</p>` : ""}
    <p class="caption review-notice">Work stops at ${timeLabel(result.plan.stop)}. Existing commitments stay in place.</p>`;
  form.querySelector('[type="submit"]').disabled = Boolean(result.error);
}

function applyDailyDraft(form) {
  const { result, signature, tasks } = readDailyDraft(form);
  if (signature !== form.dataset.previewSignature) {
    showDailyPreview();
    return setError("The draft changed with the clock. Review the proposed times again.");
  }
  if (result.error) return setError(result.error);
  const profile = demoBackup ? state.profile : learnFromPlan(state.profile, tasks.filter(task => result.results[task.id]?.state === "placed"));
  if (Object.values(result.results).some(row => row.state === "park")) parkingOpen = true;
  commit(result.plan, "Day plan applied.", { profile });
  finishAgentDraft(form);
}

document.addEventListener("click", event => {
  const button = event.target.closest("button[data-action], button[data-view]");
  if (!button) return;
  const { action, id } = button.dataset;
  if (button.dataset.view) return changeView(button.dataset.view);

  switch (action) {
    case "settings": showSettings(button); break;
    case "day-review": showDayReview(button); break;
    case "backup": showBackup(button); break;
    case "backup-download": exportBackup(); break;
    case "backup-choose": chooseBackup(button); break;
    case "close": closeDialog(); break;
    case "repair": showRepair(button); break;
    case "assistant": showAssistant(button, { mode: state.plan.blocks.length ? "update" : "day" }); break;
    case "assistant-dictate": showAssistant(button, { mode: button.dataset.compose || "update", dictate: true }); break;
    case "plan-day": showAssistant(button, { mode: "day" }); break;
    case "morning-draft":
      reviewDailyDraft([...inboxDayTasks(state.plan), ...carryoverDayTasks(state.plan, state.days)], button);
      break;
    case "composer-mode":
      if (button.getAttribute("aria-pressed") !== "true") {
        showAssistant(button, { mode: button.dataset.compose, note: dialogBody.querySelector("#assistant-note").value });
      }
      break;
    case "voice-toggle": startDictation(); break;
    case "voice-cloud": startDictation("cloud"); break;
    case "setup": showSetup(button); break;
    case "setup-back": {
      const form = button.closest("form");
      readSetup(form);
      showSetup(button, Number(form.dataset.step) - 1, true);
      break;
    }
    case "setup-connections":
      readSetup(button.closest("form"));
      showConnections(button, true);
      break;
    case "setup-return": showSetup(button, setupProgress, true); break;
    case "reset-learning":
      readSetup(button.closest("form"));
      setupDraft = { ...setupDraft, learned: {} };
      showSetup(button, setupProgress, true);
      break;
    case "connections": showConnections(button); break;
    case "connections-back": showConnections(button, connectionsFromSetup); break;
    case "provider-disconnect": connectProvider(button, { provider: id, action: "disconnect" }); break;
    case "priorities": showPriorities(button); break;
    case "demo-welcome": showDemoWelcome(button); break;
    case "demo-begin": {
      const { sound } = state.settings;
      enterDemo();
      state.settings.sound = sound;
      demoStep = "start";
      closeDialog(false);
      toast.hidden = true;
      render();
      timerDock.querySelector(".timer-primary")?.focus({ preventScroll: true });
      break;
    }
    case "demo-hide-guide":
      demoStep = "off";
      closeDialog(false);
      renderDemoCoach();
      page.querySelector('[data-action="demo-welcome"]')?.focus({ preventScroll: true });
      break;
    case "demo-bell":
      if (demoBackup && state.timer) {
        expireTimer();
        showTimerCheck(button);
      }
      break;
    case "demo-extension": showTimerExtension(demoExtraMinutes, button); break;
    case "demo-sound":
      state.settings.sound = !state.settings.sound;
      button.setAttribute("aria-pressed", String(state.settings.sound));
      button.textContent = state.settings.sound ? "Sound on" : "Sound off";
      if (state.settings.sound) {
        focusAudio();
        feedback("move");
      }
      break;
    case "demo-exit-setup":
      changeView("today");
      showSetup(document.querySelector('[data-view="today"]'));
      break;
    case "demo-example":
      demoAdvance("capturing");
      showAssistant(button, { note: "Mark the reminder urgent." });
      break;
    case "demo-morning":
    case "demo-now":
    case "demo-evening": {
      const scroll = page.querySelector(".demo-scroll");
      const marker = scroll?.querySelector(".now-line");
      if (scroll) scroll.scrollTo({
        top: action === "demo-now" ? Math.max(0, (marker?.offsetTop || 0) - 100) : action === "demo-evening" ? scroll.scrollHeight : 0,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
      break;
    }
    case "copy-assistant": copyAssistantPrompt(button); break;
    case "pair-ai": showPairAI(button); break;
    case "agent": showAgent(button); break;
    case "agent-refresh": refreshAgent(button.form); break;
    case "agent-stop": refreshAgent(button.form, "stop"); break;
    case "agent-review": reviewAgent(button); break;
    case "agent-copy": copyAgentConfig(button); break;
    case "open-moment": showOpenMoment(Number(button.dataset.start), Number(button.dataset.end), button); break;
    case "demo-moments": showDemoMoments(button); break;
    case "calendar-connect": calendarSetup(button); break;
    case "calendar-authorize": connectCalendar(button); break;
    case "calendar-publish": showCalendarPublish(button); break;
    case "publish-connect": loadPublishDestinations(button); break;
    case "publish-back": showCalendarPublish(button, publication?.target.id); break;
    case "calendar-export": exportCalendarDay(); break;
    case "day-back": switchDay(nextDayKey(planKey(), -1)); break;
    case "day-next": switchDay(nextDayKey(planKey(), 1)); break;
    case "day-today": switchDay(localDayKey()); break;
    case "send-tomorrow":
      reviewUpdate([{ action: "tomorrow", id, title: "", time: "", minutes: state.settings.focus, category: "client", urgent: false }], button);
      break;
    case "remove-block": {
      const block = state.plan.blocks.find(item => item.id === id && item.kind === "flex" && !item.done);
      if (block) showDialog(`${heading("Remove block?", block.title)}
        <div class="form-actions"><button class="button ghost" type="button" data-action="close">Cancel</button>
        <button class="button primary" type="button" data-action="confirm-remove" data-id="${escape(id)}">Remove block</button></div>`, button);
      break;
    }
    case "confirm-remove": finishBlock(id, "remove"); break;
    case "block": showBlock(id, button); break;
    case "edit-task": showEditTask(id, button); break;
    case "place-task": showPlaceTask(id, button); break;
    case "done":
    case "defer": finishBlock(id, action); break;
    case "lock-block":
    case "unlock-block": {
      const locked = action === "lock-block";
      const result = setBlockLock(state.plan, id, locked);
      if (result.error) setError(result.error);
      else commit(result.plan, locked ? "Block protected." : "Block unlocked.");
      break;
    }
    case "undo": undo(); break;
    case "dismiss-toast": toast.hidden = true; break;
    case "reset-sample": {
      const form = button.closest("form");
      if (form.reportValidity()) updateSettings(form, true);
      break;
    }
    case "toggle-list":
      listView = !listView;
      render();
      restoreFocus(button);
      break;
    case "snap":
      state.settings = { ...state.settings, snap: !state.settings.snap };
      revision++;
      persist();
      render();
      restoreFocus(button);
      announce(state.settings.snap ? "Quarter-hour snap on." : "Quarter-hour snap off.");
      break;
    case "dictate": {
      document.querySelector("#note").focus();
      notify("Use your keyboard’s mic or your device’s dictation shortcut.", { keep: true });
      break;
    }
    case "focus-capture": document.querySelector("#note").focus(); break;
    case "starter": startTimer(id, 10); break;
    case "start-block": startTimer(id); break;
    case "pause-timer": pauseTimer(true); break;
    case "resume-timer": resumeTimer(); break;
    case "timer-check":
      pauseTimer();
      showTimerCheck(button);
      break;
    case "timer-done": finishBlock(id, "done"); break;
    case "timer-clear":
      closeDialog();
      clearTimer();
      if (demoBackup && ["choose", "repair"].includes(demoStep)) {
        demoStep = "capture";
        renderDemoCoach();
        page.querySelector("#demo-coach .button")?.focus({ preventScroll: true });
      }
      break;
    case "timer-extend": showTimerExtension(Number(button.dataset.minutes), button); break;
  }
});

document.addEventListener("submit", event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (form.dataset.revision && Number(form.dataset.revision) !== revision) {
    setError("The plan changed in another tab. Reopen this preview to review the latest plan.");
    return;
  }
  const id = form.dataset.id;
  switch (form.dataset.form) {
    case "capture": showCapture(event.submitter || document.activeElement); break;
    case "save-capture": saveCapture(form); break;
    case "edit-task": saveEdit(form); break;
    case "settings": updateSettings(form); break;
    case "restore-backup": restoreBackup(); break;
    case "preview-backup":
      try { showBackupPreview(form.elements.backup.value); } catch (error) { setError(error.message); }
      break;
    case "agent-share":
      syncPlanClock();
      refreshAgent(form, "share", { context: assistantContext(form.elements.mode.value) });
      break;
    case "review-availability":
      commit(planWithAgentAvailability(form), "Busy times updated.");
      finishAgentDraft(form);
      break;
    case "calendar-publish-preview": previewCalendarPublication(form); break;
    case "calendar-publish-confirm": applyCalendarPublication(form); break;
    case "profile-setup": saveSetup(form); break;
    case "provider-connect": {
      const data = new FormData(form);
      const input = form.querySelector('[name="key"]');
      input.value = "";
      connectProvider(form.querySelector('[type="submit"]'), { provider: id, action: "connect", key: String(data.get("key")).trim() });
      break;
    }
    case "priorities": savePriorities(form); break;
    case "daily-plan": applyDailyDraft(form); break;
    case "calendar-selection":
      state.settings = { ...state.settings, calendarIDs: new FormData(form).getAll("calendar-id") };
      persist();
      showConnections(null, connectionsFromSetup);
      refreshCalendar();
      break;
    case "repair": applyRepair(form); break;
    case "assistant": generateUpdate(form); break;
    case "assistant-import": {
      const data = new FormData(form);
      const raw = String(data.get("update")).trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
      if (!raw.startsWith("{")) {
        if (form.hasAttribute("data-pair")) setError("Paste the JSON draft from your chat, including its date and changes.");
        else reviewDailyDraft(readDayNotes(raw, state.profile, state.settings));
        break;
      }
      try {
        const prepared = readPairedDraft(raw, state.plan.dayKey || state.plan.date, form.hasAttribute("data-pair") ? data.get("compose") : null);
        reviewPreparedDraft(prepared.changes, prepared.mode || data.get("compose") || form.dataset.compose);
      } catch (error) {
        setError(error instanceof SyntaxError ? "Paste the complete JSON draft from your chat." : error.message);
      }
      break;
    }
    case "open-moment": {
      const data = new FormData(form);
      syncPlanClock();
      const result = addOpenMoment(state.plan, { start: Number(form.dataset.start), end: Number(form.dataset.end) },
        data.get("moment"), Number(data.get("minutes")));
      if (result.error) setError(result.error);
      else commit(result.plan, "Moment added to your day.", { feedback: "move" });
      break;
    }
    case "apply-update": applyUpdate(form); break;
    case "place-task": {
      const result = scheduleTask(state.plan, id, state.settings);
      if (result.error) setError(result.error);
      else commit(result.plan, "Task added to the timeline.", { feedback: "move" });
      break;
    }
    case "move": {
      const start = parseTime(new FormData(form).get("start"));
      const result = moveBlock(state.plan, id, start, state.settings);
      if (result.error) setError(result.error);
      else if (result.plan.blocks.find(block => block.id === id).start === state.plan.blocks.find(block => block.id === id).start) {
        setError("Choose a different time for this block.");
      } else commit(result.plan, "Block moved.", { feedback: "move" });
      break;
    }
  }
});

document.addEventListener("input", event => {
  if (event.target.id === "note") draft = event.target.value;
  if (event.target.closest('[data-form="repair"]') && event.target.name !== "accept-conflicts") updatePreview();
  if (event.target.closest('[data-form="apply-update"]')) showUpdatePreview();
  if (event.target.closest('[data-form="daily-plan"]')) showDailyPreview();
});

document.addEventListener("change", event => {
  if (event.target.matches("[data-backup-file]")) readBackupFile(event.target);
  if (event.target.name === "moment") syncMomentLengths();
  if (event.target.name === "compose" && event.target.form?.hasAttribute("data-pair")) {
    const pair = event.target.form;
    pair.querySelector("[data-prompt-copy]").value = pairedPrompt(assistantContext(event.target.value));
    pair.querySelector("[data-action='copy-assistant']").textContent = "Copy planner prompt";
  }
  if (event.target.name === "accept-conflicts") {
    dialogBody.querySelector("[data-preview-button]").disabled = !event.target.checked;
  }
  if (event.target.name === "scenario") {
    const form = event.target.form;
    const scenario = event.target.value;
    form.querySelector("[data-clock-setting]").hidden = scenario === "live";
    form.querySelector("[data-stop-setting]").hidden = scenario !== "live";
    form.elements.now.value = clockValue(scenario === "live" ? liveMinute() : scenarios[scenario].now);
  }
  if (event.target.name === "provider") {
    const note = event.target.form.querySelector("[data-provider-note]");
    if (note) note.hidden = event.target.value === "local";
  }
  if (event.target.name === "area") syncSetupChoices();
  if (event.target.name === "lightWeekend") event.target.form.querySelector("[data-weekend-fields]").hidden = !event.target.checked;
});

dialog.addEventListener("cancel", event => {
  event.preventDefault();
  closeDialog();
});

function clearDrag() {
  drag?.node.classList.remove("lifted");
  const marker = document.querySelector(".drop-marker");
  if (marker) marker.hidden = true;
  drag = null;
}

page.addEventListener("dragstart", event => {
  const node = event.target.closest('.block[draggable="true"]');
  if (!node) return;
  const block = state.plan.blocks.find(item => item.id === node.dataset.id);
  drag = { node, block, offset: event.clientY - node.getBoundingClientRect().top };
  event.dataTransfer.setData("text/plain", block.id);
  event.dataTransfer.effectAllowed = "move";
  requestAnimationFrame(() => { if (drag?.node === node) node.classList.add("lifted"); });
});

function dragMinute(event, ruler) {
  const minuteHeight = parseFloat(getComputedStyle(ruler).getPropertyValue("--minute"));
  return snapTime(boardStart(state.plan) + Math.round((event.clientY - ruler.getBoundingClientRect().top - drag.offset) / minuteHeight), state.settings);
}

page.addEventListener("dragover", event => {
  const ruler = event.target.closest(".ruler");
  if (!drag || !ruler) return;
  event.preventDefault();
  const start = dragMinute(event, ruler);
  const result = moveBlock(state.plan, drag.block.id, start, state.settings);
  const marker = ruler.querySelector(".drop-marker");
  marker.hidden = false;
  marker.classList.toggle("invalid", Boolean(result.error));
  const lastMinute = Math.max(0, state.plan.stop - boardStart(state.plan) - (drag.block.end - drag.block.start));
  marker.style.setProperty("--at", Math.min(lastMinute, Math.max(0, start - boardStart(state.plan))));
  marker.style.setProperty("--duration", drag.block.end - drag.block.start);
  event.dataTransfer.dropEffect = result.error ? "none" : "move";
});

page.addEventListener("dragleave", event => {
  const ruler = event.target.closest(".ruler");
  if (ruler && !ruler.contains(event.relatedTarget)) ruler.querySelector(".drop-marker").hidden = true;
});

page.addEventListener("drop", event => {
  const ruler = event.target.closest(".ruler");
  if (!drag || !ruler) return;
  event.preventDefault();
  const start = dragMinute(event, ruler);
  const { block } = drag;
  clearDrag();
  if (start === block.start) return;
  const result = moveBlock(state.plan, block.id, start, state.settings);
  if (result.error) return notify(result.error);
  commit(result.plan, "Block snapped into place.", { feedback: "move", restore: false });
});

page.addEventListener("dragend", clearDrag);

window.addEventListener("storage", event => {
  if (event.key !== key) return;
  if (demoBackup) {
    demoBackup = load();
    return;
  }
  clearDrag();
  state = load();
  revision++;
  if (dialog.open) {
    closeDialog();
    notify("Plan updated in the other view.");
  } else {
    toast.hidden = true;
  }
  render();
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    tick();
    refreshCalendar();
  }
});
window.addEventListener("planner-calendar-change", refreshCalendar);
function refreshProviders() {
  if (!native && !serverAssistant) return Promise.resolve();
  const response = native ? native.postMessage({ action: "assistant-providers" })
    : fetch("/api/providers").then(response => response.ok ? response.json() : null);
  return response.then(rememberProviders).catch(() => rememberProviders(null));
}
if (view === "demo") enterDemo();
refreshProviders();
window.setInterval(tick, 350);
render();
if (view === "demo") showDemoWelcome(document.querySelector('[data-view="demo"]'));
refreshCalendar();
scheduleUpcomingAlerts();
