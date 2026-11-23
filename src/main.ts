// Dev harness for the hybrid layer. Maaz replaces this UI; the translate() contract stays.
import { translate, warmUp, detectLang } from "./translate";

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const input = $<HTMLInputElement>("#in");
const out = $<HTMLPreElement>("#out");
const BADGE: Record<string, string> = {
  on_device: "🟢 On-device (Gemini Nano)",
  in_cloud: "🔵 Cloud (Gemini)",
  cache: "⚪ Cached",
  local_lexicon: "🟠 Offline dictionary",
};

// initializeDeviceModel needs a real user activation (click or key), not just focus.
const startWarm = () => { warmUp(); window.removeEventListener("pointerdown", startWarm); window.removeEventListener("keydown", startWarm); };
window.addEventListener("pointerdown", startWarm);
window.addEventListener("keydown", startWarm);

$("#go").addEventListener("click", async () => {
  out.textContent = "…";
  try {
    const r = await translate(input.value);
    out.textContent =
      `${BADGE[r.source]}   ${r.ms} ms   (${r.route}, lang=${detectLang(input.value)})\n\n` +
      `glosses: ${r.glosses.join(" · ") || "(none)"}\n` +
      `unknown: ${r.unknown.join(", ") || "-"}`;
  } catch (e) {
    out.textContent = "ERROR: " + e;
  }
});
