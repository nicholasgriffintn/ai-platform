import type {
  TeammateFormData,
  TeammatePublishState,
} from "@ngriffin_uk/polychat-component-account";
import { useChatStore } from "@ngriffin_uk/polychat-library-client";
import {
  typedMutationOptions,
  useAddProjectCapability,
  useCapabilityCatalog,
  capabilityCatalogQueryKey,
  useModels,
  useTeammate,
  useTeammates,
  usePublishTeammateToWorkspace,
  useTools,
  useWorkspaces,
  getTeammatePublishTargets,
  resolveTeammateManagePermission,
  NEW_TEAMMATE_ID,
} from "@ngriffin_uk/polychat-library-react";
import type {
  TeammateResponse,
  ModelConfig,
  SkillSummary,
  Tool,
} from "@ngriffin_uk/polychat-schemas";
import { EMPTY_MODEL_CONFIG } from "@ngriffin_uk/polychat-schemas";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

export interface TeammateEditorControllerOptions {
  teammateId: string;
  teammatesPath: string;
  backPath: string;
  projectId?: string;
  workspaceId?: string;
}

export interface TeammateEditorController {
  teammate: TeammateResponse | null;
  models: ModelConfig;
  tools: Tool[];
  skills: SkillSummary[];
  isLoading: boolean;
  isLoadingCapabilities: boolean;
  loadError: Error | null;
  retryLoad: () => void;
  canManage: boolean;
  cannotManageReason?: string;
  ownerLabel: string;
  isSaving: boolean;
  isDeleting: boolean;
  saveError: string | null;
  publish?: TeammatePublishState;
  deleteRequested: boolean;
  requestDelete: () => void;
  cancelDelete: () => void;
  confirmDelete: () => void;
  submit: (data: TeammateFormData) => void;
  cancel: () => void;
}

export function useTeammateEditorController({
  teammateId,
  teammatesPath,
  backPath,
  projectId,
  workspaceId,
}: TeammateEditorControllerOptions): TeammateEditorController {
  const isCreate = teammateId === NEW_TEAMMATE_ID;
  const navigate = useNavigate();
  const currentUserId = useChatStore((state) => state.user?.id);
  const teammateQuery = useTeammate(isCreate ? undefined : teammateId);
  const modelsQuery = useModels();
  const toolsQuery = useTools({ projectId, workspaceId });
  const catalogQuery = useCapabilityCatalog(projectId);
  const workspacesQuery = useWorkspaces();
  const publishMutation = usePublishTeammateToWorkspace();
  const addProjectCapability = useAddProjectCapability();
  const attachToProject = useMutation(
    typedMutationOptions({
      mutationFn: ({
        targetProjectId,
        capabilityId,
      }: {
        targetProjectId: string;
        capabilityId: string;
      }) =>
        addProjectCapability.mutateAsync({
          projectId: targetProjectId,
          input: { kind: "teammate", capabilityId, configuration: {} },
        }),
      meta: {
        errorToast: "Created the teammate but could not attach it to this project.",
        invalidates: ({ targetProjectId }) => [capabilityCatalogQueryKey(targetProjectId)],
        awaitInvalidation: true,
      },
    }),
  );
  const {
    createTeammate,
    isCreatingTeammate,
    updateTeammate,
    isUpdatingTeammate,
    deleteTeammate,
    isDeletingTeammate,
  } = useTeammates({ enabled: false });
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteRequested, setDeleteRequested] = useState(false);

  const teammate = isCreate ? null : (teammateQuery.data ?? null);
  const workspaces = workspacesQuery.data ?? [];
  const permission = resolveTeammateManagePermission(teammate, currentUserId, workspaces);
  const publishTargets = getTeammatePublishTargets(workspaces);

  const save = async (data: TeammateFormData) => {
    setSaveError(null);

    try {
      if (teammate) {
        await updateTeammate({ id: teammate.id, data });
        toast.success("Teammate saved");

        return;
      }

      const created = await createTeammate(
        projectId && workspaceId ? { ...data, workspace_id: workspaceId } : data,
      );

      if (projectId) {
        await attachToProject
          .mutateAsync({ targetProjectId: projectId, capabilityId: created.id })
          .catch(() => undefined);
      }

      toast.success("Teammate created");
      await navigate(`${teammatesPath}/${created.id}`, { replace: true });
    } catch (error) {
      setSaveError(getErrorMessage(error, "Could not save this teammate."));
    }
  };

  const confirmDelete = () => {
    if (!teammate) {
      return;
    }

    deleteTeammate(teammate.id, {
      onSuccess: () => {
        setDeleteRequested(false);
        toast.success(`Teammate "${teammate.name}" deleted`);
        void navigate(backPath);
      },
      onError: (error) => {
        setDeleteRequested(false);
        setSaveError(getErrorMessage(error, "Could not delete this teammate."));
      },
    });
  };

  const publishToWorkspace = async (targetTeammateId: string, targetWorkspaceId: string) => {
    const published = await publishMutation
      .mutateAsync({ teammateId: targetTeammateId, workspaceId: targetWorkspaceId })
      .catch(() => null);

    if (published) {
      toast.success("Teammate published to the workspace");
    }
  };

  const publish: TeammatePublishState | undefined =
    teammate && teammate.owner_scope_type === "user" && permission.canManage
      ? {
          workspaces: publishTargets,
          isPublishing: publishMutation.isPending,
          error: publishMutation.error
            ? getErrorMessage(publishMutation.error, "Could not publish this teammate.")
            : null,
          onPublish: (targetWorkspaceId: string) => {
            void publishToWorkspace(teammate.id, targetWorkspaceId);
          },
        }
      : undefined;

  return {
    teammate,
    models: modelsQuery.data ?? EMPTY_MODEL_CONFIG,
    tools: toolsQuery.data ?? [],
    skills: catalogQuery.data?.skills ?? [],
    isLoading: (!isCreate && teammateQuery.isLoading) || modelsQuery.isLoading,
    isLoadingCapabilities: toolsQuery.isLoading || catalogQuery.isLoading,
    loadError: teammateQuery.error,
    retryLoad: () => {
      void teammateQuery.refetch();
    },
    canManage: permission.canManage,
    cannotManageReason: permission.reason,
    ownerLabel: permission.ownerLabel,
    isSaving: isCreatingTeammate || isUpdatingTeammate,
    isDeleting: isDeletingTeammate,
    saveError,
    publish,
    deleteRequested,
    requestDelete: () => setDeleteRequested(true),
    cancelDelete: () => setDeleteRequested(false),
    confirmDelete,
    submit: (data: TeammateFormData) => {
      void save(data);
    },
    cancel: () => {
      void navigate(backPath);
    },
  };
}
