import {
  getRealtimeLiveProviderOption,
  supportsRealtimeLiveVideoInput,
  type RealtimeLiveProviderId,
  type RealtimeLiveProviderOption,
} from "@ngriffin_uk/polychat-library-realtime/live-providers";
import {
  extractRealtimeErrorMessage,
  extractRealtimeEvent,
  extractRealtimeEventLabel,
  extractRealtimeEventType,
  extractRealtimeTranscript,
  type RealtimeEventResult,
  type RealtimeTranscriptResult,
} from "@ngriffin_uk/polychat-library-realtime/messages";
import type { RealtimeLiveSessionType } from "@ngriffin_uk/polychat-schemas";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-core";
import { toast } from "sonner";

import { createLiveMedia } from "./live-media.js";
import {
  createRealtimeSessionController,
  type RealtimeSessionLease,
} from "./live-session-controller.js";
import { createLiveSessionStore } from "./live-session-state.js";
import type {
  CreateLiveTransport,
  LiveTransport,
  LiveTransportContext,
} from "./transports/live-transport.js";
import { createLiveKitTransport } from "./transports/livekit-transport.js";
import { createWebRTCTransport } from "./transports/webrtc-transport.js";
import { createWebSocketTransport } from "./transports/websocket-transport.js";

const LIVE_TRANSPORTS: Record<RealtimeLiveProviderOption["transport"], CreateLiveTransport> = {
  livekit: createLiveKitTransport,
  webrtc: createWebRTCTransport,
  websocket: createWebSocketTransport,
};

export interface LiveSessionStartRequest {
  inputStream?: MediaStream;
  model?: string | null;
  onEvent?: (event: RealtimeEventResult) => void;
  onTranscript?: (transcript: RealtimeTranscriptResult) => void;
  provider: RealtimeLiveProviderOption | undefined;
  sessionType?: RealtimeLiveSessionType;
}

interface LiveSessionOptions {
  pushToTalk: boolean;
  readProviders: () => RealtimeLiveProviderOption[];
}

export function createLiveSession({
  pushToTalk: initialPushToTalk,
  readProviders,
}: LiveSessionOptions) {
  const store = createLiveSessionStore(!initialPushToTalk);
  const controller = createRealtimeSessionController();
  let transport: LiveTransport | null = null;
  let activeLease: RealtimeSessionLease | null = null;
  let finalizing: { lease: RealtimeSessionLease; transport: LiveTransport } | null = null;
  let isStopping = false;
  let sessionLimitTimer: number | null = null;
  let pushToTalk = initialPushToTalk;

  const media = createLiveMedia(store, (level) => transport?.observeInputLevel?.(level));

  const clearSessionLimit = () => {
    if (sessionLimitTimer !== null) {
      window.clearTimeout(sessionLimitTimer);
      sessionLimitTimer = null;
    }
  };

  const teardown = (keepConnection = false) => {
    isStopping = true;
    media.invalidate();
    clearSessionLimit();

    if (!keepConnection) {
      controller.cancel();
      finalizing = null;
    }

    transport?.stopInputs();

    try {
      transport?.endAudio?.();
    } catch {
      // Catalogue refreshes must never prevent local media and socket teardown.
    }

    if (!keepConnection) {
      transport?.close();
      transport = null;
      activeLease = null;
    }

    media.release();
    isStopping = false;
  };

  const fail = (message: string) => {
    if (isStopping) {
      return;
    }

    store.update({ error: message, lastEvent: "Connection failed" });
    toast.error(message);
    teardown();
    store.send("fail");
  };

  const completeFinalization = (target: LiveTransport): boolean => {
    if (finalizing?.transport !== target) {
      return false;
    }

    controller.complete(finalizing.lease);
    finalizing = null;

    if (transport === target) {
      transport = null;
      activeLease = null;
    }

    target.close();

    return true;
  };

  const beginFinalization = (): boolean => {
    const target = transport;
    const lease = activeLease;

    if (!target?.waitsForFinalEvent?.() || !lease) {
      return false;
    }

    finalizing = { lease, transport: target };

    return controller.finalize(lease, () => completeFinalization(target));
  };

  const stop = () => {
    store.update({ isVideoEnabled: false });

    teardown(beginFinalization());
    store.send("stop");
    store.update({ lastEvent: "Idle" });
  };

  const handlePayload = (request: LiveSessionStartRequest, payload: unknown) => {
    const errorMessage = extractRealtimeErrorMessage(payload);

    if (errorMessage) {
      fail(errorMessage);

      return;
    }

    const transcript = extractRealtimeTranscript(payload, {
      finalInputTranscription: request.sessionType === "transcription",
    });

    if (transcript) {
      store.update({
        lastTranscript: transcript.text,
        lastEvent: transcript.source === "output" ? "Assistant transcript" : "Input transcript",
      });
      request.onTranscript?.(transcript);

      return;
    }

    const event = extractRealtimeEvent(payload);
    const label = event?.label ?? extractRealtimeEventLabel(payload);
    const type = event?.type ?? extractRealtimeEventType(payload);

    if (label) {
      store.update({ lastEvent: label });
    }

    if (event) {
      request.onEvent?.(event);
    } else if (type) {
      request.onEvent?.({ label, type });
    }
  };

  const start = async (request: LiveSessionStartRequest) => {
    if (!store.can("start")) {
      return;
    }

    teardown();
    store.send("start");
    media.useExternalAudio(request.inputStream ?? null);
    store.update({ error: null, lastTranscript: null, lastEvent: "Connecting" });

    const lease = controller.begin();

    activeLease = lease;
    const { provider } = request;

    try {
      if (!provider) {
        throw new Error("Select an available realtime provider before starting.");
      }

      if (provider.readiness !== "ready") {
        throw new Error(provider.availabilityReason);
      }

      const context: LiveTransportContext = {
        activate: (label) => {
          store.update({ lastEvent: label });
          store.send("connected");
        },
        completeFinalization: () => completeFinalization(opened),
        fail,
        handlePayload: (payload) => handlePayload(request, payload),
        isActive: () => store.get().status === "active",
        isCameraEnabled: () => store.get().isVideoEnabled,
        isFinalizing: () => finalizing?.transport === opened,
        isLeaseCurrent: () => controller.isCurrent(lease),
        isMicrophoneEnabled: () => store.get().isMicrophoneEnabled,
        isStopping: () => isStopping,
        limitSession: ({ max_session_seconds: seconds }) => {
          clearSessionLimit();

          if (typeof seconds !== "number" || seconds <= 0) {
            return;
          }

          sessionLimitTimer = window.setTimeout(() => {
            sessionLimitTimer = null;

            if (controller.isCurrent(lease)) {
              stop();
            }
          }, seconds * 1000);
        },
        media,
        model: request.model,
        provider,
        readProvider: (session) =>
          getRealtimeLiveProviderOption(session.provider ?? "", readProviders()),
        sessionType: request.sessionType,
        showEvent: (label) => store.update({ lastEvent: label }),
        signal: lease.signal,
      };
      const opened = LIVE_TRANSPORTS[provider.transport](context);

      transport = opened;
      await opened.connect();
    } catch (error) {
      if (controller.isCurrent(lease)) {
        fail(getErrorMessage(error, "Failed to start live session"));
      }
    }
  };

  const setMicrophoneEnabled = (enabled: boolean) => {
    store.update({ isMicrophoneEnabled: enabled });
    transport?.setMicrophoneEnabled(enabled);
  };

  const stopCamera = () => {
    transport?.camera?.stop();
    media.stopCamera();
  };

  const startCamera = (messages: { preview: string; session: string }) => {
    const camera = transport?.camera;

    if (camera?.isSupported()) {
      void camera.start().catch((error: unknown) => {
        fail(getErrorMessage(error, messages.session));
      });

      return;
    }

    void media.openCamera().catch((error: unknown) => {
      const message = getErrorMessage(error, messages.preview);

      store.update({ error: message, isVideoEnabled: false });
      toast.error(message);
    });
  };

  const setVideoEnabled = (enabled: boolean) => {
    const isVideoEnabled =
      enabled && supportsRealtimeLiveVideoInput(store.get().provider ?? "", readProviders());

    store.update({ isVideoEnabled });

    if (isVideoEnabled) {
      startCamera({
        preview: "Failed to start camera preview",
        session: "Failed to start video input",
      });
    } else {
      stopCamera();
    }
  };

  return {
    store,
    start,
    stop,
    setMicrophoneEnabled,
    setVideoEnabled,
    refreshCameraDevices: () => void media.refreshCameraDevices(),
    dispose: () => teardown(),
    setCameraDeviceId: (selectedCameraDeviceId: string) => {
      if (store.get().selectedCameraDeviceId === selectedCameraDeviceId) {
        return;
      }

      store.update({ selectedCameraDeviceId });

      if (store.get().isVideoEnabled) {
        stopCamera();
        startCamera({ preview: "Failed to switch camera", session: "Failed to switch camera" });
      }
    },
    setProvider: (provider: RealtimeLiveProviderId) => {
      if (!store.can("start")) {
        return;
      }

      store.update({ provider, lastTranscript: null, lastEvent: "Idle", error: null });
      setVideoEnabled(false);
    },
    setPushToTalk: (enabled: boolean) => {
      if (pushToTalk === enabled) {
        return;
      }

      pushToTalk = enabled;
      store.update({ isTalking: false });
      setMicrophoneEnabled(!enabled);
    },
    startTalking: () => {
      if (pushToTalk && !store.get().isTalking) {
        store.update({ isTalking: true });
        setMicrophoneEnabled(true);
      }
    },
    stopTalking: () => {
      if (store.get().isTalking) {
        store.update({ isTalking: false });
        setMicrophoneEnabled(false);
        transport?.commitTurn?.();
      }
    },
  };
}
