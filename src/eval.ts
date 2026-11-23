// Evaluation harness: route, latency and gloss recall/precision per sentence.
// Reference glosses are content signs we expect (order-insensitive).
import { translate, warmUp } from "./translate";

const CASES: [string, string[]][] = [
  ["Hello, how are you?", ["selam", "nasil"]],
  ["I am tired and I need medicine", ["ben", "yorgun", "ilac"]],
  ["My mother is sick, we go to the hospital tomorrow", ["anne", "hasta", "hastane", "yarin"]],
  ["Thank you, goodbye", ["tesekkur", "hoscakal"]],
  ["Where is the pharmacy?", ["eczane", "nerede"]],
  ["My father is a teacher", ["baba", "ogretmen"]],
  ["I drink tea with sugar in the morning", ["icmek", "cay", "seker"]],
  ["The child is crying, he is hungry", ["cocuk", "aglamak", "acikmak"]],
  ["Call the police, there was an accident", ["polis", "kaza"]],
  ["We are going on vacation on Friday", ["biz", "tatil", "cuma"]],
  ["Merhaba, nasılsın?", ["selam", "nasil"]],
  ["Ben yorgunum, eczaneden ilaç lazım", ["ben", "yorgun", "eczane", "ilac"]],
  ["Yarın annemle hastaneye gideceğim", ["yarin", "anne", "hastane"]],
  ["Teşekkür ederim, hoşça kal", ["tesekkur", "hoscakal"]],
  ["Babam öğretmen", ["baba", "ogretmen"]],
  ["Çocuk ağlıyor, acıkmış", ["cocuk", "aglamak", "acikmak"]],
  ["Polisi ara, kaza oldu", ["polis", "kaza"]],
  ["Cuma günü tatile gidiyoruz", ["cuma", "tatil"]],
  ["Kardeşim doktor, hastanede çalışıyor", ["kardes", "doktor", "hastane", "calismak"]],
  ["Bugün çok yorgunum ve üzgünüm, yardım lazım", ["yorgun", "uzgun", "yardim"]],
];

const $ = (s: string) => document.querySelector(s) as HTMLElement;
let md = "";
const startWarm = () => { warmUp(); window.removeEventListener("pointerdown", startWarm); };
window.addEventListener("pointerdown", startWarm);

$("#run").addEventListener("click", async () => {
  const t = $("#t") as HTMLTableElement;
  t.innerHTML = "<tr><th>#</th><th>Sentence</th><th>Route</th><th>ms</th><th>Glosses</th><th>Recall</th><th>Precision</th></tr>";
  md = "| # | Sentence | Source | ms | Glosses | Recall | Precision |\n|---|---|---|---|---|---|---|\n";
  const stats: Record<string, { n: number; ms: number; r: number; p: number }> = {};
  for (let i = 0; i < CASES.length; i++) {
    const [text, ref] = CASES[i];
    const r = await translate(text, { noCache: true });
    const hit = ref.filter((g) => r.glosses.includes(g)).length;
    const recall = hit / ref.length;
    const precision = r.glosses.length ? r.glosses.filter((g) => ref.includes(g) || ["ben", "sen", "biz"].includes(g)).length / r.glosses.length : 0;
    const s = (stats[r.source] ??= { n: 0, ms: 0, r: 0, p: 0 });
    s.n++; s.ms += r.ms; s.r += recall; s.p += precision;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    t.insertAdjacentHTML("beforeend", `<tr><td>${i + 1}</td><td>${text}</td><td>${r.source}<br><small>${r.route}</small></td><td>${r.ms}</td><td>${r.glosses.join(" · ")}</td><td class="${recall >= 0.99 ? "ok" : "bad"}">${pct(recall)}</td><td>${pct(precision)}</td></tr>`);
    md += `| ${i + 1} | ${text} | ${r.source} | ${r.ms} | ${r.glosses.join(" · ")} | ${pct(recall)} | ${pct(precision)} |\n`;
  }
  const lines = Object.entries(stats).map(([k, s]) =>
    `${k.padEnd(14)} n=${s.n}  avg ${Math.round(s.ms / s.n)} ms  recall ${Math.round((s.r / s.n) * 100)}%  precision ${Math.round((s.p / s.n) * 100)}%`);
  $("#summary").textContent = lines.join("\n");
  md = "```\n" + lines.join("\n") + "\n```\n\n" + md;
});
$("#copy").addEventListener("click", () => navigator.clipboard.writeText(md));
