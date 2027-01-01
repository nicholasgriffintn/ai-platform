import type {
  RealtimeCameraDevice,
  RealtimeLiveProviderId,
  RealtimeLiveStatus,
} from "@ngriffin_uk/polychat-library-realtime/live-providers";
import { shallow } from "zustand/shallow";
import { createStore } from "zustand/vanilla";

type LiveSessionEvent = "start" | "connected" | "fail" | "stop";

const LIVE_SESSION_TRANSITIONS: Record<
  RealtimeLiveStatus,
  Partial<Record<LiveSessionEvent, RealtimeLiveStatus>>
> = {
  idle: { start: "connecting", fail: "error", stop: "idle" },
  connecting: { connected: "active", fail: "error", stop: "idle" },
  active: { connected: "active", fail: "error", stop: "idle" },
  error: { start: "connecting", fail: "error", stop: "idle" },
};

export interface LiveSessionSnapshot {
  cameraDevices: RealtimeCameraDevice[];
  error: string | null;
  inputAudioLevel: number;
  isMicrophoneEnabled: boolean;
  isTalking: boolean;
  isVideoEnabled: boolean;
  lastEvent: string;
  lastTranscript: string | null;
  outputAudioLevel: number;
  provider: RealtimeLiveProviderId | null;
  selectedCameraDeviceId: string;
  status: RealtimeLiveStatus;
  videoPreviewStream: MediaStream | null;
}

export function createLiveSessionStore(isMicrophoneEnabled: boolean) {
  const store = createStore<LiveSessionSnapshot>()(() => ({
    cameraDevices: [],
    error: null,
    inputAudioLevel: 0,
    isMicrophoneEnabled,
    isTalking: false,
    isVideoEnabled: false,
    lastEvent: "Idle",
    lastTranscript: null,
    outputAudioLevel: 0,
    provider: null,
    selectedCameraDeviceId: "",
    status: "idle",
    videoPreviewStream: null,
  }));

  const update = (patch: Partial<LiveSessionSnapshot>) => {
    const current = store.getState();

    if (!shallow(current, { ...current, ...patch })) {
      store.setState(patch);
    }
  };

  return {
    api: store,
    can: (event: LiveSessionEvent) =>
      LIVE_SESSION_TRANSITIONS[store.getState().status][event] !== undefined,
    get: store.getState,
    send: (event: LiveSessionEvent) => {
      const status = LIVE_SESSION_TRANSITIONS[store.getState().status][event];

      if (status) {
        update({ status });
      }
    },
    update,
  };
}

export type LiveSessionStore = ReturnType<typeof createLiveSessionStore>;
