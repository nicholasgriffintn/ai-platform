import Foundation
import Testing
@testable import Polychat

@Suite(.serialized)
struct APIClientTests {
    @Test func generatedRequestsSendTheSessionAndAcceptValuesNewerThanTheApp() async throws {
        let client = makeClient { request in
            #expect(request.value(forHTTPHeaderField: "Authorization") == "Bearer session-token")
            return (200, """
            {
                "id": "pet-1", "name": "Pip", "description": null, "origin": "traded",
                "sheet_url": "/pets/pet-1/sheet", "layout_id": "standard", "prompt": null,
                "created_at": "2026-10-01T09:00:00.000Z", "mood": "curious"
            }
            """)
        }
        client.setAuthToken("session-token")

        let pet = try await client.fetchUserPet(id: "pet-1")

        #expect(pet.origin == "traded")
        #expect(pet.description == nil)
    }

    @Test func generatedRequestsReportTheServerMessageAndStatus() async throws {
        let client = makeClient { _ in (404, #"{"error": "Pet not found"}"#) }

        do {
            _ = try await client.fetchUserPet(id: "missing")
            Issue.record("Expected a status error")
        } catch APIClientError.httpStatus(let status, let message) {
            #expect(status == 404)
            #expect(message == "Pet not found")
        }
    }

    private func makeClient(respond: @escaping StubURLProtocol.Responder) -> APIClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        StubURLProtocol.respond = respond

        return APIClient(
            baseURL: URL(string: "https://example.test")!,
            session: URLSession(configuration: configuration)
        )
    }

    private func makeCompactionMessage() throws -> ChatMessage {
        try JSONDecoder().decode(ChatMessage.self, from: Data("""
        {
            "id": "snapshot-1-compaction",
            "role": "compaction",
            "content": "Context compacted",
            "parts": [
                {
                    "type": "compaction",
                    "status": "completed",
                    "label": "Context compacted"
                }
            ]
        }
        """.utf8))
    }

    @Test func createResponseRejectsRequestsWithNoProviderMessages() async throws {
        let client = APIClient(baseURL: URL(string: "https://example.test")!)

        do {
            _ = try await client.createResponse(
                messages: [try makeCompactionMessage()],
                modelId: "deepseek-chat",
                provider: "deepseek",
                conversationId: "conversation-1",
                settings: .default
            )
            Issue.record("Expected invalid request")
        } catch APIClientError.invalidRequest(let message) {
            #expect(message == "Missing required parameter: messages")
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }

    @Test func streamResponseRejectsRequestsWithNoProviderMessages() async throws {
        let client = APIClient(baseURL: URL(string: "https://example.test")!)
        let stream = client.streamResponse(
            messages: [try makeCompactionMessage()],
            modelId: "deepseek-chat",
            provider: "deepseek",
            conversationId: "conversation-1",
            settings: .default
        )

        do {
            for try await _ in stream {}
            Issue.record("Expected invalid request")
        } catch APIClientError.invalidRequest(let message) {
            #expect(message == "Missing required parameter: messages")
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }
}

private final class StubURLProtocol: URLProtocol {
    typealias Responder = @Sendable (URLRequest) -> (status: Int, body: String)

    nonisolated(unsafe) static var respond: Responder?

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        guard let url = request.url, let result = Self.respond?(request), let response = HTTPURLResponse(
            url: url,
            statusCode: result.status,
            httpVersion: nil,
            headerFields: ["Content-Type": "application/json"]
        ) else {
            client?.urlProtocol(self, didFailWithError: URLError(.badServerResponse))
            return
        }

        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(result.body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}
