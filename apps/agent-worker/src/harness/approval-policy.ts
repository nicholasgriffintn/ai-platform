import type { WorkspaceToolEffect } from "@ngriffin_uk/polychat-library-sandbox";
import type { PermissionMode } from "@ngriffin_uk/polychat-schemas";

export function toolNeedsApproval(effect: WorkspaceToolEffect, mode: PermissionMode): boolean {
  if (effect === "read" || mode === "full_access" || mode === "auto") {
    return false;
  }

  return mode === "supervised" || effect === "execute";
}
