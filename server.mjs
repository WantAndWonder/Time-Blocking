import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentBridge, localPlannerPort, readLocalAgentToken } from "./agent-bridge.mjs";
import { assistantInstruction, normalizeChanges, operationSchema } from "./updates.mjs";
import { browserConfig, browserIndex, plannerAssets } from "./scripts/web-assets.mjs";

const port = localPlannerPort();
const origin = `http://127.0.0.1:${port}`;
const files = new Map([
  ["/", "index.html"], ...plannerAssets.map(file => [`/${file}`, file]),
]);
const config = browserConfig({ serverAssistant: true });
const types = { ".html": "text/html; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png" };
const openai = {
  key: process.env.OPENAI_API_KEY, url: "https://api.openai.com/v1/responses",
  models: "https://api.openai.com/v1/models",
  headers: key => ({ Authorization: `Bearer ${key}` }),
  body: user => ({
    model: process.env.PLANNER_OPENAI_MODEL || "gpt-6.2-astra", instructions: assistantInstruction, input: user, store: false,
    reasoning: { effort: "low" }, max_output_tokens: 3500,
    text: { format: { type: "json_schema", name: "planner_update", strict: true, schema: operationSchema } },
  }),
  read: result => result.output?.flatMap(item => item.content || []).find(item => item.type === "output_text")?.text,
};
const anthropic = {
  key: process.env.ANTHROPIC_API_KEY, url: "https://api.anthropic.com/v1/messages",
  models: "https://api.anthropic.com/v1/models",
  headers: key => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }),
  body: user => ({
    model: process.env.PLANNER_CLAUDE_MODEL || "claude-haiku-5-5", max_tokens: 2200,
    system: assistantInstruction, messages: [{ role: "user", content: user }],
    output_config: { format: { type: "json_schema", schema: operationSchema } },
  }),
  read: result => result.content?.find(item => item.type === "text")?.text,
};
const providers = { openai, anthropic };
const sessions = new Map();
const agent = createAgentBridge();
const sessionLifetime = 12 * 60 * 60 * 1000;
const audioTypes = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

function json(response, status, data, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
  response.end(JSON.stringify(data));
}

function activeSession(request) {
  const token = request.headers.cookie?.match(/(?:^|;\s*)time_blocking_standalone_session=([a-f0-9]{48})(?:$|;)/)?.[1];
  const session = sessions.get(token);
  if (session && session.expires > Date.now()) return { token, session };
  if (session) sessions.delete(token);
  return {};
}

function providerStatus(session) {
  return {
    providers: Object.keys(providers).filter(id => session?.keys[id] || providers[id].key),
    sessionProviders: Object.keys(session?.keys || {}),
  };
}

async function readBody(request, limit) {
  if (Number(request.headers["content-length"]) > limit) throw new Error("size");
  const chunks = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > limit) throw new Error("size");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

async function readJSON(request, limit = 24_000) {
  if (!request.headers["content-type"]?.startsWith("application/json")) throw new Error("type");
  return JSON.parse(await readBody(request, limit));
}

async function connectProvider(request, response) {
  const input = await readJSON(request, 1200);
  const id = input?.provider;
  const provider = Object.hasOwn(providers, id) ? providers[id] : null;
  if (!provider || !["connect", "disconnect"].includes(input.action)) return json(response, 400, { error: "Choose a provider." });
  let { token, session } = activeSession(request);
  if (input.action === "disconnect") {
    if (session) delete session.keys[id];
    return json(response, 200, providerStatus(session));
  }
  const key = input.key;
  if (typeof key !== "string" || !/^[!-~]{16,512}$/.test(key)) return json(response, 400, { error: "Enter a valid provider API key." });
  try {
    const check = await fetch(provider.models, { headers: provider.headers(key), signal: AbortSignal.timeout(10_000) });
    if (!check.ok) return json(response, 409, { error: "The provider couldn’t verify that key. Check the key and project access." });
  } catch {
    return json(response, 502, { error: "The provider is unavailable. Try again or continue on this device." });
  }
  if (!session) {
    for (const [id, value] of sessions) if (value.expires <= Date.now()) sessions.delete(id);
    if (sessions.size >= 100) return json(response, 503, { error: "The local connection is busy. Try again later." });
    token = randomBytes(24).toString("hex");
    session = { keys: {}, expires: Date.now() + sessionLifetime };
    sessions.set(token, session);
  }
  session.keys[id] = key;
  session.expires = Date.now() + sessionLifetime;
  return json(response, 200, providerStatus(session), {
    "Set-Cookie": `time_blocking_standalone_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}`,
  });
}

async function draft(request, response) {
  const input = await readJSON(request);
  const provider = Object.hasOwn(providers, input?.provider) ? providers[input.provider] : null;
  const key = activeSession(request).session?.keys[input?.provider] || provider?.key;
  if (!provider || !key) return json(response, 409, { error: "This provider is not configured." });
  if (typeof input.note !== "string" || !input.note.trim() || input.note.length > 12_000 || !Array.isArray(input.context?.blocks)) {
    return json(response, 400, { error: "Use a short note and a planner context." });
  }
  const user = JSON.stringify({ planner: input.context, note: input.note });
  try {
    const upstream = await fetch(provider.url, {
      method: "POST", headers: { "Content-Type": "application/json", ...provider.headers(key) },
      body: JSON.stringify(provider.body(user)), signal: AbortSignal.timeout(30_000),
    });
    if (!upstream.ok) return json(response, 502, { error: "The provider could not draft this update. Try drafting on this device." });
    const payload = await upstream.json();
    const changes = normalizeChanges(JSON.parse(provider.read(payload)));
    return json(response, 200, { changes });
  } catch {
    return json(response, 502, { error: "The provider could not draft this update. Try drafting on this device." });
  }
}

async function transcribe(request, response) {
  const key = activeSession(request).session?.keys.openai || openai.key;
  if (!key) return json(response, 409, { error: "Connect OpenAI before using recording transcription." });
  const type = request.headers["content-type"]?.split(";")[0];
  const extension = audioTypes[type];
  if (!extension) return json(response, 415, { error: "Unsupported audio format." });
  const audio = await readBody(request, 12_000_000);
  if (!audio.length) return json(response, 400, { error: "The recording was empty." });
  const body = new FormData();
  body.set("file", new Blob([audio], { type }), `dictation.${extension}`);
  body.set("model", "gpt-transcribe");
  try {
    const upstream = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: openai.headers(key), body, signal: AbortSignal.timeout(28_000),
    });
    if (!upstream.ok) return json(response, 502, { error: "OpenAI could not transcribe this recording." });
    const result = await upstream.json();
    return json(response, 200, { text: typeof result.text === "string" ? result.text.slice(0, 4000) : "" });
  } catch {
    return json(response, 502, { error: "OpenAI could not transcribe this recording." });
  }
}

async function browserAgent(request, response) {
  const input = await readJSON(request, 120_000);
  try {
    switch (input?.action) {
      case "share": agent.share(input.context); break;
      case "stop": agent.stop(); break;
      case "finish": agent.finish(input.id); break;
      case "status": break;
      default: return json(response, 400, { error: "Choose a planner action." });
    }
  } catch (error) {
    return json(response, 400, { error: error.message });
  }
  const env = {};
  if (port !== 4273) env.TIME_BLOCKING_PORT = String(port);
  if (process.env.TIME_BLOCKING_AGENT_DIR) env.TIME_BLOCKING_AGENT_DIR = process.env.TIME_BLOCKING_AGENT_DIR;
  const config = { command: process.execPath, args: [fileURLToPath(new URL("./agent.mjs", import.meta.url))],
    ...(Object.keys(env).length ? { env } : {}) };
  return json(response, 200, { ...agent.status(), config });
}

async function agentTool(request, response) {
  const supplied = request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (request.headers.origin || !supplied) return json(response, 403, { error: "Connect through the local Time Blocking agent." });
  const expected = await readLocalAgentToken().catch(() => "");
  if (!expected || !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) {
    return json(response, 403, { error: "The local agent connection could not be verified." });
  }
  try {
    const input = await readJSON(request, 24_000);
    if (input.action === "read") return json(response, 200, agent.read());
    if (input.action === "propose") return json(response, 200, agent.propose(input));
    if (input.action === "check") return json(response, 200, agent.check(input.draftId));
    return json(response, 400, { error: "Choose an agent tool." });
  } catch (error) {
    return json(response, 409, { error: error.message });
  }
}

const routes = { "/api/draft": draft, "/api/provider-session": connectProvider, "/api/transcribe": transcribe, "/api/agent": browserAgent };

const server = createServer(async (request, response) => {
  if (request.headers.host !== `127.0.0.1:${port}`) return json(response, 403, { error: "Open the planner on 127.0.0.1." });
  const path = new URL(request.url, origin).pathname;
  if (request.method === "GET" && path === "/api/providers") {
    return json(response, 200, providerStatus(activeSession(request).session));
  }
  if (request.method === "POST" && path === "/api/agent-tool") return agentTool(request, response);
  if (request.method === "POST" && Object.hasOwn(routes, path)) {
    if (request.headers.origin !== origin) return json(response, 403, { error: "Use the local planner to make this request." });
    try {
      return await routes[path](request, response);
    } catch (error) {
      if (error.message === "size") return json(response, 413, { error: "The request was too large." });
      return json(response, 400, { error: "The planner couldn’t read the request." });
    }
  }
  const file = request.method === "GET" ? files.get(path) : null;
  if (!file) return json(response, 404, { error: "Page not found." });
  try {
    let contents = file === "web-config.mjs" ? config : await readFile(new URL(file, import.meta.url));
    if (file === "index.html") contents = browserIndex(contents.toString());
    response.writeHead(200, {
      "Content-Type": types[extname(file)], "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    });
    response.end(contents);
  } catch {
    json(response, 500, { error: "The page could not be loaded." });
  }
});
server.listen(port, "127.0.0.1", () => process.stdout.write(`Time Blocking is open at ${origin}\n`));
