import { OCR_BATCH_POLLING_TASK_TYPE } from "@ngriffin_uk/polychat-schemas";

import type { AppWorkflows } from "~/modules/queue/application/workflows";

import { ocrBatch } from "./ocr-batch";
import { researchPolling } from "./research-polling";

export function registerJobsQueue(workflows: AppWorkflows): void {
  workflows.poll("research_polling", researchPolling);
  workflows.on(OCR_BATCH_POLLING_TASK_TYPE, ocrBatch);
}
