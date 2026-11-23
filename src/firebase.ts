// Firebase app + AI Logic + (optional) App Check.
// All values come from .env (never commit .env). See .env.example.
import { initializeApp } from "firebase/app";
import { getAI, GoogleAIBackend } from "firebase/ai";
import { getRemoteConfig, fetchAndActivate, getValue } from "firebase/remote-config";
import { initializeAppCheck, getToken, ReCaptchaEnterpriseProvider, type AppCheck } from "firebase/app-check";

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

// App Check is required by the hackathon. Provider: reCAPTCHA Enterprise / Fraud Defense (site key created in the tid-hybrid Cloud project). On localhost we use the debug provider:
// the browser console prints a debug token on first run; register it in
// Firebase console → App Check → Apps → Manage debug tokens.
let appCheck: AppCheck | null = null;
if (env.VITE_RECAPTCHA_SITE_KEY) {
  if (env.DEV) (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
  appCheck = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
  // Fetch the first App Check token in the background right away, so the first
  // cloud request doesn't pay for the token exchange.
  if (navigator.onLine) getToken(appCheck).catch(() => {});
}

export const ai = getAI(app, { backend: new GoogleAIBackend() });

// Remote Config: routing knobs we can change from the console without redeploying.
// Offline-safe: falls back to the last fetched values, then to these defaults.
export interface Knobs { maxDeviceWords: number; cloudModel: string; enableCloud: boolean }
const DEFAULTS = { max_device_words: 12, cloud_model: "gemini-3.5-flash-lite", enable_cloud: true };
let knobsP: Promise<Knobs> | null = null;
export function loadKnobs(): Promise<Knobs> {
  return (knobsP ??= (async () => {
    const rc = getRemoteConfig(app);
    rc.settings.minimumFetchIntervalMillis = env.DEV ? 60_000 : 3_600_000;
    rc.defaultConfig = DEFAULTS;
    if (hasCloudConfig && navigator.onLine) {
      // Never block a translation on the network for more than 1.5 s.
      await Promise.race([fetchAndActivate(rc).catch(() => false), new Promise((r) => setTimeout(r, 1500))]);
    }
    return {
      maxDeviceWords: getValue(rc, "max_device_words").asNumber() || DEFAULTS.max_device_words,
      cloudModel: getValue(rc, "cloud_model").asString() || DEFAULTS.cloud_model,
      enableCloud: getValue(rc, "enable_cloud").asBoolean(),
    };
  })().catch(() => ({ maxDeviceWords: 12, cloudModel: DEFAULTS.cloud_model, enableCloud: true })));
}
