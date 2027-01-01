import {
  type AudioCommitGateConfig,
  createAudioCommitGateState,
  observeAudioCommitGateSpeech,
  resetAudioCommitGate,
  shouldCommitAudioGate,
} from "@ngriffin_uk/polychat-library-realtime/audio-commit-gate";

export interface SilenceCommitter {
  hasSpeech: () => boolean;
  observe: (level: number, config: AudioCommitGateConfig) => void;
  reset: () => void;
}

export function createSilenceCommitter(commit: () => void): SilenceCommitter {
  const gate = createAudioCommitGateState();
  let timer: number | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  return {
    hasSpeech: () => gate.turnHasSpeech,
    observe: (level, config) => {
      if (!observeAudioCommitGateSpeech(gate, config, { level, now: Date.now() })) {
        return;
      }

      clearTimer();
      timer = window.setTimeout(() => {
        timer = null;

        if (shouldCommitAudioGate(gate, config, Date.now())) {
          commit();
        }
      }, config.silenceMs);
    },
    reset: () => {
      clearTimer();
      resetAudioCommitGate(gate);
    },
  };
}
