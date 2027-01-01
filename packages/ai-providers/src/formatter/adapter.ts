import type { ModelModalities } from "@ngriffin_uk/polychat-schemas";

import type { ProviderStorage } from "../host.js";
import type { Message, MessageContent } from "../types/index.js";

export interface ResponseFormatOptions {
  model?: string;
  modalities?: ModelModalities;
  storage?: ProviderStorage | null;
  completion_id?: string;
  is_streaming?: boolean;
  userId?: number;
}

export interface ProviderMessage extends Omit<Message, "content"> {
  content: any;
}

export interface ChatAdapter {
  formatContent?: (content: MessageContent[]) => any;
  formatMessage?: (message: Message, content: any) => ProviderMessage | null;
  formatToolResult?: (
    message: Message,
    text: string,
    images: MessageContent[],
  ) => ProviderMessage[];
  formatSystemPrompt?: (systemPrompt: string) => Message | null;
  alignMessages?: (messages: Message[]) => ProviderMessage[];
  formatResponse?: (data: any, options: ResponseFormatOptions) => any;
}

export interface ChatAdapterOwner {
  name: string;
  adapter?: ChatAdapter;
}
