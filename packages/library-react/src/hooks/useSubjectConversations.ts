import { apiService } from "@ngriffin_uk/polychat-library-client";
import type { ConversationSubject } from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const subjectConversationsQueryKey = (subject: ConversationSubject) =>
  ["subjectConversations", subject.type, subject.id] as const;

export const subjectConversationsQueryOptions = (subject: ConversationSubject | null) =>
  queryOptions({
    queryKey: subject ? subjectConversationsQueryKey(subject) : ["subjectConversations", "none"],
    queryFn: () =>
      subject
        ? apiService.listSubjectConversations(subject)
        : Promise.reject(new Error("No subject")),
    refetchOnMount: "always",
  });

export function useSubjectConversations(subject: ConversationSubject | null) {
  return useQuery({ ...subjectConversationsQueryOptions(subject), enabled: Boolean(subject) });
}
