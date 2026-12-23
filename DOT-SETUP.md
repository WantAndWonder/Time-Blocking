# Connect Time Blocking to your ChatGPT Dot

The connection lets Dot read a day you share, submit calendar busy ranges and draft changes, and check for your approval. It uses the planner’s local MCP server over OpenAI Secure MCP Tunnel. The planner stays on the device where you run it.

## Connect the private plugin

1. Start Time Blocking with `npm start`. Use the same `TIME_BLOCKING_PORT` for the planner and local MCP client if you changed the default port.
2. Open [Platform tunnel settings](https://platform.openai.com/settings/organization/tunnels). Select or create a private tunnel associated with the ChatGPT workspace where you use Dot.
3. Install the official [`tunnel-client`](https://github.com/openai/tunnel-client/releases/latest). Keep the restricted runtime key on this device as `CONTROL_PLANE_API_KEY`. Set `TIME_BLOCKING_TUNNEL_ID` to the ID shown in Platform.
4. Run the following commands from the Time Blocking source folder. If the planner runs on a custom port, export the matching `TIME_BLOCKING_PORT` in this shell. The planner’s **Pair an AI → Connect Dot or an MCP agent** dialog shows the local configuration and provides a prompt for Dot.

```sh
tunnel-client init \
  --sample sample_mcp_stdio_local \
  --profile time-blocking-standalone-dot \
  --tunnel-id "$TIME_BLOCKING_TUNNEL_ID" \
  --health-listen-addr 127.0.0.1:0 \
  --mcp-command "\"$(command -v node)\" \"$PWD/agent.mjs\""
tunnel-client doctor --profile time-blocking-standalone-dot --explain
tunnel-client run --profile time-blocking-standalone-dot
```

5. In [ChatGPT Plugins](https://chatgpt.com/plugins), add a custom MCP server, choose **Tunnel**, and select this tunnel. Limit plugin and tunnel access to the account or workspace authorized to see your planner.
6. Enable the Time Blocking plugin for your Dot if it appears in Dot’s **Customize → Plugins**. Test it with a sample day before sharing your own plans.

Creating a tunnel requires **Tunnels Read + Manage**. Running the tunnel and selecting it in ChatGPT require **Tunnels Read + Use**. Custom plugin creation and Dot access depend on your account and workspace settings. [Secure MCP Tunnel setup](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [Dot plugin access](https://learn.chatgpt.com/docs/dots)

## Use the connection

1. Open the date you want in Time Blocking and select **Share this day** in the agent connection.
2. Ask Dot to check the calendar it already has access to. Have it send only start and end times for busy windows in the planner’s time zone. Select **Copy Dot prompt** for a ready-to-paste request.
3. Open the agent connection and select **Check for drafts → Review agent draft**.
4. Review the busy windows and any proposed edits, then apply what you want. Dot can check whether the draft was approved in Time Blocking.

The shared snapshot expires after one hour. **Stop sharing** revokes it immediately. Approved drafts change the local planner. Use the planner’s separate **Publish** action when you want a connected calendar updated.
