import type {
  MarkdownConversionOptions,
  TranscriptionResponse,
  UploadFileType,
  UploadResponse,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export interface UploadFileOptions {
  convertToMarkdown?: boolean;
  conversionOptions?: MarkdownConversionOptions;
  projectId?: string;
}

export class UploadService {
  async transcribeAudio(audioBlob: Blob): Promise<TranscriptionResponse> {
    const formData = new FormData();

    formData.append("audio", audioBlob);

    return await requestApi("post", "/audio/transcribe", { body: formData });
  }

  async uploadFile(
    file: File,
    fileType: UploadFileType,
    options?: UploadFileOptions,
  ): Promise<UploadResponse> {
    const formData = new FormData();

    formData.append("file", file);
    formData.append("file_type", fileType);

    if (options?.convertToMarkdown) {
      formData.append("convert_to_markdown", "true");
    }

    if (options?.conversionOptions) {
      formData.append("conversion_options", JSON.stringify(options.conversionOptions));
    }

    if (options?.projectId) {
      formData.append("project_id", options.projectId);
    }

    return await requestApi("post", "/uploads", { body: formData });
  }
}
