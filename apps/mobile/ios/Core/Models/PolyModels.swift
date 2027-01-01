import Foundation
import PolychatAPI

typealias PolyAgenda = Components.Schemas.PolyAgenda
typealias PolyAgendaItem = Components.Schemas.PolyAgendaItem
typealias PolyLookAround = Components.Schemas.PolyLookAround

struct PolyContextResponse: Decodable {
    let id: String
}

enum PolyMood: String, Codable, Hashable {
    case idle
    case work
    case wait
    case doze
}

extension PolyMood {
    var pose: PetPose { PetPose(rawValue: rawValue) ?? .idle }
}

struct PolyPresence: Equatable {
    let mood: PolyMood
    let status: String

    static func derive(from agenda: PolyAgenda?, now: Date = Date()) -> PolyPresence {
        guard let agenda else {
            return PolyPresence(mood: .idle, status: "Ready when you are")
        }

        if !agenda.needsYou.isEmpty {
            let count = agenda.needsYou.count
            return PolyPresence(
                mood: .wait,
                status: count == 1 ? "One thing needs you" : "\(count) things need you"
            )
        }

        if let pausedUntil = agenda.pausedUntil.flatMap(PolyPresence.parseDate), pausedUntil > now {
            return PolyPresence(
                mood: .doze,
                status: "Paused until \(pausedUntil.formatted(date: .omitted, time: .shortened))"
            )
        }

        if !agenda.workingOn.isEmpty {
            let count = agenda.workingOn.count
            return PolyPresence(
                mood: .work,
                status: count == 1 ? "Working on one thing" : "Working on \(count) things"
            )
        }

        return PolyPresence(mood: .idle, status: "Ready when you are")
    }

    private static func parseDate(_ value: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }
}
