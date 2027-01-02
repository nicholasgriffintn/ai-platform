import { generateImage } from "~/modules/generate/application/image";

import { create_image as descriptor } from "./definitions/image";
import { mediaTool } from "./media-tool";

export const create_image = mediaTool(descriptor, generateImage);
