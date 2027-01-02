import type { RecipeInvocationResponse } from "@ngriffin_uk/polychat-schemas";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import {
  getSystemModel,
  requireSystemModel,
  type ResolvedSystemModel,
} from "~/modules/models/application/resolve";
import { WorkspaceRepository } from "~/modules/workspaces/infrastructure/WorkspaceRepository";
import type { IUser } from "~/types";

import { getRecipeById } from "./catalog";

type RecipeModelInvocation = Pick<RecipeInvocationResponse, "recipeId">;

function recipeModelRole({ recipeId }: RecipeModelInvocation) {
  return getRecipeById(recipeId)?.modelRole ?? "routines";
}

async function recipeModelScope(context: ServiceContext, projectId?: string) {
  const project = projectId
    ? await context.repositories.get(WorkspaceRepository).getProject(projectId)
    : null;

  return { workspaceId: project?.workspace_id };
}

export async function resolveRecipeModel(
  context: ServiceContext,
  user: IUser,
  invocation: RecipeModelInvocation,
  projectId?: string,
): Promise<ResolvedSystemModel> {
  return requireSystemModel(
    context.env,
    user,
    recipeModelRole(invocation),
    await recipeModelScope(context, projectId),
  );
}

export async function hasRecipeModel(
  context: ServiceContext,
  user: IUser,
  invocation: RecipeModelInvocation,
  projectId?: string,
): Promise<boolean> {
  const model = await getSystemModel(
    context.env,
    user,
    recipeModelRole(invocation),
    await recipeModelScope(context, projectId),
  );

  return model !== null;
}
