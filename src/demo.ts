// End-to-end test page: text → translate() → createPlayer().playSequence().
// Temporary harness until Maaz's main UI lands; safe to delete afterwards.
import { translate, warmUp } from "./translate";
import { createPlayer } from "./avatar/player";
import { loadVocab } from "./vocab";

const BADGE: Record<string, string> = {
  on_device: "🟢 On-device (Gemini Nano)", in_cloud: "🔵 Cloud (Gemini)",
  cache: "⚪ Cached", local_lexicon: "🟠 Offline dictionary",
};
const SAMPLES = [
  "Hello, how are you?", "I need medicine, where is the pharmacy?", "My mother is sick",
  "Yarın annemle hastaneye gideceğim, doktor bekliyor", "Polisi ara, kaza oldu", "Teşekkür ederim, hoşça kal",
];

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const input = $<HTMLInputElement>("#q");
const info = $("#info");
const player = createPlayer($<HTMLCanvasElement>("#c"));
const vocab = await loadVocab();
const tr = Object.fromEntries(vocab.signs.map((s) => [s.id, s.tr]));

const startWarm = () => { warmUp(); window.removeEventListener("pointerdown", startWarm); window.removeEventListener("keydown", startWarm); };
window.addEventListener("pointerdown", startWarm);
window.addEventListener("keydown", startWarm);

async function run(text: string) {
  input.value = text;
  player.stop();
  info.innerHTML = `<span class="muted">Translating…</span>`;
  const r = await translate(text);
  const chips = r.glosses.map((g, i) => `<span class="chip" data-i="${i}">${tr[g] ?? g}</span>`).join("");
  info.innerHTML = `${BADGE[r.source]} <span class="muted">${r.ms} ms · ${r.route}</span><br>${chips || "<i>no signs found</i>"}` +
    (r.unknown.length ? ` <span class="muted">· not in vocabulary: ${r.unknown.join(", ")}</span>` : "");
  await player.playSequence(r.glosses, (_id, i) => {
    info.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", Number((c as HTMLElement).dataset.i) === i));
  });
  info.querySelectorAll(".chip").forEach((c) => c.classList.remove("on"));
}

$("#go").addEventListener("click", () => run(input.value));
input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(input.value); });
for (const s of SAMPLES) {
  const b = document.createElement("button");
  b.textContent = s;
  b.onclick = () => run(s);
  $("#samples").appendChild(b);
}
