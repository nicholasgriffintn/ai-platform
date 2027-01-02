import {
  completeComposioAuthorization,
  createComposioConnectLink,
  deleteComposioToolSession,
  disconnectComposioAccount,
  getConnectorProviderOperationAccessAsync,
  isComposioConfigured,
  createPkcePair,
  isComposioOAuthAuthConfig,
  isComposioProviderConfigured,
  joinConnectorCredential,
  listComposioConnectedAccounts,
  RECIPE_CONNECTOR_CONNECTION_KIND,
  type ComposioConnectedAccount,
  type ConnectorOAuthConfig,
  type ConnectorProviderConfig,
} from "@ngriffin_uk/polychat-ai-integrations";
import {
  recipeConnectorProviderSchema,
  type RecipeConnectorManifest,
  type RecipeConnectorProvider,
  type RecipeConnectorStatus,
} from "@ngriffin_uk/polychat-schemas";
import {
  decryptJsonPayload,
  encryptJsonPayload,
  type EncryptedJsonPayload,
  sha256Hex,
} from "@ngriffin_uk/polychat-utility-server/crypto";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { OAuthStateRepository } from "~/modules/auth/infrastructure/OAuthStateRepository";
import { ComposioConnectorSessionRepository } from "~/modules/connectors/infrastructure/ComposioConnectorSessionRepository";
import { ProviderConnectionRepository } from "~/modules/connectors/infrastructure/ProviderConnectionRepository";
import type { ProviderConnectionRecord } from "~/modules/connectors/infrastructure/ProviderConnectionRepository";
import { ApiKeyRepository } from "~/modules/user/infrastructure/ApiKeyRepository";

import { ensureRecipeConnectorAccountReference } from "./accounts";
import {
  beginLiveComposioAccountWindow,
  listMirroredComposioAccounts,
  syncComposioAccountMirror,
} from "./composio-account-mirror";
import {
  findComposioAccountProvider,
  getRecipeConnectorProviderConfig,
  getRecipeConnectorProviderConfigs,
} from "./connector-adapters";
import {
  buildConnectorAuthorizationUrl,
  readConnectorOAuthClient,
  requestConnectorTokens,
  type ConnectorOAuthClient,
  type ConnectorOAuthTokens,
} from "./oauth";

const COMPOSIO_CONNECTION_SESSION_TTL_MS = 60 * 60 * 1000;
const PLUGINS_PATH = "/chat/plugins";

const CONNECTOR_OAUTH_STATE_PROVIDER = "recipe_connector";
const CONNECTOR_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const CONNECTOR_TOKEN_REFRESH_MARGIN_MS = 60 * 60 * 1000;

export interface ConnectorTokenPayload {
  accessToken: string;
  refreshToken?: string;
  redirectUri?: string;
  expiresAt?: string;
  scope?: string;
  connectedAt: string;
  updatedAt: string;
}

export function getConnectedRecipeConnectorProviders(
  connectors: readonly Pick<RecipeConnectorManifest, "id" | "status">[],
): RecipeConnectorProvider[] {
  return connectors
    .filter((connector) => connector.status === "connected")
    .map((connector) => connector.id);
}

function requireJwtSecret(context: ServiceContext): string {
  if (!context.env.JWT_SECRET) {
    throw new AssistantError("JWT secret not configured", ErrorType.CONFIGURATION_ERROR);
  }

  return context.env.JWT_SECRET;
}

function getConnectorKeyMaterial(params: {
  jwtSecret: string;
  userId: number;
  providerId: RecipeConnectorProvider;
}): string {
  return `${params.jwtSecret}:${params.userId}:recipe-connector:${params.providerId}`;
}

function normaliseReturnTo(returnTo?: string): string {
  if (!returnTo?.trim()) {
    return PLUGINS_PATH;
  }

  try {
    const parsed = new URL(returnTo, "https://polychat.local");

    if (parsed.origin !== "https://polychat.local") {
      return PLUGINS_PATH;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return PLUGINS_PATH;
  }
}

function getApiBaseUrl(context: ServiceContext, requestUrl?: string): string {
  const configured = context.env.API_BASE_URL?.trim().replace(/\/$/, "");

  if (configured) {
    return configured;
  }

  if (requestUrl) {
    return new URL(requestUrl).origin;
  }

  throw new AssistantError("API base URL not configured", ErrorType.CONFIGURATION_ERROR);
}

function getAppBaseUrl(context: ServiceContext): string {
  return context.env.APP_BASE_URL?.trim().replace(/\/$/, "") || "https://polychat.app";
}

function parseStoredConnector(record: ProviderConnectionRecord | undefined): {
  encrypted?: EncryptedJsonPayload;
} | null {
  if (!record) {
    return null;
  }

  const parsed = safeParseJson(record.encrypted_data);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  return parsed as { encrypted?: EncryptedJsonPayload };
}

async function readStoredToken(
  context: ServiceContext,
  userId: number,
  providerId: RecipeConnectorProvider,
): Promise<{ record: ProviderConnectionRecord; token: ConnectorTokenPayload } | null> {
  const record = await context.repositories
    .get(ProviderConnectionRepository)
    .getConnection(userId, providerId, RECIPE_CONNECTOR_CONNECTION_KIND);

  return decryptStoredToken(context, userId, providerId, record);
}

async function decryptStoredToken(
  context: ServiceContext,
  userId: number,
  providerId: RecipeConnectorProvider,
  record: ProviderConnectionRecord | null,
): Promise<{ record: ProviderConnectionRecord; token: ConnectorTokenPayload } | null> {
  const stored = parseStoredConnector(record ?? undefined);

  if (!record || !stored?.encrypted) {
    return null;
  }

  const decrypted = await decryptJsonPayload({
    keyMaterial: getConnectorKeyMaterial({
      jwtSecret: requireJwtSecret(context),
      userId,
      providerId,
    }),
    encrypted: stored.encrypted,
    invalidMessage: "Connector payload is invalid",
    reconnectMessage: "Connector credentials could not be decrypted. Reconnect this provider.",
  });

  if (typeof decrypted.accessToken !== "string" || !decrypted.accessToken) {
    return null;
  }

  return {
    record,
    token: {
      accessToken: decrypted.accessToken,
      refreshToken: typeof decrypted.refreshToken === "string" ? decrypted.refreshToken : undefined,
      redirectUri: typeof decrypted.redirectUri === "string" ? decrypted.redirectUri : undefined,
      expiresAt: typeof decrypted.expiresAt === "string" ? decrypted.expiresAt : undefined,
      scope: typeof decrypted.scope === "string" ? decrypted.scope : undefined,
      connectedAt:
        typeof decrypted.connectedAt === "string" ? decrypted.connectedAt : record.created_at,
      updatedAt:
        typeof decrypted.updatedAt === "string"
          ? decrypted.updatedAt
          : (record.updated_at ?? record.created_at),
    },
  };
}

async function writeStoredToken(params: {
  context: ServiceContext;
  userId: number;
  providerId: RecipeConnectorProvider;
  payload: ConnectorTokenPayload;
}) {
  const encrypted = await encryptJsonPayload({
    keyMaterial: getConnectorKeyMaterial({
      jwtSecret: requireJwtSecret(params.context),
      userId: params.userId,
      providerId: params.providerId,
    }),
    payload: { ...params.payload },
  });
  const created = await params.context.repositories
    .get(ProviderConnectionRepository)
    .upsertConnection({
      userId: params.userId,
      provider: params.providerId,
      kind: RECIPE_CONNECTOR_CONNECTION_KIND,
      encryptedData: { encrypted },
    });

  return created.id;
}

async function getConnectorStatus(
  context: ServiceContext,
  userId: number,
  provider: ConnectorProviderConfig,
  composioAccounts: readonly ComposioConnectedAccount[],
  connections: readonly ProviderConnectionRecord[],
): Promise<{
  status: RecipeConnectorStatus;
  connectedAt?: string;
  updatedAt?: string;
}> {
  if (provider.auth.authType === "composio") {
    if (!isComposioProviderConfigured(context.env, provider)) {
      return { status: "unconfigured" };
    }

    const toolkitSlug = provider.auth.toolkitSlug;
    const authConfigIds = new Set(provider.auth.authConfigs.map((config) => config.id));
    const account = composioAccounts.find(
      (item) =>
        item.toolkitSlug === toolkitSlug &&
        item.authConfigId != null &&
        authConfigIds.has(item.authConfigId) &&
        item.status === "ACTIVE" &&
        !item.isDisabled,
    );

    return account
      ? { status: "connected", connectedAt: account.createdAt, updatedAt: account.updatedAt }
      : { status: "disconnected" };
  }

  const stored = await decryptStoredToken(
    context,
    userId,
    provider.id,
    connections.find(
      (connection) =>
        connection.provider === provider.id &&
        connection.kind === RECIPE_CONNECTOR_CONNECTION_KIND &&
        connection.external_id === "",
    ) ?? null,
  );

  return stored
    ? {
        status: "connected",
        connectedAt: stored.token.connectedAt,
        updatedAt: stored.token.updatedAt,
      }
    : {
        status:
          provider.auth.authType === "api_key" && provider.auth.optionalCredentials
            ? "connected"
            : "disconnected",
      };
}

export async function listRecipeConnectors(params: {
  context: ServiceContext;
  userId: number;
  requestUrl?: string;
}): Promise<{ connectors: RecipeConnectorManifest[] }> {
  params.context.ensureDatabase();
  const connections = await params.context.repositories
    .get(ProviderConnectionRepository)
    .listConnections(params.userId);
  const composioAccounts = isComposioConfigured(params.context.env)
    ? await listMirroredComposioAccounts(params.context, params.userId, connections)
    : [];
  const states = await Promise.all(
    getRecipeConnectorProviderConfigs().map(async (provider) => ({
      provider,
      state: await getConnectorStatus(
        params.context,
        params.userId,
        provider,
        composioAccounts,
        connections,
      ),
    })),
  );

  const connectors: RecipeConnectorManifest[] = [];

  for (const { provider, state } of states) {
    connectors.push({
      id: provider.id,
      name: provider.name,
      description: provider.description,
      logoUrl: provider.logoUrl,
      appUrl: provider.appUrl,
      categories: [...provider.categories],
      authType: provider.auth.authType,
      status: state.status,
      setupUrl: provider.setupUrl,
      authorizationUrl: undefined,
      connectUrl:
        provider.auth.authType === "api_key" ? provider.auth.appLink?.connectUrl : undefined,
      connectedAt: state.connectedAt,
      updatedAt: state.updatedAt,
      credentialFields:
        provider.auth.authType === "api_key"
          ? provider.auth.credentialFields.map((field) => ({ ...field }))
          : undefined,
      callbackUrl:
        provider.auth.authType === "api_key"
          ? new URL(PLUGINS_PATH, getAppBaseUrl(params.context)).toString()
          : undefined,
      scopes: [...provider.auth.scopes],
      toolCount: provider.operations.length,
      operations: provider.operations.map((operation) => ({
        id: operation.id,
        access: operation.access,
        destructive: operation.destructive === true,
      })),
      readToolCount: provider.operations.filter((operation) => operation.access === "read").length,
      writeToolCount: provider.operations.filter((operation) => operation.access === "write")
        .length,
      operationAccess: await getConnectorProviderOperationAccessAsync(params.context.env, provider),
      authConfigs:
        provider.auth.authType === "composio"
          ? provider.auth.authConfigs.map((authConfig) => ({
              ...authConfig,
              status: composioAccounts.some(
                (account) =>
                  account.authConfigId === authConfig.id &&
                  account.status === "ACTIVE" &&
                  !account.isDisabled,
              )
                ? ("connected" as const)
                : state.status === "unconfigured"
                  ? ("unconfigured" as const)
                  : ("disconnected" as const),
            }))
          : [],
    });
  }

  return { connectors };
}

export async function listRecipeConnectorSummaries(params: {
  context: ServiceContext;
  userId: number;
  status?: RecipeConnectorStatus;
}): Promise<RecipeConnectorManifest[]> {
  const { connectors } = await listRecipeConnectors(params);

  return connectors
    .filter((connector) => !params.status || connector.status === params.status)
    .map(({ operations: _operations, ...summary }) => summary);
}

export async function getRecipeConnector(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
}): Promise<RecipeConnectorManifest> {
  const { connectors } = await listRecipeConnectors(params);
  const connector = connectors.find((candidate) => candidate.id === params.provider);

  if (!connector) {
    throw new AssistantError("Connector not found", ErrorType.NOT_FOUND, 404);
  }

  return connector;
}

export async function startRecipeConnectorAuthorization(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
  authConfigId?: string;
  returnTo?: string;
  requestUrl?: string;
}) {
  const provider = getRecipeConnectorProviderConfig(params.provider);

  if (!provider) {
    throw new AssistantError("Unknown connector provider", ErrorType.PARAMS_ERROR, 400);
  }

  if (provider.auth.authType === "composio") {
    if (!isComposioProviderConfigured(params.context.env, provider)) {
      throw new AssistantError("Connector is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    const authConfig = params.authConfigId
      ? provider.auth.authConfigs.find((config) => config.id === params.authConfigId)
      : provider.auth.authConfigs.length === 1
        ? provider.auth.authConfigs[0]
        : undefined;

    if (!authConfig) {
      throw new AssistantError(
        params.authConfigId ? "Unknown connector auth config" : "Connector auth config is required",
        ErrorType.PARAMS_ERROR,
        400,
      );
    }

    const callbackUrl = isComposioOAuthAuthConfig(authConfig)
      ? `${getApiBaseUrl(params.context, params.requestUrl)}/connectors/composio_callback`
      : new URL(normaliseReturnTo(params.returnTo), getAppBaseUrl(params.context)).toString();
    const link = await createComposioConnectLink({
      env: params.context.env,
      userId: params.userId,
      provider,
      authConfigId: authConfig.id,
      callbackUrl,
    });

    if (link.sessionId) {
      const now = Date.now();

      try {
        await params.context.repositories.get(ComposioConnectorSessionRepository).create({
          remoteSessionId: link.sessionId,
          kind: "connection",
          userId: params.userId,
          provider: provider.id,
          toolkitSlug: provider.auth.toolkitSlug,
          authConfigId: authConfig.id,
          connectedAccountId: link.connectedAccountId,
          allowedOperationIds: [],
          runId: params.context.connectorRunId,
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + COMPOSIO_CONNECTION_SESSION_TTL_MS).toISOString(),
        });
      } catch (error) {
        await deleteComposioToolSession({
          env: params.context.env,
          sessionId: link.sessionId,
        }).catch(() => undefined);
        throw error;
      }
    }

    await beginLiveComposioAccountWindow(params.context, params.userId);

    return { provider: params.provider, authorizationUrl: link.redirectUrl };
  }

  const oauth = provider.auth.oauth;
  const client = oauth ? readConnectorOAuthClient(params.context.env, oauth) : null;

  if (!oauth || !client) {
    throw new AssistantError("Connector uses API-key setup", ErrorType.PARAMS_ERROR, 400);
  }

  const state = crypto.randomUUID();
  const redirectUri = `${getApiBaseUrl(params.context, params.requestUrl)}/connectors/oauth_callback`;
  const now = new Date();
  const pkce = await createPkcePair();

  await params.context.repositories.get(OAuthStateRepository).create({
    stateHash: await sha256Hex(state),
    provider: CONNECTOR_OAUTH_STATE_PROVIDER,
    codeVerifier: pkce.verifier,
    redirectUri,
    context: { userId: String(params.userId), provider: params.provider },
    createdAt: now,
    expiresAt: new Date(now.getTime() + CONNECTOR_OAUTH_STATE_TTL_MS),
  });

  return {
    provider: params.provider,
    authorizationUrl: buildConnectorAuthorizationUrl({
      config: oauth,
      clientId: client.clientId,
      redirectUri,
      state,
      codeChallenge: pkce.challenge,
    }),
  };
}

export async function completeRecipeConnectorOAuth(params: {
  context: ServiceContext;
  state: string;
  code?: string;
}): Promise<string> {
  const failure = new URL(
    `${PLUGINS_PATH}?connector_error=1`,
    getAppBaseUrl(params.context),
  ).toString();
  const record = await params.context.repositories
    .get(OAuthStateRepository)
    .consumeByStateHash(await sha256Hex(params.state));

  if (
    !record ||
    !params.code ||
    !record.redirectUri ||
    !record.codeVerifier ||
    record.provider !== CONNECTOR_OAUTH_STATE_PROVIDER ||
    record.expiresAt.getTime() < Date.now()
  ) {
    return failure;
  }

  const parsedProvider = recipeConnectorProviderSchema.safeParse(record.context?.provider);
  const userId = Number(record.context?.userId);
  const provider = parsedProvider.success
    ? getRecipeConnectorProviderConfig(parsedProvider.data)
    : undefined;
  const oauth = provider?.auth.authType === "api_key" ? provider.auth.oauth : undefined;
  const client = oauth ? readConnectorOAuthClient(params.context.env, oauth) : null;

  if (!provider || !oauth || !client || !Number.isInteger(userId)) {
    return failure;
  }

  const tokens = await requestConnectorTokens({
    config: oauth,
    client,
    grant: {
      code: params.code,
      code_verifier: record.codeVerifier,
      redirect_uri: record.redirectUri,
      grant_type: "authorization_code",
    },
  }).catch(() => null);

  if (!tokens) {
    return failure;
  }

  const now = new Date().toISOString();

  await writeStoredToken({
    context: params.context,
    userId,
    providerId: provider.id,
    payload: {
      ...tokens,
      redirectUri: record.redirectUri,
      scope: provider.auth.scopes.join(" "),
      connectedAt: now,
      updatedAt: now,
    },
  });

  return new URL(PLUGINS_PATH, getAppBaseUrl(params.context)).toString();
}

async function refreshConnectorToken(params: {
  context: ServiceContext;
  userId: number;
  providerId: RecipeConnectorProvider;
  config: ConnectorOAuthConfig;
  client: ConnectorOAuthClient;
  token: ConnectorTokenPayload;
}): Promise<ConnectorTokenPayload> {
  const { refreshToken, redirectUri } = params.token;
  const expiresAt = params.token.expiresAt ? Date.parse(params.token.expiresAt) : Number.NaN;

  if (
    !refreshToken ||
    !redirectUri ||
    !Number.isFinite(expiresAt) ||
    expiresAt - Date.now() > CONNECTOR_TOKEN_REFRESH_MARGIN_MS
  ) {
    return params.token;
  }

  let tokens: ConnectorOAuthTokens;

  try {
    tokens = await requestConnectorTokens({
      config: params.config,
      client: params.client,
      grant: {
        refresh_token: refreshToken,
        redirect_uri: redirectUri,
        grant_type: "refresh_token",
      },
    });
  } catch (error) {
    const latest = await readStoredToken(params.context, params.userId, params.providerId);

    if (latest && latest.token.refreshToken !== refreshToken) {
      return latest.token;
    }

    throw error;
  }

  const payload = { ...params.token, ...tokens, updatedAt: new Date().toISOString() };

  await writeStoredToken({
    context: params.context,
    userId: params.userId,
    providerId: params.providerId,
    payload,
  });

  return payload;
}

export async function getRecipeConnectorOAuthAccess(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
}): Promise<{ clientId: string; accessToken: string } | null> {
  const provider = getRecipeConnectorProviderConfig(params.provider);
  const oauth = provider?.auth.authType === "api_key" ? provider.auth.oauth : undefined;
  const client = oauth ? readConnectorOAuthClient(params.context.env, oauth) : null;
  const stored = await readStoredToken(params.context, params.userId, params.provider);

  if (!oauth || !client || !stored?.token.refreshToken) {
    return null;
  }

  const token = await refreshConnectorToken({
    context: params.context,
    userId: params.userId,
    providerId: params.provider,
    config: oauth,
    client,
    token: stored.token,
  });

  return { clientId: client.clientId, accessToken: token.accessToken };
}

export async function verifyComposioConnectorAuthorization(params: {
  context: ServiceContext;
  userId: number;
  sessionUri?: string;
  status?: "success" | "failed";
  connectedAccountId?: string;
}) {
  let completedAccount: ComposioConnectedAccount | undefined;

  if (params.sessionUri) {
    const completed = await completeComposioAuthorization({
      env: params.context.env,
      userId: params.userId,
      sessionUri: params.sessionUri,
    });
    const accounts = await listComposioConnectedAccounts({
      env: params.context.env,
      userId: params.userId,
      toolkitSlugs: [completed.toolkitSlug],
      connectedAccountIds: [completed.connectedAccountId],
    });

    completedAccount = accounts.find((account) => account.id === completed.connectedAccountId);
  } else {
    if (params.status !== "success" || !params.connectedAccountId) {
      throw new AssistantError(
        "Composio connection was not completed",
        ErrorType.AUTHORISATION_ERROR,
        400,
      );
    }

    const accounts = await listComposioConnectedAccounts({
      env: params.context.env,
      userId: params.userId,
      connectedAccountIds: [params.connectedAccountId],
    });

    completedAccount = accounts.find((account) => account.id === params.connectedAccountId);
  }

  if (!completedAccount || completedAccount.status !== "ACTIVE" || completedAccount.isDisabled) {
    throw new AssistantError(
      "Composio connection verification failed",
      ErrorType.AUTHORISATION_ERROR,
      403,
    );
  }

  const provider = findComposioAccountProvider(completedAccount);

  if (!provider || provider.auth.authType !== "composio") {
    throw new AssistantError(
      "Composio returned an unsupported auth config",
      ErrorType.AUTHORISATION_ERROR,
      403,
    );
  }

  await ensureRecipeConnectorAccountReference({
    context: params.context,
    userId: params.userId,
    providerId: provider.id,
    account: completedAccount,
  });

  const redirectUrl = new URL(PLUGINS_PATH, getAppBaseUrl(params.context));

  redirectUrl.searchParams.set("connector", provider.id);
  redirectUrl.searchParams.set("connected", "1");

  return redirectUrl.toString();
}

export async function deleteRecipeConnectorConnection(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
}) {
  const provider = getRecipeConnectorProviderConfig(params.provider);

  if (!provider) {
    throw new AssistantError("Unknown connector provider", ErrorType.PARAMS_ERROR, 400);
  }

  if (provider.auth.authType === "composio") {
    const authConfigIds = provider.auth.authConfigs.map((config) => config.id);
    const accounts = await listComposioConnectedAccounts({
      env: params.context.env,
      userId: params.userId,
      toolkitSlugs: [provider.auth.toolkitSlug],
      authConfigIds,
    });

    for (const account of accounts) {
      const authConfig = provider.auth.authConfigs.find(
        (config) => config.id === account.authConfigId,
      );

      await disconnectComposioAccount({
        env: params.context.env,
        connectedAccountId: account.id,
        revokeAtProvider:
          authConfig != null &&
          isComposioOAuthAuthConfig(authConfig) &&
          account.status !== "REVOKED",
      });
    }

    await syncComposioAccountMirror(params.context, params.userId);

    return { success: true };
  }

  if (provider.auth.appLink) {
    await params.context.repositories
      .get(ApiKeyRepository)
      .deleteApiKeysForScope(params.userId, provider.auth.appLink.credentialScope);
  }

  await params.context.repositories
    .get(ProviderConnectionRepository)
    .deleteConnection(params.userId, params.provider, RECIPE_CONNECTOR_CONNECTION_KIND);

  return { success: true };
}

export async function storeRecipeConnectorApiKey(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
  credentials: readonly string[];
}) {
  const provider = getRecipeConnectorProviderConfig(params.provider);

  if (!provider || provider.auth.authType !== "api_key" || provider.auth.appLink) {
    throw new AssistantError("Connector does not use API-key setup", ErrorType.PARAMS_ERROR, 400);
  }

  await storeConnectorToken(
    params.context,
    params.userId,
    params.provider,
    joinConnectorCredential(provider.auth, params.credentials),
    provider.auth.scopes,
  );

  return { success: true };
}

export async function storeRecipeConnectorAppLink(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
  token: string;
}) {
  const provider = getRecipeConnectorProviderConfig(params.provider);

  if (!provider || provider.auth.authType !== "api_key" || !provider.auth.appLink) {
    throw new AssistantError("Connector does not link to an app", ErrorType.PARAMS_ERROR, 400);
  }

  await storeConnectorToken(
    params.context,
    params.userId,
    params.provider,
    params.token,
    provider.auth.scopes,
  );
}

async function storeConnectorToken(
  context: ServiceContext,
  userId: number,
  providerId: RecipeConnectorProvider,
  accessToken: string,
  scopes: readonly string[],
) {
  const now = new Date().toISOString();

  await writeStoredToken({
    context,
    userId,
    providerId,
    payload: { accessToken, scope: scopes.join(" "), connectedAt: now, updatedAt: now },
  });
}

export async function readRecipeConnectorToken(
  context: ServiceContext,
  userId: number,
  provider: RecipeConnectorProvider,
): Promise<string | null> {
  return (await readStoredToken(context, userId, provider))?.token.accessToken ?? null;
}

export type ConnectorAccess = Partial<ConnectorTokenPayload> & {
  accessToken: string;
  oauthClientId?: string;
};

export async function getRecipeConnectorAccessToken(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
}): Promise<ConnectorAccess> {
  const provider = getRecipeConnectorProviderConfig(params.provider);

  if (!provider || provider.auth.authType !== "api_key") {
    throw new AssistantError(
      "Connector does not expose stored credentials",
      ErrorType.PARAMS_ERROR,
      400,
    );
  }

  const stored = await readStoredToken(params.context, params.userId, params.provider);

  if (!stored) {
    if (provider.auth.optionalCredentials) {
      return { accessToken: "" };
    }

    throw new AssistantError("Connector is not connected", ErrorType.AUTHORISATION_ERROR, 403);
  }

  const oauth = provider.auth.oauth;
  const client = oauth ? readConnectorOAuthClient(params.context.env, oauth) : null;

  if (!oauth || !client || !stored.token.refreshToken) {
    return stored.token;
  }

  const token = await refreshConnectorToken({
    context: params.context,
    userId: params.userId,
    providerId: params.provider,
    config: oauth,
    client,
    token: stored.token,
  });

  return { ...token, oauthClientId: client.clientId };
}
