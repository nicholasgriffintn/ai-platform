import type {
  ProjectTaskAttentionResponse,
  RegisterTaskNotification,
  TaskNotificationRegistration,
  TaskNotificationSettings,
  UpdateTaskNotificationPreferences,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function listTaskInbox(): Promise<ProjectTaskAttentionResponse> {
  return requestApi("get", "/notifications");
}

export function updateTaskInboxReceipts(
  itemIds: string[],
  action: "read" | "dismiss",
): Promise<{ updated: number }> {
  return requestApi("post", action === "read" ? "/notifications/read" : "/notifications/dismiss", {
    body: { itemIds },
  });
}

export function getTaskNotificationSettings(): Promise<TaskNotificationSettings> {
  return requestApi("get", "/notifications/settings");
}

export function updateTaskNotificationSettings(
  updates: UpdateTaskNotificationPreferences,
): Promise<TaskNotificationSettings> {
  return requestApi("patch", "/notifications/settings", { body: updates });
}

export async function registerTaskNotifications(
  input: RegisterTaskNotification,
): Promise<TaskNotificationRegistration> {
  const result = await requestApi("post", "/notifications/registrations", { body: input });

  return result.registration;
}

export async function removeTaskNotificationRegistration(installationId: string): Promise<void> {
  await requestApi("delete", "/notifications/registrations/{registration_id}", {
    path: { registration_id: installationId },
  });
}
