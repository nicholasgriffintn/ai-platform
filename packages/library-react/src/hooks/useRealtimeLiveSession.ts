import {
  getRealtimeLiveProviderOption,
  type RealtimeLiveProviderId,
  type RealtimeLiveProviderOption,
} from "@ngriffin_uk/polychat-library-realtime/live-providers";
import type {
  RealtimeEventResult,
  RealtimeTranscriptResult,
} from "@ngriffin_uk/polychat-library-realtime/messages";
import type { RealtimeLiveSessionType } from "@ngriffin_uk/polychat-schemas";
import { useStableCallback } from "@ngriffin_uk/polychat-utility-react";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "zustand";

import { createLiveSession } from "../lib/realtime/live-session.js";

export type {
  RealtimeCameraDevice,
  RealtimeLiveStatus,
} from "@ngriffin_uk/polychat-library-realtime/live-providers";

interface UseRealtimeLiveSessionOptions {
  model?: string | null;
  onEvent?: (event: RealtimeEventResult) => void;
  onTranscript?: (transcript: RealtimeTranscriptResult) => void;
  providers?: RealtimeLiveProviderOption[];
  pushToTalk?: boolean;
  sessionType?: RealtimeLiveSessionType;
}

export interface RealtimeLiveSessionStartOptions {
  inputStream?: MediaStream;
}

const NO_PROVIDERS: RealtimeLiveProviderOption[] = [];

export function useRealtimeLiveSession({
  model,
  onEvent,
  onTranscript,
  providers = NO_PROVIDERS,
  pushToTalk = false,
  sessionType,
}: UseRealtimeLiveSessionOptions = {}) {
  const readProviders = useStableCallback(() => providers);
  const [session] = useState(() => createLiveSession({ pushToTalk, readProviders }));
  const state = useStore(session.store.api);
  const { provider, status } = state;

  const start = useCallback(
    (
      providerOverride?: RealtimeLiveProviderId,
      modelOverride?: string | null,
      options: RealtimeLiveSessionStartOptions = {},
    ) =>
      session.start({
        inputStream: options.inputStream,
        model: modelOverride ?? model,
        onEvent,
        onTranscript,
        provider: getRealtimeLiveProviderOption(providerOverride ?? provider ?? "", providers),
        sessionType,
      }),
    [model, onEvent, onTranscript, provider, providers, session, sessionType],
  );

  useEffect(() => session.setPushToTalk(pushToTalk), [pushToTalk, session]);

  useEffect(() => {
    session.refreshCameraDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", session.refreshCameraDevices);

    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", session.refreshCameraDevices);
    };
  }, [session]);

  useEffect(() => session.dispose, [session]);

  return {
    ...state,
    isActive: status === "active",
    isConnecting: status === "connecting",
    setCameraDeviceId: session.setCameraDeviceId,
    setMicrophoneEnabled: session.setMicrophoneEnabled,
    setProvider: session.setProvider,
    setVideoEnabled: session.setVideoEnabled,
    start,
    startTalking: session.startTalking,
    stop: session.stop,
    stopTalking: session.stopTalking,
  };
}
