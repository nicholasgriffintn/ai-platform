import { createRealtimeSession } from "@ngriffin_uk/polychat-library-client";
import {
  sendBinaryWhenOpen,
  sendJsonWhenOpen,
  type RealtimeWebSocketConnection,
} from "@ngriffin_uk/polychat-library-realtime";
import {
  arrayBufferToBase64,
  createPcm16AudioPlayer,
  startJpegFrameStream,
  startPcm16MicrophoneStream,
  type Pcm16AudioPlayer,
  type RealtimeMediaController,
} from "@ngriffin_uk/polychat-library-realtime/audio";
import { calculatePcm16AudioLevel } from "@ngriffin_uk/polychat-library-realtime/audio-levels";
import { formatRealtimeWebSocketCloseError } from "@ngriffin_uk/polychat-library-realtime/errors";
import { extractRealtimeEventType } from "@ngriffin_uk/polychat-library-realtime/messages";
import { hasServerTurnDetection } from "@ngriffin_uk/polychat-library-realtime/websocket-protocols";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";

import { connectRealtimeLiveWebSocket } from "../live-websocket-connection.js";
import { createSilenceCommitter } from "../silence-commit.js";
import type { CreateLiveTransport } from "./live-transport.js";

export const createWebSocketTransport: CreateLiveTransport = (context) => {
  const { media, provider, signal } = context;
  const startedConnections = new WeakSet<RealtimeWebSocketConnection>();
  let connection: RealtimeWebSocketConnection | null = null;
  let player: Pcm16AudioPlayer | null = null;
  let microphone: RealtimeMediaController | null = null;
  let microphoneStartingFor: RealtimeWebSocketConnection | null = null;
  let frames: RealtimeMediaController | null = null;

  const readConfig = () =>
    connection ? context.readProvider(connection.session)?.websocket : undefined;
  const sendAll = (messages: readonly unknown[] = []) => {
    if (!connection) {
      return;
    }

    for (const message of messages) {
      sendJsonWhenOpen(connection, message);
    }
  };

  const sendCommit = () => sendAll(readConfig()?.audioInput?.commitMessages);
  const silence = createSilenceCommitter(sendCommit);

  const createUsableCheck = (target: RealtimeWebSocketConnection) => {
    const generation = media.generation();

    return {
      ownsMedia: () => media.generation() === generation,
      isUsable: () =>
        media.generation() === generation && connection === target && context.isLeaseCurrent(),
    };
  };

  const stopMicrophone = () => {
    microphone?.stop();
    microphone = null;
  };

  const stopFrames = () => {
    frames?.stop();
    frames = null;
  };

  const stopInputs = () => {
    stopMicrophone();
    stopFrames();
    silence.reset();
  };

  const commitAfterSilence = (chunk: ArrayBuffer) => {
    const config = readConfig()?.audioInput?.commitOnSilence;

    if (
      config &&
      connection &&
      !hasServerTurnDetection(connection.session) &&
      context.isMicrophoneEnabled()
    ) {
      silence.observe(calculatePcm16AudioLevel(chunk), config);
    }
  };

  const startMicrophone = async (target: RealtimeWebSocketConnection) => {
    const audioInput = readConfig()?.audioInput;

    if (
      microphone ||
      microphoneStartingFor === target ||
      !context.isMicrophoneEnabled() ||
      !audioInput
    ) {
      return;
    }

    microphoneStartingFor = target;

    try {
      const { ownsMedia, isUsable } = createUsableCheck(target);
      const stream = await media.openMicrophone();

      if (!isUsable() || !context.isMicrophoneEnabled()) {
        if (ownsMedia()) {
          media.discardMicrophone(stream);
        }

        return;
      }

      const controller = await startPcm16MicrophoneStream({
        stream,
        onChunk: (chunk) => {
          if (audioInput.chunkEncoding === "binary") {
            sendBinaryWhenOpen(target, chunk);
          } else {
            sendJsonWhenOpen(target, audioInput.buildAppendMessage(arrayBufferToBase64(chunk)));
          }

          commitAfterSilence(chunk);
        },
      });

      if (!isUsable() || !context.isMicrophoneEnabled()) {
        controller.stop();

        if (ownsMedia()) {
          media.discardMicrophone(stream);
        }

        return;
      }

      microphone = controller;
    } finally {
      if (microphoneStartingFor === target) {
        microphoneStartingFor = null;
      }
    }
  };

  const startFrames = async (target: RealtimeWebSocketConnection) => {
    const videoInput = readConfig()?.videoInput;

    if (frames || !context.isCameraEnabled() || !videoInput) {
      return;
    }

    const { ownsMedia, isUsable } = createUsableCheck(target);
    const stream = await media.openCamera();

    if (!isUsable() || !context.isCameraEnabled()) {
      if (ownsMedia()) {
        media.discardCamera(stream);
      }

      return;
    }

    const controller = await startJpegFrameStream({
      stream,
      onFrame: (frame) => sendJsonWhenOpen(target, videoInput.buildFrameMessage(frame)),
    });

    if (!isUsable() || !context.isCameraEnabled()) {
      controller.stop();

      if (ownsMedia()) {
        media.discardCamera(stream);
      }

      return;
    }

    frames = controller;
  };

  return {
    connect: async () => {
      const config = provider.websocket;

      if (!config) {
        throw new Error(`${provider.label} WebSocket configuration missing`);
      }

      const session = await createRealtimeSession({
        type: provider.sessionType,
        provider: provider.id,
        model: context.model ?? undefined,
        transport: provider.transport,
        inputModalities: provider.inputModalities,
        outputModalities: provider.outputModalities,
        delay: provider.defaultDelay,
        speakerLabels: context.sessionType === "transcription",
        signal,
      });

      if (!context.isLeaseCurrent()) {
        return;
      }

      context.limitSession(session);

      const createPlayer = () =>
        config.audioOutput
          ? createPcm16AudioPlayer({ sampleRate: config.audioOutput.sampleRate })
          : null;

      player = createPlayer();

      const startMedia = async (target: RealtimeWebSocketConnection) => {
        if (startedConnections.has(target) || !context.isLeaseCurrent()) {
          return;
        }

        startedConnections.add(target);
        const { isUsable } = createUsableCheck(target);

        try {
          context.showEvent(
            config.setup?.startingMediaEventLabel ?? config.startingMediaEventLabel,
          );
          await startMicrophone(target);

          if (!isUsable()) {
            return;
          }

          await startFrames(target);

          if (!isUsable()) {
            return;
          }

          context.activate(config.setup?.connectedEventLabel ?? config.connectedEventLabel);
        } catch (error) {
          if (isUsable()) {
            context.fail(getErrorMessage(error, config.mediaStartFailedMessage));
          }
        }
      };

      connectRealtimeLiveWebSocket({
        config,
        session,
        isSessionCurrent: () => context.isLeaseCurrent() && !context.isStopping(),
        onBeforeReconnect: () => {
          media.invalidate();
          stopInputs();
        },
        onConnected: (opened) => {
          connection = opened;
        },
        onReady: (opened) => void startMedia(opened),
        onEventLabel: context.showEvent,
        onClose: (_closed, event) => {
          if (!context.completeFinalization()) {
            context.fail(formatRealtimeWebSocketCloseError(config.closeErrorLabel, event));
          }
        },
        onError: () => {
          if (!context.isFinalizing()) {
            context.fail(config.connectionFailedMessage);
          }
        },
        onPayload: (source, payload) => {
          const eventType = extractRealtimeEventType(payload);

          if (eventType === "response.interrupted" && config.audioOutput) {
            player?.stop();
            player = createPlayer();
            media.clearOutputLevel();
          }

          if (
            eventType &&
            eventType === config.audioInput?.commitOnServerTurnEnd &&
            hasServerTurnDetection(source.session)
          ) {
            sendCommit();
          }

          context.handlePayload(payload);

          for (const chunk of config.audioOutput?.extractChunks(payload) ?? []) {
            player?.playBase64(chunk);
            media.showOutputChunk(chunk);
          }

          const finalEventType = context.readProvider(source.session)?.websocket?.audioInput
            ?.waitForFinalEventTypeOnStop;

          if (finalEventType && finalEventType === eventType) {
            context.completeFinalization();
          }
        },
      });
    },
    setMicrophoneEnabled: (enabled) => {
      if (!connection) {
        return;
      }

      const audioInput = readConfig()?.audioInput;

      if (!enabled) {
        silence.reset();

        if (audioInput?.keepSendingSilenceWhenMuted) {
          media.setAudioTrackEnabled(false);
          media.stopInputMeter();

          return;
        }

        stopMicrophone();

        if (audioInput?.endOnMicrophonePause) {
          sendAll(audioInput.endMessages);
        }

        media.closeMicrophone();

        return;
      }

      if (audioInput?.keepSendingSilenceWhenMuted) {
        media.setAudioTrackEnabled(true);
        media.startInputMeter();

        if (microphone) {
          return;
        }
      }

      void startMicrophone(connection).catch((error: unknown) => {
        context.fail(getErrorMessage(error, "Failed to start microphone input"));
      });
    },
    camera: {
      isSupported: () => Boolean(readConfig()?.videoInput),
      start: async () => {
        if (connection) {
          await startFrames(connection);
        }
      },
      stop: stopFrames,
    },
    waitsForFinalEvent: () => {
      const audioInput = readConfig()?.audioInput;

      return Boolean(
        audioInput?.waitForFinalEventTypeOnStop || audioInput?.waitForSocketCloseOnStop,
      );
    },
    stopInputs: () => {
      stopInputs();
      player?.stop();
      player = null;
    },
    endAudio: () => sendAll(readConfig()?.audioInput?.endMessages),
    close: () => {
      connection?.close();
      connection = null;
    },
  };
};
