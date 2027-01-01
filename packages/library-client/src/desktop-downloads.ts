import type { DesktopDownloads } from "@ngriffin_uk/polychat-schemas";

import { nullIfNotFound } from "./errors.js";
import { requestApi } from "./openapi-client.js";

export function getDesktopDownloads(): Promise<DesktopDownloads | null> {
  return requestApi("get", "/desktop/downloads").catch(nullIfNotFound);
}
