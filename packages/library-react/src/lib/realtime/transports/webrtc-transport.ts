import { createRealtimeSession } from "@ngriffin_uk/polychat-library-client";
import {
  connectRealtimeWebRTC,
  preferOpusAudioCodec,
  type RealtimeWebRTCConnection,
} from "@ngriffin_uk/polychat-library-realtime";
import { DEFAULT_AUDIO_COMMIT_GATE } from "@ngriffin_uk/polychat-library-realtime/audio-commit-gate";
import { parseRealtimeJsonMessage } from "@ngriffin_uk/polychat-library-realtime/messages";

import { createSilenceCommitter } from "../silence-commit.js";
import type { CreateLiveTransport } from "./live-transport.js";

const COMMIT_MESSAGE = JSON.stringify({ type: "input_audio_buffer.commit" });
const LISTENING_LABEL = "Realtime session listening";
const PLAYBACK_BLOCKED_LABEL = "Tap Live again if the browser blocked playback";

export const createWebRTCTransport: CreateLiveTransport = (context) => {
  const { media, provider, signal } = context;
  const isTranscription = (context.sessionType ?? provider.sessionType) === "transcription";
  let connection: RealtimeWebRTCConnection | null = null;
  let commitChannel: RTCDataChannel | null = null;

  const sendCommit = () => {
    if (commitChannel?.readyState === "open") {
      commitChannel.send(COMMIT_MESSAGE);
    }
  };

  const silence = createSilenceCommitter(sendCommit);

  const createSession = () =>
    createRealtimeSession(
      isTranscription
        ? {
            type: "transcription",
            provider: provider.id,
            transport: provider.transport,
            inputModalities: ["audio"],
            outputModalities: ["text"],
            delay: provider.defaultDelay,
            signal,
          }
        : {
            type: provider.sessionType,
            provider: provider.id,
            model: context.model ?? undefined,
            transport: provider.transport,
            inputModalities: provider.inputModalities,
            outputModalities: provider.outputModalities,
            signal,
          },
    );

  return {
    connect: async () => {
      const stream = await media.openMicrophone();

      if (!context.isLeaseCurrent()) {
        media.discardMicrophone(stream);

        return;
      }

      const session = await createSession();

      if (!context.isLeaseCurrent()) {
        return;
      }

      context.limitSession(session);

      const playRemoteAudio = isTranscription ? null : media.prepareRemoteAudio();
      const opened = await connectRealtimeWebRTC({
        session,
        stream,
        signal,
        configurePeerConnection: preferOpusAudioCodec,
        onDataChannelClose: () => {
          if (context.isLeaseCurrent() && context.isActive()) {
            context.fail("Realtime data channel closed");
          }
        },
        onDataChannelError: () => {
          if (context.isLeaseCurrent()) {
            context.fail("Realtime data channel failed");
          }
        },
        onDataChannelMessage: (event) => {
          if (context.isLeaseCurrent()) {
            context.handlePayload(parseRealtimeJsonMessage(event.data));
          }
        },
        onDataChannelOpen: () => {
          if (context.isLeaseCurrent()) {
            context.showEvent(LISTENING_LABEL);
          }
        },
        onTrack: (event) => {
          if (!context.isLeaseCurrent()) {
            return;
          }

          playRemoteAudio?.(event.streams[0] ?? new MediaStream([event.track]), () => {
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

      if (isTranscription) {
        silence.reset();
        commitChannel = opened.dataChannel;
      }

      context.activate(LISTENING_LABEL);
    },
    setMicrophoneEnabled: (enabled) => {
      if (connection) {
        media.setMicrophoneTrackEnabled(enabled);
      }
    },
    observeInputLevel: (level) => {
      if (commitChannel && context.isMicrophoneEnabled()) {
        silence.observe(level, DEFAULT_AUDIO_COMMIT_GATE);
      }
    },
    commitTurn: () => {
      if (commitChannel?.readyState === "open" && silence.hasSpeech()) {
        silence.reset();
        sendCommit();
      }
    },
    stopInputs: () => {
      commitChannel = null;
      silence.reset();
    },
    close: () => {
      connection?.close();
      connection = null;
    },
  };
};
