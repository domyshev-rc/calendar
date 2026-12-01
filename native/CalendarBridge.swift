import AppKit
import EventKit

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let store = EKEventStore()
let arguments = CommandLine.arguments
guard arguments.count == 4 else { exit(2) }
let output = arguments[1]
let formatter = ISO8601DateFormatter()
guard let start = formatter.date(from: arguments[2]), let end = formatter.date(from: arguments[3]) else { exit(2) }

func finish(_ value: [String: Any]) {
    do {
        let data = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
        try data.write(to: URL(fileURLWithPath: output), options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: output)
    } catch { NSLog("Calendar export failed: %@", error.localizedDescription) }
    app.terminate(nil)
}

func joinLink(_ event: EKEvent) -> String {
    let content = [event.url?.absoluteString ?? "", event.location ?? "", event.notes ?? ""].joined(separator: "\n")
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return "" }
    let links = detector.matches(in: content, range: NSRange(content.startIndex..., in: content)).compactMap { $0.url }
    let meetingDomains = ["ringcentral.com", "ringcentral.biz", "zoom.us", "teams.microsoft.com", "teams.live.com", "meet.google.com"]
    return links.first(where: { url in
        guard url.scheme == "https", let host = url.host?.lowercased() else { return false }
        return meetingDomains.contains(where: { host == $0 || host.hasSuffix("." + $0) })
    })?.absoluteString ?? ""
}

Task { @MainActor in
    do {
        guard try await store.requestFullAccessToEvents() else {
            finish(["error": "Calendar access was denied. Allow Dayline Calendar Bridge in System Settings > Privacy & Security > Calendars."])
            return
        }
        let calendars = store.calendars(for: .event).filter { $0.source.sourceType == .exchange }
        let events = calendars.isEmpty ? [] : store.events(matching: store.predicateForEvents(withStart: start, end: end, calendars: calendars))
        let records: [[String: Any]] = events.filter { $0.status != .canceled }.map { event in
            [
                "id": "\(event.calendar.calendarIdentifier)|\(event.eventIdentifier ?? event.calendarItemIdentifier)|\(formatter.string(from: event.startDate))",
                "calendarId": event.calendar.calendarIdentifier,
                "title": event.title ?? "Untitled meeting",
                "start": formatter.string(from: event.startDate),
                "end": formatter.string(from: event.endDate),
                "allDay": event.isAllDay,
                "location": event.location ?? "",
                "joinUrl": joinLink(event),
                "organizer": event.organizer?.name ?? "",
                "attendeeCount": event.attendees?.count ?? 0
            ]
        }
        finish([
            "calendars": calendars.map { ["id": $0.calendarIdentifier, "title": $0.title, "source": $0.source.title] },
            "events": records,
            "start": formatter.string(from: start),
            "end": formatter.string(from: end),
            "syncedAt": formatter.string(from: Date())
        ])
    } catch { finish(["error": error.localizedDescription]) }
}
app.run()
