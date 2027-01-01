import {
  appendToolResultNext,
  chatMessageSelectionSchema,
  HOSTED_MCP_APPROVAL_TOOL_NAME,
  omitToolResultNext,
  readToolResultNext,
} from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { hasToolCalls } from "@ngriffin_uk/polychat-utility-server/tool-calls";

import { estimateMessageTokens } from "../message-tokens.js";
import type { Message, MessageContent } from "../types/index.js";
import { readGoogleThoughtSignature } from "../utils/googleThoughtSignatures.js";
import type { ChatAdapter } from "./adapter.js";
import {
  formatSelectionText,
  formatStandardContent,
  toPartsSystemMessage,
} from "./content-parts.js";

type OpenAIResponsesInputItem = Record<string, unknown>;

interface MessageFormatOptions {
  maxTokens?: number;
  truncationStrategy?: "head" | "tail" | "middle";
  adapter?: ChatAdapter;
  system_prompt?: string;
  assistantPromptLabel?: string;
}

const TOOL_IMAGES_INTRODUCTION = "Images returned by the tool results above:";

function isImageUrlPart(part: unknown): part is MessageContent {
  return isRecord(part) && part.type === "image_url" && isRecord(part.image_url);
}

function splitToolImages(content: Message["content"]): {
  content: Message["content"];
  images: MessageContent[];
} {
  if (!Array.isArray(content)) {
    return { content, images: [] };
  }

  return {
    content: content.filter((part) => !isImageUrlPart(part)),
    images: content.filter(isImageUrlPart),
  };
}

function toolImagesMessage(images: MessageContent[]): Message {
  return { role: "user", content: [{ type: "text", text: TOOL_IMAGES_INTRODUCTION }, ...images] };
}

export class MessageFormatter {
  static stringifyMessageContent(content: unknown): string {
    if (typeof content === "string") {
      return content;
    }

    if (Array.isArray(content)) {
      return content
        .map((item) => MessageFormatter.stringifyMessageContent(item))
        .filter(Boolean)
        .join("\n");
    }

    if (isRecord(content)) {
      if (content.type === "thinking") {
        return "";
      }

      if (typeof content.text === "string") {
        return content.text;
      }

      if (typeof content.content === "string") {
        return content.content;
      }

      if (content.type === "selection" && content.selection) {
        const parsedSelection = chatMessageSelectionSchema.safeParse(content.selection);

        return parsedSelection.success ? formatSelectionText(parsedSelection.data) : "";
      }

      return JSON.stringify(content);
    }

    return "";
  }

  private static isHiddenToolResult(message: Message): boolean {
    return isRecord(message.data) && message.data.modelContext === false;
  }

  private static formatToolResultText(message: Message, content: unknown): string {
    const next = readToolResultNext(message.data);
    let stringifiedData = "";

    if (message.data) {
      const data = omitToolResultNext(message.data);

      if (!next || Object.keys(data).length > 0) {
        try {
          stringifiedData = JSON.stringify(data);
        } catch {}
      }
    }

    const text = appendToolResultNext(
      `[Tool Response: ${message.name || "unknown"}] ${
        typeof content === "string" ? content : JSON.stringify(content)
      }`,
      next,
    );

    return stringifiedData ? `${text}\n\nData: ${stringifiedData}` : text;
  }

  static formatOpenAIResponsesInput(messages: Message[]): OpenAIResponsesInputItem[] {
    const items: OpenAIResponsesInputItem[] = [];
    let pendingToolImages: MessageContent[] = [];

    const flushToolImages = () => {
      if (pendingToolImages.length > 0) {
        items.push(
          ...MessageFormatter.formatOpenAIResponsesMessage(toolImagesMessage(pendingToolImages)),
        );
        pendingToolImages = [];
      }
    };

    for (const message of messages) {
      if (message.role !== "tool") {
        flushToolImages();
        items.push(...MessageFormatter.formatOpenAIResponsesMessage(message));
        continue;
      }

      const { content, images } = splitToolImages(message.content);

      items.push(...MessageFormatter.formatOpenAIResponsesMessage({ ...message, content }));
      pendingToolImages.push(...images);
    }

    flushToolImages();

    return items;
  }

  static formatOpenAIResponsesInstructions(
    messages: Message[],
    systemPrompt?: string,
  ): string | undefined {
    const seen = new Set<string>();
    const instructionParts: string[] = [];

    MessageFormatter.appendUniqueInstructionPart(instructionParts, seen, systemPrompt);
    for (const message of messages) {
      if (message.role === "system" || message.role === "developer") {
        MessageFormatter.appendUniqueInstructionPart(
          instructionParts,
          seen,
          MessageFormatter.stringifyMessageContent(message.content),
        );
      }
    }

    return instructionParts.length ? instructionParts.join("\n\n") : undefined;
  }

  static formatTextGenerationPrompt(
    messages: Message[],
    options: MessageFormatOptions = {},
  ): string {
    const formattedMessages = MessageFormatter.formatMessages(messages, options);
    const lines: string[] = [];

    for (const message of formattedMessages) {
      const content = MessageFormatter.stringifyMessageContent(message.content).trim();

      if (!content) {
        continue;
      }

      lines.push(`${MessageFormatter.formatTranscriptRole(message.role)}: ${content}`);
    }

    lines.push(options.assistantPromptLabel || "Assistant:");

    return lines.join("\n");
  }

  static formatMessages(messages: Message[], options: MessageFormatOptions = {}): Message[] {
    const { maxTokens = 0, truncationStrategy = "tail", adapter = {}, system_prompt } = options;

    let formattedMessages = messages;

    if (maxTokens > 0 && MessageFormatter.countTokens(formattedMessages) > maxTokens) {
      formattedMessages = MessageFormatter.truncateMessages(
        formattedMessages,
        maxTokens,
        truncationStrategy,
      );
    }

    formattedMessages = MessageFormatter.formatMessageContent(formattedMessages, adapter);

    if (system_prompt) {
      formattedMessages = MessageFormatter.addSystemPrompt(
        formattedMessages,
        system_prompt,
        adapter,
      );
    }

    return adapter.alignMessages ? adapter.alignMessages(formattedMessages) : formattedMessages;
  }

  private static formatTranscriptRole(role: string): string {
    switch (role) {
      case "assistant":
        return "Assistant";
      case "system":
      case "developer":
        return "System";
      case "tool":
        return "Tool";
      default:
        return "User";
    }
  }

  private static formatMessageContent(messages: Message[], adapter: ChatAdapter): Message[] {
    const formattedMessages: Message[] = [];
    let pendingToolImages: MessageContent[] = [];

    const flushToolImages = () => {
      if (pendingToolImages.length > 0) {
        formattedMessages.push(
          ...MessageFormatter.formatMessageContent([toolImagesMessage(pendingToolImages)], adapter),
        );
        pendingToolImages = [];
      }
    };

    for (const message of messages) {
      if (message.role !== "tool") {
        flushToolImages();

        const formatted = MessageFormatter.formatMessage(message, adapter);

        if (formatted) {
          formattedMessages.push(formatted);
        }

        continue;
      }

      if (MessageFormatter.isHiddenToolResult(message)) {
        continue;
      }

      if (!message.tool_call_id && !adapter.formatToolResult) {
        continue;
      }

      const { content, images } = splitToolImages(message.content);
      const text = MessageFormatter.formatToolResultText(
        message,
        MessageFormatter.formatContent(content, adapter),
      );

      if (adapter.formatToolResult) {
        formattedMessages.push(...adapter.formatToolResult(message, text, images));
        continue;
      }

      pendingToolImages.push(...images);
      formattedMessages.push({
        role: "tool",
        name: message.name,
        content: text,
        tool_call_id: message.tool_call_id,
      });
    }

    flushToolImages();

    return formattedMessages;
  }

  private static formatContent(content: Message["content"], adapter: ChatAdapter): any {
    return Array.isArray(content)
      ? (adapter.formatContent ?? formatStandardContent)(content)
      : content;
  }

  private static formatMessage(message: Message, adapter: ChatAdapter): Message | null {
    const content = MessageFormatter.formatContent(message.content, adapter);

    if (adapter.formatMessage) {
      return adapter.formatMessage(message, content);
    }

    return {
      role: message.role,
      content: MessageFormatter.collapseContent(content),
      ...(message.role === "assistant" && hasToolCalls(message.tool_calls)
        ? { tool_calls: message.tool_calls }
        : {}),
    };
  }

  private static collapseContent(content: any): any {
    if (!Array.isArray(content)) {
      return content;
    }

    if (content.length === 0) {
      return "";
    }

    return content.length === 1 && typeof content[0] === "string" ? content[0] : content;
  }

  private static addSystemPrompt(
    messages: Message[],
    systemPrompt: string,
    adapter: ChatAdapter,
  ): Message[] {
    const systemMessage = adapter.formatSystemPrompt
      ? adapter.formatSystemPrompt(systemPrompt)
      : toPartsSystemMessage(systemPrompt);

    return systemMessage ? [systemMessage, ...messages] : messages;
  }

  private static countTokens(messages: Message[]): number {
    return messages.reduce((total, message) => total + estimateMessageTokens(message), 0);
  }

  private static truncateMessages(
    messages: Message[],
    maxTokens: number,
    strategy: "head" | "tail" | "middle",
  ): Message[] {
    if (strategy === "tail") {
      return MessageFormatter.takeMessagesUntilTokenBudget(
        [...messages].reverse(),
        maxTokens,
      ).reverse();
    }

    if (strategy === "head") {
      return MessageFormatter.takeMessagesUntilTokenBudget(messages, maxTokens);
    }

    return MessageFormatter.takeMessagesAroundMiddle(messages, maxTokens);
  }

  private static takeMessagesUntilTokenBudget(messages: Message[], maxTokens: number): Message[] {
    const keptMessages: Message[] = [];
    let usedTokens = 0;

    for (const message of messages) {
      const messageTokens = estimateMessageTokens(message);

      if (keptMessages.length === 0 && messageTokens > maxTokens) {
        return [message];
      }

      if (usedTokens + messageTokens > maxTokens) {
        break;
      }

      keptMessages.push(message);
      usedTokens += messageTokens;
    }

    return keptMessages;
  }

  private static takeMessagesAroundMiddle(messages: Message[], maxTokens: number): Message[] {
    if (messages.length === 0) {
      return messages;
    }

    const midPoint = Math.floor(messages.length / 2);
    const selectedIndices = new Set<number>();
    let usedTokens = 0;

    const addIfFits = (index: number): boolean => {
      const message = messages[index];

      if (!message || selectedIndices.has(index)) {
        return false;
      }

      const messageTokens = estimateMessageTokens(message);

      if (selectedIndices.size === 0 && messageTokens > maxTokens) {
        selectedIndices.add(index);
        usedTokens = messageTokens;

        return false;
      }

      if (usedTokens + messageTokens > maxTokens) {
        return false;
      }

      selectedIndices.add(index);
      usedTokens += messageTokens;

      return true;
    };

    addIfFits(midPoint);

    for (let offset = 1; offset < messages.length; offset += 1) {
      let added = false;

      if (midPoint - offset >= 0) {
        added = addIfFits(midPoint - offset) || added;
      }

      if (midPoint + offset < messages.length) {
        added = addIfFits(midPoint + offset) || added;
      }

      if (!added) {
        if (midPoint - offset < 0 && midPoint + offset >= messages.length) {
          break;
        }
      }
    }

    return [...selectedIndices]
      .sort((left, right) => left - right)
      .flatMap((index) => messages[index] ?? []);
  }

  private static appendUniqueInstructionPart(
    parts: string[],
    seen: Set<string>,
    value: unknown,
  ): void {
    if (typeof value !== "string") {
      return;
    }

    const text = value.trim();

    if (!text || seen.has(text)) {
      return;
    }

    seen.add(text);
    parts.push(text);
  }

  private static formatOpenAIResponsesMessagePart(
    part: MessageContent,
    role: Message["role"],
  ): OpenAIResponsesInputItem | null {
    if (part.type === "text" && part.text) {
      return {
        type: role === "assistant" ? "output_text" : "input_text",
        text: part.text,
        ...(role !== "assistant" && part.prompt_cache_breakpoint
          ? { prompt_cache_breakpoint: part.prompt_cache_breakpoint }
          : {}),
      };
    }

    if (role === "assistant") {
      return null;
    }

    if (part.type === "image_url" && part.image_url?.url) {
      return {
        type: "input_image",
        image_url: part.image_url.url,
        ...(part.prompt_cache_breakpoint
          ? { prompt_cache_breakpoint: part.prompt_cache_breakpoint }
          : {}),
      };
    }

    if (part.type === "document_url" && part.document_url?.url) {
      if (part.document_url.url.startsWith("data:")) {
        return {
          type: "input_file",
          file_data: part.document_url.url,
          filename: part.document_url.name ?? "document.pdf",
          ...(part.prompt_cache_breakpoint
            ? { prompt_cache_breakpoint: part.prompt_cache_breakpoint }
            : {}),
        };
      }

      return {
        type: "input_file",
        file_url: part.document_url.url,
        ...(part.prompt_cache_breakpoint
          ? { prompt_cache_breakpoint: part.prompt_cache_breakpoint }
          : {}),
      };
    }

    const text = MessageFormatter.stringifyMessageContent(part);

    return text ? { type: "input_text", text } : null;
  }

  private static stringifyFunctionArguments(value: unknown): string {
    if (typeof value === "string") {
      return value;
    }

    if (value === undefined || value === null) {
      return "";
    }

    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      return String(value);
    }

    try {
      return JSON.stringify(value) ?? "";
    } catch {
      return "";
    }
  }

  private static getResponseFunctionName(tool: Record<string, unknown>): string | undefined {
    if (typeof tool.name === "string") {
      return tool.name;
    }

    if (isRecord(tool.function) && typeof tool.function.name === "string") {
      return tool.function.name;
    }

    return undefined;
  }

  private static getResponseFunctionArguments(tool: Record<string, unknown>): unknown {
    return isRecord(tool.function) ? tool.function.arguments : tool.arguments;
  }

  private static formatOpenAIResponsesFunctionCall(
    toolCall: Record<string, unknown>,
  ): OpenAIResponsesInputItem | null {
    const name = MessageFormatter.getResponseFunctionName(toolCall);
    const callId =
      typeof toolCall.call_id === "string"
        ? toolCall.call_id
        : typeof toolCall.id === "string"
          ? toolCall.id
          : undefined;

    if (!name || !callId) {
      return null;
    }

    return {
      type: "function_call",
      ...(toolCall.type === "function_call" && typeof toolCall.id === "string"
        ? { id: toolCall.id }
        : {}),
      call_id: callId,
      name,
      arguments: MessageFormatter.stringifyFunctionArguments(
        MessageFormatter.getResponseFunctionArguments(toolCall),
      ),
      ...(typeof toolCall.status === "string" ? { status: toolCall.status } : {}),
      ...(readGoogleThoughtSignature(toolCall)
        ? { thought_signature: readGoogleThoughtSignature(toolCall) }
        : {}),
    };
  }

  private static formatOpenAIResponsesToolCalls(message: Message): OpenAIResponsesInputItem[] {
    if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) {
      return [];
    }

    return message.tool_calls
      .map((toolCall) => MessageFormatter.formatOpenAIResponsesFunctionCall(toolCall))
      .filter((toolCall): toolCall is OpenAIResponsesInputItem => toolCall !== null);
  }

  private static getStoredOpenAIResponsesOutput(
    message: Message,
  ): OpenAIResponsesInputItem[] | null {
    if (message.role !== "assistant" || !isRecord(message.data)) {
      return null;
    }

    const output = message.data.output;

    if (!Array.isArray(output)) {
      return null;
    }

    const outputItems = output.filter((item): item is OpenAIResponsesInputItem => isRecord(item));

    return outputItems.length ? outputItems : null;
  }

  private static formatOpenAIResponsesMessageItem(
    message: Message,
  ): OpenAIResponsesInputItem | null {
    if (message.role === "system" || message.role === "developer") {
      return null;
    }

    if (message.role === "tool") {
      if (message.name === HOSTED_MCP_APPROVAL_TOOL_NAME) {
        return null;
      }

      if (!message.tool_call_id) {
        return null;
      }

      const output = MessageFormatter.stringifyMessageContent(message.content);

      return {
        type: "function_call_output",
        call_id: message.tool_call_id,
        output: MessageFormatter.isHiddenToolResult(message)
          ? output
          : MessageFormatter.formatToolResultText(message, output),
      };
    }

    if (Array.isArray(message.content)) {
      const content = message.content
        .map((part) => MessageFormatter.formatOpenAIResponsesMessagePart(part, message.role))
        .filter((part): part is OpenAIResponsesInputItem => part !== null);

      if (content.length === 0) {
        return null;
      }

      return {
        type: "message",
        role: message.role,
        content,
      };
    }

    return {
      type: "message",
      role: message.role,
      content: MessageFormatter.stringifyMessageContent(message.content),
    };
  }

  private static formatOpenAIResponsesMessage(message: Message): OpenAIResponsesInputItem[] {
    const hostedMcpApproval = MessageFormatter.formatHostedMcpApprovalResponse(message);

    if (hostedMcpApproval) {
      return [hostedMcpApproval];
    }

    const storedOutput = MessageFormatter.getStoredOpenAIResponsesOutput(message);

    if (storedOutput) {
      return storedOutput;
    }

    const messageItem = MessageFormatter.formatOpenAIResponsesMessageItem(message);
    const toolCalls = MessageFormatter.formatOpenAIResponsesToolCalls(message);

    if (message.role === "assistant" && toolCalls.length > 0 && messageItem?.content === "") {
      return toolCalls;
    }

    return [messageItem, ...toolCalls].filter(
      (item): item is OpenAIResponsesInputItem => item !== null,
    );
  }

  private static formatHostedMcpApprovalResponse(
    message: Message,
  ): OpenAIResponsesInputItem | null {
    if (message.role !== "user" || !isRecord(message.data)) {
      return null;
    }

    const interaction = message.data.toolInteraction;

    if (!isRecord(interaction) || interaction.toolName !== HOSTED_MCP_APPROVAL_TOOL_NAME) {
      return null;
    }

    const response = interaction.response;

    if (
      !isRecord(response) ||
      typeof response.interactionId !== "string" ||
      (response.resolution !== "approved" && response.resolution !== "rejected")
    ) {
      return null;
    }

    return {
      type: "mcp_approval_response",
      approval_request_id: response.interactionId,
      approve: response.resolution === "approved",
    };
  }
}
