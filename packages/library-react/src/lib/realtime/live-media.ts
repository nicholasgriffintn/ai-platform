import {
  listRealtimeVideoInputDevices,
  requestRealtimeAudioStream,
  requestRealtimeVideoStream,
  setMediaStreamTrackEnabled,
  stopMediaStream,
} from "@ngriffin_uk/polychat-library-realtime/audio";
import {
  calculatePcm16Base64AudioLevel,
  createMediaStreamAudioLevelMeter,
  type MediaStreamAudioLevelMeter,
} from "@ngriffin_uk/polychat-library-realtime/audio-levels";

import type { LiveSessionStore } from "./live-session-state.js";

const OUTPUT_LEVEL_HOLD_MS = 200;

export type LiveMedia = ReturnType<typeof createLiveMedia>;

export function createLiveMedia(store: LiveSessionStore, onInputLevel: (level: number) => void) {
  let generation = 0;
  let audioStream: MediaStream | null = null;
  let externalAudioStream: MediaStream | null = null;
  let videoStream: MediaStream | null = null;
  let inputMeter: MediaStreamAudioLevelMeter | null = null;
  let outputMeter: MediaStreamAudioLevelMeter | null = null;
  let outputLevelTimer: number | null = null;
  let remoteAudio: HTMLAudioElement | null = null;

  const releaseAudio = (stream: MediaStream | null) => {
    if (stream && stream !== externalAudioStream) {
      stopMediaStream(stream);
    }
  };

  const startInputMeter = () => {
    if (inputMeter || !audioStream) {
      return;
    }

    inputMeter = createMediaStreamAudioLevelMeter({
      stream: audioStream,
      onLevel: (level) => {
        store.update({ inputAudioLevel: store.get().isMicrophoneEnabled ? level : 0 });
        onInputLevel(level);
      },
    });
  };

  const stopInputMeter = () => {
    inputMeter?.stop();
    inputMeter = null;
    store.update({ inputAudioLevel: 0 });
  };

  const clearOutputLevelTimer = () => {
    if (outputLevelTimer !== null) {
      window.clearTimeout(outputLevelTimer);
      outputLevelTimer = null;
    }
  };

  const stopOutputMeter = () => {
    outputMeter?.stop();
    outputMeter = null;
    clearOutputLevelTimer();
    store.update({ outputAudioLevel: 0 });
  };

  const stopCamera = () => {
    stopMediaStream(videoStream);
    videoStream = null;
    store.update({ videoPreviewStream: null });
  };

  const refreshCameraDevices = async () => {
    const cameraDevices = (await listRealtimeVideoInputDevices()).map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
    }));
    const { selectedCameraDeviceId } = store.get();
    const isStillConnected = cameraDevices.some(
      ({ deviceId }) => deviceId === selectedCameraDeviceId,
    );

    store.update({
      cameraDevices,
      selectedCameraDeviceId:
        selectedCameraDeviceId && isStillConnected
          ? selectedCameraDeviceId
          : (cameraDevices[0]?.deviceId ?? ""),
    });
  };

  return {
    refreshCameraDevices,
    startInputMeter,
    stopInputMeter,
    stopCamera,
    generation: () => generation,
    invalidate: () => {
      generation += 1;
    },
    useExternalAudio: (stream: MediaStream | null) => {
      externalAudioStream = stream;
    },
    setAudioTrackEnabled: (enabled: boolean) => {
      setMediaStreamTrackEnabled(audioStream, "audio", enabled);
    },
    setMicrophoneTrackEnabled: (enabled: boolean) => {
      setMediaStreamTrackEnabled(audioStream, "audio", enabled);

      if (enabled) {
        startInputMeter();
      } else {
        store.update({ inputAudioLevel: 0 });
      }
    },
    openMicrophone: async (): Promise<MediaStream> => {
      if (audioStream) {
        return audioStream;
      }

      const requestedGeneration = generation;
      const stream = externalAudioStream ?? (await requestRealtimeAudioStream());

      if (generation !== requestedGeneration) {
        releaseAudio(stream);

        return stream;
      }

      setMediaStreamTrackEnabled(stream, "audio", store.get().isMicrophoneEnabled);
      audioStream = stream;
      startInputMeter();

      return stream;
    },
    closeMicrophone: () => {
      stopInputMeter();
      releaseAudio(audioStream);
      audioStream = null;
    },
    discardMicrophone: (stream: MediaStream) => {
      releaseAudio(stream);

      if (audioStream === stream) {
        audioStream = null;
        stopInputMeter();
      }
    },
    openCamera: async (): Promise<MediaStream> => {
      if (videoStream) {
        return videoStream;
      }

      const requestedGeneration = generation;
      const stream = await requestRealtimeVideoStream(
        store.get().selectedCameraDeviceId || undefined,
      );

      if (generation !== requestedGeneration) {
        stopMediaStream(stream);

        return stream;
      }

      videoStream = stream;
      store.update({ videoPreviewStream: stream });
      void refreshCameraDevices();

      return stream;
    },
    discardCamera: (stream: MediaStream) => {
      stopMediaStream(stream);

      if (videoStream === stream) {
        videoStream = null;
        store.update({ videoPreviewStream: null });
      }
    },
    clearOutputLevel: () => store.update({ outputAudioLevel: 0 }),
    showOutputChunk: (base64Audio: string) => {
      store.update({ outputAudioLevel: calculatePcm16Base64AudioLevel(base64Audio) });
      clearOutputLevelTimer();
      outputLevelTimer = window.setTimeout(() => {
        outputLevelTimer = null;
        store.update({ outputAudioLevel: 0 });
      }, OUTPUT_LEVEL_HOLD_MS);
    },
    prepareRemoteAudio: () => {
      const audio = new Audio();

      audio.autoplay = true;
      remoteAudio = audio;

      return (stream: MediaStream, onBlocked: () => void) => {
        audio.srcObject = stream;
        stopOutputMeter();
        outputMeter = createMediaStreamAudioLevelMeter({
          stream,
          onLevel: (outputAudioLevel) => store.update({ outputAudioLevel }),
        });
        void audio.play().catch(onBlocked);
      };
    },
    release: () => {
      stopInputMeter();
      stopOutputMeter();
      stopCamera();
      remoteAudio?.pause();
      remoteAudio?.removeAttribute("src");
      remoteAudio?.load();
      remoteAudio = null;
      releaseAudio(audioStream);
      audioStream = null;
      externalAudioStream = null;
    },
  };
}
