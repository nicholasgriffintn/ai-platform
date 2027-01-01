import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import { persistRemoteGeneratedAssets } from "../../../generated-media.js";

function collectStringsFromOutput(output: unknown): string[] {
  if (typeof output === "string") {
    return [output];
  }

  if (Array.isArray(output)) {
    return output.flatMap((item) => collectStringsFromOutput(item));
  }

  if (output && typeof output === "object") {
    return Object.values(output).flatMap((value) => collectStringsFromOutput(value));
  }

  return [];
}

function filterUrlsByExtension(urls: string[], extensions: string[]): string[] {
  return urls.filter((url) => {
    const normalized = (url.split("?")[0] ?? url).toLowerCase();

    return extensions.some((extension) => normalized.endsWith(extension));
  });
}

async function formatPredictionResponse(
  data: any,
  options: ResponseFormatOptions = {},
): Promise<any> {
  const output =
    data?.images ??
    data?.output ??
    data?.prediction?.output ??
    data?.data?.output ??
    data?.response ??
    data?.data ??
    [];

  const strings = collectStringsFromOutput(output).map((value) => value.trim());
  const urlStrings = strings.filter((value) => value.toLowerCase().startsWith("http"));
  const textStrings = strings.filter((value) => !value.toLowerCase().startsWith("http") && value);

  const modalityState = getModalityState(options.modalities);
  const isImageType = modalityState.producesImages && !modalityState.producesText;
  const isVideoType = modalityState.producesVideo && !modalityState.producesText;
  const isAudioType = modalityState.producesAudio && !modalityState.producesText;
  const isTranscriptionType = modalityState.inputSet.has("audio") && modalityState.producesText;

  if (isImageType) {
    const imageUrls = filterUrlsByExtension(urlStrings, [".png", ".jpg", ".jpeg", ".webp", ".gif"]);
    const candidateUrls = imageUrls.length ? imageUrls : urlStrings;

    if (!candidateUrls.length) {
      const fallbackText = textStrings.join("\n").trim();

      return { ...data, response: fallbackText };
    }

    const { urls: persistedUrls, metadata } = await persistRemoteGeneratedAssets({
      mediaContext: getGeneratedMediaContext(options),
      urls: candidateUrls,
      fallback: {
        extension: "png",
        contentType: "image/png",
      },
    });

    const responseContent = persistedUrls.map((url) => ({
      type: "image_url" as const,
      image_url: { url },
    }));

    const result: any = { ...data, response: responseContent };

    if (metadata.length) {
      result.data = { ...data.data, assets: metadata };
    }

    return result;
  }

  if (isVideoType) {
    const videoUrls = filterUrlsByExtension(urlStrings, [".mp4", ".webm", ".mov"]);
    const candidateUrls = videoUrls.length ? videoUrls : urlStrings;

    if (!candidateUrls.length) {
      const fallbackText = textStrings.join("\n").trim();

      return { ...data, response: fallbackText };
    }

    const { urls: persistedUrls, metadata } = await persistRemoteGeneratedAssets({
      mediaContext: getGeneratedMediaContext(options),
      urls: candidateUrls,
      fallback: {
        extension: "mp4",
        contentType: "video/mp4",
      },
    });

    const responseContent = persistedUrls.map((url) => ({
      type: "video_url" as const,
      video_url: { url },
    }));

    const result: any = { ...data, response: responseContent };

    if (metadata.length) {
      result.data = { ...data.data, assets: metadata };
    }

    return result;
  }

  if (isAudioType) {
    const audioUrls = filterUrlsByExtension(urlStrings, [".mp3", ".wav", ".ogg", ".flac", ".m4a"]);
    const candidateUrls = audioUrls.length ? audioUrls : urlStrings;

    if (!candidateUrls.length) {
      const fallbackText = textStrings.join("\n").trim();

      return { ...data, response: fallbackText };
    }

    const { urls: persistedUrls, metadata } = await persistRemoteGeneratedAssets({
      mediaContext: getGeneratedMediaContext(options),
      urls: candidateUrls,
      fallback: {
        extension: "mp3",
        contentType: "audio/mpeg",
      },
    });

    const responseContent = persistedUrls.map((url) => ({
      type: "audio_url" as const,
      audio_url: { url },
    }));

    const result: any = { ...data, response: responseContent };

    if (metadata.length) {
      result.data = { ...data.data, assets: metadata };
    }

    return result;
  }

  const textCandidate = textStrings.join("\n").trim();

  if (isTranscriptionType || textCandidate) {
    return { ...data, response: textCandidate };
  }

  if (urlStrings.length) {
    const responseContent = urlStrings.map((url) => ({
      type: "text" as const,
      text: url,
    }));

    return { ...data, response: responseContent };
  }

  return { ...data, response: "" };
}

export const predictionAdapter: ChatAdapter = {
  formatResponse: formatPredictionResponse,
};
