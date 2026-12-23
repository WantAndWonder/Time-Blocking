import { habitTypes, workAreas, routineTypes, suggestedMinutes } from "./planning.mjs";

const journeyEscape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

const guidePanels = {
  start: [1, "Start the agenda", "Press Start block. The clock counts down while the block fills from the top."],
  pause: [1, "Pause for a moment", "Press Pause. The countdown and the fill in the block hold in place."],
  resume: [1, "Pick up where you left off", "Press Resume to keep the time you’ve already spent."],
  wait: [1, "Try the end-of-block bell", "Skip ahead to see what the planner asks when time is up.", "demo-bell", "Skip to the bell", "clock"],
  choose: [2, "Finish or ask for more time", "Try +30 min to see how the rest of the day can move.", "timer-check", "See finish choices", "clock"],
  repair: [2, "Review what moves", "Check the proposed times before applying. The volunteer briefing stays at 2:15 PM.", "demo-extension", "Reopen the repair", "repair"],
  undo: [3, "Put the plan back", "Undo your last change to see the original times return.", "undo", "Undo", "repair"],
  capture: [4, "Try a quick update", "Mark the reminder urgent.", "demo-example", "Open the sample update", "mic"],
  review: [4, "Approve the update", "Check the draft, then apply it to the demo calendar.", "demo-example", "Reopen the sample update", "mic"],
};

const guideTransitions = {
  start: { started: "pause" },
  pause: { paused: "resume", finishing: "choose" },
  resume: { resumed: "wait", finishing: "choose" },
  wait: { finishing: "choose" },
  choose: { extending: "repair", completed: "undo" },
  repair: { repaired: "undo", finishing: "choose", completed: "undo" },
  undo: { undone: "capture" },
  capture: { capturing: "review", updated: "complete" },
  review: { updated: "complete" },
};

export function advanceDemoGuide(step, event) {
  return guideTransitions[step]?.[event] || step;
}

export function walkThroughMarkup(step, icon) {
  const stage = guidePanels[step];
  if (!stage) return "";
  const [number, title, note, action, label, symbol] = stage;
  return `<aside class="guide-popup" data-guide-chapter="${number}" aria-labelledby="guide-title">
    <div class="guide-popup-top"><span>Step ${number} of 4</span><div class="guide-steps" aria-hidden="true">
      ${[1, 2, 3, 4].map(index => `<i${index <= number ? ' class="complete"' : ""}></i>`).join("")}</div>
      <button type="button" class="icon-button" data-action="demo-hide-guide" aria-label="Hide walkthrough">${icon("close")}</button></div>
    <h2 id="guide-title">${title}</h2>${step === "capture"
      ? `<blockquote class="sample-quote"><p><span aria-hidden="true" class="quote-open">“</span>${note}<span aria-hidden="true" class="quote-close">”</span></p></blockquote>`
      : `<p>${note}</p>`}
    ${action ? `<button type="button" class="button primary" data-action="${action}">${icon(symbol)}${label}</button>` : ""}
  </aside>`;
}

export function guideHint(step) {
  const stage = guidePanels[step];
  if (!stage) return "";
  return `<aside class="guide-hint" aria-label="Walkthrough tip"><strong>${stage[1]}</strong><p>${stage[2]}</p></aside>`;
}

const setupNames = ["Your work", "Your routines", "Your assistant"];

export function setupHeading(step) {
  return setupNames[step];
}

function setupField(label, name, type, value, bounds = "") {
  return `<label>${label}<input name="${name}" type="${type}" value="${journeyEscape(value)}" ${bounds}></label>`;
}

function profileChoice(id, text, checked) {
  return `<label class="check"><input type="checkbox" name="${id}"${checked ? " checked" : ""}> ${text}</label>`;
}

export function setupForm(step, profile, providers, icon, trial = false) {
  const selected = (value, target) => value === target ? " selected" : "";
  const steps = `<ol class="setup-steps" aria-label="Setup progress">${setupNames.map((name, index) =>
    `<li${index === step ? ' aria-current="step"' : ""}><span>${index + 1}</span><span>${name}</span></li>`).join("")}</ol>`;
  const work = () => `
    <fieldset class="setup-group"><legend>What kind of work do you make time for?</legend>
    <div class="work-choices">${Object.entries(workAreas).map(([id, area]) =>
      `<label><input type="checkbox" name="area" value="${id}"${profile.areas.includes(id) ? " checked" : ""}><span>${area.label}</span></label>`).join("")}</div></fieldset>
    <details class="setup-group project-names"><summary>Project names to recognize</summary>
      <p class="caption">Optional. Add names you often say when planning, separated by commas.</p>
      ${Object.entries(workAreas).map(([id, area]) => `<div data-project-area="${id}"${profile.areas.includes(id) ? "" : " hidden"}>${setupField(area.label, `projects-${id}`, "text", profile.projects[id]?.join(", ") || "", 'maxlength="240"')}</div>`).join("")}
    </details>
    <fieldset class="setup-group"><legend>When the day gets tight, what usually comes first?</legend>
      <div class="priority-fields">${["First", "Second", "Third"].map((rank, index) =>
        `<label>${rank}<select name="rank-${index}"><option value="">No preference</option>
        ${Object.entries(workAreas).map(([id, area]) => `<option value="${id}"${selected(profile.order[index], id)}>${area.label}</option>`).join("")}</select></label>`).join("")}</div>
      <p class="caption">Deadlines and fixed commitments still shape the plan. Choose up to three outcomes each day.</p>
    </fieldset>`;
  const routines = () => `
    <fieldset class="setup-group"><legend>When do you want to work?</legend>
    <div class="pair">${setupField("Weekday start", "start", "time", profile.start, "required")}${setupField("Weekday stop", "stop", "time", profile.stop, "required")}</div>
    ${profileChoice("lightWeekend", "Keep weekends lighter", profile.lightWeekend)}
    <div class="pair" data-weekend-fields${profile.lightWeekend ? "" : " hidden"}>
      ${setupField("Weekend start", "weekendStart", "time", profile.weekendStart)}${setupField("Weekend stop", "weekendStop", "time", profile.weekendStop)}
    </div></fieldset>
    <fieldset class="setup-group"><legend>What time should stay yours?</legend>
    <div class="routine-rows">${Object.entries(routineTypes).map(([id, routine]) => {
        const choice = profile.routines[id];
        return `<div class="routine-row"><label class="check"><input type="checkbox" name="${id}-enabled"${choice.enabled ? " checked" : ""}> ${routine.title}</label>
        <div class="routine-options">
          ${setupField("At", `${id}-time`, "time", choice.time)}
          ${setupField("Minutes", `${id}-minutes`, "number", choice.minutes, 'min="5" max="180"')}
          <label>Repeat<select name="${id}-days">
            <option value="daily"${selected(choice.days, "daily")}>Daily</option>
            <option value="weekdays"${selected(choice.days, "weekdays")}>Weekdays</option>
            <option value="weekends"${selected(choice.days, "weekends")}>Weekends</option>
          </select></label>
        </div></div>`;
      }).join("")}</div></fieldset>
    <fieldset class="setup-group"><legend>How long can you focus before a break?</legend>
    <div class="pair">${setupField("Focus block (min)", "focus", "number", profile.focus, 'min="10" max="240" required')}
      <label>Break after<select name="breakAfter">
        ${[[45, "45 minutes"], [60, "60 minutes"], [90, "90 minutes"], [120, "2 hours"], [0, "No automatic breaks"]].map(([id, label]) =>
          `<option value="${id}"${selected(profile.breakAfter, id)}>${label}</option>`).join("")}</select></label></div>
      ${setupField("Break length (min)", "breakMinutes", "number", profile.breakMinutes, 'min="5" max="45" required')}</fieldset>
    <details class="setup-group habit-settings">
      <summary>Optional habits</summary>
      <p class="caption">The planner suggests these when they fit around the day’s work.</p>
      ${Object.entries(habitTypes).map(([id, habit]) => {
        const choice = profile.habits[id];
        return `<div class="habit-settings-row"><strong>${habit.title}</strong>
          <label>Repeat<select name="habit-${id}-frequency" aria-label="${habit.title} frequency">
            <option value="off"${selected(choice.frequency, "off")}>Off</option>
            <option value="daily"${selected(choice.frequency, "daily")}>Daily</option>
            <option value="alternate"${selected(choice.frequency, "alternate")}>Every other day</option>
          </select></label><label>Length<select name="habit-${id}-minutes" aria-label="${habit.title} length">
            <option value="15"${selected(choice.minutes, 15)}>15 min</option>
            <option value="30"${selected(choice.minutes, 30)}>30 min</option>
          </select></label></div>`;
      }).join("")}
    </details>`;
  const assistant = () => `
    <fieldset class="setup-group"><legend>Who should draft your plan?</legend>
      <label class="sr-only" for="setup-provider">Planning assistant</label>
      <select id="setup-provider" name="provider">
        <option value="local"${selected(profile.provider, "local")}>On this device</option>
        ${providers.includes("openai") ? `<option value="openai"${selected(profile.provider, "openai")}>OpenAI</option>` : ""}
        ${providers.includes("anthropic") ? `<option value="anthropic"${selected(profile.provider, "anthropic")}>Claude</option>` : ""}
      </select>
      ${trial ? '<button class="button" type="button" data-action="setup-connections">Preview connections</button>' :
        `<button class="button" type="button" data-action="setup-connections">${icon("settings")} Connections</button>`}
    </fieldset>
    <fieldset class="setup-group"><legend>What should the assistant remember?</legend>
      <label class="sr-only" for="setup-notes">Planning preferences</label>
      <textarea id="setup-notes" name="notes" maxlength="500" placeholder="Group short tasks together when there’s room.">${journeyEscape(profile.notes)}</textarea>
      ${profileChoice("learn", "Learn block lengths from my approved edits", profile.learn)}
      ${profileChoice("morningDraft", "Offer a morning draft from my routines and unfinished work", profile.morningDraft)}
      ${profile.learn && Object.entries(profile.learned).some(([, value]) => value.count >= 2) ?
        `<p class="caption">Learned preferences: ${Object.keys(profile.learned).filter(id => profile.learned[id].count >= 2)
          .map(id => `${workAreas[id].label}, ${suggestedMinutes(profile, id)} min`).join(" · ")}.</p>
          <button type="button" class="text-button" data-action="reset-learning">Clear learned lengths</button>` : ""}
    </fieldset>`;
  return `${steps}<p class="form-error" data-error role="alert" hidden></p>
    <form class="fields setup-form" data-form="profile-setup" data-step="${step}">
      ${[work, routines, assistant][step]()}
      <div class="form-actions">
        <button type="button" class="button ghost" data-action="${step ? "setup-back" : "close"}">${step ? "Back" : "Cancel"}</button>
        <button type="submit" class="button primary">${step === 2 ? (trial ? "Finish preview" : "Save my setup") : "Continue"} ${icon("arrow")}</button>
      </div>
    </form>`;
}

export function captureControls(icon, cloud, native) {
  return `<div class="voice-row" data-voice-controls>
    <button type="button" class="button voice-button" data-action="voice-toggle">${icon("mic")} <span>Dictate</span></button>
    <p class="voice-status caption" data-voice-status role="status">${native ? "Speech is processed on this Mac." : "Your browser may use its speech service."}</p>
  </div>
  ${cloud ? `<details class="recording-option">
    <summary>Record with OpenAI instead</summary>
    <p class="caption">When you stop, this recording is sent to OpenAI for transcription.</p>
    <button type="button" class="button" data-action="voice-cloud">${icon("mic")} Record with OpenAI</button>
  </details>` : ""}`;
}

export function taskReviewRows(items) {
  const esc = journeyEscape;
  return items.map((item, index) => `<fieldset class="day-review-row" data-day-row="${index}">
    <legend class="sr-only">Task ${index + 1}</legend>
    <div class="review-task-head">
      ${setupField('<span class="sr-only">Task title</span>', "title", "text", item.title, 'maxlength="140"')}
      <label class="check review-priority"><input type="checkbox" name="priority"${item.priority ? " checked" : ""}
        aria-label="Make ${esc(item.title)} a priority"> Priority</label>
    </div>
    <div class="review-task-fields">
      <label>Work type<select name="area">${Object.entries(workAreas).map(([id, area]) =>
        `<option value="${id}"${item.area === id ? " selected" : ""}>${area.label}</option>`).join("")}</select></label>
      ${setupField("Minutes", "minutes", "number", item.minutes, 'min="1" max="360"')}
      ${setupField("Start", "time", "time", item.time)}
      <label>Include<select name="placement">
        <option value="place">Find time</option><option value="park">Keep in inbox</option><option value="skip">Skip for today</option>
      </select></label>
    </div>
    ${item.waiting || item.uncertain || item.coordination || item.possibleMeeting
      ? '<label class="check review-confirm"><input type="checkbox" name="confirmed"> Confirm this can go on today’s plan</label>' : ""}
    ${item.reason ? `<p class="caption">${esc(item.reason)}</p>` : ""}
    <p class="caption review-outcome" data-day-result></p>
  </fieldset>`).join("");
}
