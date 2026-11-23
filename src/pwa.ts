// Registers the service worker in production builds only.
// (In `npm run dev`, Vite serves source modules that must not be cached.)
// Test offline with: npm run build && npm run preview
export function registerPWA(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("[pwa] register failed", e));
  });
}
registerPWA();
