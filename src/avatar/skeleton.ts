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
  shoulderPad: 0.12,
  headX: 0.27,
  headY: 0.33,
  headEdge: 0.025,
  headLift: 0.06,
  eye: 0.035,
  mouth: 0.018,
  finger: 0.028,
  tip: 0.04,
};

const COL = {
  body: 0x6d8cf0,
  torso: 0x3b4f9a,
  head: 0xc7d2fe,
  headEdge: 0x6d8cf0,
  face: 0x1a1a2e,
  left: 0xff6b6b,
  leftHi: 0xffa3a3,
  right: 0x3ddc84,
  rightHi: 0x8ff0b8,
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
  finger: 8,
  tip: 9,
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

/** A flat capsule: a rectangle with round caps at both ends. */
class Capsule {
  private rect: THREE.Mesh;
  private capA: THREE.Mesh;
  private capB: THREE.Mesh;
  constructor(group: THREE.Group, mat: THREE.Material, order: number) {
    this.rect = new THREE.Mesh(RECT, mat);
    this.capA = new THREE.Mesh(DISC, mat);
    this.capB = new THREE.Mesh(DISC, mat);
    for (const m of [this.rect, this.capA, this.capB]) {
      m.renderOrder = order;
      m.frustumCulled = false;
      group.add(m);
    }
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
}

/** A filled polygon whose corners are updated every frame. */
class Poly {
  private pos: Float32Array;
  private geo = new THREE.BufferGeometry();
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
    const mesh = new THREE.Mesh(this.geo, mat);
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
}

class Hand {
  private palm: Poly;
  private bones: Capsule[] = [];
  private tips: THREE.Mesh[] = [];
  constructor(group: THREE.Group, color: number, highlight: number) {
    this.palm = new Poly(group, material(color, 0.45), ORDER.palm, PALM.length);
    const base = material(color),
      hi = material(highlight);
    HAND_BONES.forEach(([, j]) => {
      // thumb (1–4) and index finger (5–8) get the lighter tone
      this.bones.push(new Capsule(group, j <= 8 ? hi : base, ORDER.finger));
    });
    for (const t of FINGER_TIPS) {
      const m = new THREE.Mesh(DISC, t <= 8 ? hi : base);
      m.renderOrder = ORDER.tip;
      m.frustumCulled = false;
      group.add(m);
      this.tips.push(m);
    }
  }
  update(p: THREE.Vector2[], W: number) {
    this.palm.set(PALM.map((i) => p[i]));
    HAND_BONES.forEach(([i, j], k) =>
      this.bones[k].set(p[i], p[j], SIZE.finger * W),
    );
    FINGER_TIPS.forEach((t, k) => {
      this.tips[k].position.set(p[t].x, p[t].y, 0);
      this.tips[k].scale.setScalar(SIZE.tip * W);
    });
  }
}

export class SkeletonFigure {
  group = new THREE.Group();
  private opts: SkeletonOpts;
  private cx = 0;
  private cy = 0;
  private lastLeft: number[] | null = null;
  private lastRight: number[] | null = null;

  private pose = Array.from({ length: 33 }, () => new THREE.Vector2());
  private lh = Array.from({ length: 21 }, () => new THREE.Vector2());
  private rh = Array.from({ length: 21 }, () => new THREE.Vector2());

  private torso: Poly;
  private neck: Capsule;
  private headEdge: THREE.Mesh;
  private head: THREE.Mesh;
  private eyes: THREE.Mesh[];
  private mouth: Capsule;
  private arms: Capsule[];
  private leftHand: Hand;
  private rightHand: Hand;

  constructor(opts: SkeletonOpts = DEFAULT_SKELETON_OPTS) {
    this.opts = { ...opts };
    const g = this.group;
    const body = material(COL.body),
      face = material(COL.face);

    this.torso = new Poly(g, material(COL.torso, 0.55), ORDER.torso, 4);
    this.neck = new Capsule(g, body, ORDER.neck);

    this.headEdge = new THREE.Mesh(DISC, material(COL.headEdge));
    this.head = new THREE.Mesh(DISC, material(COL.head));
    this.headEdge.renderOrder = ORDER.headEdge;
    this.head.renderOrder = ORDER.head;
    this.eyes = [new THREE.Mesh(DISC, face), new THREE.Mesh(DISC, face)];
    for (const e of this.eyes) e.renderOrder = ORDER.face;
    for (const m of [this.headEdge, this.head, ...this.eyes]) {
      m.frustumCulled = false;
      g.add(m);
    }
    this.mouth = new Capsule(g, face, ORDER.face);

    this.arms = [0, 1, 2, 3].map(() => new Capsule(g, body, ORDER.arm));
    this.leftHand = new Hand(g, COL.left, COL.leftHi);
    this.rightHand = new Hand(g, COL.right, COL.rightHi);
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
    const W = P[11].distanceTo(P[12]) || 0.5;

    // Torso: shoulders pushed outward a bit so the arms grow out of the body.
    const out = new THREE.Vector2()
      .subVectors(P[11], P[12])
      .normalize()
      .multiplyScalar(SIZE.shoulderPad * W);
    this.torso.set([
      P[11].clone().add(out),
      P[12].clone().sub(out),
      P[24],
      P[23],
    ]);

    // Head: fixed-size oval just above the nose, so it never grows or shrinks.
    const hx = P[0].x,
      hy = P[0].y + SIZE.headLift * W;
    this.headEdge.position.set(hx, hy, 0);
    this.headEdge.scale.set(
      (SIZE.headX + SIZE.headEdge) * W,
      (SIZE.headY + SIZE.headEdge) * W,
      1,
    );
    this.head.position.set(hx, hy, 0);
    this.head.scale.set(SIZE.headX * W, SIZE.headY * W, 1);
    const shoulderMid = new THREE.Vector2()
      .addVectors(P[11], P[12])
      .multiplyScalar(0.5);
    this.neck.set(shoulderMid, new THREE.Vector2(hx, hy), SIZE.neck * W);

    // Face: eyes (pose 2, 5) and mouth (pose 9 → 10).
    [2, 5].forEach((i, k) => {
      this.eyes[k].position.set(P[i].x, P[i].y, 0);
      this.eyes[k].scale.setScalar(SIZE.eye * W);
    });
    this.mouth.set(P[9], P[10], SIZE.mouth * W);

    // Arms: thicker upper arm, slimmer forearm.
    this.arms[0].set(P[11], P[13], SIZE.upperArm * W);
    this.arms[1].set(P[13], P[15], SIZE.foreArm * W);
    this.arms[2].set(P[12], P[14], SIZE.upperArm * W);
    this.arms[3].set(P[14], P[16], SIZE.foreArm * W);

    this.leftHand.update(this.lh, W);
    this.rightHand.update(this.rh, W);
    this.group.visible = true;
  }

  setVisible(b: boolean) {
    this.group.visible = b;
  }
  setOpts(o: Partial<SkeletonOpts>) {
    Object.assign(this.opts, o);
  }
}
