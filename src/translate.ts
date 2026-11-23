// Hybrid text → TİD gloss translation.
//
// Routing (the "hybrid" story):
//   1. Cache hit (earlier cloud/device result)        → instant, works offline
//   2. Short English  → Gemini Nano on-device (PREFER_ON_DEVICE, falls back to cloud)
//   3. Turkish or long/complex input, online           → Gemini in the cloud
//      (Nano's supported output languages exclude Turkish)
//   4. Offline + Turkish/long, or all models failed    → local lexicon (no model)
//
// Every model call is constrained to the 226 gloss ids via a JSON schema,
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

const CACHE_KEY = "tid-cache-v1";

let ready: Promise<{ hybrid: any; cloud: any; index: Map<string, string>; signs: SignEntry[]; knobs: Knobs }> | null = null;

function init() {
  return (ready ??= Promise.all([loadVocab(), loadKnobs()]).then(([v, knobs]) => {
    const CLOUD_MODEL = knobs.cloudModel;
    const ids = v.signs.map((s) => s.id);
    const schema = Schema.object({
      properties: {
        glosses: Schema.array({ items: Schema.enumString({ enum: ids }) }),
        unknown: Schema.array({ items: Schema.string() }),
      },
    });
    // Cloud Gemini rejects a 226-value enum ("too much branching"), so the cloud gets plain strings.
    // Safety is unchanged: the gloss list is in the system prompt and clean() drops any invalid id.
    const cloudSchema = Schema.object({
      properties: {
        glosses: Schema.array({ items: Schema.string() }),
        unknown: Schema.array({ items: Schema.string() }),
      },
    });
    const lexicon = v.signs.map((s) => `${s.id}: ${s.en}`).join("\n");
    const system =
      "You translate sentences into Turkish Sign Language (TİD) gloss sequences.\n" +
      "Rules: use ONLY gloss ids from the list. TİD drops articles, auxiliaries and most suffixes; " +
      "keep content words in a natural TİD order (time, subject, object, verb; question words last). " +
      "Map synonyms to the closest gloss (e.g. 'hi' → selam, 'mom' → anne). " +
      "Put meaningful words that have no gloss into 'unknown'.\n\nGLOSSES:\n" + lexicon;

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

    return { hybrid, cloud, index: buildIndex(v.signs), signs: v.signs, knobs };
  }));
}

// TİD grammar: time expressions open the sentence ("tomorrow mother sick hospital").
const TIME = new Set(["dun", "yarin", "gecmis", "pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi", "pazar", "bayram", "tatil"]);
export function timeFirst(g: string[]): string[] {
  return [...g.filter((x) => TIME.has(x)), ...g.filter((x) => !TIME.has(x))];
}

export function detectLang(text: string): "tr" | "en" {
  if (/[çğıİöşü]/i.test(text)) return "tr";
  const w = fold(text).split(" ");
  const TR = ["ben", "sen", "biz", "siz", "ve", "bir", "bu", "ne", "nasil", "nerede", "var", "yok", "evet", "hayir", "merhaba", "selam", "iyi"];
  return w.filter((x) => TR.includes(x)).length >= Math.max(1, w.length / 3) ? "tr" : "en";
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
    `Dictionary matches (trust these): ${hint.pairs.map((p) => `${p.word}→${p.id}`).join(", ") || "none"}\n` +
    `Unmatched words (map to the closest gloss if the meaning fits, else put in unknown): ${hint.unknown.join(", ") || "none"}\n` +
    `Return the final gloss sequence in TİD order.`;
  const res = await model.generateContent(prompt);
  const parsed = JSON.parse(res.response.text());
  const src = String(res.response.inferenceSource ?? "").toLowerCase();
  return {
    glosses: (parsed.glosses ?? []) as string[],
    unknown: (parsed.unknown ?? []) as string[],
    source: (src.includes("device") ? "on_device" : "in_cloud") as Source,
  };
}

/** Call once after the first user interaction to load Nano before the first real translation. */
let warming: Promise<void> | null = null;
export function warmUp(): Promise<void> {
  return (warming ??= doWarm());
}
// Must be triggered by a user interaction (click/keypress). Per Firebase docs, in PREFER_ON_DEVICE
// mode a request sent before the device model is ready silently falls back to the cloud.
export let deviceProgress = 0;
async function doWarm(): Promise<void> {
  try {
    const { hybrid } = await init();
    if (typeof hybrid.initializeDeviceModel === "function") {
      await hybrid.initializeDeviceModel((p: number) => { deviceProgress = p; });
    }
    // First prompt loads Nano into memory so the user's first real request is fast.
    await hybrid.generateContent("Sentence: hello\nDictionary matches (trust these): hello→selam\nUnmatched words: none");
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

  const { hybrid, cloud, index, signs, knobs } = await init();
  const valid = new Set(signs.map((s) => s.id));
  const lx = lexiconTranslate(text, index);
  // Keep model order, drop invalid ids, and re-insert any dictionary match the model dropped.
  const clean = (g: string[]) => {
    const out = g.filter((x) => valid.has(x));
    lx.pairs.forEach((p, i) => { if (!out.includes(p.id)) out.splice(Math.min(i, out.length), 0, p.id); });
    return timeFirst(out);
  };


  const lang = detectLang(text);
  const words = key.split(" ").length;
  const online = navigator.onLine && hasCloudConfig && knobs.enableCloud;
  const deviceFriendly = lang === "en" && words <= knobs.maxDeviceWords;

  try {
    if (deviceFriendly) {
      if (warming) await warming; // only the on-device path waits for Nano to load
      const r = await callModel(hybrid, text, lx);
      const out = { glosses: clean(r.glosses), unknown: r.unknown };
      writeCache(key, out);
      return done({ ...out, source: r.source, route: r.source === "on_device" ? "short English → Nano" : "Nano unavailable → cloud" });
    }
    if (online) {
      const r = await callModel(cloud, text, lx);
      const out = { glosses: clean(r.glosses), unknown: r.unknown };
      writeCache(key, out);
      return done({ ...out, source: "in_cloud", route: lang === "tr" ? "Turkish → cloud" : "long sentence → cloud" });
    }
  } catch (e) {
    console.warn("[translate] model path failed, using lexicon", e);
  }
  const route = !hasCloudConfig && navigator.onLine ? "no cloud config yet → local lexicon"
    : online ? "model error → local lexicon" : "offline → local lexicon";
  return done({ glosses: timeFirst(lx.glosses), unknown: lx.unknown, source: "local_lexicon", route });
}
