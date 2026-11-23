// TİD skeleton player — trims rest frames, anchors hands to wrists,
// normalizes body size/tilt per clip, and blends signs with eased transitions.
import * as THREE from "three";
import { SkeletonFigure } from "./skeleton";
import { getSign } from "../vocab";

type Frame = number[];
interface Step { frame: Frame; sign: number; id: string }

const FPS = 30;
const LEFT = 99, RIGHT = 162;        // hand blocks in the 225-float frame
const ACTIVE_LEVEL = 0.5;            // wrist above 50% of shoulder→hip = active
const PAD = 1;                       // frames kept around the active part
const MIN_BLEND = 8, MAX_BLEND = 13; // transition length range (frames)
const INTRO_BLEND = 8;               // blend from the current pose into the first sign

// ---------- helpers ----------

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Undetected hand: all 21 points collapse to ~one spot. */
function handBad(f: Frame, base: number): boolean {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < 21; i++) {
    const x = f[base + i * 3], y = f[base + i * 3 + 1];
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return maxX - minX < 0.05 && maxY - minY < 0.05;
}

// ---------- cleaning steps (run once per clip) ----------

/** Replace bad hand frames with the nearest good hand SHAPE (forward, then backward). */
function fillHands(frames: Frame[]): void {
  for (const base of [LEFT, RIGHT]) {
    let last: number[] | null = null;
    for (const f of frames) {
      if (handBad(f, base)) { if (last) f.splice(base, 63, ...last); }
      else last = f.slice(base, base + 63);
    }
    last = null;
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i];
      if (handBad(f, base)) { if (last) f.splice(base, 63, ...last); }
      else last = f.slice(base, base + 63);
    }
  }
}

/** Move each hand so its wrist (hand point 0) sits exactly on the body's wrist.
 *  This is what stops copied hands from floating away from the arm. */
function anchorHands(frames: Frame[]): void {
  // Find which pose wrist (15 or 16) belongs to which hand block.
  let same = 0, swapped = 0;
  const d = (f: Frame, a: number, b: number) => Math.hypot(f[a] - f[b], f[a + 1] - f[b + 1]);
  for (const f of frames) {
    same += d(f, LEFT, 45) + d(f, RIGHT, 48);
    swapped += d(f, LEFT, 48) + d(f, RIGHT, 45);
  }
  const pairs: [number, number][] = same <= swapped ? [[LEFT, 45], [RIGHT, 48]] : [[LEFT, 48], [RIGHT, 45]];
  for (const f of frames) {
    for (const [base, wrist] of pairs) {
      const dx = f[wrist] - f[base], dy = f[wrist + 1] - f[base + 1];
      for (let i = 0; i < 21; i++) { f[base + i * 3] += dx; f[base + i * 3 + 1] += dy; }
    }
  }
}

/** Give every clip the same shoulder width and level shoulders.
 *  Returns the shoulder width used, so later clips can match the first one. */
function normalizeClip(frames: Frame[], refWidth: number | null): number {
  const cx: number[] = [], cy: number[] = [], w: number[] = [], ang: number[] = [];
  for (const f of frames) {
    cx.push((f[33] + f[36]) / 2);
    cy.push((f[34] + f[37]) / 2);
    w.push(Math.hypot(f[36] - f[33], f[37] - f[34]));
    let a = Math.atan2(f[37] - f[34], f[36] - f[33]);
    if (a > Math.PI / 2) a -= Math.PI;               // shoulder line points either way:
    if (a < -Math.PI / 2) a += Math.PI;              // keep only the tilt from horizontal
    ang.push(a);
  }
  const mx = median(cx), my = median(cy), width = median(w), tilt = median(ang);
  const target = refWidth ?? width;
  const s = target / width, c = Math.cos(-tilt), sn = Math.sin(-tilt);
  for (const f of frames) {
    for (let k = 0; k < 75; k++) {
      const x = f[k * 3] - mx, y = f[k * 3 + 1] - my;
      f[k * 3] = (x * c - y * sn) * s;
      f[k * 3 + 1] = (x * sn + y * c) * s;
      f[k * 3 + 2] *= s;
    }
  }
  return target;
}

/** Active = at least one wrist raised above the middle of the torso (y grows DOWNWARD). */
function isActive(f: Frame): boolean {
  const shoulderY = (f[34] + f[37]) / 2;   // pose 11, 12
  const hipY = (f[70] + f[73]) / 2;        // pose 23, 24
  const limit = shoulderY + ACTIVE_LEVEL * (hipY - shoulderY);
  return f[46] < limit || f[49] < limit;   // wrists 15, 16
}

function trimRest(frames: Frame[]): Frame[] {
  const first = frames.findIndex(isActive);
  if (first < 0) return frames;            // never active: keep everything
  let last = frames.length - 1;
  while (last > first && !isActive(frames[last])) last--;
  return frames.slice(Math.max(0, first - PAD), Math.min(frames.length, last + PAD + 1));
}

/** Longer transition when the wrists have farther to travel. */
function blendLength(a: Frame, b: Frame, width: number): number {
  const travel = (Math.hypot(b[45] - a[45], b[46] - a[46]) + Math.hypot(b[48] - a[48], b[49] - a[49])) / 2;
  return Math.round(Math.min(MAX_BLEND, Math.max(MIN_BLEND, MIN_BLEND + (travel / width) * 3)));
}

function blend(a: Frame, b: Frame, n: number): Frame[] {
  const out: Frame[] = [];
  for (let k = 1; k <= n; k++) {
    const t = ease(k / (n + 1));
    out.push(a.map((v, i) => v + (b[i] - v) * t));
  }
  return out;
}

async function loadRaw(id: string): Promise<Frame[] | null> {
  const data = await getSign(id);
  if (!data) return null;
  const dims = 225, n = data.length / dims;
  const frames: Frame[] = [];
  for (let i = 0; i < n; i++) frames.push(Array.from(data.subarray(i * dims, (i + 1) * dims)));
  return frames;
}

// ---------- player ----------

export function createPlayer(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();

  // Framing: shoulders sit at y = 1.3 (SkeletonFigure yOffset); focus on the upper body.
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 1.3, 2.2);
  camera.lookAt(0, 1.3, 0);

  const figure = new SkeletonFigure();
  scene.add(figure.group);

  const resize = () => {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  let timeline: Step[] = [];
  let pos = 0, speed = 1, lastTime = 0, lastSign = -1;
  let shown: Frame | null = null;            // last frame on screen (for the intro blend)
  let onSignCb: ((id: string, i: number) => void) | undefined;
  let done: (() => void) | null = null;

  const show = (f: Frame) => { figure.update(f); shown = f; };
  const finish = () => { timeline = []; const d = done; done = null; d?.(); };

  const loop = (t: number) => {
    requestAnimationFrame(loop);
    const dt = lastTime ? (t - lastTime) / 1000 : 0;
    lastTime = t;
    if (timeline.length) {
      pos += dt * FPS * speed;
      const i = Math.floor(pos);
      if (i >= timeline.length) {
        show(timeline[timeline.length - 1].frame);
        finish();
      } else {
        const step = timeline[i];
        show(step.frame);
        if (step.sign >= 0 && step.sign !== lastSign) {
          lastSign = step.sign;
          onSignCb?.(step.id, step.sign);
        }
      }
    }
    renderer.render(scene, camera);
  };
  requestAnimationFrame(loop);

  return {
    async playSequence(glosses: string[], onSign?: (id: string, i: number) => void) {
      this.stop();
      const raws = await Promise.all(glosses.map(loadRaw));

      // Clean each clip; the first known clip sets the shoulder width for the rest.
      let refWidth: number | null = null;
      const clips = raws.map((frames) => {
        if (!frames) return null;
        fillHands(frames);
        anchorHands(frames);
        refWidth = normalizeClip(frames, refWidth);
        return trimRest(frames);
      });

      const steps: Step[] = [];
      let prev: Frame | null = shown;
      clips.forEach((clip, i) => {
        if (!clip || clip.length === 0) return;     // unknown gloss: skip
        if (prev) {
          const n = steps.length === 0 ? INTRO_BLEND : blendLength(prev, clip[0], refWidth!);
          for (const f of blend(prev, clip[0], n)) steps.push({ frame: f, sign: -1, id: "" });
        }
        for (const f of clip) steps.push({ frame: f, sign: i, id: glosses[i] });
        prev = clip[clip.length - 1];
      });
      if (!steps.length) return;

      onSignCb = onSign;
      lastSign = -1;
      pos = 0;
      timeline = steps;
      return new Promise<void>((resolve) => { done = resolve; });
    },
    stop() { finish(); },
    setSpeed(x: number) { speed = x; },
  };
}