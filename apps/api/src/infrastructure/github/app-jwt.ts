import { createPrivateKey } from "node:crypto";

import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";
import { stripSurroundingQuotes } from "@ngriffin_uk/polychat-utility-server/strings";
import { SignJWT } from "jose";

const APP_JWT_EXP_SECONDS = 9 * 60;

export function normalizeGitHubPrivateKey(privateKeyRaw: string): string {
  const normalized = stripSurroundingQuotes(privateKeyRaw);

  return normalized.replace(/\\n/g, "\n").replace(/\r\n?/g, "\n").trim();
}

export function validateGitHubPrivateKey(privateKeyRaw: string): string {
  const normalized = normalizeGitHubPrivateKey(privateKeyRaw);
  const hasPemHeader =
    normalized.includes("-----BEGIN PRIVATE KEY-----") ||
    normalized.includes("-----BEGIN RSA PRIVATE KEY-----");

  if (!hasPemHeader) {
    throw new AssistantError(
      "Invalid GitHub App private key. Expected a PEM private key from GitHub App settings.",
      ErrorType.PARAMS_ERROR,
      400,
    );
  }

  try {
    createPrivateKey(normalized);

    return normalized;
  } catch (error) {
    throw new AssistantError(
      "Invalid GitHub App private key. Use the PEM private key from GitHub App settings.",
      ErrorType.PARAMS_ERROR,
      400,
      {
        originalError: getErrorMessage(error),
      },
    );
  }
}

export function createGitHubAppJwt(params: { appId: string; privateKey: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT()
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(params.appId)
    .setIssuedAt(now - 60)
    .setExpirationTime(now + APP_JWT_EXP_SECONDS)
    .sign(createPrivateKey(validateGitHubPrivateKey(params.privateKey)));
}
