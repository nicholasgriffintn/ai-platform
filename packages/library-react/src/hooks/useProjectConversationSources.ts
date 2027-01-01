import type { AttachmentData } from "@ngriffin_uk/polychat-library-chat/attachments";
import { API_BASE_URL, listProjectConversationSources } from "@ngriffin_uk/polychat-library-client";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  createSourceAttachment,
  type SourceAttachmentCapabilities,
} from "../lib/sources/attachments.js";

export const projectConversationSourcesQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["sources", "project-conversation", projectId],
    queryFn: () => listProjectConversationSources(projectId),
    staleTime: 5 * 60 * 1000,
  });

export function useProjectConversationSources(
  projectId: string,
  capabilities: SourceAttachmentCapabilities,
  options?: { enabled?: boolean },
) {
  const sourceDetails = useQuery({
    ...projectConversationSourcesQueryOptions(projectId),
    enabled: Boolean(projectId) && (options?.enabled ?? true),
  });
  const attachments = useMemo(
    () =>
      (sourceDetails.data ?? []).flatMap((source): AttachmentData[] => {
        const attachment = createSourceAttachment(
          source,
          `${API_BASE_URL}/sources/${encodeURIComponent(source.id)}/content`,
          capabilities,
        );

        return attachment ? [attachment] : [];
      }),
    [capabilities, sourceDetails.data],
  );

  return {
    attachments,
    error: sourceDetails.error,
    isLoading: sourceDetails.isLoading,
  };
}
