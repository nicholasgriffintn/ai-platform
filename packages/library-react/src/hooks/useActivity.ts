import { listActivity } from "@ngriffin_uk/polychat-library-client";
import { nextPageCursor } from "@ngriffin_uk/polychat-schemas";
import { useInfiniteQuery, infiniteQueryOptions } from "@tanstack/react-query";

export const activityQueryOptions = (projectId?: string) =>
  infiniteQueryOptions({
    queryKey: ["activity", projectId],
    queryFn: ({ pageParam }) => listActivity({ projectId, limit: 50, after: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextPageCursor,
  });

export function useActivity(projectId?: string) {
  const query = useInfiniteQuery(activityQueryOptions(projectId));

  return {
    ...query,
    data: query.data?.pages.flatMap((page) => page.data) ?? [],
  };
}
