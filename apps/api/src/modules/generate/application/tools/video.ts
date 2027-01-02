import { generateVideo } from "~/modules/generate/application/video";

import { create_video as descriptor } from "./definitions/video";
import { mediaTool } from "./media-tool";

export const create_video = mediaTool(descriptor, generateVideo);
