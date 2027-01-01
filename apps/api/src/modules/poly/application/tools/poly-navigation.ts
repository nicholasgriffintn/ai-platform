import {
  POLY_NAVIGATION_DATA_KEY,
  TEAMMATE_PERMISSIONS_SENTENCE,
  type PolyFoundConversation,
  type PolyNavigationTarget,
  type PolyUiContext,
} from "@ngriffin_uk/polychat-schemas";
import { truncateText as truncate, generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { toStringValue } from "@ngriffin_uk/polychat-utility-server/strings";
import type z from "zod/v4";

import { MAX_POLY_ATTENTION_LIMIT, MAX_POLY_READ_MESSAGES } from "~/config/limits";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { listWorkAttentionPage } from "~/modules/attention/application";
import { requireConversationAccess } from "~/modules/conversations/application/access";
import {
  getConversationOrganisation,
  changeConversationOrganisation,
} from "~/modules/conversations/application/conversation-organisation";
import { isConversationUnread } from "~/modules/conversations/application/conversation-unread";
import { handleUpdateChatCompletion } from "~/modules/conversations/application/updateChatCompletion";
import { ConversationRepository } from "~/modules/conversations/infrastructure/ConversationRepository";
import { MessageRepository } from "~/modules/conversations/infrastructure/MessageRepository";
import { searchPolychat } from "~/modules/search/application/global";
import { hireTeammate as hireTeammateService } from "~/modules/teammates/application";
import {
  requireProjectTeammate,
  requireTeammateAccess,
} from "~/modules/teammates/application/access";
import { isPolyNavigationTurn } from "~/modules/tools/application/poly-turn-policy";
import {
  requireProjectAccess,
  requireWorkspaceAccess,
} from "~/modules/workspaces/application/access";
import type { IFunctionResponse, IUser } from "~/types";
import type { ApiToolDefinition, ApiToolExecutionContext } from "~/types/functions";

import {
  find_places as findPlacesDescriptor,
  type findPlacesInputSchema,
  hire_teammate as hireTeammateDescriptor,
  type hireTeammateInputSchema,
  list_attention as listAttentionDescriptor,
  type listAttentionInputSchema,
  open_place as openPlaceDescriptor,
  type openPlaceInputSchema,
  organise_conversation as organiseConversationDescriptor,
  type organiseConversationInputSchema,
  read_conversation as readConversationDescriptor,
  type readConversationInputSchema,
  start_conversation as startConversationDescriptor,
  type startConversationInputSchema,
} from "./definitions/poly-navigation";

const DEFAULT_ATTENTION_LIMIT = 10;
const DEFAULT_FIND_LIMIT = 8;
const DEFAULT_READ_MESSAGES = 30;
const MAX_TRANSCRIPT_CHARACTERS = 12_000;
const MAX_MESSAGE_CHARACTERS = 1_200;

interface PolyNavigationToolScope {
  context: ServiceContext;
  user: IUser;
}

function requirePolyNavigationScope(
  toolContext: ApiToolExecutionContext,
  toolName: string,
): PolyNavigationToolScope {
  const request = toolContext.request;

  if (
    !isPolyNavigationTurn({
      conversationType: request.request?.conversation_type,
      trigger: request.request?.trigger,
    })
  ) {
    throw new AssistantError(`${toolName} is only available to Poly`, ErrorType.FORBIDDEN, 403);
  }

  if (!request.context || !request.user?.id) {
    throw new AssistantError("Poly needs a signed-in user", ErrorType.AUTHENTICATION_ERROR, 401);
  }

  return { context: request.context, user: request.user };
}

function describeConversation(conversation: PolyFoundConversation): string {
  const title = conversation.title?.trim() || "Untitled conversation";
  const place = conversation.project
    ? `${conversation.project.name} · ${conversation.project.workspaceName}`
    : "Personal chat";
  const flags = [
    conversation.isArchived ? "archived" : null,
    conversation.isPinned ? "pinned" : null,
    conversation.isUnread ? "unread" : null,
  ].filter(Boolean);

  return `- ${title} (${conversation.id}) · ${place}${flags.length ? ` · ${flags.join(", ")}` : ""}`;
}

function toFoundConversation(row: Record<string, unknown>): PolyFoundConversation {
  return {
    id: toStringValue(row.id, ""),
    title: typeof row.title === "string" ? row.title : null,
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    isArchived: row.is_archived === 1 || row.is_archived === true,
    isPinned: row.is_pinned === 1 || row.is_pinned === true,
    isUnread: isConversationUnread({
      is_unread: typeof row.is_unread === "number" ? row.is_unread : row.is_unread ? 1 : 0,
    }),
    project: null,
  };
}

async function listRecentConversations(
  scope: PolyNavigationToolScope,
  limit: number,
): Promise<PolyFoundConversation[]> {
  const page = await scope.context.repositories
    .get(ConversationRepository)
    .listUserConversations(scope.user.id, {
      archiveFilter: "active",
      limit,
      sortBy: "updated",
    });

  return page.data.map(toFoundConversation);
}

function extractMessageText(row: Record<string, unknown>): string {
  const raw = row.content;
  const parsed = typeof raw === "string" ? (safeParseJson<unknown>(raw) ?? raw) : raw;

  if (typeof parsed === "string") {
    return parsed;
  }

  if (Array.isArray(parsed)) {
    return parsed
      .map((item) =>
        item && typeof item === "object" && "text" in item && typeof item.text === "string"
          ? item.text
          : "",
      )
      .filter(Boolean)
      .join("\n");
  }

  return "";
}

async function resolveNavigationTarget(
  scope: PolyNavigationToolScope,
  target: PolyNavigationTarget,
  uiContext?: PolyUiContext,
): Promise<{ target: PolyNavigationTarget; label: string }> {
  if (target.kind === "conversation") {
    const conversation = await requireConversationAccess(scope.context, target.conversationId);
    const projectId =
      typeof conversation.project_id === "string" ? conversation.project_id : undefined;
    const title =
      typeof conversation.title === "string" && conversation.title.trim()
        ? conversation.title
        : "the conversation";

    if (!projectId) {
      return {
        target: { kind: "conversation", conversationId: target.conversationId },
        label: title,
      };
    }

    const { project } = await requireProjectAccess(scope.context, projectId);

    return {
      target: {
        kind: "conversation",
        conversationId: target.conversationId,
        projectId,
        workspaceId: project.workspace_id,
      },
      label: title,
    };
  }

  if (target.kind === "project") {
    const { project } = await requireProjectAccess(scope.context, target.projectId);

    return {
      target: { kind: "project", projectId: project.id, workspaceId: project.workspace_id },
      label: project.name,
    };
  }

  if (target.kind === "workspace") {
    const { workspace } = await requireWorkspaceAccess(scope.context, target.workspaceId);

    return { target: { kind: "workspace", workspaceId: workspace.id }, label: workspace.name };
  }

  if (
    target.mode === "work" &&
    (target.place === "files" ||
      target.place === "teammates" ||
      target.place === "plugins" ||
      target.place === "scheduled")
  ) {
    const projectId = target.projectId ?? uiContext?.projectId;

    if (!projectId) {
      throw new AssistantError(
        `Choose a project before opening its ${target.place}.`,
        ErrorType.PARAMS_ERROR,
        400,
      );
    }

    const { project } = await requireProjectAccess(scope.context, projectId);

    return {
      target: { ...target, workspaceId: project.workspace_id, projectId: project.id },
      label: `${project.name} ${target.place}`,
    };
  }

  return { target, label: target.place };
}

function requireSnoozeTime(until: string | undefined): string {
  if (!until) {
    throw new AssistantError("snooze_until needs a time", ErrorType.PARAMS_ERROR, 400);
  }

  return until;
}

export const find_places: ApiToolDefinition = {
  ...findPlacesDescriptor,
  execute: async (args: z.infer<typeof findPlacesInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, findPlacesDescriptor.name);
    const limit = args.limit ?? DEFAULT_FIND_LIMIT;
    const query = args.query?.trim();

    if (!query) {
      const conversations = await listRecentConversations(scope, limit);

      return {
        status: "success",
        name: findPlacesDescriptor.name,
        content: conversations.length
          ? `Recent conversations:\n${conversations.map(describeConversation).join("\n")}`
          : "There are no recent conversations.",
        data: { conversations, projects: [], workspaces: [] },
      } satisfies IFunctionResponse;
    }

    const results = await searchPolychat(scope.context, { query, limit });
    const conversations: PolyFoundConversation[] = results.conversations.map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      updatedAt: conversation.updatedAt,
      isArchived: false,
      isPinned: conversation.isPinned,
      isUnread: conversation.isUnread,
      project: conversation.project,
    }));
    const sections = [
      conversations.length
        ? `Conversations:\n${conversations.map(describeConversation).join("\n")}`
        : null,
      results.projects.length
        ? `Projects:\n${results.projects
            .map((project) => `- ${project.name} (${project.id}) · ${project.workspaceName}`)
            .join("\n")}`
        : null,
      results.workspaces.length
        ? `Workspaces:\n${results.workspaces
            .map((workspace) => `- ${workspace.name} (${workspace.id})`)
            .join("\n")}`
        : null,
    ].filter(Boolean);

    return {
      status: "success",
      name: findPlacesDescriptor.name,
      content: sections.length ? sections.join("\n\n") : `Nothing matched "${query}".`,
      data: { conversations, projects: results.projects, workspaces: results.workspaces },
    } satisfies IFunctionResponse;
  },
};

export const open_place: ApiToolDefinition = {
  ...openPlaceDescriptor,
  execute: async (args: z.infer<typeof openPlaceInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, openPlaceDescriptor.name);
    const resolved = await resolveNavigationTarget(
      scope,
      args.target,
      toolContext.request.request?.poly?.ui_context,
    );

    return {
      status: "success",
      name: openPlaceDescriptor.name,
      content: `Opening ${resolved.label}.`,
      data: { [POLY_NAVIGATION_DATA_KEY]: resolved.target, label: resolved.label },
    } satisfies IFunctionResponse;
  },
};

export const organise_conversation: ApiToolDefinition = {
  ...organiseConversationDescriptor,
  execute: async (args: z.infer<typeof organiseConversationInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, organiseConversationDescriptor.name);
    const conversation = await requireConversationAccess(scope.context, args.conversationId);
    const title =
      typeof conversation.title === "string" && conversation.title.trim()
        ? conversation.title
        : "the conversation";
    const respond = (content: string): IFunctionResponse => ({
      status: "success",
      name: organiseConversationDescriptor.name,
      content,
      data: { conversationId: args.conversationId, action: args.action },
    });

    switch (args.action) {
      case "archive":
      case "unarchive": {
        await handleUpdateChatCompletion(scope.context, args.conversationId, {
          archived: args.action === "archive",
        });

        return respond(`${args.action === "archive" ? "Archived" : "Restored"} ${title}.`);
      }

      case "rename": {
        await handleUpdateChatCompletion(scope.context, args.conversationId, {
          title: args.title,
        });

        return respond(`Renamed ${title} to ${args.title}.`);
      }

      default: {
        const current = await getConversationOrganisation(scope.context, args.conversationId);
        const update =
          args.action === "pin" || args.action === "unpin"
            ? { isPinned: args.action === "pin" }
            : args.action === "mark_read" || args.action === "mark_unread"
              ? { isUnread: args.action === "mark_unread" }
              : args.action === "snooze_until"
                ? { snooze: { kind: "until" as const, until: requireSnoozeTime(args.until) } }
                : args.action === "snooze_next_response"
                  ? { snooze: { kind: "next_response" as const } }
                  : { snooze: null };

        await changeConversationOrganisation(scope.context, args.conversationId, {
          expectedRevision: current.revision,
          ...update,
        });

        return respond(`Updated ${title}: ${args.action.replace(/_/g, " ")}.`);
      }
    }
  },
};

export const read_conversation: ApiToolDefinition = {
  ...readConversationDescriptor,
  execute: async (args: z.infer<typeof readConversationInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, readConversationDescriptor.name);
    const conversation = await requireConversationAccess(scope.context, args.conversationId);
    const limit = Math.min(args.maxMessages ?? DEFAULT_READ_MESSAGES, MAX_POLY_READ_MESSAGES);
    const rows = await scope.context.repositories
      .get(MessageRepository)
      .getConversationMessages(args.conversationId, limit);
    const lines: string[] = [];
    let used = 0;

    for (const row of rows) {
      const role = typeof row.role === "string" ? row.role : "unknown";

      if (role !== "user" && role !== "assistant") {
        continue;
      }

      const text = truncate(extractMessageText(row).trim(), MAX_MESSAGE_CHARACTERS);

      if (!text) {
        continue;
      }

      const line = `${role}: ${text}`;

      if (used + line.length > MAX_TRANSCRIPT_CHARACTERS) {
        lines.push("… transcript truncated");
        break;
      }

      lines.push(line);
      used += line.length;
    }

    const title =
      typeof conversation.title === "string" && conversation.title.trim()
        ? conversation.title
        : "Untitled conversation";

    return {
      status: "success",
      name: readConversationDescriptor.name,
      content: lines.length
        ? `Transcript of ${title}:\n${lines.join("\n")}`
        : `${title} has no readable messages yet.`,
      data: { conversationId: args.conversationId, title, messageCount: lines.length },
    } satisfies IFunctionResponse;
  },
};

export const start_conversation: ApiToolDefinition = {
  ...startConversationDescriptor,
  execute: async (args: z.infer<typeof startConversationInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, startConversationDescriptor.name);
    const projectId = args.scope === "project" ? args.projectId : undefined;
    const project = projectId
      ? (await requireProjectAccess(scope.context, projectId)).project
      : null;

    if (args.teammateId) {
      if (projectId) {
        await requireProjectTeammate(scope.context, projectId, args.teammateId);
      } else {
        await requireTeammateAccess(scope.context, args.teammateId, "read", scope.user.id);
      }
    }

    const conversationId = generateId();

    await scope.context.repositories
      .get(ConversationRepository)
      .createConversation(
        conversationId,
        scope.user.id,
        args.title,
        project ? { project_id: project.id } : {},
      );

    const target: PolyNavigationTarget = {
      kind: "conversation",
      conversationId,
      ...(project ? { projectId: project.id, workspaceId: project.workspace_id } : {}),
      ...(args.openingMessage ? { openingMessage: args.openingMessage } : {}),
      ...(args.teammateId ? { teammateId: args.teammateId } : {}),
    };
    const place = project ? project.name : "your personal chat";

    return {
      status: "success",
      name: startConversationDescriptor.name,
      content: `Started a conversation in ${place}.${
        args.openingMessage ? " The first message is waiting in the composer." : ""
      }`,
      data: { [POLY_NAVIGATION_DATA_KEY]: target, conversationId },
    } satisfies IFunctionResponse;
  },
};

export const hire_teammate: ApiToolDefinition = {
  ...hireTeammateDescriptor,
  execute: async (args: z.infer<typeof hireTeammateInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, hireTeammateDescriptor.name);
    const hired = await hireTeammateService(
      scope.context,
      {
        ...(args.roleSlug ? { role_slug: args.roleSlug } : {}),
        ...(args.jobDescription ? { job_description: args.jobDescription } : {}),
        ...(args.name ? { name: args.name } : {}),
        ...(args.workspaceId ? { workspace_id: args.workspaceId } : {}),
      },
      scope.user,
    );

    return {
      status: "success",
      name: hireTeammateDescriptor.name,
      content: `Hired ${hired.name}. ${TEAMMATE_PERMISSIONS_SENTENCE}`,
      data: { teammateId: hired.id, name: hired.name, kind: hired.kind },
    } satisfies IFunctionResponse;
  },
};

export const list_attention: ApiToolDefinition = {
  ...listAttentionDescriptor,
  execute: async (args: z.infer<typeof listAttentionInputSchema>, toolContext) => {
    const scope = requirePolyNavigationScope(toolContext, listAttentionDescriptor.name);
    const limit = Math.min(args.limit ?? DEFAULT_ATTENTION_LIMIT, MAX_POLY_ATTENTION_LIMIT);
    const { data: items, total } = await listWorkAttentionPage(scope.context, {
      ...(args.kind ? { kind: args.kind } : {}),
      ...(args.projectId ? { project_id: args.projectId } : {}),
      limit,
    });

    if (items.length === 0) {
      return {
        status: "success",
        name: listAttentionDescriptor.name,
        content: "Nothing is waiting on the user right now.",
        data: { items, total },
      } satisfies IFunctionResponse;
    }

    const lines = items.map(
      (item) =>
        `- ${item.title} (${item.kind}) · ${item.projectName} · ${item.workspaceName}${
          item.detail ? ` · ${item.detail}` : ""
        }`,
    );

    return {
      status: "success",
      name: listAttentionDescriptor.name,
      content: `Waiting on the user (${total} in total):\n${lines.join("\n")}`,
      data: { items, total },
    } satisfies IFunctionResponse;
  },
};

export const polyNavigationTools: ApiToolDefinition[] = [
  find_places,
  open_place,
  organise_conversation,
  read_conversation,
  start_conversation,
  hire_teammate,
  list_attention,
];
