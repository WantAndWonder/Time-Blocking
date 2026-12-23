import AppKit
import EventKit
import UserNotifications
import UniformTypeIdentifiers
import WebKit

@MainActor
final class PlannerApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
    private let store = EKEventStore()
    private let reminders = UNUserNotificationCenter.current()
    private let dictation = DictationCapture()
    private var window: NSWindow!
    private var web: WKWebView!
    private var directory: URL!

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Planner") else {
            NSApp.terminate(nil)
            return
        }
        directory = page.deletingLastPathComponent()
        installMenu()
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "planner")
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1050, height: 780),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false
        )
        window.title = "Time Blocking"
        window.minSize = NSSize(width: 360, height: 450)
        window.contentView = web
        window.center()
        window.makeKeyAndOrderFront(nil)
        reminders.delegate = self
        NotificationCenter.default.addObserver(
            self, selector: #selector(calendarChanged), name: .EKEventStoreChanged, object: store
        )
        web.loadFileURL(page, allowingReadAccessTo: directory)
        NSApp.activate()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func installMenu() {
        let bar = NSMenu()
        let app = NSMenuItem()
        let applicationMenu = NSMenu()
        applicationMenu.addItem(withTitle: "Quit Time Blocking", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        app.submenu = applicationMenu
        bar.addItem(app)
        let edit = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        for (title, selector, key) in [("Undo", "undo:", "z"), ("Cut", "cut:", "x"),
                                       ("Copy", "copy:", "c"), ("Paste", "paste:", "v"),
                                       ("Select All", "selectAll:", "a")] {
            editMenu.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        edit.submenu = editMenu
        bar.addItem(edit)
        NSApp.mainMenu = bar
    }

    @objc private func calendarChanged() {
        web.evaluateJavaScript("window.dispatchEvent(new Event('planner-calendar-change'))")
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = navigationAction.request.url else { return .cancel }
        if url.scheme == "https", navigationAction.navigationType == .linkActivated {
            NSWorkspace.shared.open(url)
            return .cancel
        }
        return url.isFileURL && url.deletingLastPathComponent().path == directory.path && url.lastPathComponent == "index.html"
            ? .allow : .cancel
    }

    private func date(_ raw: String, calendar: Calendar) -> Date? {
        let pieces = raw.split(separator: "-").compactMap { Int($0) }
        guard pieces.count == 3, (2000...2100).contains(pieces[0]), (1...12).contains(pieces[1]), (1...31).contains(pieces[2]) else { return nil }
        return calendar.date(from: DateComponents(year: pieces[0], month: pieces[1], day: pieces[2]))
    }

    private func events(days: [String], selected: [String]?, source: String?) -> [String: [[String: Any]]] {
        let calendar = Calendar.current
        let sources = selected.map { ids in store.calendars(for: .event).filter { ids.contains($0.calendarIdentifier) } }
        var result: [String: [[String: Any]]] = [:]
        for key in days.prefix(2) {
            guard let start = date(key, calendar: calendar), let end = calendar.date(byAdding: .day, value: 1, to: start) else { continue }
            if sources?.isEmpty == true {
                result[key] = []
                continue
            }
            let predicate = store.predicateForEvents(withStart: start, end: end, calendars: sources)
            result[key] = store.events(matching: predicate)
                .filter { event in event.status != .canceled && !(source.map { EventPublisher.owns(event, source: $0) } ?? false) }
                .sorted { $0.startDate < $1.startDate }.map { event in
                func minute(_ date: Date) -> Int {
                    if date <= start { return 0 }
                    if date >= end { return 1440 }
                    let parts = calendar.dateComponents([.hour, .minute], from: date)
                    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
                }
                let begin = min(1439, minute(event.startDate))
                let finish = max(begin + 1, minute(event.endDate))
                let id = "calendar:" + (event.eventIdentifier ?? event.calendarItemIdentifier) + ":" + String(event.startDate.timeIntervalSince1970)
                return [
                    "id": id, "title": event.title ?? "Calendar event", "start": begin, "end": finish,
                    "category": "client", "kind": "fixed", "allDay": event.isAllDay,
                    "source": event.calendar.title, "done": false
                ]
            }
        }
        return result
    }

    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return (nil, "Invalid planner request.") }
        do {
            switch action {
            case "calendar-permission":
                let allowed = if EKEventStore.authorizationStatus(for: .event) == .fullAccess { true }
                    else { try await store.requestFullAccessToEvents() }
                return (allowed, nil)
            case "calendar-sources":
                guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { return (nil, "Calendar access is unavailable.") }
                let sources = store.calendars(for: .event).map { calendar in
                    ["id": calendar.calendarIdentifier, "title": calendar.title, "account": calendar.source.title]
                }
                return (sources, nil)
            case "calendar-events":
                guard EKEventStore.authorizationStatus(for: .event) == .fullAccess,
                      let days = body["days"] as? [String] else { return (nil, "Calendar access is unavailable.") }
                return (["events": events(days: days, selected: body["selected"] as? [String], source: body["source"] as? String)], nil)
            case "calendar-destinations":
                return (try EventPublisher(store: store).calendars(), nil)
            case "calendar-publish-preview":
                return (try EventPublisher(store: store).preview(body), nil)
            case "calendar-publish":
                return (try EventPublisher(store: store).publish(body), nil)
            case "calendar-export":
                guard let contents = body["contents"] as? String, contents.hasPrefix("BEGIN:VCALENDAR"), contents.utf8.count <= 1_000_000,
                      let filename = body["filename"] as? String,
                      filename.range(of: "^time-blocking-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.ics$", options: .regularExpression) != nil else {
                    return (nil, "The calendar file could not be prepared.")
                }
                let panel = NSSavePanel()
                panel.nameFieldStringValue = filename
                panel.allowedContentTypes = [.calendarEvent]
                guard panel.runModal() == .OK, let url = panel.url else { return (false, nil) }
                try contents.write(to: url, atomically: true, encoding: .utf8)
                return (true, nil)
            case "backup-save":
                guard let contents = body["contents"] as? String, contents.utf8.count <= 8_000_000,
                      let filename = body["filename"] as? String,
                      filename.range(of: "^time-blocking-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.json$", options: .regularExpression) != nil else {
                    return (nil, "The planner couldn’t prepare the backup.")
                }
                let panel = NSSavePanel()
                panel.nameFieldStringValue = filename
                panel.allowedContentTypes = [.json]
                guard panel.runModal() == .OK, let url = panel.url else { return (false, nil) }
                try contents.write(to: url, atomically: true, encoding: .utf8)
                return (true, nil)
            case "backup-open":
                let panel = NSOpenPanel()
                panel.allowedContentTypes = [.json]
                panel.allowsMultipleSelection = false
                guard panel.runModal() == .OK, let url = panel.url else { return (false, nil) }
                let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                guard size <= 8_000_000 else { return (nil, "Choose a backup under 8 MB.") }
                return (try String(contentsOf: url, encoding: .utf8), nil)
            case "notification-permission":
                return (try await reminders.requestAuthorization(options: [.alert, .sound]), nil)
            case "assistant-providers":
                return (try await providerRequest(path: "/api/providers"), nil)
            case "assistant-draft":
                guard let request = body["request"] as? [String: Any] else { return (nil, "Invalid draft request.") }
                return (try await providerRequest(path: "/api/draft", body: request), nil)
            case "assistant-connect":
                guard let request = body["request"] as? [String: Any] else { return (nil, "Invalid connection request.") }
                return (try await providerRequest(path: "/api/provider-session", body: request), nil)
            case "assistant-agent":
                guard let request = body["request"] as? [String: Any] else { return (nil, "Invalid agent request.") }
                return (try await providerRequest(path: "/api/agent", body: request), nil)
            case "voice-start":
                guard let id = body["id"] as? String else { return (nil, "Invalid dictation request.") }
                let error = await dictation.start(id: id) { [weak self] update in
                    self?.web.callAsyncJavaScript(
                        "window.dispatchEvent(new CustomEvent('planner-voice', {detail: update}))",
                        arguments: ["update": update], in: nil, in: .page, completionHandler: nil
                    )
                }
                return (error.map { ["error": $0] } ?? [:], nil)
            case "voice-stop", "voice-cancel":
                guard let id = body["id"] as? String else { return (nil, "Invalid dictation request.") }
                if action == "voice-stop" { dictation.stop(id: id) } else { dictation.cancel(id: id) }
                return (true, nil)
            case "timer":
                reminders.removePendingNotificationRequests(withIdentifiers: ["planner-timer"])
                guard let end = body["end"] as? Double else { return (true, nil) }
                let wait = Date(timeIntervalSince1970: end / 1000).timeIntervalSinceNow
                if wait > 0 {
                    try await sendReminder(id: "planner-timer", title: "Block time is up", body: body, wait: wait)
                }
                return (true, nil)
            case "alert":
                try await sendReminder(id: UUID().uuidString, title: body["title"] as? String ?? "Time Blocking", body: body)
                return (true, nil)
            case "upcoming":
                let pending = await reminders.pendingNotificationRequests()
                reminders.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier).filter { $0.hasPrefix("planner-upcoming-") })
                let schedules = body["schedules"] as? [[String: Any]] ?? []
                for (index, item) in schedules.prefix(48).enumerated() {
                    guard let start = item["start"] as? Double else { continue }
                    let wait = Date(timeIntervalSince1970: start / 1000).timeIntervalSinceNow
                    if wait > 0 {
                        try await sendReminder(id: "planner-upcoming-\(index)", title: "Starting in 2 minutes",
                                               body: ["body": item["body"] ?? "", "sound": body["sound"] ?? false], wait: wait)
                    }
                }
                return (true, nil)
            default:
                return (nil, "Unsupported planner request.")
            }
        } catch let failure as CalendarPublishFailure {
            return (nil, failure.localizedDescription)
        } catch {
            return (nil, "This connection is unavailable.")
        }
    }

    private func sendReminder(id: String, title: String, body: [String: Any], wait: TimeInterval? = nil) async throws {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = String((body["body"] as? String ?? "").prefix(180))
        if body["sound"] as? Bool == true { content.sound = .default }
        let trigger = wait.map { UNTimeIntervalNotificationTrigger(timeInterval: max(1, $0), repeats: false) }
        try await reminders.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    private func providerRequest(path: String, body: [String: Any]? = nil) async throws -> Any {
        let requestedPort = UInt16(ProcessInfo.processInfo.environment["TIME_BLOCKING_PORT"] ?? "") ?? 4273
        let origin = "http://127.0.0.1:\(requestedPort == 0 ? 4273 : requestedPort)"
        var request = URLRequest(url: URL(string: origin + path)!, timeoutInterval: 35)
        if let body {
            request.httpMethod = "POST"
            request.setValue(origin, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONSerialization.jsonObject(with: data)
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions { [.banner, .sound] }
}

@main
struct TimeBlocking {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = PlannerApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
        _ = delegate
    }
}
