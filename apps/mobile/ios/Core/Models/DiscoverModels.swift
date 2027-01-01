import Foundation
import PolychatAPI

typealias DiscoverSettings = Components.Schemas.DiscoverSettings

typealias DiscoverFollow = Components.Schemas.DiscoverFollow

extension DiscoverFollow: @retroactive Identifiable {
    public var id: String { notebookId }
}

typealias DiscoverBriefLine = Components.Schemas.DiscoverBriefLine

extension DiscoverBriefLine: @retroactive Identifiable {
    public var id: String { "\(label):\(text)" }

    var systemImage: String {
        switch kind {
        case "waiting": return "bell.badge"
        case "calendar": return "calendar"
        case "topic": return "sparkles"
        case "weather": return "cloud.sun"
        case "on_this_day": return "clock.arrow.circlepath"
        default: return "leaf"
        }
    }
}

typealias DiscoverOutlet = Components.Schemas.DiscoverCard.AlsoInPayloadPayload

extension DiscoverOutlet: @retroactive Identifiable {
    public var id: String { url }
    var name: String { Self.name(from: source) }
    var link: URL? { URLDisplay.webURL(url) }

    static func name(from source: String) -> String {
        source.replacingOccurrences(
            of: ", [0-9,.]+ (?:points|upvotes|reactions|votes)$",
            with: "",
            options: .regularExpression
        )
    }
}

typealias DiscoverCard = Components.Schemas.DiscoverCard

extension DiscoverCard: @retroactive Identifiable {
    var headline: String { question ?? title ?? "" }

    var section: DiscoverSection {
        switch kind {
        case "topic", "wind_down": return .topics
        case "event": return .comingUp
        case "read", "inbox": return .reading
        case "watch", "listen": return .watching
        default: return .forYou
        }
    }

    var systemImage: String {
        switch kind {
        case "read": return "doc.text"
        case "watch": return "play.rectangle"
        case "listen": return "headphones"
        case "event": return "calendar"
        case "inbox": return "envelope"
        case "action": return "bolt"
        case "check_in": return "bubble.left.and.text.bubble.right"
        case "resurface": return "arrow.uturn.backward"
        case "wind_down": return "moon.stars"
        default: return "sparkles"
        }
    }

    var externalURL: URL? {
        URLDisplay.webURL(url ?? href)
    }

    var discussionURL: URL? { URLDisplay.webURL(discussionUrl) }

    var otherOutlets: [DiscoverOutlet] { (alsoIn ?? []).filter { $0.link != nil } }

    var outlet: String? { source.map(DiscoverOutlet.name(from:)) }

    var body: String? { angle ?? summary ?? detail ?? premise }

    var isStory: Bool { kind == "wind_down" }

    var isLiveFeedCard: Bool { ["topic", "read", "watch", "listen", "wind_down"].contains(kind) }

    func subject(editionId: String) -> ConversationSubject {
        if kind == "read", let sourceId {
            return ConversationSubject(type: "source", id: sourceId)
        }
        return ConversationSubject(type: "discover_card", id: "\(editionId):\(id)")
    }
}

enum DiscoverSection: CaseIterable {
    case topics
    case forYou
    case comingUp
    case reading
    case watching

    var title: String {
        switch self {
        case .topics: return "Worth a look"
        case .forYou: return "For you"
        case .comingUp: return "Coming up"
        case .reading: return "Reading"
        case .watching: return "Watching and listening"
        }
    }
}

typealias DiscoverInterest = Components.Schemas.DiscoverInterest

typealias DiscoverEdition = Components.Schemas.DiscoverEdition

typealias DiscoverEditionSummary = Components.Schemas.DiscoverEditionSummary

extension DiscoverEditionSummary: @retroactive Identifiable {
    var isEvening: Bool { edition == "evening" }

    var day: Date? {
        DiscoverEditionSummary.dayFormatter.date(from: date)
    }

    var label: String {
        guard let day else { return date }
        let name = Calendar.current.isDateInToday(day)
            ? "Today"
            : Calendar.current.isDateInYesterday(day)
                ? "Yesterday"
                : day.formatted(.dateTime.weekday(.abbreviated).day())
        return isEvening ? "\(name) evening" : name
    }

    private static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .iso8601)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()
}

typealias DiscoverResponse = Components.Schemas.DiscoverResponse

typealias DiscoverRefreshResponse = Components.Schemas.DiscoverRefreshResponse

typealias DiscoverFeedbackRequest = Components.Schemas.DiscoverFeedbackRequest

typealias DiscoverFeedbackResponse = Components.Schemas.DiscoverFeedbackResponse

typealias DiscoverRecording = Components.Schemas.DiscoverEditionRecording

enum DiscoverMediaItem: String, Identifiable, CaseIterable {
    case episode
    case perch
    case week
    case windDown

    var id: String { rawValue }

    init?(slug: String) {
        guard let item = Self.allCases.first(where: { $0.slug == slug }) else { return nil }
        self = item
    }

    var slug: String {
        self == .windDown ? "wind-down" : rawValue
    }

    var title: String {
        switch self {
        case .episode: return "Today's episode"
        case .perch: return "The Perch"
        case .week: return "Your week"
        case .windDown: return "Wind down"
        }
    }
}

struct DiscoverMediaState: Equatable {
    var title: String
    var status: String
    var isReady: Bool
    var coverKey: String?
    var isWorking = false
}

typealias DiscoverEpisode = Components.Schemas.DiscoverEpisode
typealias DiscoverEpisodeChapter = Components.Schemas.DiscoverEpisodeChapter

extension DiscoverEpisodeChapter {
    var isReady: Bool { status == "ready" }

    func shot(at seconds: Double) -> (scene: Int, shot: Int) {
        let current = timings.firstIndex { seconds < $0.end }
        let sceneIndex = current ?? max(0, timings.count - 1)
        guard scenes.indices.contains(sceneIndex), timings.indices.contains(sceneIndex) else {
            return (0, 0)
        }
        let timing = timings[sceneIndex]
        let shots = max(1, scenes[sceneIndex].shots.count)
        let shotSeconds = max(1, (timing.end - timing.start) / Double(shots))
        let shot = min(shots - 1, max(0, Int((seconds - timing.start) / shotSeconds)))
        return (sceneIndex, shot)
    }
}

extension DiscoverEpisode {
    func watchedFraction(chapter index: Int, seconds: Double) -> Double {
        let lengths = chapters.map { $0.timings.last?.end ?? 0 }
        let total = lengths.reduce(0, +)
        let before = lengths.prefix(index).reduce(0, +)
        return total > 0 ? min(1, (before + seconds) / total) : 0
    }
}

typealias DiscoverEpisodeProgressRequest = Components.Schemas.DiscoverEpisodeProgress

typealias DiscoverWindDown = Components.Schemas.DiscoverWindDown

extension DiscoverWindDown {
    struct Kind: Identifiable {
        let id: String
        let title: String
        let detail: String
    }

    static let kinds = [
        Kind(id: "breathing", title: "Breathing", detail: "Slow, counted breaths"),
        Kind(id: "body_scan", title: "Body scan", detail: "Attention moves from head to toe"),
        Kind(id: "unwind", title: "Unwind", detail: "Set today down, one thing at a time"),
        Kind(id: "story", title: "Slow story", detail: "Nothing much happens, on purpose"),
        Kind(id: "read_back", title: "Read back", detail: "Your own highlights, read slowly"),
        Kind(id: "park", title: "Park tomorrow", detail: "Say what's on your mind, find it in the morning"),
        Kind(id: "sound", title: "Just the sound", detail: "No voice, only the sound and the scene")
    ]
    static let lengths = [5, 10, 20, 30]
    static let beds = ["night", "rain", "sea", "embers", "aurora"]
    static let afterVoiceMinutes = [0, 15, 30, 60]
    static let storyMinutes = 20

    static func title(forKind id: String) -> String {
        kinds.first { $0.id == id }?.title ?? id
    }

    var isSoundOnly: Bool { kind == "sound" }
    var sceneBed: String { bed }
    var isReady: Bool { isSoundOnly ? ambient : steps.first?.audio == true }
}

typealias DiscoverWindDownRequest = Components.Schemas.CreateDiscoverWindDown

typealias DiscoverWindDownTonight = Components.Schemas.DiscoverWindDownTonight

extension DiscoverWindDownTonight {
    func request(aboutToday: Bool) -> DiscoverWindDownRequest {
        DiscoverWindDownRequest(
            kind: kind,
            minutes: minutes,
            bed: bed,
            aboutToday: aboutToday ? nil : false,
            topic: topic
        )
    }
}

typealias DiscoverListenResponse = Components.Schemas.DiscoverListenResponse

typealias MediaSource = Components.Schemas.Source

extension MediaSource {
    var isPlayable: Bool { status == "available" && file != nil }

    var listen: SourceListen? {
        guard let value = metadata.additionalProperties["listen"]?.value else { return nil }

        return JSONObjectDecoding.decode(SourceListen.self, from: value)
    }
}

struct SourceListen: Decodable, Equatable {
    struct Passage: Decodable, Equatable {
        let text: String
        let audio: Bool
    }

    let status: String
    let contentHash: String
    let passages: [Passage]

    var isMaking: Bool { status == "making" }
    var isFailed: Bool { status == "failed" }
    var isPlayable: Bool { passages.first?.audio == true }

    var spokenMinutes: Int {
        let words = passages.reduce(0) { total, passage in
            total + passage.text.split(whereSeparator: \.isWhitespace).count
        }
        return max(1, Int((Double(words) / 2.5 / 60).rounded()))
    }
}

typealias DiscoverHealthSummary = Components.Schemas.DiscoverHealthSummary
