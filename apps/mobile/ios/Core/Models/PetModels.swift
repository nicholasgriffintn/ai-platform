import Foundation
import PolychatAPI

struct PetSelection: Codable, Equatable, Hashable {
    enum Source: String, Codable {
        case preset
        case custom
    }

    var source: Source
    var id: String

    static let `default` = PetSelection(source: .preset, id: "pip")

    var key: String { "\(source.rawValue):\(id)" }
}

typealias UserPet = Components.Schemas.UserPet

extension UserPet: @retroactive Identifiable {
    var selection: PetSelection { PetSelection(source: .custom, id: id) }
}

extension AuthUserSettings {
    var petSelection: PetSelection {
        guard let petId, !petId.isEmpty else { return .default }
        return PetSelection(source: PetSelection.Source(rawValue: petSource ?? "") ?? .preset, id: petId)
    }
}
