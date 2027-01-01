import Foundation

enum DiscoverLivePresentation {
    static func brief(discover: DiscoverResponse?) -> [DiscoverBriefLine] {
        guard discover?.settings.enabled == true, let observations = discover?.now?.observations, !observations.isEmpty else { return discover?.edition?.brief ?? [] }
        return observations.prefix(4).map {
            DiscoverBriefLine(kind: $0.kind == "priority" ? "waiting" : $0.kind, label: $0.isStale ? "\($0.title) · Last known" : $0.title, text: $0.text, href: $0.href)
        }
    }

    static func edition(items: [DiscoverFeedItem], reference: DiscoverEdition?, now: DiscoverNow?, mutedTopics: [String] = [], feedUpdatedAt: String? = nil) -> DiscoverEdition? {
        guard let id = items.first?.editionId ?? (feedUpdatedAt != nil ? reference?.id : nil) else { return nil }
        let curated = (reference?.cards ?? []).filter { !$0.isLiveFeedCard }
        let muted = Set(mutedTopics.map { $0.lowercased() })
        var edition = reference ?? emptyEdition(id: id)

        edition.id = id
        edition.date = now?.context.date ?? edition.date
        edition.greeting = now?.title ?? edition.greeting
        edition.brief = []
        edition.cards = (curated + items.map(\.card)).filter { !muted.contains($0.topic?.lowercased() ?? "") }

        for item in items {
            edition.feedback.additionalProperties[item.card.id] = item.signals
        }

        return edition
    }

    private static func emptyEdition(id: String) -> DiscoverEdition {
        DiscoverEdition(
            version: 1,
            date: "",
            timezone: TimeZone.current.identifier,
            greeting: "Discover",
            interests: [],
            brief: [],
            cards: [],
            generatedAt: "",
            id: id,
            revision: 0,
            feedback: .init()
        )
    }

    static func merge(_ first: [DiscoverFeedItem], _ later: [DiscoverFeedItem]) -> [DiscoverFeedItem] {
        var seen = Set<String>()
        return (first + later).filter { seen.insert($0.id).inserted }
    }
}
