import { McpServer, fromJsonSchema } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { localPlannerPort, readLocalAgentToken } from "./agent-bridge.mjs";
import { operationSchema } from "./updates.mjs";

const mcp = new McpServer({ name: "time-blocking", version: "1.0.0" });
const origin = `http://127.0.0.1:${localPlannerPort()}`;

async function callPlanner(action, data = {}) {
  try {
    const token = await readLocalAgentToken();
    let response;
    try {
      response = await fetch(`${origin}/api/agent-tool`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...data, action }),
      });
    } catch {
      throw new Error("Start the Time Blocking local server with npm start, then try again.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The planner could not respond.");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: error.message }] };
  }
}

mcp.registerTool("time_blocking_read_day", {
  title: "Read the shared planner day",
  description: "Read the date and time zone explicitly shared in Time Blocking, along with planning preferences, editable blocks, and available times. Ask about any missing priorities or deadlines before drafting changes.",
  annotations: { readOnlyHint: true, openWorldHint: false },
}, () => callPlanner("read"));

const draftSchema = {
  type: "object", additionalProperties: false, required: ["snapshotId", "changes"],
  properties: {
    snapshotId: { type: "string", description: "The snapshotId returned by time_blocking_read_day." },
    changes: { ...operationSchema.properties.changes, maxItems: 12 },
    busyWindows: {
      type: "array", maxItems: 96,
      description: "Optional busy times for the shared date in the planner's time zone from the read tool. Send only time ranges such as [\"09:00\", \"09:30\"]. An empty list clears previously shared availability for that day.",
      items: { type: "array", minItems: 2, maxItems: 2, items: { type: "string" } },
    },
  },
};
mcp.registerTool("time_blocking_submit_draft", {
  title: "Send changes for planner review",
  description: "Send draft changes and optional calendar busy ranges for review. Send an empty changes list for availability only. Omit all calendar titles, guests, locations, and descriptions. For a day plan, use add or inbox. For updates, use exact IDs for existing blocks. No connected calendar is changed.",
  inputSchema: fromJsonSchema(draftSchema),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
}, input => callPlanner("propose", input));

mcp.registerTool("time_blocking_check_draft", {
  title: "Check whether the draft was approved",
  description: "Check only the draft you submitted using its draftId. Approved means the user applied it to Time Blocking. It does not indicate publication to a connected calendar.",
  inputSchema: fromJsonSchema({ type: "object", additionalProperties: false, required: ["draftId"],
    properties: { draftId: { type: "string" } } }),
  annotations: { readOnlyHint: true, openWorldHint: false },
}, input => callPlanner("check", input));

await mcp.connect(new StdioServerTransport());
