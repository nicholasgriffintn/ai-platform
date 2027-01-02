import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

const GITHUB_API_ORIGIN = "https://api.github.com";

export interface GitHubApiRequest {
  path: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  token?: string;
  body?: Record<string, unknown>;
  cf?: RequestInitCfProperties;
}

export function sendGitHubApiRequest({
  path,
  method = "GET",
  token,
  body,
  cf,
}: GitHubApiRequest): Promise<Response> {
  return fetch(`${GITHUB_API_ORIGIN}${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "Polychat (+https://polychat.app)",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    ...(cf ? { cf } : {}),
  });
}

export async function githubApiRequest(request: GitHubApiRequest): Promise<Response> {
  const response = await sendGitHubApiRequest(request);

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");

    throw new AssistantError(
      `GitHub API error (${response.status}): ${errorText.slice(0, 500)}`,
      ErrorType.EXTERNAL_API_ERROR,
      response.status,
    );
  }

  return response;
}
