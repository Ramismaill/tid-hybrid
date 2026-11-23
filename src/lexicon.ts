// Offline, model-free fallback: word-by-word lookup against the vocab.
// Used when the input is Turkish/long AND the cloud is unreachable,
// or when every model call fails. Keeps the app useful with no network.
import type { SignEntry } from "./vocab";

const FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

export function fold(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .replace(/[çğıİöşüâîû]/g, (c) => FOLD[c] ?? c)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Common Turkish suffixes, longest first (prototype-level stemming).
const SUFFIXES = [
  "iyorum", "iyorsun", "iyoruz", "uyorum", "uyor", "iyor", "yor",
  "acagim", "ecegim", "acak", "ecek",
  "lari", "leri", "lar", "ler",
  "dan", "den", "tan", "ten", "da", "de", "ta", "te",
  "yi", "yu", "ya", "ye", "im", "um", "in", "un",
  "di", "du", "ti", "tu", "mak", "mek", "i", "u", "a", "e", "m", "n",
].sort((a, b) => b.length - a.length);

// Extra synonyms (Turkish + English) → gloss id. Includes variants from the v2 prototype dictionary.
const ALIASES: Record<string, string> = {
  merhaba: "selam", merhabalar: "selam", hello: "selam", hi: "selam",
  "tesekkur ederim": "tesekkur", tesekkurler: "tesekkur", sagol: "tesekkur", thanks: "tesekkur", "thank you": "tesekkur",
  bye: "hoscakal", goodbye: "hoscakal", tabii: "evet", elbette: "evet", yes: "evet", no: "hayir",
  guzel: "iyi", harika: "iyi", fena: "kotu", berbat: "kotu", me: "ben", my: "ben", your: "sen",
  mom: "anne", mother: "anne", dad: "baba", father: "baba", kid: "cocuk", su: "icmek", water: "icmek",
  yardimci: "yardim", destek: "yardim", imdat: "yardim", eat: "yemek", food: "yemek", ok: "tamam", okay: "tamam",
};
// Filler words that TİD drops.
export const STOP = new Set(["a", "an", "the", "am", "is", "are", "was", "be", "to", "of", "and", "ve", "ederim", "bir", "mi", "mu", "mı", "do", "does",
  // forms of "olmak" (to be/happen): grammatical, TİD drops them ("olur" = okay stays a sign)
  "oldu", "olmus", "olacak", "oluyor", "olsun", "oldum", "olduk"]);

export function buildIndex(signs: SignEntry[]): Map<string, string> {
  const idx = new Map<string, string>(Object.entries(ALIASES));
  for (const s of signs) {
    idx.set(fold(s.tr), s.id);
    idx.set(s.id.replace(/_/g, " "), s.id);
    for (const en of s.en.split("/")) {
      const base = fold(en.replace(/\(.*?\)/g, ""));   // "orange (color)" → "orange"
      if (base && !idx.has(base)) idx.set(base, s.id);
    }
    // verbs: "calismak" → also match stem "calis"
    const t = fold(s.tr);
    if (/(mak|mek)$/.test(t)) idx.set(t.slice(0, -3), s.id);
  }
  return idx;
}

export function lexiconTranslate(text: string, idx: Map<string, string>) {
  const toks = fold(text).split(" ").filter(Boolean);
  const glosses: string[] = [];
  const unknown: string[] = [];
  const pairs: { word: string; id: string }[] = [];
  for (let i = 0; i < toks.length; i++) {
    const two = i + 1 < toks.length ? `${toks[i]} ${toks[i + 1]}` : "";
    if (two && idx.has(two)) { glosses.push(idx.get(two)!); pairs.push({ word: two, id: idx.get(two)! }); i++; continue; }
    const w = toks[i];
    if (STOP.has(w)) continue;
    let hit = idx.get(w);
    if (!hit) for (const suf of SUFFIXES) {
      if (w.endsWith(suf) && w.length - suf.length >= 2 && idx.has(w.slice(0, -suf.length))) {
        hit = idx.get(w.slice(0, -suf.length)); break;
      }
    }
    if (hit) { glosses.push(hit); pairs.push({ word: w, id: hit }); } else unknown.push(w);
  }
  return { glosses, unknown, pairs };
}
