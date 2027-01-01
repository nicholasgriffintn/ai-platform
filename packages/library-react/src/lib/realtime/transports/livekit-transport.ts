import { createRealtimeSession } from "@ngriffin_uk/polychat-library-client";
import type { RealtimeConnection } from "@ngriffin_uk/polychat-library-realtime";

import type { CreateLiveTransport } from "./live-transport.js";

const PLAYBACK_BLOCKED_LABEL = "Tap Live again if the browser blocked playback";

export const createLiveKitTransport: CreateLiveTransport = (context) => {
  const { media, provider, signal } = context;
  let connection: RealtimeConnection | null = null;

  return {
    connect: async () => {
      const [stream, { connectRealtimeLiveKit }] = await Promise.all([
        media.openMicrophone(),
        import("@ngriffin_uk/polychat-library-realtime/livekit"),
      ]);

      if (!context.isLeaseCurrent()) {
        media.discardMicrophone(stream);

        return;
      }

      const session = await createRealtimeSession({
        type: provider.sessionType,
        provider: provider.id,
        model: context.model ?? undefined,
        transport: provider.transport,
        signal,
      });

      if (!context.isLeaseCurrent()) {
        return;
      }

      context.limitSession(session);

      const playRemoteAudio = media.prepareRemoteAudio();
      const opened = await connectRealtimeLiveKit({
        session,
        stream,
        signal,
        onAgentEvent: (payload) => {
          if (context.isLeaseCurrent()) {
            context.handlePayload(payload);
          }
        },
        onDisconnected: () => {
          if (context.isLeaseCurrent()) {
            context.fail("Voice agent session ended");
          }
        },
        onRemoteAudio: (output) => {
          if (!context.isLeaseCurrent()) {
            return;
          }

          playRemoteAudio(output, () => {
            if (context.isLeaseCurrent()) {
              context.showEvent(PLAYBACK_BLOCKED_LABEL);
            }
          });
        },
      });

      if (!context.isLeaseCurrent()) {
        opened.close();

        return;
      }

      connection = opened;
      context.activate("Voice agent listening");
    },
    setMicrophoneEnabled: (enabled) => {
      if (connection) {
        media.setMicrophoneTrackEnabled(enabled);
      }
    },
    stopInputs: () => undefined,
    close: () => {
      connection?.close();
      connection = null;
    },
  };
};
