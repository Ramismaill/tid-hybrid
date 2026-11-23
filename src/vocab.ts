// Loads the 226-sign TİD vocabulary and landmark data (public/data/*).
// signs.bin = float16, [sign][frame 64][225] (pose33 | leftHand21 | rightHand21, xyz).

export interface SignEntry { id: string; index: number; tr: string; en: string }
export interface Vocab { frames: number; dims: number; fps: number; signs: SignEntry[] }

let vocabP: Promise<Vocab> | null = null;
let signsP: Promise<Float16Array> | null = null;

export function loadVocab(): Promise<Vocab> {
  return (vocabP ??= fetch("/data/vocab.json").then((r) => r.json()));
}

export function loadSignData(): Promise<Float16Array> {
  return (signsP ??= fetch("/data/signs.bin")
    .then((r) => r.arrayBuffer())
    .then((b) => new Float16Array(b)));
}

/** Landmarks for one gloss id: Float16Array of length frames*dims, or null if unknown. */
export async function getSign(id: string): Promise<Float16Array | null> {
  const [v, data] = await Promise.all([loadVocab(), loadSignData()]);
  const e = v.signs.find((s) => s.id === id);
  if (!e) return null;
  const n = v.frames * v.dims;
  return data.subarray(e.index * n, (e.index + 1) * n);
}
