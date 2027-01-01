import type {
  SiteCollectionRecord,
  SiteDataRequest,
  SiteDataResponse,
  SiteIntegrationScope,
  SiteRecord,
  SiteRuntimeActor,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { requireProjectAccess } from "~/modules/workspaces/application/access";
import type { IEnv } from "~/types";

import { callSiteRuntime } from "../infrastructure/runtime-client";
import { requireSiteIntegrationAccess } from "./integration-access";
import { readSiteSourceBindings } from "./source-bindings";

export async function readSiteData(
  context: ServiceContext,
  siteId: string,
  scope: SiteIntegrationScope,
): Promise<SiteDataResponse> {
  const site = await requireSiteIntegrationAccess(context, siteId, scope);

  return readAuthorisedSiteData(context, site, await readSiteSourceBindings(context, site));
}

export async function readSiteRecordsCreatedBy(
  env: IEnv,
  site: { id: string; revision: number; collectionIds: readonly string[] },
  userId: number,
): Promise<{ collectionId: string; records: SiteCollectionRecord[] }[]> {
  if (!env.SITES_RUNTIME || site.collectionIds.length === 0) {
    return [];
  }

  const status = await callSiteRuntime(env, site.id, (runtime) => runtime.readStatus());

  if (!status.enabled || status.revision !== site.revision) {
    return [];
  }

  return Promise.all(
    [...new Set(site.collectionIds)].map(async (collectionId) => ({
      collectionId,
      records: (
        await callSiteRuntime(env, site.id, (runtime) =>
          runtime.readRecords(site.revision, collectionId),
        )
      ).filter((record) => record.createdByUserId === userId),
    })),
  );
}

async function readAuthorisedSiteData(
  context: ServiceContext,
  site: SiteRecord,
  bindings: Record<string, unknown>,
): Promise<SiteDataResponse> {
  const status = context.env.SITES_RUNTIME
    ? await callSiteRuntime(context.env, site.id, (runtime) => runtime.readStatus())
    : { enabled: false, revision: null };

  for (const [id, binding] of Object.entries(site.project.dataBindings ?? {})) {
    if (binding.kind === "source") {
      continue;
    }

    if (status.enabled && status.revision === site.revision) {
      const records = await callSiteRuntime(context.env, site.id, (runtime) =>
        runtime.readRecords(site.revision, binding.collectionId),
      );

      bindings[id] = records.map((record) => ({
        ...record.values,
        id: record.id,
        revision: record.revision,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      }));
    } else {
      bindings[id] = [];
    }
  }

  await requireSiteIntegrationAccess(context, site.id, {
    projectId: site.projectId ?? undefined,
    expectedRevision: site.revision,
  });

  return { revision: site.revision, bindings, runtime: status };
}

export async function activateSiteRuntime(
  context: ServiceContext,
  siteId: string,
  scope: SiteIntegrationScope,
) {
  const site = await requireSiteIntegrationAccess(context, siteId, scope, true);

  if (!site.project.collections || Object.keys(site.project.collections).length === 0) {
    throw new AssistantError("The site has no persistent collections", ErrorType.PARAMS_ERROR, 400);
  }

  const { collections } = site.project;

  return callSiteRuntime(context.env, siteId, (runtime) =>
    runtime.activate(site.revision, collections),
  );
}

export async function disableSiteRuntime(
  context: ServiceContext,
  siteId: string,
  scope: SiteIntegrationScope,
) {
  const site = await requireSiteIntegrationAccess(context, siteId, scope, true);

  return callSiteRuntime(context.env, siteId, (runtime) => runtime.disable(site.revision));
}

export async function executeSiteDataAction(
  context: ServiceContext,
  siteId: string,
  request: SiteDataRequest,
): Promise<SiteDataResponse> {
  const site = await requireSiteIntegrationAccess(context, siteId, request);

  const bindings = await readSiteSourceBindings(context, site);

  if (request.operation.action !== "refreshData") {
    if (!Object.hasOwn(site.project.collections ?? {}, request.operation.collectionId)) {
      throw new AssistantError("Collection not found", ErrorType.NOT_FOUND, 404);
    }

    const userId = context.requireUser().id;

    const actor: SiteRuntimeActor = site.projectId
      ? {
          userId,
          scope: "project",
          role: (await requireProjectAccess(context, site.projectId)).role,
        }
      : { userId, scope: "personal", role: "owner" };

    await callSiteRuntime(context.env, siteId, (runtime) =>
      runtime.applyAction(site.revision, request.operation, actor),
    );
  }

  return readAuthorisedSiteData(context, site, bindings);
}
