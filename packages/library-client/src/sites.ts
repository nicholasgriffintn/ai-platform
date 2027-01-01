import type {
  SiteBrowserEvidence,
  SiteBrowserVerificationRequest,
  SiteBindingSyncRequest,
  SiteDataResponse,
  SiteDataRequest,
  SiteIntegrationScope,
  SiteBuildRequest,
  SiteBuildResponse,
  SiteEditRequest,
  SiteExportTarget,
  SiteFilesResponse,
  SiteGenerateRequest,
  SiteImageStreamEvent,
  SiteImagesRequest,
  SitePullRequestRequest,
  SitePullRequestResponse,
  SiteRecord,
  SiteStreamEvent,
  SiteSummary,
} from "@ngriffin_uk/polychat-schemas";
import { readServerSentEvents } from "@ngriffin_uk/polychat-utility-core";

import { fetchApi } from "./fetch-wrapper.js";
import { createApiErrorFromResponse } from "./http.js";
import { requestApi } from "./openapi-client.js";

const SITES_BASE_PATH = "/sites";

export const sitesService = {
  data(id: string, request: SiteIntegrationScope): Promise<SiteDataResponse> {
    return requestApi("get", "/sites/{site_id}/data", {
      path: { site_id: id },
      query: { expected_revision: request.expectedRevision, project_id: request.projectId },
    });
  },
  async dataAction(id: string, request: SiteDataRequest): Promise<SiteDataResponse> {
    return requestApi("patch", "/sites/{site_id}/data", { path: { site_id: id }, body: request });
  },
  async activateStorage(id: string, request: SiteIntegrationScope): Promise<void> {
    await requestApi("post", "/sites/{site_id}/runtime", { path: { site_id: id }, body: request });
  },
  async disableStorage(id: string, request: SiteIntegrationScope): Promise<void> {
    await requestApi("delete", "/sites/{site_id}/runtime", {
      path: { site_id: id },
      body: request,
    });
  },
  async syncDataBinding(
    id: string,
    bindingId: string,
    request: SiteBindingSyncRequest,
  ): Promise<SiteRecord> {
    return (
      await requestApi("patch", "/sites/{site_id}/bindings/{binding_id}", {
        path: { site_id: id, binding_id: bindingId },
        body: request,
      })
    ).site;
  },

  async verify(
    id: string,
    request: SiteBrowserVerificationRequest,
    signal?: AbortSignal,
  ): Promise<SiteBrowserEvidence> {
    return requestApi("post", "/sites/{site_id}/verify", {
      path: { site_id: id },
      body: request,
      timeoutMs: null,
      signal,
    });
  },
  async list(projectId?: string): Promise<SiteSummary[]> {
    return (await requestApi("get", "/sites", { query: { project_id: projectId } })).data;
  },

  async get(id: string, projectId?: string): Promise<SiteRecord> {
    const payload = await requestApi("get", "/sites/{site_id}", {
      path: { site_id: id },
      query: { project_id: projectId },
    });

    return payload.site;
  },

  async delete(id: string, projectId?: string): Promise<void> {
    await requestApi("delete", "/sites/{site_id}", {
      path: { site_id: id },
      query: { project_id: projectId },
    });
  },

  files(id: string, projectId?: string, target?: SiteExportTarget): Promise<SiteFilesResponse> {
    return requestApi("get", "/sites/{site_id}/files", {
      path: { site_id: id },
      query: { target, project_id: projectId },
    });
  },

  async edit(id: string, request: SiteEditRequest): Promise<SiteRecord> {
    const payload = await requestApi("patch", "/sites/{site_id}", {
      path: { site_id: id },
      body: request,
    });

    return payload.site;
  },

  async build(id: string, request: SiteBuildRequest): Promise<SiteBuildResponse> {
    return requestApi("post", "/sites/{site_id}/build", {
      path: { site_id: id },
      body: request,
      timeoutMs: null,
    });
  },

  async images(
    id: string,
    request: SiteImagesRequest,
    onEvent: (event: SiteImageStreamEvent) => void,
  ): Promise<void> {
    const response = await fetchApi(`${SITES_BASE_PATH}/${id}/images`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: request,
      timeoutMs: null,
    });

    if (!response.ok || !response.body) {
      throw await createApiErrorFromResponse(response, "Failed to generate site images");
    }

    await readServerSentEvents<SiteImageStreamEvent>(response.body, { onEvent });
  },

  async pullRequest(id: string, request: SitePullRequestRequest): Promise<SitePullRequestResponse> {
    return requestApi("post", "/sites/{site_id}/pull_request", {
      path: { site_id: id },
      body: request,
      timeoutMs: null,
    });
  },

  async generate(
    request: SiteGenerateRequest,
    onEvent: (event: SiteStreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const response = await fetchApi(SITES_BASE_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: request,
      timeoutMs: null,
      signal,
    });

    if (!response.ok || !response.body) {
      throw await createApiErrorFromResponse(response, "Failed to generate the site");
    }

    await readServerSentEvents<SiteStreamEvent>(response.body, { onEvent });
  },
};
