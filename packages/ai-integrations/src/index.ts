export {
  CONNECTOR_ACCOUNT_REFERENCE_KIND,
  isConnectorConnectionKindForAuth,
  isGrantableConnectorConnectionKind,
  RECIPE_CONNECTOR_CONNECTION_KIND,
  type ConnectorConnectionAuthType,
} from "./connection-references.js";
export {
  canAutoConnectGitHubApp,
  getGitHubAppCallbackUrl,
  getGitHubAppInstallUrl,
  type GitHubAppEnvironment,
} from "./github-app.js";
export { normaliseConnectorOperationFailure } from "./outcomes.js";
export { resolvePashiOrigin } from "./pashi/origin.js";
export {
  connectorOperationRequiresApproval,
  getConnectorOperationConfig,
  getConnectorProviderOperationAccess,
  isComposioOAuthAuthConfig,
  isConnectorOperationSupported,
  isConnectorOperationWrite,
  recipeConnectorOperationIds,
} from "./policy.js";
export {
  connectorOperationRequiresApprovalAsync,
  connectorOperationsForAccessAsync,
  getConnectorOperationConfigAsync,
  getConnectorProviderOperationAccessAsync,
  isConnectorOperationSupportedAsync,
  isConnectorOperationWriteAsync,
} from "./policy-async.js";
export {
  buildOperationsKVPayload,
  getCachedOperationsSync,
  invalidateOperationsCache,
  loadToolkitOperation,
  loadToolkitOperations,
  warmOperationsCache,
  KV_KEY_PREFIX,
  type ComposioOperationsEnvironment,
  type ComposioOperationsKV,
} from "./composio/operations-loader.js";
export {
  connectorProviders,
  connectorOperationsForAccess,
  getConnectorProviderConfig,
  isAgentIdentityProvider,
  RECIPE_CONNECTOR_APP_ID,
  RECIPE_CONNECTOR_ITEM_TYPE,
  type ApiKeyConnectorConfig,
  type ComposioAuthConfigDefinition,
  type ComposioConnectorConfig,
  type ConnectorCredentialField,
  type ConnectorAuthType,
  type ConnectorOperationAccess,
  type ConnectorOperationConfig,
  type ConnectorOperationExecutor,
  type ConnectorProviderConfig,
} from "./providers.js";
export {
  KNOWLEDGE_BASE_CONNECTOR_PROVIDERS,
  type KnowledgeBaseConnectorProvider,
} from "./knowledge-providers.js";
export {
  completeComposioAuthorization,
  createComposioConnectLink,
  createComposioSessionMountDownloadUrl,
  createComposioSessionMountUploadUrl,
  createComposioToolSession,
  deleteComposioToolSession,
  disconnectComposioAccount,
  executeComposioSessionTool,
  getComposioUserId,
  isComposioConfigured,
  isComposioProviderConfigured,
  listComposioConnectedAccounts,
  searchComposioSessionTools,
  type ComposioConnectedAccount,
  type ComposioSessionMountFileUrl,
  type ComposioToolSchema,
  type ComposioToolSearchResult,
} from "./composio/client.js";
export {
  setComposioDeprecationHandler,
  type ComposioEnvironment,
  type ComposioHttpMethod,
} from "./composio/request.js";
export {
  deleteComposioTriggerInstance,
  getComposioTriggerType,
  listComposioTriggerTypes,
  setComposioTriggerEnabled,
  upsertComposioTriggerInstance,
} from "./composio/triggers.js";
export { executeDevinOperation } from "./executors/devin.js";
export { executeNetlifyOperation } from "./executors/netlify.js";
export { executeReadwiseOperation } from "./executors/readwise.js";
export { executeJamendoOperation } from "./executors/jamendo.js";
export { executeLastfmOperation } from "./executors/lastfm.js";
export { executeListenBrainzOperation } from "./executors/listenbrainz.js";
export {
  executeTraktOperation,
  fetchTraktLibrary,
  selectUnplayedOnTrakt,
  sendTraktSync,
  type TraktLibrary,
  type TraktLibraryTitle,
  type TraktSyncItem,
} from "./executors/trakt.js";
export { joinConnectorCredential } from "./connector-credentials.js";
export { executeHardcoverOperation } from "./executors/hardcover.js";
export { executePodcastIndexOperation } from "./executors/podcastindex.js";
export { executeOuraOperation } from "./executors/oura.js";
export { executeAudiobookshelfOperation } from "./executors/audiobookshelf.js";
export { fetchMalScores, searchAniList, type AnimeSummary } from "./executors/anime.js";
export {
  fetchOmdbSeason,
  fetchOmdbTitle,
  searchOmdb,
  type OmdbEpisode,
  type OmdbSearchResult,
  type OmdbTitle,
} from "./executors/omdb.js";
export {
  DEFAULT_REGION,
  discoverTmdbTitles,
  fetchTmdbGenres,
  fetchTmdbImdbId,
  fetchTmdbPersonCredits,
  fetchTmdbProviders,
  fetchTmdbRecentTitleIds,
  fetchTmdbRecommendations,
  fetchTmdbReleases,
  fetchTmdbTitle,
  findTmdbTitleByImdbId,
  formatTitleId,
  MEDIA_TYPES,
  readReleaseYear,
  searchTmdbPerson,
  searchTmdbTitles,
  type MediaType,
  type TitleRef,
  type TmdbDiscoverFilters,
  type TmdbEpisodeRef,
  type TmdbNamedId,
  type TmdbSeasonSize,
  type TmdbRelease,
  type TmdbTitleSummary,
} from "./executors/tmdb.js";
export { fetchTvmazeNextEpisode, type TvmazeNextEpisode } from "./executors/tvmaze.js";
export { fetchTitleBackground, type TitleBackground } from "./executors/wikidata.js";
export {
  COMPOSIO_CONNECTOR_SESSION_HANDLE_PATTERN,
  configuredComposioToolkits,
  getConfiguredComposioToolkit,
  isComposioConnectorSessionHandle,
  listConfiguredComposioToolkits,
  requireConfiguredComposioToolkit,
  type ConfiguredComposioToolkit,
} from "@ngriffin_uk/polychat-library-composio";
export {
  buildDescriptorParameters,
  normaliseConnectorKnowledge,
  readConnectorKnowledgeBody,
  readConnectorKnowledgePage,
  type ConnectorKnowledgeDocument,
  type ConnectorKnowledgeItem,
  type ConnectorKnowledgeNextPage,
  type ConnectorKnowledgePage,
} from "./knowledge.js";
export {
  getKnowledgeConnectorDescriptor,
  KNOWLEDGE_CONNECTOR_DESCRIPTORS,
} from "./knowledge-descriptors.js";
export {
  readMcpAppUiMeta,
  readMcpToolAppEntry,
  readMcpToolUiResourceUri,
  type McpClient,
  type McpResourceContent,
  type McpTool,
  type McpToolAppEntry,
  type McpToolCallResult,
} from "./mcp/contracts.js";
export { McpRequestError, type McpFailureCode } from "./mcp/errors.js";
export { McpHttpClient, type McpHttpClientOptions } from "./mcp/McpHttpClient.js";
export {
  formatMcpToolResult,
  MCP_RESULT_IMAGE_TYPES,
  type FormattedMcpToolResult,
  type McpResultImage,
  type McpResultImageOptions,
} from "./mcp/results.js";
export { parseMcpServerUrl } from "./mcp/server-url.js";
export {
  buildMcpAuthorizationUrl,
  buildMcpClientMetadataDocument,
  exchangeMcpAuthorizationCode,
  isMcpAuthorizationResponseIssuerValid,
  refreshMcpAccessToken,
  registerMcpOAuthClient,
  resolveMcpOAuthClient,
} from "./mcp/oauth/client.js";
export { discoverMcpAuthorization } from "./mcp/oauth/discovery.js";
export {
  type McpAuthorizationDiscovery,
  type McpAuthorizationServer,
  type McpClientMetadataDocument,
  type McpOAuthClient,
  type McpOAuthTokens,
} from "./mcp/oauth/metadata.js";
export { createPkcePair, type PkcePair } from "./mcp/oauth/pkce.js";

export { executeTflOperation } from "./executors/tfl.js";
export type { ConnectorOAuthConfig } from "./providers.js";
