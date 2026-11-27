// Hybrid text → TİD gloss translation.
//
// Routing (the "hybrid" story):
//   1. Cache hit (earlier cloud/device result)        → instant, works offline
//   2. Short English  → Gemini Nano on-device (PREFER_ON_DEVICE, falls back to cloud)
//   3. Turkish or long/complex input, online           → Gemini in the cloud
//      (Nano's supported output languages exclude Turkish)
//   4. Offline + Turkish/long, or all models failed    → local lexicon (no model)
//
// Every model call is constrained to the 221 offered gloss ids via a JSON schema,
// so the model cannot invent signs the avatar can't play.
import { getGenerativeModel, InferenceMode, Schema } from "firebase/ai";
import { ai, hasCloudConfig, loadKnobs, type Knobs } from "./firebase";
import { loadVocab, type SignEntry } from "./vocab";
import { buildIndex, fold, lexiconTranslate } from "./lexicon";

export type Source = "on_device" | "in_cloud" | "cache" | "local_lexicon";
export interface TranslateResult {
  glosses: string[];
  unknown: string[];
  source: Source;
  route: string;   // human-readable reason, shown in the UI / logs
  ms: number;
}

const CACHE_KEY = "tid-cache-v12"; // bump when translation logic changes, so stale results are dropped

let ready: Promise<{ hybrid: any; cloud: any; verifier: any; index: Map<string, string>; signs: SignEntry[]; knobs: Knobs }> | null = null;

function init() {
  return (ready ??= Promise.all([loadVocab(), loadKnobs()]).then(([v, knobs]) => {
    const CLOUD_MODEL = knobs.cloudModel;
    const ids = v.signs.map((s) => s.id);
    const schema = Schema.object({
      properties: {
        glosses: Schema.array({ items: Schema.enumString({ enum: ids }) }),
        added: Schema.array({
          // plain string (validated in clean()): a second 221-value enum would double Nano's constraint cost
          items: Schema.object({ properties: { word: Schema.string(), gloss: Schema.string() } }),
        }),
      },
    });
    // Cloud Gemini rejects a 221-value enum ("too much branching"), so the cloud gets plain strings.
    // Safety is unchanged: the gloss list is in the system prompt and clean() drops any invalid id.
    const cloudSchema = Schema.object({
      properties: {
        glosses: Schema.array({ items: Schema.string() }),
        added: Schema.array({
          items: Schema.object({ properties: { word: Schema.string(), gloss: Schema.string() } }),
        }),
      },
    });
    const lexicon = v.signs.map((s) => `${s.id}: ${s.en}`).join("\n");
    const system =
      "You translate sentences into Turkish Sign Language (TİD) gloss sequences.\n" +
      "Rules: use ONLY gloss ids from the list. TİD drops articles, auxiliaries and most suffixes; " +
      "keep content words in a natural TİD order (time, subject, object, verb; question words last). " +
      "Map synonyms to the closest gloss (e.g. 'hi' → selam, 'mom' → anne). " +
      "Drop forms of 'olmak' (oldu, olacak: happened/will be); only use 'olur' when the sentence means okay/agreed. " +
      "Never lose a negation: if something is negated (not, don't, never, değil, -me/-ma verbs), put 'hayir' right after the negated sign. " +
      "For every gloss you add that is NOT in the dictionary matches, list it in 'added' with the exact sentence word it comes from. " +
      "Never add a gloss that no word in the sentence means; leave words without a fitting gloss out.\n\nGLOSSES:\n" + lexicon;

    const hybrid = getGenerativeModel(ai, {
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: {
        model: CLOUD_MODEL,
        systemInstruction: system,
        generationConfig: { responseMimeType: "application/json", responseSchema: cloudSchema, temperature: 0 },
      },
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: "text", languages: ["en"] }],
          expectedOutputs: [{ type: "text", languages: ["en"] }],
          initialPrompts: [{ role: "system", content: [{ type: "text", value: system }] }],
        },
        promptOptions: { responseConstraint: schema },
      },
    } as any);

    const cloud = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: CLOUD_MODEL,
        systemInstruction: system,
        generationConfig: { responseMimeType: "application/json", responseSchema: cloudSchema, temperature: 0 },
      },
    } as any);

    // Self-check for glosses the model added beyond the dictionary (small models tend to
    // fill unknown words with unrelated signs). Runs on-device only; the cloud model is trusted more.
    const verifier = getGenerativeModel(ai, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: {
          expectedInputs: [{ type: "text", languages: ["en"] }],
          expectedOutputs: [{ type: "text", languages: ["en"] }],
        },
        promptOptions: { responseConstraint: Schema.object({ properties: { verdicts: Schema.array({ items: Schema.enumString({ enum: ["yes", "no"] }) }) } }) },
      },
    } as any);

    return { hybrid, cloud, verifier, index: buildIndex(v.signs), signs: v.signs, knobs };
  }));
}

// TİD grammar: time expressions open the sentence ("tomorrow mother sick hospital").
const TIME = new Set(["dun", "yarin", "gecmis", "pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi", "pazar", "bayram", "tatil"]);
export function timeFirst(g: string[]): string[] {
  return [...g.filter((x) => TIME.has(x)), ...g.filter((x) => !TIME.has(x))];
}

// Score-based language detection: English function words vs Turkish words/suffixes.
const EN_WORDS = new Set(("the a an is are was were be am i you he she it we they my your his her our their me him us them " +
  "to of in on at for with from and or but not no yes do does did have has had will would can could should " +
  "what where when why how who which this that these those there here hello hi thanks thank please sorry " +
  "need want go going come tired sick help call good bad").split(" "));
const TR_WORDS = new Set(("ben sen o biz siz onlar ve ile bir bu su ne nasil nerede neden kim var yok evet hayir " +
  "merhaba selam tesekkur ederim lutfen degil cok az daha cunku ama icin gibi kadar mi mu oldu olur " +
  "lazim gerek simdi bugun yarin dun ara anne baba kardes cocuk ogretmen doktor okul ev hastane eczane").split(" "));
const TR_SUFFIX = /(yor|yorum|iyor|uyor|dim|dum|dik|duk|tim|tum|dan|den|tan|ten|lar|ler|acak|ecek|mis|mus|nin|nun|si|su|im|um|am|em|i|u|a|e)$/;

export function detectLang(text: string): "tr" | "en" {
  if (/[çğıİöşü]/i.test(text)) return "tr";
  const w = fold(text).split(" ").filter(Boolean);
  let en = 0, tr = 0;
  for (const x of w) {
    if (EN_WORDS.has(x)) en += 1;
    if (TR_WORDS.has(x)) tr += 1;
    else if (!EN_WORDS.has(x) && x.length > 3 && TR_SUFFIX.test(x)) tr += 0.5;
  }
  return tr > en ? "tr" : "en";
}

function readCache(): Record<string, { glosses: string[]; unknown: string[] }> {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; }
}
function writeCache(key: string, val: { glosses: string[]; unknown: string[] }) {
  try { const c = readCache(); c[key] = val; localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch {}
}

type Hint = { pairs: { word: string; id: string }[]; unknown: string[] };

async function callModel(model: any, text: string, hint: Hint) {
  const prompt =
    `Sentence: ${text}\n` +
    `Dictionary matches (usually right; drop or replace one only if it is clearly wrong in this sentence, e.g. a typo or another meaning): ${hint.pairs.map((p) => `${p.word}→${p.id}`).join(", ") || "none"}\n` +
    `Unmatched words (map to the closest gloss only if the meaning fits, else leave out): ${hint.unknown.join(", ") || "none"}\n` +
    `Return the final gloss sequence in TİD order.`;
  const res = await model.generateContent(prompt);
  const parsed = JSON.parse(res.response.text());
  const src = String(res.response.inferenceSource ?? "").toLowerCase();
  return {
    glosses: (parsed.glosses ?? []) as string[],
    added: (parsed.added ?? []) as { word: string; gloss: string }[],
    source: (src.includes("device") ? "on_device" : "in_cloud") as Source,
  };
}

/** Ask Nano whether each (word → sign) pair really means the same thing; keep only confirmed pairs. */
async function verifyAdded(verifier: any, added: { word: string; gloss: string }[], meaning: Map<string, string>) {
  const cand = added.filter((a) => meaning.has(a?.gloss));
  if (!cand.length) return [];
  const lines = cand.map((a, i) => `${i + 1}. "${a.word}" → "${meaning.get(a.gloss)}"`).join("\n");
  try {
    const res = await verifier.generateContent(
      "For each numbered pair, answer yes if the English word on the left can reasonably be translated by the meaning " +
      "on the right (same thing, synonym, plural or other form). Answer no if the left word is misspelled, made up, " +
      "or means something else.\n" + lines + `\nReturn exactly ${cand.length} answers in 'verdicts', in order.`,
    );
    const v: string[] = JSON.parse(res.response.text()).verdicts ?? [];
    return cand.filter((_, i) => v[i] === "yes");
  } catch (e) {
    console.warn("[verify] self-check failed, dropping added glosses", e);
    return [];
  }
}

/** Call once after the first user interaction to load Nano before the first real translation. */
let warming: Promise<void> | null = null;
let cloudCalls = 0;
// When Gemini answers "too many requests" (free-tier rate limit), skip the cloud for a while
// instead of failing on every sentence. The dictionary answers in the meantime.
const COOLDOWN_MS = 30_000;
let cloudPausedUntil = 0;
const isRateLimit = (e: unknown) => /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(String((e as any)?.message ?? e));
export function warmUp(): Promise<void> {
  return (warming ??= doWarm());
}
// Must be triggered by a user interaction (click/keypress). Per Firebase docs, in PREFER_ON_DEVICE
// mode a request sent before the device model is ready silently falls back to the cloud.
export let deviceProgress = 0;
/** "available" | "downloadable" | "downloading" | "unavailable" (no Prompt API: Firefox, Edge, Chrome without the flag). */
export async function nanoStatus(): Promise<string> {
  try {
    const LM = (globalThis as any).LanguageModel;
    if (!LM?.availability) return "unavailable";
    return String(await LM.availability({
      expectedInputs: [{ type: "text", languages: ["en"] }],
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    }));
  } catch {
    return "unavailable";
  }
}

async function doWarm(): Promise<void> {
  try {
    const status = await nanoStatus();
    // No Nano in this browser: nothing to warm. (A warm-up prompt would just go to the cloud
    // and make the user's first real translation wait for it.)
    if (status === "unavailable") return;
    const { hybrid } = await init();
    if (status !== "available") {
      // Start the download in the background; requests use the cloud until it finishes.
      if (typeof hybrid.initializeDeviceModel === "function")
        hybrid.initializeDeviceModel((p: number) => { deviceProgress = p; }).catch(() => {});
      return;
    }
    if (typeof hybrid.initializeDeviceModel === "function") {
      await hybrid.initializeDeviceModel((p: number) => { deviceProgress = p; });
    }
    // First prompt loads Nano into memory so the user's first real request is fast.
    await hybrid.generateContent("Sentence: hello\nDictionary matches (usually right): hello→selam\nUnmatched words: none");
  } catch (e) {
    console.warn("[warmUp]", e);
  }
}

export async function translate(text: string, opts: { noCache?: boolean } = {}): Promise<TranslateResult> {
  const t0 = performance.now();
  const done = (r: Omit<TranslateResult, "ms">): TranslateResult => ({ ...r, ms: Math.round(performance.now() - t0) });

  // Cache first: instant, and never waits for the on-device model to load.
  const key = fold(text);
  const hit = opts.noCache ? undefined : readCache()[key];
  if (hit) return done({ ...hit, source: "cache", route: "seen before" });

  const { hybrid, cloud, verifier, index, signs, knobs } = await init();
  const valid = new Set(signs.map((s) => s.id));
  const lx = lexiconTranslate(text, index);
  // Keep model order, drop invalid ids, and re-insert any dictionary match the model dropped.
  const known = new Set(lx.pairs.map((p) => p.id));
  const unmatched = new Set(lx.unknown);
  // A gloss the dictionary did not find is kept only if the model names the unmatched sentence
  // word it comes from ("exhausted" → yorgun). Ungrounded extras are dropped.
  // enforce = re-insert dictionary matches the model dropped. Used for Nano (it tends to drop words);
  // the cloud model may overrule the dictionary (e.g. "kac" = how many, not kacmak).
  const clean = (g: string[], added: { word: string; gloss: string }[], enforce = true) => {
    const grounded = new Map<string, string>(); // gloss → word
    for (const a of added) {
      const w = fold(String(a?.word ?? ""));
      // the cloud (enforce=false) may also re-map a word the dictionary matched wrongly ("ayne": ayna → ayni)
      const eligible = unmatched.has(w) || (!enforce && lx.pairs.some((p) => p.word === w));
      if (valid.has(a?.gloss) && eligible) grounded.set(a.gloss, w);
    }
    const out = g.filter((x) => valid.has(x) && (known.has(x) || grounded.has(x)));
    if (enforce) {
      // Re-insert dictionary signs the model dropped, counting repeats ("brother … sister" → kardes twice).
      const need = new Map<string, number>();
      lx.pairs.forEach((p) => need.set(p.id, (need.get(p.id) ?? 0) + 1));
      lx.pairs.forEach((p, i) => {
        const have = out.filter((x) => x === p.id).length;
        if (have < need.get(p.id)!) out.splice(Math.min(i, out.length), 0, p.id);
      });
    }
    const used = new Set([...grounded].filter(([gl]) => out.includes(gl)).map(([, w]) => w));
    return { glosses: timeFirst(out), unknown: lx.unknown.filter((w) => !used.has(w)) };
  };


  const lang = detectLang(text);
  const words = key.split(" ").length;
  const cloudPaused = Date.now() < cloudPausedUntil;
  const online = navigator.onLine && hasCloudConfig && knobs.enableCloud && !cloudPaused;
  const deviceFriendly = lang === "en" && words <= knobs.maxDeviceWords;

  try {
    if (deviceFriendly) {
      if (warming) await warming; // only the on-device path waits for Nano to load
      const r = await callModel(hybrid, text, lx);
      let added = r.added;
      let checked = "";
      if (r.source === "on_device" && added.length) {
        const meaning = new Map(signs.map((x) => [x.id, x.en] as [string, string]));
        added = await verifyAdded(verifier, added, meaning);
        checked = ` · self-check kept ${added.length}/${r.added.length}`;
      }
      const out = clean(r.glosses, added, r.source === "on_device");
      writeCache(key, out);
      return done({ ...out, source: r.source, route: (r.source === "on_device" ? "short English → Nano" : "Nano unavailable → cloud") + checked });
    }
    if (online) {
      // Don't let a slow or failing cloud call keep the user waiting: after 7 s use the dictionary.
      // First cloud call of the session gets 15 s (cold start); later calls 7 s.
      const limit = cloudCalls++ === 0 ? 15000 : 7000;
      const r = await Promise.race([
        callModel(cloud, text, lx),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`cloud timeout (${limit / 1000} s)`)), limit)),
      ]);
      const out = clean(r.glosses, r.added, false);
      writeCache(key, out);
      return done({ ...out, source: "in_cloud", route: lang === "tr" ? "Turkish → cloud" : "long sentence → cloud" });
    }
  } catch (e) {
    if (isRateLimit(e)) cloudPausedUntil = Date.now() + COOLDOWN_MS;
    console.warn("[translate] model path failed, using lexicon", e);
  }
  const route = Date.now() < cloudPausedUntil ? "cloud busy (rate limit) → local lexicon"
    : !hasCloudConfig && navigator.onLine ? "no cloud config yet → local lexicon"
    : online ? "model error → local lexicon" : "offline → local lexicon";
  return done({ glosses: timeFirst(lx.glosses), unknown: lx.unknown, source: "local_lexicon", route });
}
