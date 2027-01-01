import Foundation
import PolychatAPI

typealias OutputHistoryResponse = Components.Schemas.OutputHistoryResponse
typealias OutputRevision = Components.Schemas.OutputRevision
typealias OutputRestoreCapability = Components.Schemas.OutputRestoreCapability
typealias OutputProvenance = Components.Schemas.OutputProvenance
typealias RestoredOutputResponse = Components.Schemas.Output

extension OutputRevision: @retroactive Identifiable {
    public var id: Int { revision }
}

extension Components.Schemas.ProvenanceSkill: @retroactive Identifiable {}
extension Components.Schemas.ProvenanceSource: @retroactive Identifiable {}
extension Components.Schemas.ProvenanceApproval: @retroactive Identifiable {}
