import EventKit
import Foundation

private struct PlannerBlockCopy: Codable, Equatable {
    let key: String
    let title: String
    let start: Int64
    let end: Int64
}

private struct CalendarCopySnapshot: Codable, Equatable {
    let id: String
    let key: String
    let title: String
    let start: Int64
    let end: Int64
    let version: String
    let locked: Bool
    var block: PlannerBlockCopy { .init(key: key, title: title, start: start, end: end) }
}

struct CalendarPublishFailure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

@MainActor
struct EventPublisher {
    let store: EKEventStore

    private struct Destination {
        let calendar: EKCalendar
        let day: String
        let source: String
        let start: Date
        let end: Date
        var lookup: String { "calendar-publish:\(calendar.calendarIdentifier):\(source):\(day)" }
    }

    static func owns(_ event: EKEvent, source: String) -> Bool {
        guard source.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil else { return false }
        return event.notes?.split(separator: "\n").contains { $0.hasPrefix("[TimeBlocking:\(source):") } == true
    }

    func calendars() throws -> [[String: String]] {
        try requireAccess()
        return store.calendars(for: .event).filter(\.allowsContentModifications)
            .map { ["id": $0.calendarIdentifier, "title": $0.title, "account": $0.source.title, "provider": "native"] }
    }

    func preview(_ input: [String: Any]) throws -> Any {
        let destination = try target(input)
        let desired = try desiredBlocks(input, destination)
        let found = read(destination).map(\.snapshot)
        try checkAvailability(destination, desired: desired, found: found)
        return try JSONSerialization.jsonObject(with: JSONEncoder().encode(found))
    }

    func publish(_ input: [String: Any]) throws -> [String: Int] {
        let destination = try target(input)
        guard let expectedPayload = input["expected"] else {
            throw CalendarPublishFailure("Review the calendar preview before publishing.")
        }
        let desired = try desiredBlocks(input, destination)
        let expected = try JSONDecoder().decode([CalendarCopySnapshot].self, from: JSONSerialization.data(withJSONObject: expectedPayload))
        let found = read(destination)
        guard found.map(\.snapshot).sorted(by: compare) == expected.sorted(by: compare),
              Set(found.map { $0.snapshot.key }).count == found.count else {
            throw CalendarPublishFailure("The destination changed. Review the latest preview before publishing.")
        }
        try checkAvailability(destination, desired: desired, found: found.map(\.snapshot))
        var lookup = Dictionary(uniqueKeysWithValues: found.map { ($0.snapshot.key, $0) })
        var kept: [EKEvent] = []
        var count = 0
        do {
            for block in desired {
                let current = lookup.removeValue(forKey: block.key)
                if let current, current.snapshot.block == block {
                    kept.append(current.event)
                    continue
                }
                if current?.snapshot.locked == true { throw CalendarPublishFailure("A planner copy is now a meeting or a recurring event.") }
                let event = current?.event ?? EKEvent(eventStore: store)
                if current == nil {
                    event.calendar = destination.calendar
                    let encoded = Data(block.key.utf8).base64EncodedString()
                    event.notes = "[TimeBlocking:\(destination.source):\(destination.day):\(encoded)]"
                }
                event.title = block.title
                event.startDate = Date(timeIntervalSince1970: Double(block.start) / 1000)
                event.endDate = Date(timeIntervalSince1970: Double(block.end) / 1000)
                try store.save(event, span: .thisEvent, commit: false)
                kept.append(event)
                count += 1
            }
            for entry in lookup.values {
                guard !entry.snapshot.locked else { throw CalendarPublishFailure("A planner copy is now a meeting or a recurring event.") }
                try store.remove(entry.event, span: .thisEvent, commit: false)
                count += 1
            }
            if count > 0 { try store.commit() }
        } catch {
            store.reset()
            if let failure = error as? CalendarPublishFailure { throw failure }
            throw CalendarPublishFailure("Calendar couldn’t save the changes. Review the destination and try again.")
        }
        UserDefaults.standard.set(kept.compactMap(\.eventIdentifier), forKey: destination.lookup)
        return ["applied": count]
    }

    private func desiredBlocks(_ input: [String: Any], _ destination: Destination) throws -> [PlannerBlockCopy] {
        guard let payload = input["desired"] else {
            throw CalendarPublishFailure("No planner day was provided.")
        }
        let desired = try JSONDecoder().decode([PlannerBlockCopy].self, from: JSONSerialization.data(withJSONObject: payload))
        guard desired.count <= 1440, Set(desired.map(\.key)).count == desired.count else {
            throw CalendarPublishFailure("The planner contains too many blocks or duplicate IDs.")
        }
        let start = millis(destination.start)
        let end = millis(destination.end)
        let chronological = desired.sorted { $0.start < $1.start }
        for (index, block) in chronological.enumerated() {
            guard !block.key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, block.key.utf16.count <= 200,
                  !block.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, block.title.utf16.count <= 240,
                  block.start >= start, block.end <= end, block.start < block.end,
                  index == 0 || chronological[index - 1].end <= block.start else {
                throw CalendarPublishFailure("The draft contains an invalid or overlapping time.")
            }
        }
        return desired
    }

    private func checkAvailability(_ destination: Destination, desired: [PlannerBlockCopy], found: [CalendarCopySnapshot]) throws {
        let changed = desired.filter { block in !found.contains { $0.block == block } }
        guard !changed.isEmpty else { return }
        let copies = Set(found.map(\.id))
        let predicate = store.predicateForEvents(withStart: destination.start, end: destination.end, calendars: [destination.calendar])
        let busy = store.events(matching: predicate).filter {
            !$0.isAllDay && $0.status != .canceled && $0.availability != .free && !copies.contains($0.eventIdentifier ?? "") &&
                !($0.attendees ?? []).contains { $0.isCurrentUser && $0.participantStatus == .declined }
        }
        if let conflict = changed.first(where: { block in
            busy.contains { millis($0.startDate) < block.end && millis($0.endDate) > block.start }
        }) {
            throw CalendarPublishFailure("\(conflict.title) overlaps a busy event on this calendar. Move the block or choose another calendar.")
        }
    }

    private func requireAccess() throws {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            throw CalendarPublishFailure("Connect Calendar in System Settings to continue.")
        }
    }

    private func target(_ input: [String: Any]) throws -> Destination {
        try requireAccess()
        guard let calendarID = input["calendar"] as? String,
              let calendar = store.calendar(withIdentifier: calendarID), calendar.allowsContentModifications,
              let key = input["date"] as? String,
              key.range(of: "^20[0-9]{2}-[0-9]{2}-[0-9]{2}$", options: .regularExpression) != nil,
              let source = input["source"] as? String,
              source.range(of: "^[a-f0-9]{32}$", options: .regularExpression) != nil else {
            throw CalendarPublishFailure("Choose a writable calendar and a valid date.")
        }
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        guard let start = formatter.date(from: key), formatter.string(from: start) == key,
              let end = formatter.calendar.date(byAdding: .day, value: 1, to: start) else {
            throw CalendarPublishFailure("Choose a valid date.")
        }
        return .init(calendar: calendar, day: key, source: source, start: start, end: end)
    }

    private func read(_ destination: Destination) -> [(event: EKEvent, snapshot: CalendarCopySnapshot)] {
        let predicate = store.predicateForEvents(withStart: destination.start, end: destination.end, calendars: [destination.calendar])
        let prior = UserDefaults.standard.stringArray(forKey: destination.lookup) ?? []
        let events = store.events(matching: predicate) + prior.compactMap(store.event(withIdentifier:))
        var seen = Set<String>()
        let prefix = "[TimeBlocking:\(destination.source):\(destination.day):"
        return events.compactMap { event in
            guard event.calendar.calendarIdentifier == destination.calendar.calendarIdentifier, event.status != .canceled,
                  let identifier = event.eventIdentifier, seen.insert(identifier).inserted,
                  let marker = event.notes?.split(separator: "\n").first(where: { $0.hasPrefix(prefix) && $0.hasSuffix("]") }),
                  let decoded = Data(base64Encoded: String(marker.dropFirst(prefix.count).dropLast())),
                  let key = String(data: decoded, encoding: .utf8), !key.isEmpty else { return nil }
            let locked = event.hasAttendees || event.hasRecurrenceRules || event.isAllDay || event.occurrenceDate != nil && event.isDetached
            return (event, CalendarCopySnapshot(
                id: identifier, key: key, title: event.title ?? "", start: millis(event.startDate), end: millis(event.endDate),
                version: String(event.lastModifiedDate?.timeIntervalSince1970 ?? 0), locked: locked
            ))
        }.sorted { compare($0.snapshot, $1.snapshot) }
    }

    private func compare(_ a: CalendarCopySnapshot, _ b: CalendarCopySnapshot) -> Bool {
        a.key == b.key ? a.id < b.id : a.key < b.key
    }

    private func millis(_ date: Date) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }
}
