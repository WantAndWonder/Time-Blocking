import { dayOrdinal } from "./day.mjs";

export function publicationSource(storage) {
  const key = "time-blocking-standalone-calendar-source";
  const previous = storage.getItem(key);
  if (/^[a-f\d]{32}$/.test(previous || "")) return previous;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  storage.setItem(key, id);
  if (storage.getItem(key) !== id) throw new Error("Allow local storage before publishing, so updates can find your calendar copies.");
  return id;
}

function publicationTime(day, minute) {
  if (!Number.isInteger(minute) || minute < 0 || minute > 1440) throw new Error("A block has an invalid time.");
  const [year, month, date] = day.split("-").map(Number);
  const time = new Date(year, month - 1, date, 0, minute);
  if (minute < 1440 && time.getHours() * 60 + time.getMinutes() !== minute) {
    throw new Error("A block crosses a clock change. Move it to a time that exists on that day.");
  }
  return time.getTime();
}

export function publishableDay(plan) {
  const date = plan.dayKey;
  if (plan.scenario !== "live" || dayOrdinal(date) == null) throw new Error("Open a live day to publish.");
  const blocks = plan.blocks.map(block => {
    const title = String(block.title || "").trim();
    if (!title || typeof block.id !== "string" || !block.id.trim() || block.id.length > 200) {
      throw new Error("A block needs a title and a valid identifier.");
    }
    const start = publicationTime(date, block.start);
    const end = publicationTime(date, block.end);
    if (end <= start) throw new Error("A block needs to end after it starts.");
    return { key: block.id, title: title.slice(0, 240), start, end };
  }).sort((a, b) => a.start - b.start || a.key.localeCompare(b.key));
  if (blocks.some((block, index) => index && blocks[index - 1].end > block.start)) {
    throw new Error("Resolve overlapping planner blocks before publishing.");
  }
  return blocks;
}

export function publicationDiff(desired, remote) {
  const byKey = new Map(remote.map(row => [row.key, row]));
  if (byKey.size !== remote.length || new Set(desired.map(row => row.key)).size !== desired.length) {
    throw new Error("Duplicate planner copies were found. Check the destination calendar before updating.");
  }
  const updates = [];
  for (const wanted of desired) {
    const previous = byKey.get(wanted.key);
    byKey.delete(wanted.key);
    if (!previous) updates.push({ type: "create", wanted });
    else if (wanted.title !== previous.title || wanted.start !== previous.start || wanted.end !== previous.end) {
      updates.push({ type: "update", wanted, previous });
    }
  }
  for (const previous of byKey.values()) updates.push({ type: "remove", previous });
  if (updates.some(change => change.previous?.locked)) {
    throw new Error("One of the planner copies is now a meeting or recurring event. Edit that copy in your calendar before publishing.");
  }
  return updates;
}

export function publicationFingerprint(events) {
  return JSON.stringify([...events].sort((a, b) => a.key.localeCompare(b.key))
    .map(({ key, id, title, start, end, version, locked }) => [key, id, title, start, end, version, locked]));
}

function foldCalendarLine(line) {
  const encoder = new TextEncoder();
  const rows = [];
  let row = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      rows.push(row);
      row = " ";
      size = 1;
    }
    row += char;
    size += bytes;
  }
  rows.push(row);
  return rows.join("\r\n");
}

function calendarDate(value) {
  return new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function calendarText(value) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

function calendarUID(source, date, key) {
  const suffix = Array.from(new TextEncoder().encode(key), byte => byte.toString(16).padStart(2, "0")).join("");
  return `${source}-${date}-${suffix}@time-blocking.invalid`;
}

export function calendarFile(date, source, desired, now = Date.now()) {
  const events = desired.flatMap(block => [
    "BEGIN:VEVENT", `UID:${calendarUID(source, date, block.key)}`, `DTSTAMP:${calendarDate(now)}`,
    `DTSTART:${calendarDate(block.start)}`, `DTEND:${calendarDate(block.end)}`,
    `SUMMARY:${calendarText(block.title)}`, "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Time Blocking//Planner//EN",
    "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].map(foldCalendarLine).join("\r\n") + "\r\n";
}

const googleScopes = [
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.owned",
];
const googleBase = "https://www.googleapis.com/calendar/v3";

export function googleToken(clientId) {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new Error("Google Calendar connection was closed or unavailable."));
    const oauth = window.google?.accounts?.oauth2;
    if (!oauth) return failed();
    try {
      const client = oauth.initTokenClient({
        client_id: clientId, scope: googleScopes.join(" "), error_callback: failed,
        callback: result => {
          if (result.error || !result.access_token || !oauth.hasGrantedAllScopes(result, ...googleScopes)) return failed();
          resolve({ value: result.access_token, expires: Date.now() + Number(result.expires_in || 300) * 1000 });
        },
      });
      client.requestAccessToken();
    } catch {
      failed();
    }
  });
}

function googleFailure(status) {
  if (status === 401 || status === 403) return "Google Calendar needs permission again. Reconnect and check the preview.";
  if (status === 409 || status === 412) return "The destination changed. Review the latest preview before trying again.";
  if (status === 429) return "Google Calendar is busy. Wait a moment and review the preview again.";
  return "Google Calendar couldn’t finish this request. Check the latest preview before trying again.";
}

async function googleRequest(token, path, options = {}, fetcher = fetch) {
  if (!token || token.expires < Date.now()) throw new Error(googleFailure(401));
  const response = await fetcher(`${googleBase}${path}`, {
    ...options, headers: { Authorization: `Bearer ${token.value}`, ...options.headers },
  });
  if (!response.ok) {
    const error = new Error(googleFailure(response.status));
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function googlePages(token, path, filters, fetcher) {
  const rows = [];
  const visited = new Set();
  let tokenPage;
  do {
    const params = new URLSearchParams(filters);
    if (tokenPage) params.set("pageToken", tokenPage);
    const page = await googleRequest(token, `${path}?${params}`, {}, fetcher);
    rows.push(...(page.items || []));
    tokenPage = page.nextPageToken;
    if (tokenPage && visited.has(tokenPage)) throw new Error("Google returned an incomplete list. Try again.");
    if (tokenPage) visited.add(tokenPage);
  } while (tokenPage);
  return rows;
}

export async function googleCalendars(token, fetcher) {
  const calendars = await googlePages(token, "/users/me/calendarList", { maxResults: "250" }, fetcher);
  return calendars.filter(calendar => calendar.accessRole === "owner" && !calendar.deleted)
    .map(calendar => ({ id: calendar.id, title: calendar.summaryOverride || calendar.summary || calendar.id,
      account: calendar.primary ? calendar.id : "Google Calendar", provider: "google" }));
}

function googleEventsPath(calendar) {
  return `/calendars/${encodeURIComponent(calendar)}/events`;
}

export async function googleCalendarCopies(token, calendar, source, date, fetcher) {
  const tag = `${source}:${date}`;
  const items = await googlePages(token, googleEventsPath(calendar),
    { maxResults: "250", privateExtendedProperty: `tbDay=${tag}` }, fetcher);
  return items.filter(event => event.status !== "cancelled" && event.extendedProperties?.private?.tbDay === tag &&
    typeof event.extendedProperties.private.tbBlock === "string")
    .map(event => ({
      id: event.id, key: event.extendedProperties.private.tbBlock, title: event.summary || "",
      start: Date.parse(event.start?.dateTime), end: Date.parse(event.end?.dateTime), version: event.etag,
      locked: Boolean(event.recurringEventId || event.recurrence?.length || event.attendees?.length || !event.etag ||
        !event.start?.dateTime || !event.end?.dateTime),
    }));
}

export async function checkGoogleAvailability(token, calendar, source, date, changes, fetcher) {
  const additions = changes.flatMap(change => change.wanted ? [change.wanted] : []);
  if (!additions.length) return;
  const tag = `${source}:${date}`;
  const calendarEvents = await googlePages(token, googleEventsPath(calendar), {
    timeMin: new Date(publicationTime(date, 0)).toISOString(), timeMax: new Date(publicationTime(date, 1440)).toISOString(),
    singleEvents: "true", showDeleted: "false", maxResults: "250",
  }, fetcher);
  const occupied = calendarEvents.filter(event => event.status !== "cancelled" && event.transparency !== "transparent" &&
    !event.attendees?.some(attendee => attendee.self && attendee.responseStatus === "declined") &&
    event.extendedProperties?.private?.tbDay !== tag && event.start?.dateTime && event.end?.dateTime)
    .map(event => ({ start: Date.parse(event.start.dateTime), end: Date.parse(event.end.dateTime) }));
  const conflict = additions.find(block => occupied.some(event => event.start < block.end && event.end > block.start));
  if (conflict) throw new Error(`${conflict.title} overlaps a busy event on this Google calendar. Move the block or choose another calendar.`);
}

async function googleEventID(source, date, key, salt = "") {
  const data = new TextEncoder().encode(JSON.stringify([source, date, key, salt]));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return "tb" + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function publishToGoogle(token, calendar, source, date, preview, fetcher) {
  const base = googleEventsPath(calendar);
  const current = await googleCalendarCopies(token, calendar, source, date, fetcher);
  if (publicationFingerprint(current) !== publicationFingerprint(preview.remote)) throw new Error(googleFailure(412));
  const changes = publicationDiff(preview.desired, current);
  await checkGoogleAvailability(token, calendar, source, date, changes, fetcher);
  let applied = 0;
  try {
    for (const { type, wanted, previous } of changes) {
      if (type === "remove") {
        await googleRequest(token, `${base}/${encodeURIComponent(previous.id)}`, {
          method: "DELETE", headers: { "If-Match": previous.version },
        }, fetcher);
      } else {
        const payload = {
          summary: wanted.title, start: { dateTime: new Date(wanted.start).toISOString() },
          end: { dateTime: new Date(wanted.end).toISOString() },
        };
        const insert = id => googleRequest(token, base, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload, id, extendedProperties: { private: { tbDay: `${source}:${date}`, tbBlock: wanted.key } },
          }),
        }, fetcher);
        if (type === "create") {
          const id = await googleEventID(source, date, wanted.key);
          try {
            await insert(id);
          } catch (error) {
            if (error.status !== 409) throw error;
            let deleted = false;
            try {
              const found = await googleRequest(token, `${base}/${id}`, {}, fetcher);
              deleted = found?.status === "cancelled";
            } catch (lookupError) {
              deleted = [404, 410].includes(lookupError.status);
            }
            if (!deleted) throw error;
            const fresh = await googleCalendarCopies(token, calendar, source, date, fetcher);
            if (fresh.some(copy => copy.key === wanted.key)) throw error;
            await insert(await googleEventID(source, date, wanted.key, crypto.randomUUID()));
          }
        } else {
          await googleRequest(token, `${base}/${encodeURIComponent(previous.id)}`, {
            method: "PATCH", headers: { "Content-Type": "application/json", "If-Match": previous.version }, body: JSON.stringify(payload),
          }, fetcher);
        }
      }
      applied++;
    }
  } catch (error) {
    if (applied) throw new Error(`${applied} of ${changes.length} changes applied. ${error.message}`);
    throw error;
  }
  return applied;
}
