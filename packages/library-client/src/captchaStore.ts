import { create } from "zustand";

interface CaptchaState {
  captchaToken: string | null;
  setCaptchaToken: (token: string | null) => void;
}

export const useCaptchaStore = create<CaptchaState>()((set) => ({
  captchaToken: null,
  setCaptchaToken: (token) => set({ captchaToken: token }),
}));
