/**
 * SkeletonFigure — stylized 2D figure drawn straight from landmark frames.
 * Layout: 225 = 75 kp × 3 → [0:99] pose(33) · [99:162] left hand(21) · [162:225] right hand(21)
 * Coords are shoulder-centered, image y-DOWN.
 * Authors: Ram Ismail, Muhammet Ay
 */
import * as THREE from "three";

export const HAND_BONES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [0, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [0, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];
const FINGER_TIPS = [4, 8, 12, 16, 20];
const PALM = [0, 1, 5, 9, 13, 17]; // outline of the palm (fan from the wrist)

export interface SkeletonOpts {
  scale: number;
  yOffset: number;
  flipX: number;
  bodyWidth?: number;
}
export const DEFAULT_SKELETON_OPTS: SkeletonOpts = {
  scale: 1.6,
  yOffset: 1.3,
  flipX: 1,
};

// Sizes are fractions of the shoulder width (W), so the figure keeps its proportions.
const SIZE = {
  upperArm: 0.11,
  foreArm: 0.09,
  neck: 0.13,
  shoulderPad: 0.08,
  shoulderRound: 0.13,
  hipHalf: 0.39,
  hipDrop: 1.35,
  headX: 0.27,
  headY: 0.33,
  headEdge: 0.025,
  headLift: 0.06,
  headRise: 0.5, // resting head height above the shoulder line
  headFollow: 0.35, // how much the head follows the real recording (0 = fixed, 1 = raw)
  eye: 0.035,
  brow: 0.012,
  browWidth: 0.045,
  browLift: 0.075,
  mouth: 0.016,
  smile: 0.025,
  finger: 0.028,
  fingerEdge: 0.018,
  tip: 0.045,
  faceEyeX: 0.1,
  faceEyeY: 0.04,
  faceMouthY: 0.14,
  faceMouthHalf: 0.07,
  widthSmooth: 0.08, // how fast the figure's size follows the recording (0–1)
  relaxFrom: 0.7, // hand starts relaxing when the wrist is this far down (0 = shoulders, 1 = hips)
  relaxAmount: 0.5, // how much the fingers fold toward the palm when fully relaxed
  handScale: 1.3, // hands drawn larger: handshape carries most of the meaning
};

const COL = {
  body: 0x7c8cf8,
  torso: 0x3d4a9e,
  head: 0xf3ead8,
  headEdge: 0x7c8cf8,
  face: 0x2b2d42,
  left: 0xffb4a2,
  leftHi: 0xffd6c9,
  leftEdge: 0x9c4f3f,
  right: 0x9ad9e8,
  rightHi: 0xcdeff6,
  rightEdge: 0x2f6f7f,
};

// Draw order (higher = on top). Everything is "transparent" so this order is respected.
const ORDER = {
  torso: 1,
  neck: 2,
  headEdge: 3,
  head: 4,
  face: 5,
  arm: 6,
  palm: 7,
  fingerEdge: 8,
  finger: 9,
  tip: 10,
};

const material = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

const RECT = new THREE.PlaneGeometry(1, 1);
const DISC = new THREE.CircleGeometry(1, 24);

function disc(
  group: THREE.Group,
  mat: THREE.Material,
  order: number,
): THREE.Mesh {
  const m = new THREE.Mesh(DISC, mat);
  m.renderOrder = order;
  m.frustumCulled = false;
  group.add(m);
  return m;
}

/** A flat capsule: a rectangle with round caps at both ends. */
class Capsule {
  private rect: THREE.Mesh;
  private capA: THREE.Mesh;
  private capB: THREE.Mesh;
  constructor(group: THREE.Group, mat: THREE.Material, order: number) {
    this.rect = new THREE.Mesh(RECT, mat);
    this.rect.renderOrder = order;
    this.rect.frustumCulled = false;
    group.add(this.rect);
    this.capA = disc(group, mat, order);
    this.capB = disc(group, mat, order);
  }
  set(a: THREE.Vector2, b: THREE.Vector2, r: number) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1e-6;
    this.rect.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    this.rect.rotation.z = Math.atan2(dy, dx);
    this.rect.scale.set(len, 2 * r, 1);
    this.capA.position.set(a.x, a.y, 0);
    this.capA.scale.setScalar(r);
    this.capB.position.set(b.x, b.y, 0);
    this.capB.scale.setScalar(r);
  }
  setOrder(o: number) {
    this.rect.renderOrder = this.capA.renderOrder = this.capB.renderOrder = o;
  }
}

/** A filled polygon whose corners are updated every frame. */
class Poly {
  private pos: Float32Array;
  private geo = new THREE.BufferGeometry();
  private mesh: THREE.Mesh;
  constructor(
    group: THREE.Group,
    mat: THREE.Material,
    order: number,
    corners: number,
  ) {
    this.pos = new Float32Array(corners * 3);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let i = 1; i < corners - 1; i++) idx.push(0, i, i + 1); // triangle fan
    this.geo.setIndex(idx);
    const mesh = (this.mesh = new THREE.Mesh(this.geo, mat));
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  set(points: THREE.Vector2[]) {
    points.forEach((p, i) => {
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = 0;
    });
    this.geo.attributes.position.needsUpdate = true;
  }
  setOrder(o: number) {
    this.mesh.renderOrder = o;
  }
}

class Hand {
  private palm: Poly;
  private edges: Capsule[] = [];
  private bones: Capsule[] = [];
  private tips: THREE.Mesh[] = [];
  constructor(
    group: THREE.Group,
    color: number,
    highlight: number,
    edge: number,
  ) {
    this.palm = new Poly(group, material(color, 0.6), ORDER.palm, PALM.length);
    const base = material(color),
      hi = material(highlight),
      dark = material(edge);
    HAND_BONES.forEach(([, j]) => {
      this.edges.push(new Capsule(group, dark, ORDER.fingerEdge));
      // thumb (1–4) and index finger (5–8) get the lighter tone
      this.bones.push(new Capsule(group, j <= 8 ? hi : base, ORDER.finger));
    });
    for (const t of FINGER_TIPS) this.tips.push(disc(group, hi, ORDER.tip));
  }
  update(p: THREE.Vector2[], W: number) {
    this.palm.set(PALM.map((i) => p[i]));
    HAND_BONES.forEach(([i, j], k) => {
      this.edges[k].set(p[i], p[j], (SIZE.finger + SIZE.fingerEdge) * W);
      this.bones[k].set(p[i], p[j], SIZE.finger * W);
    });
    FINGER_TIPS.forEach((t, k) => {
      this.tips[k].position.set(p[t].x, p[t].y, 0);
      this.tips[k].scale.setScalar(SIZE.tip * W);
    });
  }
  /** The front hand is drawn on top of the back hand. */
  setFront(front: boolean) {
    const k = front ? 4 : 0;
    this.palm.setOrder(ORDER.palm + k);
    this.edges.forEach((e) => e.setOrder(ORDER.fingerEdge + k));
    this.bones.forEach((b) => b.setOrder(ORDER.finger + k));
    this.tips.forEach((t) => (t.renderOrder = ORDER.tip + k));
  }
}

export class SkeletonFigure {
  group = new THREE.Group();
  private opts: SkeletonOpts;
  private cx = 0;
  private cy = 0;
  private Ws = 0; // smoothed shoulder width
  private leftInFront = false;
  private eyeR = 0;
  private lastLeft: number[] | null = null;
  private lastRight: number[] | null = null;

  private pose = Array.from({ length: 33 }, () => new THREE.Vector2());
  private lh = Array.from({ length: 21 }, () => new THREE.Vector2());
  private rh = Array.from({ length: 21 }, () => new THREE.Vector2());

  private torso: Poly;
  private shoulderBar: Capsule;
  private neck: Capsule;
  private headEdge: THREE.Mesh;
  private head: THREE.Mesh;
  private eyes: THREE.Mesh[];
  private brows: Capsule[];
  private mouth: Capsule[];
  private arms: Capsule[];
  private leftHand: Hand;
  private rightHand: Hand;

  constructor(opts: SkeletonOpts = DEFAULT_SKELETON_OPTS) {
    this.opts = { ...opts };
    const g = this.group;
    const body = material(COL.body),
      face = material(COL.face),
      torso = material(COL.torso);

    this.torso = new Poly(g, torso, ORDER.torso, 4);
    this.shoulderBar = new Capsule(g, torso, ORDER.torso);
    this.neck = new Capsule(g, body, ORDER.neck);
    this.headEdge = disc(g, material(COL.headEdge), ORDER.headEdge);
    this.head = disc(g, material(COL.head), ORDER.head);
    this.eyes = [disc(g, face, ORDER.face), disc(g, face, ORDER.face)];
    this.brows = [
      new Capsule(g, face, ORDER.face),
      new Capsule(g, face, ORDER.face),
    ];
    this.mouth = [
      new Capsule(g, face, ORDER.face),
      new Capsule(g, face, ORDER.face),
    ];
    // upper arms share the torso color (sleeves), forearms are the lighter body color
    this.arms = [torso, body, torso, body].map(
      (m) => new Capsule(g, m, ORDER.arm),
    );
    this.leftHand = new Hand(g, COL.left, COL.leftHi, COL.leftEdge);
    this.rightHand = new Hand(g, COL.right, COL.rightHi, COL.rightEdge);
    this.group.visible = false; // until the first update()
  }

  private toWorld(flat: ArrayLike<number>, o: number, out: THREE.Vector2) {
    out.set(
      (flat[o] - this.cx) * this.opts.scale * this.opts.flipX,
      -(flat[o + 1] - this.cy) * this.opts.scale + this.opts.yOffset, // image y-down → world y-up
    );
  }

  private static handDegenerate(flat: number[], base: number): boolean {
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (let i = 0; i < 21; i++) {
      const x = flat[base + i * 3],
        y = flat[base + i * 3 + 1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return maxX - minX < 0.05 && maxY - minY < 0.05;
  }

  update(flat: number[]) {
    // Safety net: hold the last good hand if one is still missing.
    const leftBad = SkeletonFigure.handDegenerate(flat, 99);
    const rightBad = SkeletonFigure.handDegenerate(flat, 162);
    if ((leftBad && this.lastLeft) || (rightBad && this.lastRight)) {
      flat = flat.slice();
      if (leftBad && this.lastLeft) flat.splice(99, 63, ...this.lastLeft);
      if (rightBad && this.lastRight) flat.splice(162, 63, ...this.lastRight);
    }
    if (!leftBad) this.lastLeft = flat.slice(99, 162);
    if (!rightBad) this.lastRight = flat.slice(162, 225);

    this.cx = (flat[33] + flat[36]) / 2;
    this.cy = (flat[34] + flat[37]) / 2;
    this.pose.forEach((v, i) => this.toWorld(flat, i * 3, v));
    this.lh.forEach((v, i) => this.toWorld(flat, 99 + i * 3, v));
    this.rh.forEach((v, i) => this.toWorld(flat, 162 + i * 3, v));

    const P = this.pose;
    const rawW = P[11].distanceTo(P[12]) || 0.5;
    this.Ws = this.Ws ? this.Ws + (rawW - this.Ws) * SIZE.widthSmooth : rawW;
    // Fixed body size when the player gives one; otherwise follow the recording smoothly.
    const W = this.opts.bodyWidth
      ? this.opts.bodyWidth * this.opts.scale
      : this.Ws;
    const mid = new THREE.Vector2()
      .addVectors(P[11], P[12])
      .multiplyScalar(0.5);
    const V = (x: number, y: number) => new THREE.Vector2(x, y);

    // Bigger hands, scaled around the wrist.
    for (const h of [this.lh, this.rh])
      for (let i = 1; i < 21; i++) h[i].sub(h[0]).multiplyScalar(SIZE.handScale).add(h[0]);

    // A hand hanging low is shown relaxed: fingers folded toward the palm (no rakes or loops).
    for (const h of [this.lh, this.rh]) {
      const depth = (mid.y - h[0].y) / (SIZE.hipDrop * W);
      const t = Math.min(1, Math.max(0, (depth - SIZE.relaxFrom) / 0.2));
      if (!t) continue;
      const c = new THREE.Vector2();
      for (const i of [0, 5, 9, 13, 17]) c.add(h[i]);
      c.multiplyScalar(1 / 5);
      const k = 1 - SIZE.relaxAmount * t;
      for (let i = 1; i < 21; i++)
        h[i].set(c.x + (h[i].x - c.x) * k, c.y + (h[i].y - c.y) * k);
    }

    // Torso: always upright, hips straight under the shoulders; rounded shoulder tops.
    const side = Math.sign(P[11].x - mid.x) || 1; // which side pose 11 is on
    const out = new THREE.Vector2()
      .subVectors(P[11], P[12])
      .normalize()
      .multiplyScalar(SIZE.shoulderPad * W);
    const hipY = mid.y - SIZE.hipDrop * W;
    this.torso.set([
      P[11].clone().add(out),
      P[12].clone().sub(out),
      V(mid.x - side * SIZE.hipHalf * W, hipY),
      V(mid.x + side * SIZE.hipHalf * W, hipY),
    ]);
    // One rounded band across the shoulders, same thickness as the sleeves: no bumps.
    this.shoulderBar.set(P[11], P[12], SIZE.upperArm * W);

    // Head: mostly anchored above the shoulders (stable neck), partly following the recording.
    const actual = V(P[0].x, P[0].y + SIZE.headLift * W);
    const anchor = V(mid.x, mid.y + SIZE.headRise * W);
    const head = anchor.clone().lerp(actual, SIZE.headFollow);
    this.headEdge.position.set(head.x, head.y, 0);
    this.headEdge.scale.set(
      (SIZE.headX + SIZE.headEdge) * W,
      (SIZE.headY + SIZE.headEdge) * W,
      1,
    );
    this.head.position.set(head.x, head.y, 0);
    this.head.scale.set(SIZE.headX * W, SIZE.headY * W, 1);
    this.neck.set(mid, head, SIZE.neck * W);

    // Face: fixed spots inside the head, so it never twists or squashes.
    [-1, 1].forEach((s, k) => {
      const ex = head.x + s * SIZE.faceEyeX * W,
        ey = head.y + SIZE.faceEyeY * W;
      this.eyes[k].position.set(ex, ey, 0);
      this.eyes[k].scale.setScalar(SIZE.eye * W);
      this.eyeR = SIZE.eye * W;
      const by = ey + SIZE.browLift * W,
        bw = SIZE.browWidth * W;
      this.brows[k].set(V(ex - bw, by), V(ex + bw, by), SIZE.brow * W);
    });
    const my = head.y - SIZE.faceMouthY * W,
      mh = SIZE.faceMouthHalf * W;
    const mm = V(head.x, my - SIZE.smile * W);
    this.mouth[0].set(V(head.x - mh, my), mm, SIZE.mouth * W);
    this.mouth[1].set(mm, V(head.x + mh, my), SIZE.mouth * W);

    // Arms: thicker upper arm, slimmer forearm.
    this.arms[0].set(P[11], P[13], SIZE.upperArm * W);
    this.arms[1].set(P[13], P[15], SIZE.foreArm * W);
    this.arms[2].set(P[12], P[14], SIZE.upperArm * W);
    this.arms[3].set(P[14], P[16], SIZE.foreArm * W);

    this.leftHand.update(this.lh, W);
    this.rightHand.update(this.rh, W);
    // Depth: the hand closer to the camera (smaller MediaPipe z) is drawn on top.
    // A small margin keeps the hands from flickering when they are at the same depth.
    const lw =
      this.lh[0].distanceTo(P[15]) < this.lh[0].distanceTo(P[16]) ? 15 : 16;
    const rw = lw === 15 ? 16 : 15;
    const dz = flat[rw * 3 + 2] - flat[lw * 3 + 2]; // > 0 means the left hand is closer
    const margin = 0.1 * (this.opts.bodyWidth ?? 0.3);
    if (dz > margin) this.leftInFront = true;
    else if (dz < -margin) this.leftInFront = false;
    this.leftHand.setFront(this.leftInFront);
    this.rightHand.setFront(!this.leftInFront);
    this.group.visible = true;
  }

  /** Idle life: breath (−1…1) gently lifts the upper body; blink closes the eyes. */
  setIdle(breath: number, blink: boolean) {
    const W = (this.opts.bodyWidth ?? 0.3) * this.opts.scale;
    const pivot = this.opts.yOffset - SIZE.hipDrop * W;   // hips stay in place
    const s = 1 + 0.008 * breath;
    this.group.scale.y = s;
    this.group.position.y = pivot * (1 - s);
    for (const e of this.eyes) e.scale.set(this.eyeR, blink ? this.eyeR * 0.12 : this.eyeR, 1);
  }

  setVisible(b: boolean) {
    this.group.visible = b;
  }
  setOpts(o: Partial<SkeletonOpts>) {
    Object.assign(this.opts, o);
  }
}
