import Foundation
import PolychatAPI

typealias TaskInboxResponse = Components.Schemas.ProjectTaskAttentionResponse
typealias TaskInboxItem = Components.Schemas.ProjectTaskAttentionItem
typealias TaskInboxMutationResponse = Components.Schemas.TaskInboxMutationResponse
typealias TaskNotificationPreferences = Components.Schemas.TaskNotificationPreferences
typealias TaskNotificationRegistration = Components.Schemas.TaskNotificationRegistration
typealias TaskNotificationSettings = Components.Schemas.TaskNotificationSettings
typealias UpdateTaskNotificationPreferencesRequest = Components.Schemas.UpdateTaskNotificationPreferences

extension TaskInboxItem: @retroactive Identifiable {}
extension TaskNotificationRegistration: @retroactive Identifiable {}

enum TaskInboxAction {
    case read
    case dismiss
}
