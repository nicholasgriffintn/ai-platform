import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { importPKCS8, SignJWT } from "jose";

import { misconfigured } from "../errors.js";
import type { Fetcher } from "../http.js";
import type { ProviderCredentials } from "../types.js";
import { OAuthTokenSource } from "./oauth.js";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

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

async function signServiceAccountAssertion(
  account: GoogleServiceAccount,
  scope: string,
): Promise<string> {
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(await importPKCS8(account.signingKey, "RS256"));
}

export function createGoogleTokenSource(
  account: GoogleServiceAccount,
  fetcher: Fetcher,
): OAuthTokenSource {
  return new OAuthTokenSource(
    fetcher,
    async (scope) => ({
      url: TOKEN_URL,
      context: "Exchanging the Google service account key",
      parameters: {
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: await signServiceAccountAssertion(account, scope),
      },
    }),
    CLOUD_PLATFORM_SCOPE,
  );
}
