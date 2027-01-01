const GITHUB_PULL_REQUEST_URL =
  /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#][^\s]*)?$/u;

export function parseGitHubPullRequestUrl(
  url: string,
): { repository: string; number: number; url: string } | null {
  const [, repository, digits] = GITHUB_PULL_REQUEST_URL.exec(url.trim()) ?? [];

  if (!repository || !digits) {
    return null;
  }

  const number = Number.parseInt(digits, 10);

  return Number.isSafeInteger(number) && number > 0
    ? {
        repository: repository.toLowerCase(),
        number,
        url: `https://github.com/${repository}/pull/${number}`,
      }
    : null;
}
