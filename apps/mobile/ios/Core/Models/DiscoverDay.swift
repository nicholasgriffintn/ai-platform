import Foundation
import PolychatAPI

enum DiscoverDayMode: String, Codable, CaseIterable, Identifiable {
    case office, remote, off
    var id: String { rawValue }
    var label: String {
        switch self {
        case .office: return "In the office"
        case .remote: return "Working from home"
        case .off: return "Day off"
        }
    }
}

typealias DiscoverDayProfile = Components.Schemas.DiscoverDayProfile
typealias DiscoverDayRequest = Components.Schemas.UpdateDiscoverDayProfile
typealias DiscoverDayOverride = Components.Schemas.DiscoverDayOverride
typealias DiscoverWorkday = Components.Schemas.DiscoverWorkday
typealias DiscoverMoments = Components.Schemas.DiscoverMoments
typealias DiscoverLineStatusPreferences = Components.Schemas.DiscoverLineStatusPreferences
typealias DiscoverNotificationPreferences = Components.Schemas.DiscoverNotificationPreferences
typealias DiscoverAudioPreferences = Components.Schemas.DiscoverAudioPreferences

extension DiscoverWorkday: @retroactive Identifiable {
    public var id: Int { weekday }

    var dayMode: DiscoverDayMode {
        get { DiscoverDayMode(rawValue: mode) ?? .off }
        set { mode = newValue.rawValue }
    }
}

extension DiscoverDayOverride {
    init(date: String, dayMode: DiscoverDayMode) {
        self.init(date: date, mode: dayMode.rawValue)
    }

    var dayMode: DiscoverDayMode { DiscoverDayMode(rawValue: mode) ?? .off }
}

struct DiscoverTransitLine: Identifiable, Equatable {
    let id: String
    let name: String

    static let all: [DiscoverTransitLine] = [
        ("bakerloo", "Bakerloo"), ("central", "Central"), ("circle", "Circle"), ("district", "District"),
        ("hammersmith-city", "Hammersmith & City"), ("jubilee", "Jubilee"), ("metropolitan", "Metropolitan"),
        ("northern", "Northern"), ("piccadilly", "Piccadilly"), ("victoria", "Victoria"),
        ("waterloo-city", "Waterloo & City"), ("elizabeth", "Elizabeth line"), ("dlr", "DLR"),
        ("liberty", "Liberty"), ("lioness", "Lioness"), ("mildmay", "Mildmay"), ("suffragette", "Suffragette"),
        ("weaver", "Weaver"), ("windrush", "Windrush"), ("tram", "Tram")
    ].map { DiscoverTransitLine(id: $0.0, name: $0.1) }
}

typealias DiscoverDeviceLocation = Components.Schemas.DiscoverDeviceLocation
typealias DiscoverNow = Components.Schemas.DiscoverNow
typealias DiscoverObservation = Components.Schemas.DiscoverObservation
typealias DiscoverFeedItem = Components.Schemas.DiscoverFeedItem
typealias DiscoverFeedPage = Components.Schemas.DiscoverFeedPage
typealias DiscoverAudioRelease = Components.Schemas.DiscoverAudioRelease
typealias DiscoverSeenRequest = Components.Schemas.DiscoverSeenRequest
typealias DiscoverMutationResponse = Components.Schemas.DiscoverMutationResponse

extension DiscoverObservation: @retroactive Identifiable {
    var isStale: Bool {
        stale || (AppDateParser.parse(expiresAt).map { $0 <= Date() } ?? true)
    }
}

extension DiscoverFeedItem: @retroactive Identifiable {}
extension DiscoverAudioRelease: @retroactive Identifiable {}

extension DiscoverFeedPage {
    var nextCursor: String? { hasMore ? lastId : nil }
}
