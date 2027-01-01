import Foundation
import PolychatAPI

typealias TeammateSummary = Components.Schemas.TeammateResponse
typealias TeammateRosterEntry = Components.Schemas.TeammateRosterEntry

extension TeammateSummary: @retroactive Identifiable {}

extension TeammateRosterEntry: @retroactive Identifiable {
    public var id: String { conversationId }

    var isGroup: Bool { kind == "group" }

    var leadTeammateId: String? { isGroup ? teammateIds?.first : teammateId }
}

struct TeammateRosterRow: Identifiable, Equatable {
    let entry: TeammateRosterEntry
    let title: String
    let subtitle: String

    var id: String { entry.id }
}

enum TeammateRoster {
    static func rows(entries: [TeammateRosterEntry], teammates: [TeammateSummary]) -> [TeammateRosterRow] {
        let names = Dictionary(teammates.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })

        return entries.map { entry in
            if entry.isGroup {
                return TeammateRosterRow(
                    entry: entry,
                    title: entry.name ?? "Group",
                    subtitle: (entry.teammateIds ?? []).compactMap { names[$0] }.joined(separator: ", ")
                )
            }

            let teammate = teammates.first { $0.id == entry.teammateId }
            return TeammateRosterRow(
                entry: entry,
                title: teammate?.name ?? "Teammate",
                subtitle: teammate?.description ?? ""
            )
        }
    }

    static func teammatesByConversation(_ entries: [TeammateRosterEntry]) -> [String: String] {
        Dictionary(
            entries.compactMap { entry in entry.leadTeammateId.map { (entry.conversationId, $0) } },
            uniquingKeysWith: { first, _ in first }
        )
    }

    static func teammatesWithoutConversations(
        entries: [TeammateRosterEntry],
        teammates: [TeammateSummary]
    ) -> [TeammateSummary] {
        let talking = Set(entries.compactMap { $0.isGroup ? nil : $0.teammateId })

        return teammates.filter { !talking.contains($0.id) }
    }
}
