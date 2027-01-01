import type { ChatMode, ChatRole, MessageContent, Platform } from "./chat";

export type IFunctionResponse = {
  status?: string;
  name?: string;
  content?: string | MessageContent[];
  data?: any;
  next?: string;
  role?: ChatRole;
  citations?: string[] | null;
  log_id?: string;
  mode?: ChatMode;
  id?: string;
  timestamp?: number;
  model?: string;
  platform?: Platform;
  [key: string]: any;
};
