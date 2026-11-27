// TİD skeleton player — trims rest frames, anchors hands to wrists,
// normalizes body size/tilt per clip, and blends signs with eased transitions.
import * as THREE from "three";
import { SkeletonFigure, DEFAULT_SKELETON_OPTS } from "./skeleton";
import { getSign, loadVocab, loadSignData } from "../vocab";

type Frame = number[];
interface Step {
  frame: Frame;
  sign: number;
  id: string;
}
interface Clip {
  frames: Frame[];
  rest: Frame;
}

const FPS = 30;
const MAX_DT = 0.05; // never advance more than 1/20 s per screen frame
const IDLE_FPS = 15; // idle animation runs at a low frame rate to free the GPU
const LEFT = 99,
  RIGHT = 162; // hand blocks in the 225-float frame
const ACTIVE_LEVEL = 0.5; // wrist above 50% of shoulder→hip = active
const PAD = 1; // frames kept around the active part
const RUN = 3; // a part counts as active only after 3 active frames in a row
const STILL = 0.012; // wrist movement per frame (in shoulder-widths) below which a frame is "still"
const HOLD = 4; // still frames kept at each end, so a sign's final hold stays visible
const MIN_BLEND = 8,
  MAX_BLEND = 13; // transition length range (frames)
const INTRO_BLEND = 8; // current pose → first sign
const OUTRO_BLEND = 10; // last sign → resting pose
const HIP_DROP = 1.35; // hips sit this many shoulder-widths below the shoulders
const HIP_HALF = 0.39; // half hip width, in shoulder-widths

const HAND_LEN = 0.28; // wrist → middle-finger base, in shoulder-widths
const HAND_MAX = 0.5; // longest drawn wrist → middle-fingertip length, in shoulder-widths

// ---------- helpers ----------

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Undetected hand: all 21 points collapse to ~one spot. */
function handBad(f: Frame, base: number): boolean {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < 21; i++) {
    const x = f[base + i * 3],
      y = f[base + i * 3 + 1];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return maxX - minX < 0.05 && maxY - minY < 0.05;
}

// ---------- cleaning steps (run once per clip) ----------

/** Replace bad hand frames with the nearest good hand SHAPE (forward, then backward). */
function fillHands(frames: Frame[]): void {
  for (const base of [LEFT, RIGHT]) {
    let last: number[] | null = null;
    for (const f of frames) {
      if (handBad(f, base)) {
        if (last) f.splice(base, 63, ...last);
      } else last = f.slice(base, base + 63);
    }
    last = null;
    for (let i = frames.length - 1; i >= 0; i--) {
      const f = frames[i];
      if (handBad(f, base)) {
        if (last) f.splice(base, 63, ...last);
      } else last = f.slice(base, base + 63);
    }
  }
}

/** Move each hand so its wrist (hand point 0) sits exactly on the body's wrist. */
function anchorHands(frames: Frame[]): void {
  let same = 0,
    swapped = 0;
  const d = (f: Frame, a: number, b: number) =>
    Math.hypot(f[a] - f[b], f[a + 1] - f[b + 1]);
  for (const f of frames) {
    same += d(f, LEFT, 45) + d(f, RIGHT, 48);
    swapped += d(f, LEFT, 48) + d(f, RIGHT, 45);
  }
  const pairs: [number, number][] =
    same <= swapped
      ? [
          [LEFT, 45],
          [RIGHT, 48],
        ]
      : [
          [LEFT, 48],
          [RIGHT, 45],
        ];
  for (const f of frames) {
    for (const [base, wrist] of pairs) {
      const dx = f[wrist] - f[base],
        dy = f[wrist + 1] - f[base + 1];
      for (let i = 0; i < 21; i++) {
        f[base + i * 3] += dx;
        f[base + i * 3 + 1] += dy;
      }
    }
  }
}

/** Same shoulder width and level shoulders for every clip; hips fixed under the shoulders.
 *  Returns the shoulder width used, so later clips can match the first one. */
function normalizeClip(frames: Frame[], refWidth: number | null): number {
  const cx: number[] = [],
    cy: number[] = [],
    w: number[] = [],
    ang: number[] = [];
  for (const f of frames) {
    cx.push((f[33] + f[36]) / 2);
    cy.push((f[34] + f[37]) / 2);
    w.push(Math.hypot(f[36] - f[33], f[37] - f[34]));
    let a = Math.atan2(f[37] - f[34], f[36] - f[33]);
    if (a > Math.PI / 2) a -= Math.PI; // shoulder line points either way:
    if (a < -Math.PI / 2) a += Math.PI; // keep only the tilt from horizontal
    ang.push(a);
  }
  const mx = median(cx),
    my = median(cy),
    width = median(w),
    tilt = median(ang);
  const target = refWidth ?? width;
  const s = target / width,
    c = Math.cos(-tilt),
    sn = Math.sin(-tilt);
  for (const f of frames) {
    for (let k = 0; k < 75; k++) {
      const x = f[k * 3] - mx,
        y = f[k * 3 + 1] - my;
      f[k * 3] = (x * c - y * sn) * s;
      f[k * 3 + 1] = (x * sn + y * c) * s;
      f[k * 3 + 2] *= s;
    }
  }

  // Hips (pose 23, 24): rigidly placed under the shoulders, level, fixed width.
  for (const f of frames) {
    const sx = (f[33] + f[36]) / 2,
      sy = (f[34] + f[37]) / 2;
    const side = Math.sign(f[33] - sx) || 1; // which side pose 11 (and so 23) is on
    f[69] = sx + side * HIP_HALF * target;
    f[72] = sx - side * HIP_HALF * target;
    f[70] = f[73] = sy + HIP_DROP * target;
  }
  return target;
}

/** Same hand size in every clip (3D, capped), plus a per-frame limit so a hand
 *  pointing straight down or mid-transition never turns into a giant rake. */
function scaleHands(frames: Frame[], width: number): void {
  const scaleAround = (f: Frame, base: number, k: number) => {
    const wx = f[base],
      wy = f[base + 1],
      wz = f[base + 2];
    for (let i = 1; i < 21; i++) {
      f[base + i * 3] = wx + (f[base + i * 3] - wx) * k;
      f[base + i * 3 + 1] = wy + (f[base + i * 3 + 1] - wy) * k;
      f[base + i * 3 + 2] = wz + (f[base + i * 3 + 2] - wz) * k;
    }
  };
  for (const base of [LEFT, RIGHT]) {
    const lens = frames.map((f) =>
      Math.hypot(
        f[base + 27] - f[base],
        f[base + 28] - f[base + 1],
        f[base + 29] - f[base + 2],
      ),
    );
    const m = median(lens);
    if (m) {
      const k = Math.min(1.1, Math.max(0.8, (HAND_LEN * width) / m));
      for (const f of frames) scaleAround(f, base, k);
    }
    const cap = HAND_MAX * width;
    for (const f of frames) {
      const len = Math.hypot(
        f[base + 36] - f[base],
        f[base + 37] - f[base + 1],
      ); // wrist → point 12
      if (len > cap) scaleAround(f, base, cap / len);
    }
  }
}

/** Face points (pose 0–10) missing for a frame → borrow the nearest good frame's face. */
function fillFace(frames: Frame[], width: number): void {
  const good = (f: Frame) =>
    f[1] < -0.25 * width && Math.abs(f[0]) < 0.6 * width;
  let last: number[] | null = null;
  for (const f of frames) {
    if (!good(f)) {
      if (last) f.splice(0, 33, ...last);
    } else last = f.slice(0, 33);
  }
  last = null;
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (!good(f)) {
      if (last) f.splice(0, 33, ...last);
    } else last = f.slice(0, 33);
  }
}

/** Active = at least one wrist raised above the middle of the torso (y grows DOWNWARD). */
function isActive(f: Frame): boolean {
  const shoulderY = (f[34] + f[37]) / 2;
  const hipY = (f[70] + f[73]) / 2;
  const limit = shoulderY + ACTIVE_LEVEL * (hipY - shoulderY);
  return f[46] < limit || f[49] < limit;
}

/** Cut resting frames (hands low) at both ends; single noisy frames are ignored. */
function trimRest(frames: Frame[]): Frame[] {
  const act = frames.map(isActive);
  const runAt = (i: number) => {
    for (let k = 0; k < RUN; k++) if (!act[i + k]) return false;
    return true;
  };
  let first = -1;
  for (let i = 0; i + RUN <= frames.length; i++)
    if (runAt(i)) {
      first = i;
      break;
    }
  if (first < 0) return frames;
  let last = first;
  for (let i = frames.length - RUN; i >= first; i--)
    if (runAt(i)) {
      last = i + RUN - 1;
      break;
    }
  return frames.slice(
    Math.max(0, first - PAD),
    Math.min(frames.length, last + PAD + 1),
  );
}

/** Cut frames at both ends where the hands are raised but not moving. */
function trimStill(frames: Frame[], width: number): Frame[] {
  if (frames.length < 8) return frames;
  const speed = frames.map((f, i) => {
    if (i === 0) return 0;
    const p = frames[i - 1];
    return (
      (Math.hypot(f[45] - p[45], f[46] - p[46]) +
        Math.hypot(f[48] - p[48], f[49] - p[49])) /
      width
    );
  });
  const first = speed.findIndex((s) => s > STILL);
  let last = -1;
  for (let i = speed.length - 1; i >= 0; i--)
    if (speed[i] > STILL) {
      last = i;
      break;
    }
  if (first < 0 || last <= first) return frames;
  const out = frames.slice(
    Math.max(0, first - HOLD),
    Math.min(frames.length, last + HOLD + 1),
  );
  // Safety: a slow sign must never be cut down to a blip.
  return out.length >= Math.max(15, frames.length * 0.5) ? out : frames;
}

/** Longer transition when the wrists have farther to travel. */
function blendLength(a: Frame, b: Frame, width: number): number {
  const travel =
    (Math.hypot(b[45] - a[45], b[46] - a[46]) +
      Math.hypot(b[48] - a[48], b[49] - a[49])) /
    2;
  return Math.round(
    Math.min(MAX_BLEND, Math.max(MIN_BLEND, MIN_BLEND + (travel / width) * 3)),
  );
}

function blend(a: Frame, b: Frame, n: number): Frame[] {
  const out: Frame[] = [];
  for (let k = 1; k <= n; k++) {
    const t = ease(k / (n + 1));
    out.push(a.map((v, i) => v + (b[i] - v) * t));
  }
  return out;
}

/** One shoulder width for the whole vocabulary, so every sentence is drawn at the same size. */
let globalWidthP: Promise<number> | null = null;
function globalShoulderWidth(): Promise<number> {
  return (globalWidthP ??= (async () => {
    const [v, data] = await Promise.all([loadVocab(), loadSignData()]);
    const n = data.length / v.dims,
      ws: number[] = [];
    for (let i = 0; i < n; i += 4) {
      const o = i * v.dims;
      const w = Math.hypot(
        data[o + 36] - data[o + 33],
        data[o + 37] - data[o + 34],
      );
      if (w > 0) ws.push(w);
    }
    return median(ws);
  })());
}

async function loadRaw(id: string): Promise<Frame[] | null> {
  const data = await getSign(id);
  if (!data) return null;
  const dims = 225,
    n = data.length / dims;
  const frames: Frame[] = [];
  for (let i = 0; i < n; i++)
    frames.push(Array.from(data.subarray(i * dims, (i + 1) * dims)));
  return frames;
}

// ---------- player ----------

export function createPlayer(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 1.3, 2.2);
  camera.lookAt(0, 1.3, 0);

  // Auto-framing, in shoulder-widths: from above the head down to just below the
  // resting hands, wide enough for both arms. Tweak these to zoom in or out.
  const FRAME_TOP = 1.3, FRAME_BOTTOM = 2.05, FRAME_SIDE = 1.15, FRAME_MARGIN = 1.04;
  let bodyW = 0;
  const frame = () => {
    if (!bodyW) return;
    const W = bodyW * DEFAULT_SKELETON_OPTS.scale, y0 = DEFAULT_SKELETON_OPTS.yOffset;
    const top = y0 + FRAME_TOP * W, bottom = y0 - FRAME_BOTTOM * W;
    const cy = (top + bottom) / 2, halfH = (top - bottom) / 2, halfW = FRAME_SIDE * W;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const d = Math.max(halfH / t, halfW / (t * camera.aspect)) * FRAME_MARGIN;
    camera.position.set(0, cy, d);
    camera.lookAt(0, cy, 0);
  };

  const figure = new SkeletonFigure();
  scene.add(figure.group);

  let needsRender = true; // draw only when something changed (saves GPU for Gemini Nano)

  const resize = () => {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frame();
    needsRender = true;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  let timeline: Step[] = [];
  let pos = 0,
    speed = 1,
    lastTime = 0,
    lastSign = -1;
  let runId = 0; // bumped by every play/stop; stale loads check it and give up
  let shown: Frame | null = null;
  let onSignCb: ((id: string, i: number) => void) | undefined;
  let done: (() => void) | null = null;

  const show = (f: Frame) => {
    figure.update(f);
    shown = f;
    needsRender = true;
  };
  const finish = () => {
    timeline = [];
    const d = done;
    done = null;
    d?.();
  };

  let idleAcc = 0, nextBlink = 0, blinkUntil = 0;

  const loop = (t: number) => {
    requestAnimationFrame(loop);
    const rawDt = lastTime ? (t - lastTime) / 1000 : 0;
    const dt = Math.min(rawDt, MAX_DT);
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
    } else if (shown) {
      // Idle: slow breathing and a blink every 3–5 s, drawn at only 15 fps.
      idleAcc += rawDt;
      if (idleAcc >= 1 / IDLE_FPS) {
        idleAcc = 0;
        const now = t / 1000;
        if (!nextBlink) nextBlink = now + 3 + Math.random() * 2;
        if (now >= nextBlink) { blinkUntil = now + 0.15; nextBlink = now + 3 + Math.random() * 2; }
        figure.setIdle(Math.sin((now * 2 * Math.PI) / 4), now < blinkUntil);
        needsRender = true;
      }
    }
    if (needsRender) {
      renderer.render(scene, camera);
      needsRender = false;
    }
  };
  requestAnimationFrame(loop);
  // Show a calm resting figure right away, so the canvas is never empty on load.
  (async () => {
    const refWidth = await globalShoulderWidth();
    const frames = await loadRaw("selam");
    if (!frames || shown || runId) return;   // a sign already started playing
    fillHands(frames);
    anchorHands(frames);
    normalizeClip(frames, refWidth);
    scaleHands(frames, refWidth);
    fillFace(frames, refWidth);
    figure.setOpts({ bodyWidth: refWidth });
    if (bodyW !== refWidth) { bodyW = refWidth; frame(); }
    show(frames[frames.length - 1]);          // the recording's own resting pose
  })();

  function stop() {
    runId++; // also cancels any playSequence still loading
    finish();
  }

  function setSpeed(x: number) {
    speed = x;
  }

  async function playSequence(
    glosses: string[],
    onSign?: (id: string, i: number) => void,
  ) {
    stop();
    const run = runId;
    const refWidth = await globalShoulderWidth();
    if (run !== runId) return; // a newer call (or stop) came in while loading
    const raws = await Promise.all(glosses.map(loadRaw));
    if (run !== runId) return;
    figure.setOpts({ bodyWidth: refWidth });
    if (bodyW !== refWidth) { bodyW = refWidth; frame(); }

    const clips: (Clip | null)[] = raws.map((frames) => {
      if (!frames) {
        return null;
      }
      fillHands(frames);
      anchorHands(frames);
      normalizeClip(frames, refWidth);
      scaleHands(frames, refWidth);
      fillFace(frames, refWidth);
      const afterRest = trimRest(frames);
      const afterStill = trimStill(afterRest, refWidth);
      return { frames: afterStill, rest: frames[frames.length - 1] };
    });

    const steps: Step[] = [];
    let prev: Frame | null = shown;
    let rest: Frame | null = null;
    clips.forEach((clip, i) => {
      if (!clip || clip.frames.length === 0) return;
      const first = clip.frames[0];
      if (prev) {
        const n =
          steps.length === 0 ? INTRO_BLEND : blendLength(prev, first, refWidth);
        for (const f of blend(prev, first, n))
          steps.push({ frame: f, sign: -1, id: "" });
      }
      for (const f of clip.frames)
        steps.push({ frame: f, sign: i, id: glosses[i] });
      prev = clip.frames[clip.frames.length - 1];
      rest = clip.rest;
    });
    if (!steps.length) return;

    // Ease back down into the last recording's natural resting pose.
    if (prev && rest) {
      for (const f of blend(prev, rest, OUTRO_BLEND))
        steps.push({ frame: f, sign: -1, id: "" });
      steps.push({ frame: rest, sign: -1, id: "" });
    }

    figure.setIdle(0, false); // no breathing offset while signing
    onSignCb = onSign;
    lastSign = -1;
    pos = 0;
    timeline = steps;
    return new Promise<void>((resolve) => {
      done = resolve;
    });
  }

  return { playSequence, stop, setSpeed };
}
