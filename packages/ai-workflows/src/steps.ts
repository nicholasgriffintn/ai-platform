import { sleep } from "@ngriffin_uk/polychat-utility-core";

import type { TaskSteps } from "./types.js";

export const inlineTaskSteps: TaskSteps = {
  run: (_name, work) => work(),
  value: (_name, _schema, work) => work(),
  sleep: (_name, seconds) => sleep(seconds * 1000),
};
