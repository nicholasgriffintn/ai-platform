import { generateMusic } from "~/modules/generate/application/music";

import { create_music as descriptor } from "./definitions/music";
import { mediaTool } from "./media-tool";

export const create_music = mediaTool(descriptor, generateMusic);
