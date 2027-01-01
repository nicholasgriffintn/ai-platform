import Foundation
import Testing
@testable import Polychat

struct WorkTests {
    @Test func taskStatusExplainsWhatIsBlockingAndWhatCanStart() {
        #expect(WorkTaskPresentation.statusLabel(makeProjectTask(blockedReason: "awaiting_approval")) == "Needs approval")
        #expect(WorkTaskPresentation.canStart(makeProjectTask(status: "backlog")))
    }

    @Test func boardSectionsGroupByWhatThePersonShouldDoNextAndHideFinishedStandups() {
        let tasks = [
            makeProjectTask(id: "review", status: "review"),
            makeProjectTask(id: "running", status: "running"),
            makeProjectTask(id: "backlog", status: "backlog"),
            makeProjectTask(id: "done", status: "done"),
            makeProjectTask(id: "standup", status: "done", kind: "standup"),
            makeProjectTask(id: "blocked", status: "blocked")
        ]

        let sections = WorkTaskPresentation.sections(for: tasks)

        #expect(sections.map(\.group) == [.needsYou, .working, .upNext, .finished])
        #expect(sections[0].tasks.map(\.id).sorted() == ["blocked", "review"])
        #expect(sections[3].tasks.map(\.id) == ["done"])
    }

    @Test func inboxSplitsNeedsYouFromUpdatesLikeTheWeb() {
        let hire = decision(id: "hire", kind: "hire", projectId: nil, taskId: nil, conversationId: nil)
        let approval = notification(id: "approval", requiresAction: true, isRead: false)
        let completion = notification(id: "completion", requiresAction: false, isRead: true)
        let runApproval = attention(id: "run-approval", type: "run", kind: "approval")
        let taskApproval = attention(id: "task-approval", type: "task", kind: "approval")

        let needsYou = AttentionPlaces.entries(
            for: .needsYou,
            decisions: [hire],
            runs: [runApproval, taskApproval],
            notifications: [approval, completion]
        )
        let updates = AttentionPlaces.entries(
            for: .updates,
            decisions: [hire],
            runs: [runApproval, taskApproval],
            notifications: [approval, completion]
        )

        #expect(needsYou.map(\.id).sorted() == ["attention:run-approval", "decision:hire", "notification:approval"])
        #expect(updates.map(\.id) == ["notification:completion"])
    }

    @Test func everyInboxDecisionOpensSomewhere() {
        #expect(
            InboxDestination.of(decision(id: "standup", kind: "standup", projectId: "p", taskId: "t", conversationId: nil))
                == .task(projectId: "p", taskId: "t")
        )
        #expect(
            InboxDestination.of(decision(id: "waiting", kind: "waiting", projectId: "p", taskId: nil, conversationId: "c"))
                == .conversation("c")
        )
        #expect(
            InboxDestination.of(decision(id: "budget", kind: "budget", projectId: "p", taskId: nil, conversationId: nil))
                == .project("p")
        )
        #expect(
            InboxDestination.of(decision(id: "setup", kind: "setup", projectId: nil, taskId: nil, conversationId: nil))
                == .web("/work/w/setup")
        )
    }

    private func decision(id: String, kind: String, projectId: String?, taskId: String?, conversationId: String?) -> WorkInboxItem {
        WorkInboxItem(
            id: id, kind: kind, workspaceId: "w", projectId: projectId, taskId: taskId, teammateId: nil,
            title: id, detail: nil, dueAt: nil, conversationId: conversationId,
            since: "2026-10-29T08:00:00.000Z", deepLink: "/work/w/setup"
        )
    }

    private func notification(id: String, requiresAction: Bool, isRead: Bool) -> TaskInboxItem {
        TaskInboxItem(
            id: id, kind: requiresAction ? "approval" : "completion", taskId: id, projectId: "p", workspaceId: "w",
            projectName: "Project", objective: id, detail: nil, conversationId: nil,
            since: "2026-10-29T08:00:00.000Z", requiresAction: requiresAction, isRead: isRead, readAt: nil,
            deepLink: "/work/w/projects/p/tasks/\(id)"
        )
    }

    private func attention(id: String, type: String, kind: String) -> WorkAttentionItem {
        WorkAttentionItem(
            id: id, kind: kind, _type: type, resourceId: id, workspaceId: "w", workspaceName: "Workspace",
            projectId: "p", projectName: "Project", conversationId: nil, ownerUserId: 1, ownerName: "Owner", isUnread: true, title: id, detail: nil,
            occurredAt: "2026-10-29T08:00:00.000Z"
        )
    }
}
