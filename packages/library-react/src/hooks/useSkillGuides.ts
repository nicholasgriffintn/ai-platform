import { listSkillGuides } from "@ngriffin_uk/polychat-library-client";
import type { PolyPlace, SkillGuide } from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";

export const SKILL_GUIDES_QUERY_KEY = ["skillGuides"] as const;

export const skillGuidesQueryOptions = () =>
  queryOptions({
    queryKey: SKILL_GUIDES_QUERY_KEY,
    queryFn: listSkillGuides,
    staleTime: Number.POSITIVE_INFINITY,
  });

export function useSkillGuides() {
  return useQuery(skillGuidesQueryOptions());
}

export function useSkillGuide(place: PolyPlace | undefined): SkillGuide | null {
  const { data } = useSkillGuides();

  return place ? (data?.find((guide) => guide.place === place) ?? null) : null;
}
