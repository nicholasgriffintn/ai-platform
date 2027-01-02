const CLOUDFLARE_ACCOUNTS_URL = "https://api.cloudflare.com/client/v4/accounts";

export function cloudflareAccountUrl(accountId: string, path: string): string {
  return `${CLOUDFLARE_ACCOUNTS_URL}/${encodeURIComponent(accountId)}/${path}`;
}
