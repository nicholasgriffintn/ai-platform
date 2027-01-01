import Foundation
import HTTPTypes
import OpenAPIRuntime

struct APIRequestMiddleware: ClientMiddleware {
    static let maximumErrorBodyBytes = 64 * 1024

    let headers: [String: String]
    let errorMessage: @Sendable (Data) -> String?

    func intercept(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String,
        next: @Sendable (HTTPRequest, HTTPBody?, URL) async throws -> (HTTPResponse, HTTPBody?)
    ) async throws -> (HTTPResponse, HTTPBody?) {
        var request = request

        for (field, value) in headers {
            if let name = HTTPField.Name(field) {
                request.headerFields[name] = value
            }
        }

        let (response, responseBody) = try await next(request, body, baseURL)

        guard response.status.code >= 400 else {
            return (response, responseBody)
        }

        let message = await readErrorMessage(from: responseBody)
            ?? HTTPURLResponse.localizedString(forStatusCode: response.status.code)
        throw APIClientError.httpStatus(response.status.code, message)
    }

    private func readErrorMessage(from body: HTTPBody?) async -> String? {
        guard let body, let data = try? await Data(collecting: body, upTo: Self.maximumErrorBodyBytes) else {
            return nil
        }

        return errorMessage(data)
    }
}
