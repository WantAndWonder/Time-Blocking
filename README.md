# Time Blocking

A local-first planner with a daily calendar and focus timer. Draft an achievable day, focus one block at a time, and review changes before they reach your calendar.

## Run Time Blocking

- **In a browser on your own computer.** On macOS, Windows, or Linux, open the source folder in a terminal with Node.js 22 or later. Run `npm ci` and `npm start`, then open [Time Blocking](http://127.0.0.1:4273/). The server listens on your computer only.
- **As a Mac app.** On macOS 14 or later with Node.js and the Xcode command-line tools, run `npm run build:mac`. Open `build/Time Blocking.app`. The built planner, timer, and demo run offline without Node.js.
- **As a hosted website.** Run `npm run build:web` and deploy `build/web/time-blocking/` to any HTTPS static host. Visitors can open it in their browser without installing software. [GitHub Pages setup](CONTRIBUTING.md)

A new installation opens on an empty live day. Projects, routines, habits, calendar accounts, and AI connections start unconfigured. Demo uses a separate fictional community workshop schedule. Use **Back up or restore** to move a plan to another installation. In the [demo](http://127.0.0.1:4273/?view=demo), start, pause, or extend a sample focus session. **Skip to the bell** lets you try a repair right away.

## Start a real day

1. Select **Set up my planner** on Today.
2. Choose the kinds of work you do.
3. Rank the work that matters when time is tight.
4. Set your work hours, breaks, and regular routines.
5. Choose how to draft your day.
6. Select **Save my setup**.

Use **Plan today** to speak or type the day’s tasks. Review the three outcomes and suggested times. Adjust any task, time, or priority before selecting **Apply plan**. The planner preserves existing work, fixed calendar events, and protected routines. It leaves conflicts and unconfirmed work in the inbox. Gym or dinner can stay visible after the work stop.

The optional **Morning draft** brings eligible unfinished work and routines into review when you open a new day. The optional learning preference adapts suggested block lengths from approved edits. You can turn learning off or clear it in Planning preferences.

Under **Routines → Optional habits**, choose **Daily**, **Every other day**, or **Off** for meditation, reading, tidying, or reaching out to a friend. Choose 15 or 30 minutes. A habit appears in draft review when it fits, and you can turn off habit suggestions for that draft. Select **Open time** on the timeline to add a habit, a quick task block, or a protected break yourself.

## Dictation and reports

Select **Dictate** to start the microphone. Select **Stop recording** when you are done. Edit the transcript before reviewing. The Mac app asks for microphone and Speech Recognition permission, then uses Apple’s on-device recognition for supported languages. Browsers use their speech service when available. A browser with a connected OpenAI API key also offers **Record with OpenAI instead**. That option sends the recording for transcription when you stop. The planner keeps no audio files.

On **Plan my day**, open **Use a report or a chat**. Paste a timetable from your assistant and review the proposed blocks. Unconfirmed meetings need review.

## Pair ChatGPT or Claude

1. Open **Pair an AI** from Today or **Plan my day → Use a report or a chat**.
2. Choose **Plan the day** or **Update existing blocks**.
3. Select **Copy planner prompt**.
4. Paste it into your ChatGPT or Claude chat. You can reuse the same chat for continuity and copy a fresh prompt for each day or update.
5. Answer the follow-up questions about your outcomes, deadlines, commitments, and available time.
6. Paste the draft from the chat into Time Blocking.
7. Select **Review AI draft**.
8. Edit, skip, or approve each proposed change.

The copied prompt includes planning preferences, editable titles and times, and busy time ranges. The app checks the date, protected blocks, and conflicts before applying the draft. Publishing the approved plan to a calendar is a separate action.

For direct AI drafting, open **Planner settings → Connections** with the local server running. Expand OpenAI or Claude and verify your provider’s API key. The server holds keys in memory for the local session. Drafting with a provider sends the note, editable task titles and times, and saved planning preferences to that provider.

Optional server configuration uses `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `PLANNER_OPENAI_MODEL`, or `PLANNER_CLAUDE_MODEL`. The Mac app uses `127.0.0.1:4273` by default. If you use another port, launch the Mac executable from a shell with the same `TIME_BLOCKING_PORT` as the local server.

### Connect a local MCP agent

1. Keep the local planner running.
2. Open **Pair an AI → Connect Dot or an MCP agent**.
3. Select **Copy MCP config** and add the configuration to your client. Claude Desktop uses the `mcpServers` JSON. In Codex MCP settings, select **STDIO** and use the command and argument from that config.
4. In Time Blocking, choose a drafting mode and select **Share this day**.
5. Ask your agent to read your Time Blocking day and send a draft. Return to the planner and select **Check for drafts → Review agent draft**.

The agent sees the day you share for one hour. Time Blocking keeps that context and the draft in the local server’s memory. **Stop sharing** clears both. The local connector only proposes changes. Approve them in the planner to apply them. [Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=app) · [Claude local MCP documentation](https://code.claude.com/docs/en/mcp)

The hosted browser build offers the copy-and-paste workflow. ChatGPT’s web app uses remote MCP connectors. [ChatGPT MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=web)

### Connect your ChatGPT Dot

Use OpenAI’s private tunnel with the same local MCP server. Dot can send busy time ranges from its connected calendar, propose changes, and check whether you approved its draft. The planner shows the ranges and proposed changes before approval. [Dot setup](DOT-SETUP.md)

## Back up or restore

Open **Planner settings → Back up or restore** to download a JSON copy with your saved days, inbox, and preferences. Choose the file or paste its JSON to preview the restore before applying it. This also moves your plan between browser origins, such as localhost and a GitHub Pages copy.

## Connect and publish calendars

1. Add your iCloud, Google, Exchange, or CalDAV account to [Apple Calendar](https://support.apple.com/guide/calendar/add-calendars-and-calendar-accounts-icl4308d6701/mac).
2. Open **Planner settings → Connections → Calendar accounts** in the Mac app.
3. Select **Connect calendars**.
4. Approve the macOS Calendar prompt.
5. Choose the calendars you want to see.
6. Select **Save calendar choices**.

On Today or Calendar, select **Publish**, choose a writable destination, and select **Preview changes**. Review the selected day and the list of adds, updates, and removals. Select **Publish to calendar** or **Update calendar** to confirm. Use the same planner installation and destination for later updates so the app can find its copies. Existing appointments stay protected.

The browser build offers direct publishing to calendars you own in Google once the site has an approved OAuth web client ID. The browser also offers **Download .ics** for manual import into Apple Calendar or other calendar apps. An imported file is a snapshot. For ongoing Apple Calendar updates, use the Mac app.

## Repair and time a block

Select **Start block** from the timer controls or open an upcoming flexible block to choose it. The block fills from the top. **Pause** holds the timer and **Resume** picks it back up. Select **Finish** to choose **Mark done**, **+15 min**, or **+30 min**. The same choices appear when time is up. Review extensions before applying. Use **Undo** to restore the prior plan.

Enable **Sound Effects** and **Timer and upcoming block alerts** in Planner settings. System alerts depend on permissions.

The calendar tracks completion as a row of small blocks. **Focus** puts the current task and timer in view. Under **Planner settings → Productivity options**, enable **Show daily review** for an end-of-day list, or **Suggest a break after focus** to get a break option when an opening fits.

## Make your own copy

See the [contributor guide](CONTRIBUTING.md) for customization and optional GitHub Pages builds. The source includes an [MIT license](LICENSE).
