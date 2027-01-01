import Foundation
import PolychatAPI

typealias WorkAttentionResponse = Components.Schemas.WorkAttentionResponse

typealias WorkAttentionItem = Components.Schemas.WorkAttentionItem

extension WorkAttentionItem: @retroactive Identifiable {}

struct MobileWorkTarget: Codable, Hashable, Identifiable {
    let workspaceId: String
    let projectId: String
    let conversationId: String?
    let taskId: String?
    let runId: String?
    let interactionId: String?

    var id: String {
        runId ?? taskId ?? conversationId ?? "\(workspaceId):\(projectId)"
    }
}

struct SandboxRunDetail: Decodable {
    let run: SandboxRun
    let createdByUserId: Int
    let projectId: String?
    let conversationId: String?
}

struct SandboxRun: Decodable {
    let runId: String
    let repo: String
    let task: String
    let model: String
    let status: String
    let startedAt: String
    let updatedAt: String
    let completedAt: String?
    let manifest: SandboxRunManifest?

    var isTerminal: Bool {
        status == "completed" || status == "failed" || status == "cancelled"
    }
}

struct SandboxRunManifest: Decodable {
    let outcome: SandboxRunOutcome
    let changes: SandboxRunChanges
    let validation: SandboxRunValidation
    let residualRisks: [String]
    let incompleteWork: [String]
}

struct SandboxRunOutcome: Decodable {
    let status: String
    let success: Bool
    let summary: String?
    let error: String?
    let cancellationReason: String?
}

struct SandboxRunChanges: Decodable {
    let fileCount: Int
    let files: [String]
    let filesTruncated: Bool
    let summary: String?
}

struct SandboxRunValidation: Decodable {
    let qualityGate: String
    let checks: [SandboxRunValidationCheck]
}

struct SandboxRunValidationCheck: Decodable, Identifiable {
    let command: String
    let status: String
    let exitCode: Int?

    var id: String { "\(command):\(status)" }
}

struct SandboxRunEventsResponse: Decodable {
    let events: [SandboxRunEventEnvelope]

    enum CodingKeys: String, CodingKey {
        case events = "data"
    }
}

struct SandboxRunEventEnvelope: Decodable, Identifiable {
    let index: Int
    let recordedAt: String
    let event: SandboxRunEvent

    var id: Int { index }
}

struct SandboxRunEvent: Decodable {
    let type: String
    let message: String?
    let path: String?
    let changeType: String?
    let timestamp: String?
    let serviceName: String?
    let serviceStatus: String?
    let approvalStatus: String?
}

struct SandboxRunInstructionsResponse: Decodable {
    let instructions: [SandboxRunInstructionEnvelope]

    enum CodingKeys: String, CodingKey {
        case instructions = "data"
    }
}

struct SandboxRunInstructionEnvelope: Decodable, Identifiable {
    let index: Int
    let recordedAt: String
    let instruction: SandboxRunInstruction

    var id: Int { index }
}

struct SandboxRunInstruction: Decodable {
    let id: String
    let kind: String
    let requestId: String?
    let approvalStatus: String?
    let expiresAt: String?
    let resolvedAt: String?

    var canRespond: Bool {
        kind == "approval_request" &&
        resolvedAt == nil &&
        approvalStatus != "timed_out" &&
        approvalStatus != "rejected" &&
        approvalStatus != "approved"
    }
}

struct SandboxRunControl: Decodable {
    let runId: String
    let state: String
    let updatedAt: String
}

struct SandboxRunInstructionResponse: Decodable {
    let instruction: SandboxRunInstruction

    init(from decoder: Decoder) throws {
        instruction = try SandboxRunInstruction(from: decoder)
    }
}

typealias MobilePushEnvironment = Components.Schemas.MobilePushEnvironment
typealias MobilePushRegistration = Components.Schemas.MobilePushDevice

struct SubmitSandboxRunInstructionRequest: Encodable {
    let kind: String
    let idempotencyKey: String
    let content: String?
    let requestId: String?
    let approvalStatus: String?
}

struct EnvironmentActionRequest: Encodable {
    let action: String
    let expectedUpdatedAt: String

    enum CodingKeys: String, CodingKey {
        case action
        case expectedUpdatedAt = "expected_updated_at"
    }
}

struct EnvironmentResponse<Detail: Decodable>: Decodable {
    let id: String
    let kind: String
    let detail: Detail
}

struct EnvironmentListResponse<Detail: Decodable>: Decodable {
    let data: [EnvironmentResponse<Detail>]
}

extension WorkAttentionItem {
    var needsAction: Bool {
        kind == "approval" || kind == "input" || kind == "review"
    }

    var isRunning: Bool {
        kind == "running"
    }

    var target: MobileWorkTarget {
        MobileWorkTarget(
            workspaceId: workspaceId,
            projectId: projectId,
            conversationId: conversationId,
            taskId: _type == "run" ? nil : resourceId,
            runId: _type == "run" ? resourceId : nil,
            interactionId: nil
        )
    }
}

typealias BackgroundTask = Components.Schemas.GetTaskResponse

extension BackgroundTask: @retroactive Identifiable {
    var isActive: Bool {
        ["pending", "queued", "running"].contains(status ?? "")
    }

    var title: String {
        metadata.flatMap { JSONObjectDecoding.decode([String: JSONValue].self, fromJSONString: $0) }?["title"]?.stringValue
            ?? taskType.replacingOccurrences(of: "_", with: " ").capitalized
    }
}

typealias WorkspaceSummary = Components.Schemas.WorkspaceSummary

extension WorkspaceSummary: @retroactive Identifiable {}

typealias WorkspaceDetail = Components.Schemas.WorkspaceDetail

typealias ProjectSummary = Components.Schemas.ProjectSummary

extension ProjectSummary: @retroactive Identifiable {}

typealias ProjectDetail = Components.Schemas.ProjectDetail

typealias ProjectConversation = Components.Schemas.ProjectConversation

extension ProjectConversation: @retroactive Identifiable {
    var activityDate: Date {
        AppDateParser.parse(lastMessageAt ?? updatedAt ?? createdAt, fallback: Date.distantPast)
    }

    func conversation(projectId: String) -> Conversation {
        var conversation = Conversation(
            id: id,
            title: title ?? "Untitled conversation",
            messages: [],
            createdAt: AppDateParser.parse(createdAt, fallback: Date()),
            isLoadedFromAPI: true,
            lastMessageAt: AppDateParser.parse(lastMessageAt ?? updatedAt),
            messageCount: messageCount
        )
        conversation.projectId = projectId
        conversation.isPinned = isPinned
        conversation.isUnread = isUnread
        return conversation
    }
}

typealias WorkInboxItem = Components.Schemas.WorkInboxItem

extension WorkInboxItem: @retroactive Identifiable {
    var target: MobileWorkTarget? {
        guard let workspaceId, let projectId, let taskId else { return nil }
        return MobileWorkTarget(
            workspaceId: workspaceId,
            projectId: projectId,
            conversationId: nil,
            taskId: taskId,
            runId: nil,
            interactionId: nil
        )
    }
}

typealias ProjectTask = Components.Schemas.ProjectTask

extension ProjectTask: @retroactive Identifiable {
    var activityDate: Date {
        AppDateParser.parse(completedAt ?? updatedAt ?? createdAt, fallback: Date.distantPast)
    }
}

typealias WorkPlace = Components.Schemas.WorkPlace

typealias StandupAnswers = Components.Schemas.AnswerStandup
typealias WorkInboxResponse = Components.Schemas.WorkInboxResponse
