import Foundation
import PolychatAPI

typealias ProjectTaskInteraction = Components.Schemas.ProjectTaskInteraction

extension ProjectTaskInteraction {
    var isPending: Bool {
        status == "pending"
    }

    var isSupported: Bool {
        guard protocolVersion == 1 else {
            return false
        }

        switch _type {
        case "question":
            return questions?.isEmpty == false
        case "approval":
            return toolName?.isEmpty == false && reason?.isEmpty == false
        default:
            return false
        }
    }
}

typealias UserQuestion = Components.Schemas.UserQuestion

extension UserQuestion: @retroactive Identifiable {}

typealias UserQuestionOption = Components.Schemas.UserQuestionOption

extension UserQuestionOption: @retroactive Identifiable {
    public var id: String { label }
}

typealias UserQuestionAnswer = Components.Schemas.UserQuestionAnswer

typealias ProjectTaskDetailResponse = Components.Schemas.ProjectTaskDetailResponse

typealias ProjectTaskPlanEvidence = Components.Schemas.ProjectTaskPlanEvidence

typealias ProjectTaskResumeCapability = Components.Schemas.ProjectTaskResumeCapability

typealias ProjectTaskStageEvidence = Components.Schemas.ProjectTaskStageEvidence

extension ProjectTaskStageEvidence: @retroactive Identifiable {}

typealias ProjectTaskStageAttempt = Components.Schemas.ProjectTaskStageAttempt

extension ProjectTaskStageAttempt: @retroactive Identifiable {}

typealias ProjectTaskStageOutput = Components.Schemas.ProjectTaskStageOutput

extension ProjectTaskStageOutput: @retroactive Identifiable {}

typealias ProjectTaskActivityTimeline = Components.Schemas.ProjectTaskActivityTimeline

typealias ProjectTaskActivityItem = Components.Schemas.ProjectTaskActivityItem

extension ProjectTaskActivityItem: @retroactive Identifiable {
    var isSupported: Bool {
        protocolVersion == 1
    }
}

typealias ProjectTaskResponse = Components.Schemas.ProjectTaskResponse

struct AnswerProjectTaskQuestionsRequest: Encodable {
    let interactionId: String
    let answers: [UserQuestionAnswer]
}

struct ResolveProjectTaskApprovalRequest: Encodable {
    let interactionId: String
    let resolution: String
}

struct InteractionResponseItem<Payload: Encodable>: Encodable {
    let toolName: String
    let response: Payload

    private enum CodingKeys: String, CodingKey {
        case type
        case toolName = "tool_name"
        case response
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode("interaction_response", forKey: .type)
        try container.encode(toolName, forKey: .toolName)
        try container.encode(response, forKey: .response)
    }
}

struct ResponseInteractionRequest<Payload: Encodable>: Encodable {
    let input: [InteractionResponseItem<Payload>]
}

struct ProjectTaskDestination: Equatable {
    let workspaceId: String
    let projectId: String
    let taskId: String
    let conversationId: String?
}
