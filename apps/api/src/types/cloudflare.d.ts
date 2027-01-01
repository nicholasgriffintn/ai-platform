import type { OutboundGateway } from "@ngriffin_uk/polychat-ai-sandbox/worker";

import type { IEnv } from "~/types";

declare global {
  namespace Cloudflare {
    interface Env extends IEnv {}

    interface GlobalProps {
      mainModule: {
        OutboundGateway: typeof OutboundGateway;
      };
    }
  }
}
