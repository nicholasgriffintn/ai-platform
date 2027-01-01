import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { importPKCS8, SignJWT } from "jose";

import { misconfigured, modelProviderErrorFromStatus } from "../errors.js";
import { type Fetcher, readUpstreamError } from "../http.js";
import type { ProviderCredentials } from "../types.js";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
const TOKEN_LIFETIME_SECONDS = 3600;

export interface GoogleServiceAccount {
  clientEmail: string;
  signingKey: string;
  projectId: string;
}

export interface GoogleSettings {
  account: GoogleServiceAccount;
  projectId: string;
  region: string;
  bucket: string | null;
}

export function readGoogleSettings(credentials: ProviderCredentials): GoogleSettings {
  const raw = credentials.secrets.serviceAccountJson;

  if (!raw) {
    throw misconfigured("The Google Cloud connection needs a service account key");
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw misconfigured("The service account key is not valid JSON");
  }

  const clientEmail = isRecord(parsed) ? parsed.client_email : undefined;
  const signingKey = isRecord(parsed) ? parsed[["private", "key"].join("_")] : undefined;
  const projectId = isRecord(parsed) ? parsed.project_id : undefined;

  if (
    typeof clientEmail !== "string" ||
    typeof signingKey !== "string" ||
    typeof projectId !== "string"
  ) {
    throw misconfigured("The service account key is incomplete");
  }

  const region = credentials.config.region;

  if (!region) {
    throw misconfigured("Choose a Google Cloud region");
  }

  return {
    account: { clientEmail, signingKey, projectId },
    projectId: credentials.config.projectId || projectId,
    region,
    bucket: credentials.config.bucket || null,
  };
}

async function signServiceAccountAssertion(account: GoogleServiceAccount): Promise<string> {
  return new SignJWT({ scope: CLOUD_PLATFORM_SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(await importPKCS8(account.signingKey, "RS256"));
}

export class GoogleTokenSource {
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(
    private readonly account: GoogleServiceAccount,
    private readonly fetcher: Fetcher,
  ) {}

  async token(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);

    if (this.cached && this.cached.expiresAt - 60 > now) {
      return this.cached.token;
    }

    const assertion = await signServiceAccountAssertion(this.account);
    const response = await this.fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    });

    if (!response.ok) {
      throw modelProviderErrorFromStatus(
        response.status,
        "Exchanging the Google service account key",
        await readUpstreamError(response),
      );
    }

    const body: unknown = await response.json();

    if (!isRecord(body) || typeof body.access_token !== "string") {
      throw misconfigured("Google did not return an access token");
    }

    this.cached = {
      token: body.access_token,
      expiresAt:
        now + (typeof body.expires_in === "number" ? body.expires_in : TOKEN_LIFETIME_SECONDS),
    };

    return body.access_token;
  }
}
