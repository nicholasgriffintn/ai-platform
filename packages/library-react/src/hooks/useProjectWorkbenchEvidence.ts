import { boundTextToBytes, getOutputArtifactContent } from "@ngriffin_uk/polychat-library-client";
import type { SandboxRunData } from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";

const MAX_DIFF_PREVIEW_BYTES = 1_000_000;

function diffArtifact(run: SandboxRunData | undefined) {
  return run?.manifest?.artifacts.find(
    (artifact) => artifact.kind === "diff" || artifact.name === "diff.patch",
  );
}

export const projectWorkbenchDiffQueryOptions = (runId?: string, outputId?: string) =>
  queryOptions({
    queryKey: ["project-workbench-diff", runId, outputId],
    queryFn: () => getOutputArtifactContent(outputId ?? "", MAX_DIFF_PREVIEW_BYTES),
    staleTime: Number.POSITIVE_INFINITY,
  });

export function useProjectWorkbenchDiff(run: SandboxRunData | undefined) {
  const artifact = diffArtifact(run);
  const inlineDiff = run?.result?.diff?.trim();
  const boundedInlineDiff = inlineDiff
    ? boundTextToBytes(inlineDiff, MAX_DIFF_PREVIEW_BYTES)
    : undefined;
  const query = useQuery({
    ...projectWorkbenchDiffQueryOptions(run?.runId, artifact?.outputId),
    enabled: Boolean(artifact?.outputId && !inlineDiff),
  });

  return {
    content: boundedInlineDiff
      ? {
          text: boundedInlineDiff.text,
          contentType: "text/x-diff; charset=utf-8",
          truncated: boundedInlineDiff.truncated,
          binary: false,
        }
      : query.data,
    isLoading: Boolean(artifact?.outputId && !inlineDiff && query.isLoading),
    error: query.error,
  };
}
