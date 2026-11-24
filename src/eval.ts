// Evaluation harness: route, latency and gloss recall/precision per sentence.
// Reference glosses are content signs we expect (order-insensitive).
import { translate, warmUp } from "./translate";

// "tuned": the sentences we used while improving the dictionary (results are optimistic).
// "unseen": written on Nov 24 AFTER all tuning, never used to change the code (honest results).
const UNSEEN: [string, string[]][] = [
  ["My grandfather is sick today", ["dede", "hasta"]],
  ["Where is the toilet?", ["tuvalet", "nerede"]],
  ["I want to drink milk", ["icmek", "sut"]],
  ["The dog is in the garden", ["kopek", "bahce"]],
  ["My friend bought a gift for my mother", ["arkadas", "hediye", "anne"]],
  ["Kardeşim okulda öğretmen", ["kardes", "okul", "ogretmen"]],
  ["Bu akşam çorba içeceğiz", ["corba", "icmek"]],
  ["Telefonum nerede?", ["telefon", "nerede"]],
  ["Dedem çok yorgun, hastaneye gitti", ["dede", "yorgun", "hastane"]],
  ["Yarın arkadaşımla futbol oynayacağım", ["yarin", "arkadas", "futbol"]],
];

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
  md = "| # | Set | Sentence | Source | ms | Glosses | Recall | Precision |\n|---|---|---|---|---|---|---|---|\n";
  const stats: Record<string, { n: number; ms: number; r: number; p: number }> = {};
  const ALL: [string, string[], string][] = [
    ...CASES.map(([t, r]) => [t, r, "tuned"] as [string, string[], string]),
    ...UNSEEN.map(([t, r]) => [t, r, "unseen"] as [string, string[], string]),
  ];
  for (let i = 0; i < ALL.length; i++) {
    const [text, ref, group] = ALL[i];
    const r = await translate(text, { noCache: true });
    const hit = ref.filter((g) => r.glosses.includes(g)).length;
    const recall = hit / ref.length;
    const precision = r.glosses.length ? r.glosses.filter((g) => ref.includes(g) || ["ben", "sen", "biz"].includes(g)).length / r.glosses.length : 0;
    const s = (stats[`${group.padEnd(7)} ${r.source}`] ??= { n: 0, ms: 0, r: 0, p: 0 });
    const g = (stats[`${group.padEnd(7)} ALL`] ??= { n: 0, ms: 0, r: 0, p: 0 });
    g.n++; g.ms += r.ms;
    s.n++; s.ms += r.ms; s.r += recall; s.p += precision;
    g.r += recall; g.p += precision;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    t.insertAdjacentHTML("beforeend", `<tr><td>${i + 1}</td><td>${text}<br><small>${group}</small></td><td>${r.source}<br><small>${r.route}</small></td><td>${r.ms}</td><td>${r.glosses.join(" · ")}</td><td class="${recall >= 0.99 ? "ok" : "bad"}">${pct(recall)}</td><td>${pct(precision)}</td></tr>`);
    md += `| ${i + 1} | ${group} | ${text} | ${r.source} | ${r.ms} | ${r.glosses.join(" · ")} | ${pct(recall)} | ${pct(precision)} |\n`;
  }
  const lines = Object.entries(stats).sort(([a], [b]) => a.localeCompare(b)).map(([k, s]) =>
    `${k.padEnd(22)} n=${s.n}  avg ${Math.round(s.ms / s.n)} ms  recall ${Math.round((s.r / s.n) * 100)}%  precision ${Math.round((s.p / s.n) * 100)}%`);
  $("#summary").textContent = lines.join("\n");
  md = "```\n" + lines.join("\n") + "\n```\n\n" + md;
});
$("#copy").addEventListener("click", () => navigator.clipboard.writeText(md));
