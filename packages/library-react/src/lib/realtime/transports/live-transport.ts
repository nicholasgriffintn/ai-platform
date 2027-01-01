import type { RealtimeSession } from "@ngriffin_uk/polychat-library-realtime";
import type { RealtimeLiveProviderOption } from "@ngriffin_uk/polychat-library-realtime/live-providers";
import type { RealtimeLiveSessionType } from "@ngriffin_uk/polychat-schemas";

import type { LiveMedia } from "../live-media.js";

export interface LiveTransportContext {
  activate: (label: string) => void;
  completeFinalization: () => boolean;
  fail: (message: string) => void;
  handlePayload: (payload: unknown) => void;
  isActive: () => boolean;
  isCameraEnabled: () => boolean;
  isFinalizing: () => boolean;
  isLeaseCurrent: () => boolean;
  isMicrophoneEnabled: () => boolean;
  isStopping: () => boolean;
  limitSession: (session: RealtimeSession) => void;
  media: LiveMedia;
  model: string | null | undefined;
  provider: RealtimeLiveProviderOption;
  readProvider: (session: RealtimeSession) => RealtimeLiveProviderOption | undefined;
  sessionType: RealtimeLiveSessionType | undefined;
  showEvent: (label: string) => void;
  signal: AbortSignal;
}

export interface LiveCamera {
  isSupported: () => boolean;
  start: () => Promise<void>;
  stop: () => void;
}

export interface LiveTransport {
  camera?: LiveCamera;
  close: () => void;
  commitTurn?: () => void;
  connect: () => Promise<void>;
  endAudio?: () => void;
  observeInputLevel?: (level: number) => void;
  setMicrophoneEnabled: (enabled: boolean) => void;
  stopInputs: () => void;
  waitsForFinalEvent?: () => boolean;
}

export type CreateLiveTransport = (context: LiveTransportContext) => LiveTransport;
