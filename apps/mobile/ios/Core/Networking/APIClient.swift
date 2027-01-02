import Foundation
import OpenAPIRuntime
import OpenAPIURLSession
import PolychatAPI

private let missingChatMessagesErrorMessage = "Missing required parameter: messages"

final class APIClient: ObservableObject {
    static let shared = APIClient()

    private static let maximumMediaBytes = 256 * 1024 * 1024

    private let baseURL: URL
    private let session: URLSession
    private let userAgent: String
    private var authToken: String?

    init(
        baseURL: URL = APIClient.defaultBaseURL(),
        session: URLSession = APIClient.defaultSession(),
        userAgent: String = APIClient.defaultUserAgent()
    ) {
        self.baseURL = baseURL
        self.session = session
        self.userAgent = userAgent
    }

    func setAuthToken(_ token: String?) {
        self.authToken = token
    }

    func authURL(path: String, queryItems: [URLQueryItem] = []) -> URL {
        buildURL(path: path, queryItems: queryItems)
    }

    func fetchAuthStatus() async throws -> AuthStatusResponse {
        try await send(path: "/auth/me", method: "GET")
    }

    func fetchToken() async throws -> TokenResponse {
        try await send(path: "/auth/token", method: "GET")
    }

    func exchangeNativeAuthCode(_ code: String) async throws -> TokenResponse {
        try await send(
            path: "/auth/native/exchange",
            method: "POST",
            body: NativeAuthExchangeRequest(code: code)
        )
    }

    func signInWithApple(identityToken: String, nonce: String, fullName: String?) async throws -> TokenResponse {
        try await send(
            path: "/auth/apple",
            method: "POST",
            body: AppleSignInRequest(identityToken: identityToken, nonce: nonce, fullName: fullName)
        )
    }

    func requestMagicLink(email: String, redirectUri: String) async throws -> SuccessResponse {
        try await send(
            path: "/auth/magic-link/request",
            method: "POST",
            body: MagicLinkRequest(email: email, redirectUri: redirectUri)
        )
    }

    func verifyMagicLink(token: String) async throws -> SuccessResponse {
        try await send(
            path: "/auth/magic-link/verify",
            method: "POST",
            body: MagicLinkVerifyRequest(token: token)
        )
    }

    func startDeviceSignIn(clientName: String, scope: DeviceCredentialScope) async throws -> DeviceCode {
        try await send(
            path: "/auth/device/code",
            method: "POST",
            body: DeviceCodeRequest(clientName: clientName, scope: scope)
        )
    }

    func pollDeviceSignIn(deviceCode: String) async throws -> DeviceTokenResponse {
        try await send(
            path: "/auth/device/token",
            method: "POST",
            body: DeviceTokenRequest(deviceCode: deviceCode)
        )
    }

    func fetchDeviceSignIn(userCode: String) async throws -> DeviceAuthorisation {
        try await send(path: "/auth/device/\(userCode)", method: "GET")
    }

    func decideDeviceSignIn(userCode: String, approve: Bool) async throws -> DeviceDecisionResponse {
        try await send(
            path: "/auth/device/\(userCode)/decision",
            method: "POST",
            body: DeviceDecisionRequest(decision: approve ? "approve" : "deny")
        )
    }

    func fetchAgeGate() async throws -> AgeGateResponse {
        try await send(path: "/auth/age", method: "GET")
    }

    func confirmAge(birthDate: String) async throws -> AgeGateResponse {
        try await send(
            path: "/auth/age",
            method: "POST",
            body: AgeConfirmationRequest(birthDate: birthDate)
        )
    }

    func logout() async throws -> SuccessResponse {
        try await send(path: "/auth/logout", method: "POST", emptyBody: true)
    }

    func fetchTaskInbox() async throws -> TaskInboxResponse {
        try await generated { try await $0.getNotifications().ok.body.json }
    }

    func fetchPolyAgenda() async throws -> PolyAgenda {
        try await generated { try await $0.getPolyAgenda().ok.body.json }
    }

    func fetchUserPets() async throws -> [UserPet] {
        try await generated { try await $0.getPets(query: .init(limit: 50)).ok.body.json.data }
    }

    func fetchUserPet(id: String) async throws -> UserPet {
        try await generated { try await $0.getPetsByPetId(path: .init(petId: id)).ok.body.json }
    }

    func fetchUserPetSheet(id: String) async throws -> Data {
        try await media { client in
            switch try await client.getPetsByPetIdSheet(path: .init(petId: id)).ok.body {
            case .png(let sheet), .imageWebp(let sheet):
                return sheet
            }
        }
    }

    func updatePetAnimation(enabled: Bool) async throws {
        _ = try await generated { try await $0.patchAccount(body: .json(.init(petAnimationEnabled: enabled))).ok }
    }

    func updatePetSelection(_ selection: PetSelection) async throws {
        _ = try await generated {
            try await $0.patchAccount(
                body: .json(.init(petSource: .init(rawValue: selection.source.rawValue), petId: selection.id))
            ).ok
        }
    }

    func fetchDiscover() async throws -> DiscoverResponse {
        try await generated { try await $0.getDiscover().ok.body.json }
    }

    func fetchDiscoverFeed(before: String) async throws -> DiscoverFeedPage {
        try await generated { try await $0.getDiscoverFeed(query: .init(after: before)).ok.body.json }
    }

    func refreshDiscoverCurrent() async throws -> DiscoverRefreshResponse {
        try await generated { try await $0.postDiscoverCurrentRefresh().ok.body.json }
    }

    func markDiscoverSeen(_ request: DiscoverSeenRequest) async throws -> DiscoverMutationResponse {
        try await generated { try await $0.postDiscoverFeedSeen(body: .json(request)).ok.body.json }
    }

    func dismissDiscoverItem(_ id: String) async throws -> DiscoverMutationResponse {
        try await generated { try await $0.postDiscoverFeedByItemIdDismiss(path: .init(itemId: id)).ok.body.json }
    }

    func updateDiscoverDay(_ request: DiscoverDayRequest) async throws -> DiscoverDayProfile {
        try await generated { try await $0.patchDiscoverDayProfile(body: .json(request)).ok.body.json }
    }

    func fetchDiscoverEdition(date: String, edition: String) async throws -> DiscoverEdition {
        try await generated {
            try await $0.getDiscoverEditionsByDate(path: .init(date: date), query: .init(edition: edition)).ok.body.json
        }
    }

    func followDiscoverTopic(_ topic: String) async throws -> DiscoverFollow {
        try await generated { try await $0.postDiscoverFollows(body: .json(.init(topic: topic))).ok.body.json }
    }

    func unfollowDiscoverTopic(notebookId: String) async throws {
        _ = try await generated { try await $0.deleteDiscoverFollowsByNotebookId(path: .init(notebookId: notebookId)).ok }
    }

    func refreshDiscover() async throws -> DiscoverRefreshResponse {
        try await generated { try await $0.postDiscoverRefresh().ok.body.json }
    }

    func updateDiscoverSettings(enabled: Bool, positiveNews: Bool? = nil, evening: Bool? = nil) async throws -> DiscoverSettings {
        try await generated {
            try await $0.patchDiscoverSettings(
                body: .json(.init(
                    enabled: enabled,
                    timezone: TimeZone.current.identifier,
                    positiveNews: positiveNews,
                    evening: evening
                ))
            ).ok.body.json
        }
    }

    func fetchSourceCover(id: String) async throws -> Data {
        try await media { try await $0.getSourcesBySourceIdCover(path: .init(sourceId: id)).ok.body.image_Ast_ }
    }

    func fetchDiscoverWindDownBed(_ bed: String) async throws -> Data {
        try await media { try await $0.getDiscoverWindDownBedsByBed(path: .init(bed: bed)).ok.body.audioMpeg }
    }

    func fetchDiscoverWindDownTonight() async throws -> DiscoverWindDownTonight {
        try await generated { try await $0.getDiscoverWindDownTonight().ok.body.json }
    }

    func shareDiscoverHealth(_ summary: DiscoverHealthSummary) async throws {
        _ = try await generated { try await $0.putDiscoverHealth(body: .json(summary)).ok }
    }

    func stopSharingDiscoverHealth() async throws {
        _ = try await generated { try await $0.deleteDiscoverHealth().noContent }
    }

    func shareDiscoverLocation(_ location: DiscoverDeviceLocation) async throws {
        _ = try await generated { try await $0.putDiscoverCurrentLocation(body: .json(location)).ok }
    }

    func stopSharingDiscoverLocation() async throws {
        _ = try await generated { try await $0.deleteDiscoverCurrentLocation().noContent }
    }

    func shareDeviceActivity(machineId: String, _ activity: DeviceActivity) async throws -> DeviceActivityResponse {
        try await generated {
            try await $0.patchMachinesByMachineIdActivity(
                path: .init(machineId: machineId),
                body: .json(activity)
            ).ok.body.json
        }
    }

    func sendRipple(_ batch: ClientAnalyticsBatch) async throws -> ClientAnalyticsBatchResponse {
        try await generated { try await $0.postRipple(body: .json(batch)).ok.body.json }
    }

    func sendDiscoverFeedback(_ request: DiscoverFeedbackRequest) async throws -> DiscoverFeedbackResponse {
        try await generated { try await $0.postDiscoverFeedback(body: .json(request)).ok.body.json }
    }

    func fetchDiscoverCover(coverId: String) async throws -> Data {
        try await media { try await $0.getDiscoverCoversByCoverId(path: .init(coverId: coverId)).ok.body.png }
    }

    func authorisedRequest(path: String) -> URLRequest {
        makeRequest(path: path, method: "GET", bodyData: nil, contentType: nil)
    }

    func fetchDiscoverItemImage(id: String) async throws -> Data? {
        do {
            return try await media { try await $0.getDiscoverFeedByItemIdImage(path: .init(itemId: id)).ok.body.image_Ast_ }
        } catch APIClientError.httpStatus(404, _) {
            return nil
        }
    }

    func fetchDiscoverEpisode(id: String) async throws -> DiscoverEpisode {
        try await generated { try await $0.getDiscoverEpisodesByEpisodeId(path: .init(episodeId: id)).ok.body.json }
    }

    func recordDiscoverEpisodeProgress(id: String, _ request: DiscoverEpisodeProgressRequest) async throws {
        _ = try await generated {
            try await $0.postDiscoverEpisodesByEpisodeIdProgress(path: .init(episodeId: id), body: .json(request)).ok
        }
    }

    func requestDiscoverEpisode(editionId: String) async throws {
        _ = try await generated { try await $0.postDiscoverEditionsByEditionIdEpisode(path: .init(editionId: editionId)).ok }
    }

    func fetchDiscoverEpisodeAudio(id: String, chapter: Int) async throws -> Data {
        try await media {
            try await $0.getDiscoverEpisodesByEpisodeIdChaptersByChapterAudio(
                path: .init(episodeId: id, chapter: chapter)
            ).ok.body.audioMpeg
        }
    }

    func fetchDiscoverEpisodeShot(id: String, chapter: Int, scene: Int, shot: Int) async throws -> Data {
        try await media {
            try await $0.getDiscoverEpisodesByEpisodeIdChaptersByChapterScenesBySceneShotsByShot(
                path: .init(episodeId: id, chapter: chapter, scene: scene, shot: shot)
            ).ok.body.image_Ast_
        }
    }

    func requestDiscoverListen(editionId: String) async throws -> DiscoverListenResponse {
        try await generated { try await $0.postDiscoverEditionsByEditionIdListen(path: .init(editionId: editionId)).ok.body.json }
    }

    func requestDiscoverWeek(editionId: String) async throws {
        _ = try await generated { try await $0.postDiscoverEditionsByEditionIdWeek(path: .init(editionId: editionId)).ok }
    }

    func fetchDiscoverRecording(editionId: String, recording: DiscoverRecording) async throws -> MediaSource {
        try await generated {
            try await $0.getDiscoverEditionsByEditionIdRecordingsByRecording(
                path: .init(editionId: editionId, recording: recording)
            ).ok.body.json
        }
    }

    func fetchDiscoverRecordingAudio(editionId: String, recording: DiscoverRecording) async throws -> Data {
        try await media {
            try await $0.getDiscoverEditionsByEditionIdRecordingsByRecordingAudio(
                path: .init(editionId: editionId, recording: recording)
            ).ok.body.audio_Ast_
        }
    }

    func fetchSource(id: String) async throws -> MediaSource {
        try await generated { try await $0.getSourcesBySourceId(path: .init(sourceId: id)).ok.body.json }
    }

    func startSourceListen(id: String) async throws -> MediaSource {
        try await generated { try await $0.postSourcesBySourceIdListen(path: .init(sourceId: id)).ok.body.json }
    }

    func fetchSourceListenPassage(id: String, passage: Int) async throws -> Data {
        try await media {
            try await $0.getSourcesBySourceIdListenByPassage(path: .init(sourceId: id, passage: passage)).ok.body.audio_Ast_
        }
    }

    func fetchSourceContent(id: String) async throws -> Data {
        try await media { try await $0.getSourcesBySourceIdContent(path: .init(sourceId: id)).ok.body.any }
    }

    func startDiscoverWindDown(_ request: DiscoverWindDownRequest) async throws -> DiscoverWindDown {
        try await generated { try await $0.postDiscoverWindDown(body: .json(request)).ok.body.json }
    }

    func startDiscoverStory(editionId: String, cardId: String) async throws -> DiscoverWindDown {
        try await generated {
            try await $0.postDiscoverEditionsByEditionIdCardsByCardIdStory(
                path: .init(editionId: editionId, cardId: cardId)
            ).ok.body.json
        }
    }

    func fetchDiscoverWindDown(id: String) async throws -> DiscoverWindDown {
        try await generated { try await $0.getDiscoverWindDownByWindDownId(path: .init(windDownId: id)).ok.body.json }
    }

    func fetchDiscoverWindDownStepAudio(id: String, step: Int) async throws -> Data {
        try await media {
            try await $0.getDiscoverWindDownByWindDownIdStepsByStepAudio(
                path: .init(windDownId: id, step: step)
            ).ok.body.audioMpeg
        }
    }

    func fetchTeammates() async throws -> [TeammateSummary] {
        try await generated { try await $0.getTeammates().ok.body.json.data }
    }

    func fetchTeammateRoster() async throws -> [TeammateRosterEntry] {
        try await generated { try await $0.getTeammatesRoster().ok.body.json.data }
    }

    func fetchTaskNotificationSettings() async throws -> TaskNotificationSettings {
        try await generated { try await $0.getNotificationsSettings().ok.body.json }
    }

    func updateTaskNotificationPreferences(
        _ request: UpdateTaskNotificationPreferencesRequest
    ) async throws -> TaskNotificationSettings {
        try await generated { try await $0.patchNotificationsSettings(body: .json(request)).ok.body.json }
    }

    func updateTaskInbox(itemIds: [String], action: TaskInboxAction) async throws -> TaskInboxMutationResponse {
        try await generated { client in
            switch action {
            case .read:
                try await client.postNotificationsRead(body: .json(.init(itemIds: itemIds))).ok.body.json
            case .dismiss:
                try await client.postNotificationsDismiss(body: .json(.init(itemIds: itemIds))).ok.body.json
            }
        }
    }

    func fetchOutputHistory(id: String) async throws -> OutputHistoryResponse {
        try await generated { try await $0.getOutputsByOutputIdRevisions(path: .init(outputId: id)).ok.body.json }
    }

    func restoreOutputRevision(
        outputId: String,
        revision: Int,
        expectedRevision: Int
    ) async throws -> RestoredOutputResponse {
        try await generated {
            try await $0.postOutputsByOutputIdRevisionsByRevisionIdRestore(
                path: .init(outputId: outputId, revisionId: revision),
                body: .json(.init(expectedRevision: expectedRevision))
            ).ok.body.json
        }
    }

    func createResponse(
        messages: [ChatMessage],
        modelId: String?,
        provider: String? = nil,
        conversationId: String? = nil,
        settings: ChatSettings? = nil,
        agentTeammateId: String? = nil
    ) async throws -> PlatformResponse {
        let requestBody = CreateResponseRequest(
            messages: messages,
            model: modelId,
            provider: provider,
            store: true,
            conversationId: conversationId,
            settings: settings,
            agentTeammateId: agentTeammateId
        )
        try validateResponseRequest(requestBody)

        return try await send(path: "/responses", method: "POST", body: requestBody)
    }

    func streamResponse(
        messages: [ChatMessage],
        modelId: String?,
        provider: String? = nil,
        conversationId: String? = nil,
        settings: ChatSettings? = nil,
        idempotencyKey: String = UUID().uuidString,
        modelTier: String? = nil,
        computeSite: String = "hosted",
        agentTeammateId: String? = nil,
        projectId: String? = nil,
        subject: ConversationSubject? = nil
    ) -> AsyncThrowingStream<ChatStreamEvent, Error> {
        let requestBody = CreateResponseRequest(
            messages: messages,
            model: modelId,
            provider: provider,
            store: true,
            conversationId: conversationId,
            settings: settings,
            stream: true,
            modelTier: modelTier,
            computeSite: computeSite,
            idempotencyKey: idempotencyKey,
            agentTeammateId: agentTeammateId,
            projectId: projectId,
            subject: subject
        )
        guard requestBody.hasMessages else {
            return AsyncThrowingStream { continuation in
                continuation.finish(throwing: APIClientError.invalidRequest(missingChatMessagesErrorMessage))
            }
        }

        return responseStream(requestBody)
    }

    func streamApprovedConnectorOperation(
        messages: [ChatMessage],
        modelId: String?,
        provider: String?,
        conversationId: String,
        settings: ChatSettings?,
        approvalId: String,
        idempotencyKey: String,
        modelTier: String?,
        computeSite: String,
        projectId: String?
    ) -> AsyncThrowingStream<ChatStreamEvent, Error> {
        let requestBody = CreateResponseRequest(
            messages: messages,
            model: modelId,
            provider: provider,
            store: true,
            conversationId: conversationId,
            settings: settings,
            stream: true,
            modelTier: modelTier,
            computeSite: computeSite,
            idempotencyKey: idempotencyKey,
            connectorApprovalId: approvalId,
            projectId: projectId
        )

        return responseStream(requestBody)
    }

    func streamApprovalDecisions(
        responseId: String,
        decisions: [ToolApprovalDecision],
        idempotencyKey: String
    ) -> AsyncThrowingStream<ChatStreamEvent, Error> {
        responseStream(
            ResponseInputRequest(decisions: decisions, idempotencyKey: idempotencyKey),
            path: "/responses/\(responseId)/input"
        )
    }

    private func responseStream<Body: Encodable>(
        _ requestBody: Body,
        path: String = "/responses"
    ) -> AsyncThrowingStream<ChatStreamEvent, Error> {
        AsyncThrowingStream { continuation in
            let task = Task(priority: .userInitiated) {
                do {
                    try await self.stream(path: path, method: "POST", body: requestBody, continuation: continuation)
                } catch {
                    continuation.finish(throwing: error)
                }
            }

            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }

    func fetchModels() async throws -> ModelsResponse {
        let response: ModelListResponse = try await send(
            path: "/models",
            method: "GET",
            additionalHeaders: ["Cache-Control": "no-cache"]
        )

        return Dictionary(response.data.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    func fetchModelTiers() async throws -> ModelTiersResponse {
        try await send(path: "/models/tiers", method: "GET")
    }

    func fetchMachines() async throws -> [MachineRecord] {
        let response: EnvironmentListResponse<MachineRecord> = try await send(
            path: "/environments",
            method: "GET",
            queryItems: [URLQueryItem(name: "kind", value: "machine")]
        )

        return response.data.map(\.detail)
    }

    func fetchWorkspaces() async throws -> [WorkspaceSummary] {
        try await generated { try await $0.getWorkspaces().ok.body.json.data }
    }

    func requestSyncGrant(deviceId: String) async throws -> DeviceSyncGrant {
        try await generated { try await $0.postSyncGrant(body: .json(.init(deviceId: deviceId))).ok.body.json }
    }

    func fetchWorkspace(id: String) async throws -> WorkspaceDetail {
        try await generated { try await $0.getWorkspacesByWorkspaceId(path: .init(workspaceId: id)).ok.body.json }
    }

    func fetchProject(id: String) async throws -> ProjectDetail {
        try await generated { try await $0.getProjectsByProjectId(path: .init(projectId: id)).ok.body.json }
    }

    func fetchWorkAttention(limit: Int = 25) async throws -> WorkAttentionResponse {
        try await generated { try await $0.getAttention(query: .init(limit: limit)).ok.body.json }
    }

    func fetchWorkInbox() async throws -> WorkInboxResponse {
        try await generated { try await $0.getAttentionInbox().ok.body.json }
    }

    func decideHire(workspaceId: String, teammateId: String, approve: Bool) async throws {
        _ = try await generated {
            try await $0.postWorkspacesByWorkspaceIdTeamByTeammateIdDecision(
                path: .init(workspaceId: workspaceId, teammateId: teammateId),
                body: .json(.init(decision: approve ? .approve : .reject))
            ).ok
        }
    }

    func approveCurrentSetupPlan(workspaceId: String) async throws {
        let state = try await generated {
            try await $0.getWorkspacesByWorkspaceIdSetup(path: .init(workspaceId: workspaceId)).ok.body.json
        }
        guard let setup = state.setup, setup.appliedAt == nil else { return }

        _ = try await generated {
            try await $0.postWorkspacesByWorkspaceIdSetupApprove(
                path: .init(workspaceId: workspaceId),
                body: .json(.init(revision: setup.revision))
            ).ok
        }
    }

    func fetchStandupDraft(projectId: String, taskId: String) async throws -> StandupAnswers {
        try await generated {
            try await $0.getProjectsByProjectIdTasksByTaskIdStandupDraft(
                path: .init(projectId: projectId, taskId: taskId)
            ).ok.body.json
        }
    }

    func answerStandup(projectId: String, taskId: String, answers: StandupAnswers) async throws {
        _ = try await generated {
            try await $0.postProjectsByProjectIdTasksByTaskIdAnswerStandup(
                path: .init(projectId: projectId, taskId: taskId),
                body: .json(answers)
            ).ok
        }
    }

    func fetchBackgroundTasks() async throws -> [BackgroundTask] {
        try await generated { try await $0.getTasks().ok.body.json.data }
    }

    func fetchSandboxRun(id: String) async throws -> SandboxRunDetail {
        let response: EnvironmentResponse<SandboxRunDetail> = try await send(
            path: "/environments/\(id)",
            method: "GET",
            queryItems: [URLQueryItem(name: "kind", value: "sandbox")]
        )

        return response.detail
    }

    func acceptProjectTask(projectId: String, taskId: String) async throws -> ProjectTaskResponse {
        try await generated {
            try await $0.postProjectsByProjectIdTasksByTaskIdAccept(
                path: .init(projectId: projectId, taskId: taskId)
            ).ok.body.json
        }
    }

    func fetchProjectTasks(projectId: String, includeDone: Bool) async throws -> [ProjectTask] {
        try await generated {
            try await $0.getProjectsByProjectIdTasks(
                path: .init(projectId: projectId),
                query: .init(includeDone: includeDone ? ._true : nil)
            ).ok.body.json.data
        }
    }

    func fetchMyWorkTasks() async throws -> [ProjectTask] {
        try await generated { try await $0.getAttentionTasks().ok.body.json.tasks }
    }

    func createProjectTask(projectId: String, objective: String) async throws -> ProjectTaskResponse {
        try await generated {
            try await $0.postProjectsByProjectIdTasks(
                path: .init(projectId: projectId),
                body: .json(.init(objective: objective))
            ).ok.body.json
        }
    }

    func startProjectTask(projectId: String, taskId: String) async throws -> ProjectTaskResponse {
        try await generated {
            try await $0.postProjectsByProjectIdTasksByTaskIdStart(
                path: .init(projectId: projectId, taskId: taskId)
            ).ok.body.json
        }
    }

    func fetchSandboxRunEvents(id: String) async throws -> SandboxRunEventsResponse {
        try await send(path: "/environments/\(id)/events", method: "GET")
    }

    func fetchSandboxRunInstructions(id: String) async throws -> SandboxRunInstructionsResponse {
        try await send(path: "/environments/\(id)/instructions", method: "GET")
    }

    func fetchSandboxRunControl(id: String) async throws -> SandboxRunControl {
        try await send(path: "/environments/\(id)/control", method: "GET")
    }

    func sendSandboxRunInstruction(
        id: String,
        kind: String,
        content: String? = nil,
        requestId: String? = nil,
        approvalStatus: String? = nil
    ) async throws -> SandboxRunInstructionResponse {
        try await send(
            path: "/environments/\(id)/instructions",
            method: "POST",
            body: SubmitSandboxRunInstructionRequest(
                kind: kind,
                idempotencyKey: UUID().uuidString,
                content: content,
                requestId: requestId,
                approvalStatus: approvalStatus
            )
        )
    }

    func updateSandboxRunControl(
        id: String,
        action: String,
        expectedUpdatedAt: String
    ) async throws -> SandboxRunControl {
        try await send(
            path: "/environments/\(id)/actions",
            method: "POST",
            queryItems: [URLQueryItem(name: "kind", value: "sandbox")],
            body: EnvironmentActionRequest(
                action: action,
                expectedUpdatedAt: expectedUpdatedAt
            )
        )
    }

    func registerMobilePushDevice(token: String, environment: MobilePushEnvironment) async throws -> MobilePushRegistration {
        try await generated {
            try await $0.postDevices(
                body: .json(
                    .init(
                        token: token,
                        environment: environment,
                        appBundleId: Bundle.main.bundleIdentifier ?? "app.polychat"
                    )
                )
            ).ok.body.json
        }
    }

    func unregisterMobilePushDevice(token: String) async throws {
        _ = try await generated { try await $0.deleteDevicesByDeviceId(path: .init(deviceId: token)).ok }
    }

    func generateTitle(conversationId: String, messages: [ChatMessage]) async throws -> TitleGenerationResponse {
        try await send(
            path: "/conversations/\(conversationId)/title",
            method: "POST",
            body: TitleGenerationRequest(messages: messages)
        )
    }

    func fetchConversations(
        limit: Int = 50,
        after: String? = nil,
        includeArchived: Bool = false
    ) async throws -> ConversationListResponse {
        var queryItems = [
            URLQueryItem(name: "limit", value: String(limit)),
            URLQueryItem(name: "archived", value: includeArchived ? "all" : "active")
        ]

        if let after {
            queryItems.append(URLQueryItem(name: "after", value: after))
        }

        return try await send(path: "/conversations", method: "GET", queryItems: queryItems)
    }

    func fetchConversations(
        about subject: ConversationSubject,
        limit: Int
    ) async throws -> ConversationListResponse {
        try await send(
            path: "/conversations",
            method: "GET",
            queryItems: [
                URLQueryItem(name: "subject_type", value: subject.type),
                URLQueryItem(name: "subject_id", value: subject.id),
                URLQueryItem(name: "limit", value: String(limit))
            ]
        )
    }

    func fetchConversation(
        id: String,
        refreshPending: Bool = true
    ) async throws -> ConversationDetailResponse {
        var queryItems = [URLQueryItem(name: "item_limit", value: "100")]

        if refreshPending {
            queryItems.insert(URLQueryItem(name: "refresh_pending", value: "true"), at: 0)
        }

        return try await send(
            path: "/conversations/\(id)",
            method: "GET",
            queryItems: queryItems
        )
    }

    func fetchConversationMessages(
        id: String,
        before: String,
        limit: Int = 100
    ) async throws -> ConversationMessagePageResponse {
        try await send(
            path: "/conversations/\(id)/items",
            method: "GET",
            queryItems: [
                URLQueryItem(name: "before", value: before),
                URLQueryItem(name: "limit", value: String(limit))
            ]
        )
    }

    func fetchResponseSnapshot(id: String) async throws -> ResponseSnapshot {
        try await send(path: "/responses/\(id)", method: "GET")
    }

    func fetchResponseEvents(
        id: String,
        after: Int,
        limit: Int = 100
    ) async throws -> ResponseReplayResponse {
        try await send(
            path: "/responses/\(id)/events",
            method: "GET",
            queryItems: [
                URLQueryItem(name: "after", value: String(after)),
                URLQueryItem(name: "limit", value: String(limit))
            ]
        )
    }

    func cancelResponse(
        id: String,
        expectedAttempt: Int,
        idempotencyKey: String = UUID().uuidString
    ) async throws -> PlatformResponse {
        try await send(
            path: "/responses/\(id)/cancel",
            method: "POST",
            body: CancelResponseRequest(expectedAttempt: expectedAttempt, idempotencyKey: idempotencyKey)
        )
    }

    func fetchConnectorApproval(id: String) async throws -> ConnectorOperationApproval {
        try await send(path: "/approvals/\(id)", method: "GET")
    }

    func resolveConnectorApproval(
        id: String,
        resolution: String
    ) async throws -> ConnectorApprovalResolution {
        try await send(
            path: "/approvals/\(id)",
            method: "PATCH",
            body: ResolveApprovalRequest(state: resolution)
        )
    }

    func fetchProjectTask(projectId: String, taskId: String) async throws -> ProjectTaskDetailResponse {
        try await generated {
            try await $0.getProjectsByProjectIdTasksByTaskId(
                path: .init(projectId: projectId, taskId: taskId)
            ).ok.body.json
        }
    }

    func answerProjectTaskQuestions(
        projectId: String,
        taskId: String,
        interactionId: String,
        answers: [UserQuestionAnswer]
    ) async throws -> ProjectTaskResponse {
        try await sendProjectTaskInteraction(
            projectId: projectId,
            taskId: taskId,
            toolName: "ask_user",
            payload: AnswerProjectTaskQuestionsRequest(interactionId: interactionId, answers: answers)
        )
    }

    func resolveProjectTaskApproval(
        projectId: String,
        taskId: String,
        interactionId: String,
        resolution: String
    ) async throws -> ProjectTaskResponse {
        try await sendProjectTaskInteraction(
            projectId: projectId,
            taskId: taskId,
            toolName: "tool_approval",
            payload: ResolveProjectTaskApprovalRequest(interactionId: interactionId, resolution: resolution)
        )
    }

    private func sendProjectTaskInteraction<Payload: Encodable>(
        projectId: String,
        taskId: String,
        toolName: String,
        payload: Payload
    ) async throws -> ProjectTaskResponse {
        let detail = try await fetchProjectTask(projectId: projectId, taskId: taskId)

        guard let responseId = detail.task.runId else {
            throw APIClientError.invalidRequest("This task has no response waiting for input.")
        }

        let _: PlatformResponse = try await send(
            path: "/responses/\(responseId)/input",
            method: "POST",
            body: ResponseInteractionRequest(
                input: [InteractionResponseItem(toolName: toolName, response: payload)]
            )
        )

        return ProjectTaskResponse(task: try await fetchProjectTask(projectId: projectId, taskId: taskId).task)
    }

    func updateConversation(
        id: String,
        title: String? = nil,
        messages: [ChatMessage]? = nil,
        parentConversationId: String? = nil,
        parentMessageId: String? = nil
    ) async throws {
        let _: EmptyResponse = try await send(
            path: "/conversations/\(id)",
            method: "PATCH",
            body: UpdateConversationRequest(
                title: title,
                messages: messages,
                parentConversationId: parentConversationId,
                parentMessageId: parentMessageId
            )
        )
    }

    func deleteConversation(id: String) async throws {
        let _: SuccessResponse = try await send(path: "/conversations/\(id)", method: "DELETE")
    }

    func uploadFile(
        data: Data,
        fileName: String,
        mimeType: String,
        fileType: String,
        convertToMarkdown: Bool = false,
        conversionOptions: MarkdownConversionOptions? = nil
    ) async throws -> UploadResponse {
        var formData = MultipartFormData()
        formData.appendFile(
            name: "file",
            fileName: fileName,
            mimeType: mimeType,
            data: data
        )
        formData.appendField(name: "file_type", value: fileType)
        if convertToMarkdown {
            formData.appendField(name: "convert_to_markdown", value: "true")
        }
        if let conversionOptions {
            let optionsData = try JSONEncoder().encode(conversionOptions)
            formData.appendField(
                name: "conversion_options",
                value: String(decoding: optionsData, as: UTF8.self)
            )
        }

        return try await send(
            path: "/uploads",
            method: "POST",
            bodyData: formData.finalizedBody(),
            contentType: formData.contentType
        )
    }

    func transcribeAudio(data: Data, fileName: String, mimeType: String) async throws -> TranscriptionResponse {
        var formData = MultipartFormData()
        formData.appendFile(
            name: "audio",
            fileName: fileName,
            mimeType: mimeType,
            data: data
        )

        return try await send(
            path: "/audio/transcribe",
            method: "POST",
            bodyData: formData.finalizedBody(),
            contentType: formData.contentType
        )
    }

    func generateSpeech(input: String, store: Bool = true) async throws -> SpeechGenerationResponse {
        let envelope: SpeechGenerationEnvelope = try await send(
            path: "/audio/speech",
            method: "POST",
            body: SpeechGenerationRequest(input: input, store: store)
        )

        return envelope.response
    }

    func initialize() async throws {
        if authToken == nil, let storedToken = try KeychainTokenStore.shared.load(), storedToken.isUsable {
            authToken = storedToken.value
        }
    }

    private func generated<Value>(_ operation: (Client) async throws -> Value) async throws -> Value {
        let client = Client(
            serverURL: baseURL,
            transport: URLSessionTransport(configuration: .init(session: session)),
            middlewares: [
                APIRequestMiddleware(headers: requestHeaders(), errorMessage: Self.decodeErrorMessage)
            ]
        )

        do {
            return try await operation(client)
        } catch let error as ClientError {
            throw error.underlyingError
        }
    }

    private func media(_ operation: (Client) async throws -> HTTPBody) async throws -> Data {
        try await generated { client in
            try await Data(collecting: try await operation(client), upTo: Self.maximumMediaBytes)
        }
    }

    private func requestHeaders() -> [String: String] {
        var headers = [
            "X-Platform": "mobile",
            "User-Agent": userAgent,
            "X-Device-Id": DeviceIdentity.id
        ]

        if let authToken {
            headers["Authorization"] = "Bearer \(authToken)"
        }

        return headers
    }

    private func send<T: Decodable, Body: Encodable>(
        path: String,
        method: String,
        queryItems: [URLQueryItem] = [],
        body: Body
    ) async throws -> T {
        let bodyData = try JSONEncoder().encode(body)
        return try await send(
            path: path,
            method: method,
            queryItems: queryItems,
            bodyData: bodyData,
            contentType: "application/json"
        )
    }

    private func send<T: Decodable>(
        path: String,
        method: String,
        queryItems: [URLQueryItem] = [],
        emptyBody: Bool = false,
        additionalHeaders: [String: String] = [:]
    ) async throws -> T {
        try await send(
            path: path,
            method: method,
            queryItems: queryItems,
            bodyData: emptyBody ? Data("{}".utf8) : nil,
            contentType: emptyBody ? "application/json" : nil,
            additionalHeaders: additionalHeaders
        )
    }

    private func send<T: Decodable>(
        path: String,
        method: String,
        queryItems: [URLQueryItem] = [],
        bodyData: Data?,
        contentType: String?,
        additionalHeaders: [String: String] = [:]
    ) async throws -> T {
        let request = makeRequest(
            path: path,
            method: method,
            queryItems: queryItems,
            bodyData: bodyData,
            contentType: contentType,
            additionalHeaders: additionalHeaders
        )

        let (data, response) = try await session.data(for: request)
        try validate(response: response, data: data)

        return try decodeResponse(T.self, from: data)
    }

    private func stream<Body: Encodable>(
        path: String,
        method: String,
        body: Body,
        continuation: AsyncThrowingStream<ChatStreamEvent, Error>.Continuation
    ) async throws {
        let bodyData = try JSONEncoder().encode(body)
        let request = makeRequest(
            path: path,
            method: method,
            bodyData: bodyData,
            contentType: "application/json",
            additionalHeaders: [
                "Accept": "text/event-stream",
                "Accept-Encoding": "identity",
                "Cache-Control": "no-cache"
            ]
        )

        let streamClient = URLSessionStreamClient(configuration: session.configuration, request: request)
        var response: URLResponse?
        var responseData = Data()
        var isServerSentEventResponse = false
        var eventParser = ChatStreamEventChunkParser()

        for try await streamEvent in streamClient.stream() {
            switch streamEvent {
            case .response(let urlResponse):
                response = urlResponse
                let contentType = (urlResponse as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Type") ?? ""
                let isSuccessfulHTTPResponse = (urlResponse as? HTTPURLResponse)
                    .map { (200...299).contains($0.statusCode) } ?? true
                isServerSentEventResponse = isSuccessfulHTTPResponse &&
                    contentType.localizedCaseInsensitiveContains("text/event-stream")
            case .data(let data):
                if isServerSentEventResponse {
                    yieldStreamEvents(from: try eventParser.append(data), continuation: continuation)
                } else {
                    responseData.append(data)
                }
            }
        }

        guard let response else {
            throw URLError(.badServerResponse)
        }

        try validate(response: response, data: responseData)

        if isServerSentEventResponse {
            yieldStreamEvents(from: try eventParser.finish(), continuation: continuation)
            continuation.finish()
        } else {
            let response = try decodeResponse(PlatformResponse.self, from: responseData)
            continuation.yield(.response(response))
            let content = response.lastAssistantText ?? ""
            if !content.isEmpty {
                continuation.yield(.content(content))
            }
            continuation.yield(.done)
            continuation.finish()
        }
    }

    private func yieldStreamEvents(
        from events: [ChatStreamEvent],
        continuation: AsyncThrowingStream<ChatStreamEvent, Error>.Continuation
    ) {
        for event in events {
            continuation.yield(event)
        }
    }

    private func makeRequest(
        path: String,
        method: String,
        queryItems: [URLQueryItem] = [],
        bodyData: Data?,
        contentType: String?,
        additionalHeaders: [String: String] = [:]
    ) -> URLRequest {
        var request = URLRequest(url: buildURL(path: path, queryItems: queryItems))
        request.httpMethod = method

        for (field, value) in requestHeaders() {
            request.setValue(value, forHTTPHeaderField: field)
        }

        if let contentType {
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }

        for (field, value) in additionalHeaders {
            request.setValue(value, forHTTPHeaderField: field)
        }

        request.httpBody = bodyData
        return request
    }

    private func validate(response: URLResponse, data: Data) throws {
        guard let httpResponse = response as? HTTPURLResponse else {
            return
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            let message = Self.decodeErrorMessage(from: data) ?? HTTPURLResponse.localizedString(forStatusCode: httpResponse.statusCode)
            throw APIClientError.httpStatus(httpResponse.statusCode, message)
        }
    }

    private static func decodeErrorMessage(from data: Data) -> String? {
        guard !data.isEmpty else {
            return nil
        }

        if let errorResponse = try? JSONDecoder().decode(APIErrorResponse.self, from: data) {
            return errorResponse.message ?? errorResponse.error
        }

        return String(data: data, encoding: .utf8)
    }

    private func decodeResponse<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        let responseData = data.isEmpty ? Data("{}".utf8) : data
        let decoder = JSONDecoder()

        do {
            return try decoder.decode(type, from: responseData)
        } catch {
            if let envelope = try? decoder.decode(APIDataEnvelope<T>.self, from: responseData) {
                return envelope.data
            }
            throw error
        }
    }

    private func validateResponseRequest(_ request: CreateResponseRequest) throws {
        guard request.hasMessages else {
            throw APIClientError.invalidRequest(missingChatMessagesErrorMessage)
        }
    }

    private func buildURL(path: String, queryItems: [URLQueryItem] = []) -> URL {
        let trimmedPath = path.hasPrefix("/") ? String(path.dropFirst()) : path
        var components = URLComponents(url: baseURL.appendingPathComponent(trimmedPath), resolvingAgainstBaseURL: false)!
        components.queryItems = queryItems.isEmpty ? nil : queryItems
        return components.url!
    }

    private static func defaultBaseURL() -> URL {
        if let rawValue = Bundle.main.object(forInfoDictionaryKey: "APIBaseURL") as? String,
           let url = URL(string: rawValue) {
            return url
        }

        return URL(string: "https://api.polychat.app")!
    }

    private static func defaultSession() -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.urlCache = URLCache(memoryCapacity: 32 << 20, diskCapacity: 256 << 20)
        return URLSession(configuration: configuration)
    }

    private static func defaultUserAgent() -> String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        return "Polychat/\(version) CFNetwork Darwin"
    }
}

private struct EmptyResponse: Decodable {}

private struct APIErrorResponse: Decodable {
    let error: String?
    let message: String?
}

private struct APIDataEnvelope<T: Decodable>: Decodable {
    let data: T
}

enum APIClientError: LocalizedError {
    case invalidRequest(String)
    case httpStatus(Int, String)
    case streaming(String)

    var errorDescription: String? {
        switch self {
        case .invalidRequest(let message):
            return message
        case .httpStatus(let status, let message):
            return "API returned \(status): \(message)"
        case .streaming(let message):
            return message
        }
    }
}
