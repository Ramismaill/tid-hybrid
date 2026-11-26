// Offline, model-free fallback: word-by-word lookup against the vocab.
// Used when the input is Turkish/long AND the cloud is unreachable,
// or when every model call fails. Keeps the app useful with no network.
import type { SignEntry } from "./vocab";

const FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

export function fold(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .replace(/['’]/g, "")                       // don't → dont, Ali'nin → alinin
    .replace(/[çğıİöşüâîû]/g, (c) => FOLD[c] ?? c)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Negative verb endings: sev-miyorum, agla-masin, gel-medi. The stem gets a sign, then "hayir".
const NEG_SUFFIXES = ["miyorum", "muyorum", "miyor", "muyor", "masin", "mesin", "madim", "medim", "madi", "medi",
  "mayacak", "meyecek", "mam", "mem", "maz", "mez", "ma", "me"];
const NEG_SET = new Set(NEG_SUFFIXES);
const PRONOUNS = new Set(["ben", "sen", "biz", "siz", "onlar"]);
// English negation words: the negation sign goes after the next sign (TİD: BEN KAHVE SEVMEK HAYIR).
const NEG_WORDS = new Set(["not", "dont", "doesnt", "didnt", "cant", "cannot", "wont", "isnt", "arent", "wasnt", "werent",
  "never", "neither", "nor"]);

// Common Turkish suffixes, longest first (prototype-level stemming).
const SUFFIXES = [...NEG_SUFFIXES,
  "iyorum", "iyorsun", "iyoruz", "uyorum", "uyor", "iyor", "yor",
  "acagim", "ecegim", "acagiz", "ecegiz", "acak", "ecek", "iyoruz", "uyoruz", "dik", "duk", "tik", "tuk", "mislar", "misler", "mis", "mus",
  "siniz", "sunuz", "sin", "sun", "imle", "umla", "mle", "mla", "yle", "yla", "le", "la",
  "lari", "leri", "lar", "ler",
  "dan", "den", "tan", "ten", "da", "de", "ta", "te",
  "yi", "yu", "ya", "ye", "im", "um", "in", "un",
  "di", "du", "ti", "tu", "mak", "mek", "i", "u", "a", "e", "m", "n",
].sort((a, b) => b.length - a.length);

// Extra synonyms (Turkish + English) → gloss id. Includes variants from the v2 prototype dictionary.
const ALIASES: Record<string, string> = {
  merhaba: "selam", merhabalar: "selam", hello: "selam", hi: "selam",
  "tesekkur ederim": "tesekkur", tesekkurler: "tesekkur", sagol: "tesekkur", thanks: "tesekkur", "thank you": "tesekkur",
  bana: "ben", sana: "sen", bize: "biz", size: "siz",
  brother: "kardes", sister: "kardes", sibling: "kardes", "older brother": "agabey", "big brother": "agabey", "older sister": "abla", "big sister": "abla",
  home: "ev", grandma: "nine", grandmother: "nine", grandpa: "dede",
  bye: "hoscakal", goodbye: "hoscakal", tabii: "evet", elbette: "evet", yes: "evet", no: "hayir",
  guzel: "iyi", harika: "iyi", fena: "kotu", berbat: "kotu", me: "ben", my: "ben", your: "sen",
  mom: "anne", mother: "anne", dad: "baba", father: "baba", kid: "cocuk", su: "icmek", water: "icmek",
  yardimci: "yardim", destek: "yardim", imdat: "yardim", pill: "ilac", tablet: "ilac", drug: "ilac", hap: "ilac", eat: "yemek", food: "yemek", ok: "tamam", okay: "tamam",
};
// Filler words that TİD drops.
export const STOP = new Set(["a", "an", "the", "am", "is", "are", "was", "be", "to", "of", "and", "ve", "ederim", "bir", "mi", "mu", "mı", "do", "does",
  // forms of "olmak" (to be/happen): grammatical, TİD drops them ("olur" = okay stays a sign)
  "oldu", "olmus", "olacak", "oluyor", "olsun", "oldum", "olduk"]);

// English inflections: crying → cry, sugars → sugar, cooked → cook, tried → try, going → go.
function englishStem(w: string, idx: Map<string, string>): string | undefined {
  const cands = [
    w.replace(/ies$/, "y"), w.replace(/ied$/, "y"), w.replace(/ing$/, ""), w.replace(/ing$/, "e"),
    w.replace(/ed$/, ""), w.replace(/ed$/, "e"), w.replace(/es$/, ""), w.replace(/s$/, ""),
    w.replace(/([b-df-hj-np-tv-z])\1ing$/, "$1"),   // running → run
    w.replace(/iest$/, "y"), w.replace(/est$/, ""), w.replace(/ier$/, "y"), w.replace(/er$/, ""),   // nearest → near
  ];
  for (const c of cands) if (c !== w && c.length >= 2 && idx.has(c)) return idx.get(c);
  return undefined;
}

// Function words that carry no sign of their own: they never count as "unmatched".
const FUNCTION = new Set(("there here this that these those it its he she they we you i me my your his her our their " +
  "him them us with in on at for from into by about as so very too also just then than if when while " +
  "has have had will would can could should shall may might must there's it's i'm cok daha icin gibi ama cunku " +
  "su o bu ile gunu gun " +
  // question word with no sign in the 226-sign vocabulary (there is no "ne"): never mapped to another question sign
  "what").split(" "));

const VERB = "~verb:"; // key prefix for verb stems that need a suffix
const VERB_SUFFIX = /^(iyor|uyor|yor|di|du|ti|tu|dik|duk|tik|tuk|mis|mus|acak|ecek|acag|eceg|in|un|sin|sun)/;

export function buildIndex(signs: SignEntry[]): Map<string, string> {
  const idx = new Map<string, string>(Object.entries(ALIASES));
  for (const s of signs) {
    idx.set(fold(s.tr), s.id);
    idx.set(s.id.replace(/_/g, " "), s.id);
    for (const en of s.en.split("/")) {
      const base = fold(en.replace(/\(.*?\)/g, ""));   // "orange (color)" → "orange"
      if (base && !idx.has(base)) idx.set(base, s.id);
      const noBe = base.replace(/^(be|not) /, "");      // "be hungry" → "hungry"
      if (noBe !== base && !idx.has(noBe)) idx.set(noBe, s.id);
    }
    // verbs: "calismak" → stem "calis". A bare stem only counts as a word on its own when it is
    // 4+ letters ("kac" alone usually means "how many", not "kacmak" run away); shorter stems
    // match only together with a verb suffix ("kaciyor").
    const t = fold(s.tr);
    if (/(mak|mek)$/.test(t)) {
      const stem = t.slice(0, -3);
      idx.set(VERB + stem, s.id);
      if (stem.length >= 4 && !idx.has(stem)) idx.set(stem, s.id);
      // multi-word verbs: "yemek pisirmek" → "pisir" also means this sign (long stems only)
      const last = stem.split(" ").pop()!;
      if (last !== stem && last.length >= 5 && !idx.has(VERB + last)) idx.set(VERB + last, s.id);
    }
  }
  // Drop aliases that point to signs no longer offered (e.g. excluded broken recordings).
  const ids = new Set(signs.map((x) => x.id));
  for (const [k, v] of idx) if (!ids.has(v)) idx.delete(k);
  return idx;
}

// Strip up to `depth` Turkish suffixes, e.g. kardes-im-in, tatil-de-ler, agla-ma-sin.
function analyze(w: string, idx: Map<string, string>, depth: number): { id: string; neg: boolean } | null {
  for (const suf of SUFFIXES) {
    if (!w.endsWith(suf) || w.length - suf.length < 2) continue;
    const stem = w.slice(0, -suf.length);
    const neg = NEG_SET.has(suf);
    const verbal = neg || VERB_SUFFIX.test(suf);
    // Consonant softening before a vowel suffix: yemek → yemegi, kitap → kitabi, agac → agaci
    const hard = stem.replace(/g$/, "k").replace(/b$/, "p").replace(/d$/, "t");
    const cands = hard !== stem ? [stem, hard] : [stem];
    if (verbal) {
      cands.push(VERB + stem, VERB + hard);
      // "agliyor" → "agl" + a → "agla": the stem's last vowel drops only before -iyor/-uyor
      if (/^(iyor|uyor)/.test(suf)) cands.push(stem + "a", stem + "e", VERB + stem + "a", VERB + stem + "e");
    }
    const k = cands.find((c) => idx.has(c));
    if (k) return { id: idx.get(k)!, neg };
    if (depth > 1 && stem.length >= 3) {
      const inner = analyze(stem, idx, depth - 1);
      if (inner) return { id: inner.id, neg: neg || inner.neg };
    }
  }
  return null;
}

export function lexiconTranslate(text: string, idx: Map<string, string>) {
  const toks = fold(text).split(" ").filter(Boolean);
  const glosses: string[] = [];
  const unknown: string[] = [];
  const pairs: { word: string; id: string }[] = [];
  let pendingNeg = false;            // English "not"/"don't": add "hayir" after the next sign
  const addNeg = () => { glosses.push("hayir"); pairs.push({ word: "(negation)", id: "hayir" }); };
  for (let i = 0; i < toks.length; i++) {
    const two = i + 1 < toks.length ? `${toks[i]} ${toks[i + 1]}` : "";
    if (two && idx.has(two)) { glosses.push(idx.get(two)!); pairs.push({ word: two, id: idx.get(two)! }); i++; continue; }
    const w = toks[i];
    if (NEG_WORDS.has(w)) { pendingNeg = true; continue; }
    // Turkish "degil" negates the word BEFORE it ("okulda degil" = not at school)
    if (w === "degil" || w === "degilim" || w === "degilsin" || w === "degiliz") { if (glosses.length) addNeg(); else pendingNeg = true; continue; }
    if (STOP.has(w)) continue;
    let hit = idx.get(w);
    // Function words keep their exact match (I → ben, you → sen) but are never suffix-guessed
    // ("icin" = for must not become ic+in → icmek).
    if (!hit && FUNCTION.has(w)) continue;
    let negHere = false;
    if (!hit) {
      const r = analyze(w, idx, 2);
      if (r) { hit = r.id; negHere = r.neg; }
    }
    if (!hit) hit = englishStem(w, idx);
    if (hit) {
      glosses.push(hit); pairs.push({ word: w, id: hit });
      if (negHere) addNeg();
      else if (pendingNeg && !PRONOUNS.has(hit)) { addNeg(); pendingNeg = false; }   // "neither my brother": after brother, not my
    } else unknown.push(w);
  }
  if (pendingNeg) addNeg();          // "not" with nothing signable after it still negates the sentence
  return { glosses, unknown, pairs };
}
