// Firebase app + AI Logic + (optional) App Check.
// All values come from .env (never commit .env). See .env.example.
import { initializeApp } from "firebase/app";
import { getAI, GoogleAIBackend } from "firebase/ai";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

const env = import.meta.env;

// Until .env is filled in, placeholders let the on-device path and the offline
// dictionary run; only cloud calls fail (and then fall back to the dictionary).
export const hasCloudConfig = Boolean(env.VITE_FIREBASE_API_KEY);
if (!hasCloudConfig) console.warn("[firebase] .env is empty: cloud path disabled, on-device + offline only");

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || "missing-api-key",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID || "missing-project",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID || "missing-app-id",
});

// App Check is required by the hackathon. Provider: reCAPTCHA v3 (free, no billing). On localhost we use the debug provider:
// the browser console prints a debug token on first run; register it in
// Firebase console → App Check → Apps → Manage debug tokens.
if (env.VITE_RECAPTCHA_SITE_KEY) {
  if (env.DEV) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(env.VITE_RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

export const ai = getAI(app, { backend: new GoogleAIBackend() });
