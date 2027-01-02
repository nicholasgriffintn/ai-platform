import { generateId } from "@ngriffin_uk/polychat-utility-core";
import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveServiceContext } from "~/infrastructure/context/serviceContext";
import { StorageService } from "~/infrastructure/storage";
import { renderPageScreenshot } from "~/modules/tools/infrastructure/browser-rendering";
import type { IRequest } from "~/types";

export interface CaptureScreenshotParams {
  url?: string;
  html?: string;
  screenshotOptions?: {
    omitBackground?: boolean;
    fullPage?: boolean;
  };
  viewport?: {
    width?: number;
    height?: number;
  };
  gotoOptions?: {
    waitUntil?: "load" | "domcontentloaded" | "networkidle0";
    timeout?: number;
  };
  addScriptTag?: Array<{
    url?: string;
    content?: string;
  }>;
  addStyleTag?: Array<{
    url?: string;
    content?: string;
  }>;
}

export interface CaptureScreenshotResult {
  status: "success" | "error";
  error?: string;
  data?: {
    outputId: string;
    screenshotUrl: string;
    key: string;
  };
}

export const captureScreenshot = async (
  params: CaptureScreenshotParams,
  req: IRequest,
): Promise<CaptureScreenshotResult> => {
  try {
    if (!params.url && !params.html) {
      throw new AssistantError("Either URL or HTML must be provided", ErrorType.PARAMS_ERROR);
    }

    if (!req.user?.id) {
      throw new AssistantError("User data required", ErrorType.AUTHENTICATION_ERROR);
    }

    const screenshotId = generateId();
    const urlAsKey = params.url?.replace(/[^a-zA-Z0-9]/g, "_") || "unknown";
    const dateAsKey = new Date().toISOString().replace(/[-:Z]/g, "");
    const imageKey = `screenshots/${urlAsKey}/${dateAsKey}/${screenshotId}.png`;

    const imageBuffer = await renderPageScreenshot(req.env, {
      url: params.url || undefined,
      html: params.html || undefined,
      screenshotOptions: params.screenshotOptions,
      viewport: params.viewport,
      gotoOptions: params.gotoOptions,
      addScriptTag: params.addScriptTag?.length ? params.addScriptTag : undefined,
      addStyleTag: params.addStyleTag?.length ? params.addStyleTag : undefined,
    });

    const serviceContext = resolveServiceContext({
      context: req.context,
      env: req.env,
      user: req.user,
    });
    const storedScreenshot = await StorageService.forPrivateAssets(serviceContext).storeOutputFile({
      key: imageKey,
      data: imageBuffer,
      createdByUserId: req.user.id,
      capabilityId: "retrieval",
      groupId: screenshotId,
      kind: "screenshot",
      title: params.url ? `Screenshot: ${params.url}` : "Rendered HTML screenshot",
      content: { sourceUrl: params.url ?? null },
      mimeType: "image/png",
      filename: "screenshot.png",
      byteSize: imageBuffer.byteLength,
    });

    return {
      status: "success",
      data: {
        outputId: storedScreenshot.outputId,
        screenshotUrl: storedScreenshot.url,
        key: imageKey,
      },
    };
  } catch (error) {
    return {
      status: "error",
      error: `Error capturing screenshot: ${getErrorMessage(error)}`,
    };
  }
};
