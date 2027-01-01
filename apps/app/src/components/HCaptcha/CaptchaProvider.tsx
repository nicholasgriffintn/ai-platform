import {
  CAPTCHA_SITE_KEY,
  shouldEnableCaptcha,
  useCaptchaStore,
} from "@ngriffin_uk/polychat-library-client";
import { Suspense, lazy } from "react";

const HCaptchaVerifierLazy = lazy(() =>
  import("./HCaptchaVerifier").then((d) => ({
    default: d.HCaptchaVerifier,
  })),
);

export const CaptchaProvider = ({ children }: { children: React.ReactNode }) => {
  const setCaptchaToken = useCaptchaStore((state) => state.setCaptchaToken);

  if (!CAPTCHA_SITE_KEY) {
    return children;
  }

  return (
    <>
      {children}
      {shouldEnableCaptcha() && (
        <Suspense fallback={null}>
          <HCaptchaVerifierLazy siteKey={CAPTCHA_SITE_KEY} onVerify={setCaptchaToken} />
        </Suspense>
      )}
    </>
  );
};
