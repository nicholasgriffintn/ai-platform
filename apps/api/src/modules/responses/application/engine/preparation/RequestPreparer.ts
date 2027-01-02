import type { ContextBudgetSystemSection } from "@ngriffin_uk/polychat-ai-agents";
import { chatRunReservationExpiresAt } from "@ngriffin_uk/polychat-ai-billing";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { hasProEntitlement } from "@ngriffin_uk/polychat-library-policy";
import {
  getPermissionModeUnavailableReason,
  readInvokedSkillId,
  resolveEffectivePermissionMode,
  type ChatHostedToolSettings,
  type ConversationType,
  type Goal,
  type ChatContextDocument,
  type ModelConfigInfo,
  type ModelConfigItem,
  type PermissionMode,
  type RecipeConnectorProvider,
  type SkillAvailability,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { sanitiseInput } from "@ngriffin_uk/polychat-utility-server/sanitise";

import { createRepositories, type Repositories } from "~/infrastructure/database/repositories";
import { resolveCapabilityMap } from "~/modules/assistant-capabilities/application/capability-map";
import { CapabilityConfigurationRepository } from "~/modules/capabilities/infrastructure/CapabilityConfigurationRepository";
import {
  getConnectedRecipeConnectorProviders,
  listRecipeConnectors,
} from "~/modules/connectors/application";
import { ConversationManager } from "~/modules/conversations/application/manager";
import type { ConversationWriteFence } from "~/modules/conversations/domain/write-fence";
import { ConversationRepository } from "~/modules/conversations/infrastructure/ConversationRepository";
import { resolveNotebookProjection } from "~/modules/notebooks/application/projection";
import { isRecipeExecutionRequest } from "~/modules/recipes/application/toolContext";
import { loadActiveGoal } from "~/modules/responses/application/engine/preparation/goal";
import {
  loadRunMemoryDocuments,
  resolveRunMemoryScope,
} from "~/modules/responses/application/engine/preparation/memory-scope";
import { storeUserTurn } from "~/modules/responses/application/engine/preparation/message-store";
import { buildModelConfigs } from "~/modules/responses/application/engine/preparation/model-configs";
import {
  buildProviderContext,
  loadActiveMessages,
} from "~/modules/responses/application/engine/preparation/provider-context";
import {
  resolveScopedSkillCatalog,
  resolveSkillScope,
} from "~/modules/responses/application/engine/preparation/skills";
import {
  requireSubjectInScope,
  resolveSubjectProjection,
} from "~/modules/responses/application/engine/preparation/subject";
import {
  buildSystemPrompt,
  projectRunMemory,
} from "~/modules/responses/application/engine/preparation/system-prompt";
import {
  buildLatestTurn,
  loadPolyAgendaPrompt,
} from "~/modules/responses/application/engine/preparation/turn-context";
import { getPreviouslyActivatedToolNames } from "~/modules/responses/application/engine/tools/capability-activation";
import { resolveToolIntentRequest } from "~/modules/responses/application/engine/tools/tool-intent";
import type { ValidationContext } from "~/modules/responses/application/engine/validation/ValidationPipeline";
import { isBuiltInToolApprovalResolution } from "~/modules/responses/application/runs/interactions";
import {
  GOAL_COMPLETE_TOOL_NAME,
  mergeEnabledGoalToolNames,
} from "~/modules/responses/domain/goal-tools";
import {
  mergeEnabledMemoryToolNames,
  resolveMemoryPolicy,
} from "~/modules/responses/domain/memory";
import {
  buildSkillAvailabilityInput,
  listSkillAvailability,
  mergeSkillLoadToolName,
  mergeSkillSuggestedToolNames,
  readStoredInvokedSkillId,
  resolveInvokedSkill,
  withInvokedSkill,
  withInvokedSkillOption,
} from "~/modules/skills/application";
import { resolveTurnGuide, withTurnGuide } from "~/modules/skills/application/guides";
import {
  listPerMessageSkillCandidates,
  selectPerMessageSkills,
} from "~/modules/skills/application/per-message";
import { resolvePlatformTeammateGrants } from "~/modules/teammates/application/platform-teammates";
import {
  resolveEnabledFunctionToolNames,
  resolveRequestFunctionToolNames,
  resolveSettingsDisabledToolNames,
  withoutSettingsDisabledTools,
} from "~/modules/tools/application/availability";
import {
  mergeNativeMcpToolNames,
  readMcpGatewayServers,
  withConfiguredMcpTool,
  shouldUseNativeMcpGateway,
} from "~/modules/tools/application/mcp-gateway-servers";
import {
  mergePersonalModelToolOptions,
  resolveModelToolConfigurations,
  type StoredModelToolConfiguration,
} from "~/modules/tools/application/modelToolConfiguration";
import { isAdmittedPolyRun } from "~/modules/tools/application/poly-turn-policy";
import { getRequestUserSettings } from "~/modules/user/application/request-settings";
import {
  applyProjectCodingEnvironment,
  resolveProjectChatContext,
  type ProjectChatContext,
} from "~/modules/workspaces/application/chatContext";
import type {
  ChatMode,
  ChatTurnOptions,
  IUser,
  IUserSettings,
  MemoryScope,
  Message,
  NotebookRunScope,
  Platform,
} from "~/types";

const logger = getLogger({ prefix: "services/chat/preparation/RequestPreparer" });

function assertBackgroundRequestIsSupported(options: ChatTurnOptions, primaryProvider: string) {
  if (!options.background) {
    return;
  }

  if (primaryProvider !== "openai") {
    throw new AssistantError(
      "Background responses are only supported by OpenAI Responses models.",
      ErrorType.PARAMS_ERROR,
    );
  }
}

export interface PreparedRequest {
  modelConfigs: ModelConfigInfo[];
  primaryModel: string;
  primaryModelConfig: ModelConfigItem;
  primaryProvider: string;
  conversationManager: ConversationManager;
  messages: Message[];
  systemPrompt: string;
  systemPromptSections: ContextBudgetSystemSection[];
  messageWithContext: string;
  toolIntentRequest: string;
  crisisSignpost?: boolean;
  userSettings: IUserSettings | null;
  currentMode: ChatMode;
  conversationType?: ConversationType;
  permissionMode?: PermissionMode;
  isProUser: boolean;
  enabledTools: string[];
  settingsDisabledTools: string[];
  activeGoal: Goal | null;
  toolOptions?: ChatHostedToolSettings;
  requestOptions: ChatTurnOptions["options"];
  memoryScope: MemoryScope;
  notebook: NotebookRunScope | null;
  connectedConnectorProviders?: RecipeConnectorProvider[];
  contextSkills: Array<{ id: string; name: string }>;
  contextDocuments: ChatContextDocument[];
  analyticsProperties?: Record<string, string>;
}

interface SavedToolConfiguration {
  capabilityId: string;
  configuration: StoredModelToolConfiguration["configuration"];
}

interface RequestScope {
  options: ChatTurnOptions;
  user: IUser | undefined;
  repositories: Repositories;
  projectContext: ProjectChatContext | null;
  hasFixedProjectTaskTools: boolean;
  memoryScope: MemoryScope;
  isProUser: boolean;
  platform: Platform;
  mode: ChatMode;
}

export class RequestPreparer {
  constructor(private env: ChatTurnOptions["env"]) {}

  private async resolveScope(options: ChatTurnOptions): Promise<RequestScope> {
    const { platform = "api", mode = "normal" } = options;
    const user = options.context?.user;
    const repositories = options.context?.repositories ?? createRepositories(this.env);
    const poly = options.context ? await isAdmittedPolyRun(options, repositories) : false;
    const projectContext =
      options.context && !poly ? await resolveProjectChatContext(options.context, options) : null;
    const scopedOptions: ChatTurnOptions = poly
      ? {
          ...options,
          conversation_type: "poly",
          poly: options.poly ?? {},
          store: true,
          system_prompt: undefined,
          metadata: undefined,
        }
      : {
          ...options,
          ...applyProjectCodingEnvironment(options, projectContext),
        };

    return {
      options: scopedOptions,
      user,
      repositories,
      projectContext,
      hasFixedProjectTaskTools:
        scopedOptions.durable_execution?.kind === "project_task" &&
        scopedOptions.tool_selection_mode === "explicit",
      memoryScope: await resolveRunMemoryScope({
        options: scopedOptions,
        repositories,
        projectContext,
      }),
      isProUser: hasProEntitlement(user),
      platform,
      mode,
    };
  }

  private resolveUserSettings(scope: RequestScope) {
    return scope.options.context
      ? getRequestUserSettings(scope.options.context)
      : Promise.resolve(null);
  }

  private async resolveStoredPermissionMode(scope: RequestScope): Promise<unknown> {
    if (!scope.options.completion_id) {
      return undefined;
    }

    const conversation = await scope.repositories
      .get(ConversationRepository)
      .getConversation(scope.options.completion_id);

    return conversation?.permission_mode;
  }

  private resolveRequestTools(scope: RequestScope) {
    return resolveRequestFunctionToolNames({
      projectTools:
        scope.projectContext && scope.hasFixedProjectTaskTools
          ? [...scope.projectContext.enabledTools, GOAL_COMPLETE_TOOL_NAME]
          : scope.projectContext?.enabledTools,
      requestedToolNames: scope.options.enabled_tools,
      grantedToolNames: resolvePlatformTeammateGrants(scope.options.resolved_configuration)?.tools,
      toolSelectionMode: scope.options.tool_selection_mode,
      user: scope.user,
    });
  }

  private resolveSettingsDisabledTools(
    scope: RequestScope,
    userSettings: IUserSettings | null,
    hasFixedToolScope: boolean,
  ): string[] {
    if (hasFixedToolScope) {
      return [];
    }

    return resolveSettingsDisabledToolNames({
      userSettings,
      explicitToolNames: [
        ...(scope.options.enabled_tools ?? []),
        ...(scope.projectContext?.enabledTools ?? []),
        ...(resolvePlatformTeammateGrants(scope.options.resolved_configuration)?.tools ?? []),
      ],
    });
  }

  private resolveConnectedConnectorProviders(scope: RequestScope) {
    const { options, user, projectContext } = scope;
    const enabledFunctionTools = resolveEnabledFunctionToolNames(
      this.resolveRequestTools(scope),
      user,
    );

    if (!user?.id || !options.context || !enabledFunctionTools.has("use_recipe_connector")) {
      return Promise.resolve(undefined);
    }

    return listRecipeConnectors({
      context: options.context,
      userId: user.id,
      requestUrl: options.app_url,
    })
      .then(({ connectors }) => {
        const connected = getConnectedRecipeConnectorProviders(connectors);

        return projectContext
          ? connected.filter((provider) => projectContext.connectorProviders.includes(provider))
          : connected;
      })
      .catch((error) => {
        logger.warn("Failed to resolve connected recipe providers", {
          error,
          userId: user.id,
        });

        return [];
      });
  }

  private resolveSavedToolConfigurations(scope: RequestScope) {
    const { user, projectContext, repositories } = scope;

    if (!user?.id || projectContext) {
      return Promise.resolve([]);
    }

    return repositories
      .get(CapabilityConfigurationRepository)
      .list({ type: "user", id: user.id }, "tool");
  }

  private resolveMessageText(lastMessage: Message): string {
    const lastMessageContent = Array.isArray(lastMessage.content)
      ? lastMessage.content
      : [{ type: "text" as const, text: lastMessage.content as string }];

    return sanitiseInput(lastMessageContent.find((c) => c.type === "text")?.text || "");
  }

  private resolveToolOptions(
    scope: RequestScope,
    savedToolConfigurations: SavedToolConfiguration[],
    enabledTools?: string[],
  ): ChatHostedToolSettings | undefined {
    const { options, projectContext } = scope;

    if (projectContext) {
      return projectContext.toolOptions;
    }

    return mergePersonalModelToolOptions({
      configured: resolveModelToolConfigurations(
        savedToolConfigurations.map((configuration) => ({
          toolId: configuration.capabilityId,
          configuration: configuration.configuration,
        })),
      ),
      requestedEnabledTools: enabledTools,
      requestedToolOptions: options.tool_options,
    });
  }

  async prepare(
    options: ChatTurnOptions,
    validationContext: ValidationContext,
    writeFence?: ConversationWriteFence,
    runId?: string,
  ): Promise<PreparedRequest> {
    const {
      sanitisedMessages,
      lastMessage,
      modelConfig: primaryModelConfig,
      messageWithContext,
    } = validationContext;

    if (!sanitisedMessages || !lastMessage || !primaryModelConfig || !messageWithContext) {
      throw new AssistantError("Missing required validation context", ErrorType.PARAMS_ERROR);
    }

    const scope = await this.resolveScope(options);
    const { user, repositories, projectContext, platform, mode } = scope;

    const modelConfigsPromise = buildModelConfigs(scope.options, validationContext);
    const userSettingsPromise = this.resolveUserSettings(scope);
    const connectedConnectorProvidersPromise = this.resolveConnectedConnectorProviders(scope);
    const savedToolConfigurationsPromise = this.resolveSavedToolConfigurations(scope);
    const skillScopePromise = resolveSkillScope(
      projectContext,
      user?.id ? repositories : null,
      user?.id,
    );
    const scopedSkillCatalogPromise = resolveScopedSkillCatalog(scope.options, projectContext);
    const activeGoalPromise = loadActiveGoal(scope.options);

    const [modelConfigs, userSettings, savedToolConfigurations, connectedConnectorProviders] =
      await Promise.all([
        modelConfigsPromise,
        userSettingsPromise,
        savedToolConfigurationsPromise,
        connectedConnectorProvidersPromise,
      ]);

    const memoryPolicy = resolveMemoryPolicy({ user, userSettings, store: scope.options.store });
    const primaryModel = primaryModelConfig.matchingModel;
    const primaryProvider = primaryModelConfig.provider;

    let permissionMode: PermissionMode | undefined;

    if (primaryModelConfig.kind === "agent" && primaryModelConfig.agent) {
      permissionMode = resolveEffectivePermissionMode(
        scope.options.permission_mode,
        await this.resolveStoredPermissionMode(scope),
        primaryModelConfig.agent.permissionModes,
      );

      const unavailableReason = getPermissionModeUnavailableReason(
        primaryModelConfig.agent.capabilities,
        permissionMode,
        primaryModelConfig.agent.permissionModes,
      );

      if (unavailableReason) {
        throw new AssistantError(unavailableReason, ErrorType.PARAMS_ERROR);
      }
    }

    assertBackgroundRequestIsSupported(scope.options, primaryProvider);

    const conversationManager = ConversationManager.getInstance({
      repositories,
      user: user || undefined,
      anonymousUser: scope.options.anonymousUser,
      model: primaryModel,
      provider: primaryProvider,
      platform,
      store: scope.options.store,
      env: this.env,
      writeFence,
      runId,
      ...(runId && scope.options.durable_execution?.kind === "project_task"
        ? {
            durableTurnReservation: {
              kind: "chat_run" as const,
              refId: runId,
              expiresAt: chatRunReservationExpiresAt(),
            },
          }
        : runId && scope.options.durable_execution?.kind === "delegation"
          ? {
              durableTurnReservation: {
                kind: "chat_run" as const,
                refId: runId,
                creditMicros: scope.options.durable_execution.maxCreditMicros,
                expiresAt: chatRunReservationExpiresAt(),
              },
            }
          : {}),
    });

    const completionId = scope.options.completion_id;
    const isApprovalResolution = isBuiltInToolApprovalResolution(scope.options.options);
    const shouldStoreMessages =
      (scope.options.store ?? false) &&
      scope.options.conversation_history_write_mode !== "append" &&
      !isApprovalResolution;
    let toolIntentRequest = messageWithContext;
    const resolutionHistory =
      completionId && scope.options.options?.toolInteraction
        ? await conversationManager.get(completionId)
        : null;

    if (resolutionHistory && isApprovalResolution) {
      toolIntentRequest = resolveToolIntentRequest(resolutionHistory, messageWithContext);
    }

    const finalMessage = isApprovalResolution
      ? toolIntentRequest
      : this.resolveMessageText(lastMessage);

    const requestedSubject = scope.options.conversation_subject ?? null;
    const requestedSubjectProjectId = scope.options.metadata?.project_id ?? null;

    if (requestedSubject) {
      if (!scope.options.context) {
        throw new AssistantError("Sign in to ask about a file", ErrorType.AUTHENTICATION_ERROR);
      }

      await requireSubjectInScope(
        scope.options.context,
        requestedSubject,
        requestedSubjectProjectId,
      );
    }

    const storeMessagesTask = shouldStoreMessages
      ? storeUserTurn({
          options: scope.options,
          conversationManager,
          lastMessage,
          finalMessage,
          primaryModel,
          modelId: validationContext.selectedModels?.[0] ?? primaryModel,
          modelTier: validationContext.modelTier ?? null,
          permissionMode: permissionMode ?? scope.options.permission_mode,
          platform,
          mode,
        })
      : null;

    const [skillScope, scopedSkillCatalog] = await Promise.all([
      skillScopePromise,
      scopedSkillCatalogPromise,
    ]);
    const hasFixedToolScope =
      isRecipeExecutionRequest(scope.options) || scope.hasFixedProjectTaskTools;
    const settingsDisabledTools = this.resolveSettingsDisabledTools(
      scope,
      userSettings,
      hasFixedToolScope,
    );
    const requestTools = this.resolveRequestTools(scope);
    const enabledTools =
      requestTools && withoutSettingsDisabledTools(requestTools, settingsDisabledTools);
    const skills: readonly SkillAvailability[] = hasFixedToolScope
      ? []
      : await listSkillAvailability(
          buildSkillAvailabilityInput({
            skillScope,
            supportsToolCalls: primaryModelConfig.supportsToolCalls ?? false,
            enabledToolIds: new Set(enabledTools ?? []),
          }),
          scopedSkillCatalog?.listDefinitions(),
        );

    const requestedSkillId = readInvokedSkillId(scope.options.options);
    const invokedSkill = requestedSkillId
      ? resolveInvokedSkill({
          invokedSkillId: requestedSkillId,
          skills,
          catalog: scopedSkillCatalog,
        })
      : resolveInvokedSkill({
          invokedSkillId: resolutionHistory
            ? readStoredInvokedSkillId(resolutionHistory)
            : undefined,
          skills,
          catalog: scopedSkillCatalog,
          strict: false,
        });
    const invokedSkillId = invokedSkill?.id;

    const perMessageSkillsPromise = hasFixedToolScope
      ? Promise.resolve([])
      : selectPerMessageSkills({
          env: scope.options.env,
          user: user ?? undefined,
          conversationId: scope.options.completion_id,
          message: finalMessage,
          candidates: listPerMessageSkillCandidates(skills, scopedSkillCatalog),
        });
    const activeGoal = await activeGoalPromise;

    const capabilityMap = await resolveCapabilityMap({
      env: scope.options.env,
      repositories,
      user: scope.user,
      mode: scope.options.mode,
      requestedToolNames: this.resolveRequestTools(scope),
      projectTools: scope.projectContext?.enabledTools,
      projectConnectorProviders: scope.projectContext?.connectorProviders,
      settingsDisabledTools: this.resolveSettingsDisabledTools(scope, userSettings, false),
    });
    const systemPromptTask = buildSystemPrompt({
      options: scope.options,
      repositories,
      sanitisedMessages,
      finalMessage,
      primaryModel,
      userSettings,
      memoryPolicy,
      projectContext,
      memoryScope: scope.memoryScope,
      skills,
      capabilityMap,
      activeGoal,
    });
    const polyAgendaPromise = loadPolyAgendaPrompt(scope.options, repositories);

    if (storeMessagesTask !== null) {
      await storeMessagesTask;
    }

    const [
      baseSystemPrompt,
      runMemoryDocuments,
      subjectProjection,
      notebookProjection,
      activeMessages,
    ] = await Promise.all([
      systemPromptTask,
      loadRunMemoryDocuments(scope.memoryScope, scope.options.context),
      resolveSubjectProjection({
        context: scope.options.context,
        conversationId: shouldStoreMessages ? completionId : undefined,
        requested: requestedSubject,
        requestedProjectId: requestedSubjectProjectId,
        contextWindow: primaryModelConfig.contextWindow,
      }),
      resolveNotebookProjection({
        context: scope.options.context,
        conversationId: shouldStoreMessages ? completionId : undefined,
        requested: scope.options.conversation_notebook ?? null,
        requestedProjectId: requestedSubjectProjectId,
        contextWindow: primaryModelConfig.contextWindow,
      }),
      loadActiveMessages({ conversationManager, completionId, shouldStoreMessages }),
    ]);
    const memoryProjection = projectRunMemory(
      runMemoryDocuments,
      primaryModelConfig.contextWindow,
      baseSystemPrompt.prompt,
    );
    const contextDocuments = subjectProjection.document
      ? [...memoryProjection.documents, subjectProjection.document]
      : memoryProjection.documents;
    const systemPrompt = [
      baseSystemPrompt.prompt,
      memoryProjection.section,
      subjectProjection.section,
      notebookProjection.section,
    ]
      .filter(Boolean)
      .join("\n\n");
    const systemPromptSections: ContextBudgetSystemSection[] = [
      ...baseSystemPrompt.sections,
      ...(memoryProjection.section
        ? [{ kind: "memory" as const, text: memoryProjection.section }]
        : []),
      ...(subjectProjection.section
        ? [{ kind: "subject" as const, text: subjectProjection.section }]
        : []),
      ...(notebookProjection.section
        ? [{ kind: "notebook" as const, text: notebookProjection.section }]
        : []),
    ];
    const skillTools = hasFixedToolScope
      ? enabledTools
      : mergeSkillLoadToolName({ enabledTools: enabledTools ?? [], skills, invokedSkillId });
    let preparedTools = mergeEnabledMemoryToolNames({
      enabledTools: skillTools,
      policy: memoryPolicy,
      hasBoundDocuments: runMemoryDocuments.length > 0,
      fixedToolScope: hasFixedToolScope,
    });

    if (!hasFixedToolScope) {
      const goalTools = mergeEnabledGoalToolNames({
        enabledTools: preparedTools,
        isProUser: scope.isProUser,
      });

      preparedTools = [
        ...new Set([
          ...mergeSkillSuggestedToolNames({
            enabledTools: goalTools,
            skills,
            deferSuggestedTools: enabledTools !== undefined,
            invokedSkillId,
          }),
          ...subjectProjection.tools,
          ...notebookProjection.tools,
          ...getPreviouslyActivatedToolNames({
            messages: activeMessages ?? resolutionHistory ?? [],
            enabledToolNames: goalTools,
            projectTools: scope.projectContext?.enabledTools,
            settingsDisabledTools,
            mode: scope.options.tool_policy_mode ?? scope.options.mode,
            user: scope.user,
          }),
        ]),
      ];
    }

    const toolOptions = this.resolveToolOptions(scope, savedToolConfigurations, enabledTools);

    if (!hasFixedToolScope) {
      preparedTools = withConfiguredMcpTool(
        preparedTools,
        readMcpGatewayServers(toolOptions?.mcp_servers),
      );
    }

    preparedTools = mergeNativeMcpToolNames({
      enabledTools: preparedTools,
      useNativeGateway: await shouldUseNativeMcpGateway({
        context: scope.options.context,
        enabledTools: preparedTools,
        servers: readMcpGatewayServers(toolOptions?.mcp_servers),
        supportsHostedMcp: primaryModelConfig.supportsMcp === true,
      }),
    });

    preparedTools = withoutSettingsDisabledTools(preparedTools, [
      ...settingsDisabledTools,
      ...notebookProjection.disabledTools,
    ]);

    if (activeMessages && scope.options.options?.toolInteraction) {
      toolIntentRequest = resolveToolIntentRequest(activeMessages, messageWithContext);
    }

    const [perMessageSkills, polyAgenda] = await Promise.all([
      perMessageSkillsPromise,
      polyAgendaPromise,
    ]);
    const latestTurn = buildLatestTurn({
      text: messageWithContext,
      poly: scope.options.poly,
      agenda: polyAgenda,
      activeGoal,
      skills: withInvokedSkill(
        invokedSkill,
        withTurnGuide(resolveTurnGuide(scope.options), perMessageSkills),
      ),
    });
    const messages = buildProviderContext({
      activeMessages,
      completionId: scope.options.completion_id,
      fallbackMessages: sanitisedMessages,
      latestTurn,
    });

    return {
      analyticsProperties: validationContext.analyticsProperties,
      crisisSignpost: validationContext.crisisSignpost,
      modelConfigs,
      primaryModel,
      primaryModelConfig,
      primaryProvider,
      conversationManager,
      messages,
      systemPrompt,
      systemPromptSections,
      messageWithContext,
      toolIntentRequest,
      userSettings,
      currentMode: mode,
      conversationType: scope.options.conversation_type,
      permissionMode,
      isProUser: scope.isProUser,
      enabledTools: preparedTools,
      settingsDisabledTools,
      activeGoal,
      toolOptions,
      requestOptions: withInvokedSkillOption(scope.options.options, invokedSkillId),
      memoryScope: scope.memoryScope,
      notebook: notebookProjection.scope,
      connectedConnectorProviders,
      contextSkills: skills
        .filter((skill) => skill.state === "ready")
        .map((skill) => ({ id: skill.id, name: skill.name })),
      contextDocuments,
    };
  }
}
