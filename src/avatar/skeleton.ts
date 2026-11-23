/**
 * SkeletonFigure — renders raw landmark frames DIRECTLY in 3D (no retargeting).
 * Layout: 225 = 75 kp × 3 → [0:99] pose(33) · [99:162] left hand(21) · [162:225] right hand(21)
 * Coords are shoulder-centered, image y-DOWN, range ~[-1,1].
 * Authors: Ram Ismail, Muhammet Ay
 */
import * as THREE from "three";

const POSE_BONES: [number, number][] = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [0, 11],
  [0, 12],
];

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

const POSE_JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24];

export interface SkeletonOpts {
  scale: number;
  yOffset: number;
  zScale: number;
  flipX: number;
}
export const DEFAULT_SKELETON_OPTS: SkeletonOpts = {
  scale: 1.6,
  yOffset: 1.3,
  zScale: 0,
  flipX: 1,
};

const COL_POSE = new THREE.Color(0x5b8def);
const COL_LEFT = new THREE.Color(0xe24a4a);
const COL_RIGHT = new THREE.Color(0x3fb950);

export class SkeletonFigure {
  group = new THREE.Group();
  private opts: SkeletonOpts;
  private joints: THREE.InstancedMesh;
  private lines: THREE.LineSegments;
  private linePos: Float32Array;
  private headCircle: THREE.LineLoop;
  private dummy = new THREE.Object3D();
  private _a = new THREE.Vector3();
  private _b = new THREE.Vector3();
  private cx = 0;
  private cy = 0;
  private lastLeft: number[] | null = null;
  private lastRight: number[] | null = null;

  constructor(opts: SkeletonOpts = DEFAULT_SKELETON_OPTS) {
    this.opts = { ...opts };

    const jointCount = POSE_JOINTS.length + 21 + 21;
    const sphere = new THREE.SphereGeometry(1, 10, 10);
    const jmat = new THREE.MeshBasicMaterial();
    this.joints = new THREE.InstancedMesh(sphere, jmat, jointCount);
    this.joints.frustumCulled = false;
    let idx = 0;
    for (let i = 0; i < POSE_JOINTS.length; i++)
      this.joints.setColorAt(idx++, COL_POSE);
    for (let i = 0; i < 21; i++) this.joints.setColorAt(idx++, COL_LEFT);
    for (let i = 0; i < 21; i++) this.joints.setColorAt(idx++, COL_RIGHT);
    if (this.joints.instanceColor) this.joints.instanceColor.needsUpdate = true;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < jointCount; i++)
      this.joints.setMatrixAt(i, this.dummy.matrix);
    this.joints.instanceMatrix.needsUpdate = true;
    this.group.add(this.joints);

    const segCount = POSE_BONES.length + HAND_BONES.length * 2;
    this.linePos = new Float32Array(segCount * 2 * 3);
    const lcol = new Float32Array(segCount * 2 * 3);
    let c = 0;
    const pushCol = (col: THREE.Color) => {
      for (let k = 0; k < 2; k++) {
        lcol[c++] = col.r;
        lcol[c++] = col.g;
        lcol[c++] = col.b;
      }
    };
    for (let i = 0; i < POSE_BONES.length; i++) pushCol(COL_POSE);
    for (let i = 0; i < HAND_BONES.length; i++) pushCol(COL_LEFT);
    for (let i = 0; i < HAND_BONES.length; i++) pushCol(COL_RIGHT);
    const lgeo = new THREE.BufferGeometry();
    lgeo.setAttribute("position", new THREE.BufferAttribute(this.linePos, 3));
    lgeo.setAttribute("color", new THREE.BufferAttribute(lcol, 3));
    this.lines = new THREE.LineSegments(
      lgeo,
      new THREE.LineBasicMaterial({ vertexColors: true }),
    );
    this.lines.frustumCulled = false;
    this.group.add(this.lines);

    const circlePts = Array.from({ length: 48 }, (_, i) => {
      const t = (i / 48) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(t), Math.sin(t), 0);
    });
    this.headCircle = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(circlePts),
      new THREE.LineBasicMaterial({ color: COL_POSE }),
    );
    this.headCircle.visible = false;
    this.group.add(this.headCircle);
  }

  private map(flat: number[], base: number, i: number, out: THREE.Vector3) {
    const o = base + i * 3;
    out.set(
      (flat[o] - this.cx) * this.opts.scale * this.opts.flipX,
      -(flat[o + 1] - this.cy) * this.opts.scale + this.opts.yOffset,
      -flat[o + 2] * this.opts.scale * this.opts.zScale,
    );
  }

  private setJoint(i: number, v: THREE.Vector3, radius: number) {
    this.dummy.position.copy(v);
    this.dummy.scale.setScalar(radius);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.updateMatrix();
    this.joints.setMatrixAt(i, this.dummy.matrix);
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

    const v = this._a;
    let ji = 0;
    for (const p of POSE_JOINTS) {
      this.map(flat, 0, p, v);
      this.setJoint(ji++, v, 0.022);
    }
    for (let h = 0; h < 21; h++) {
      this.map(flat, 99, h, v);
      this.setJoint(ji++, v, 0.011);
    }
    for (let h = 0; h < 21; h++) {
      this.map(flat, 162, h, v);
      this.setJoint(ji++, v, 0.011);
    }
    this.joints.instanceMatrix.needsUpdate = true;

    let li = 0;
    const a = this._a,
      b = this._b;
    const seg = (base: number, i: number, j: number) => {
      this.map(flat, base, i, a);
      this.map(flat, base, j, b);
      this.linePos[li++] = a.x;
      this.linePos[li++] = a.y;
      this.linePos[li++] = a.z;
      this.linePos[li++] = b.x;
      this.linePos[li++] = b.y;
      this.linePos[li++] = b.z;
    };
    for (const [i, j] of POSE_BONES) seg(0, i, j);
    for (const [i, j] of HAND_BONES) seg(99, i, j);
    for (const [i, j] of HAND_BONES) seg(162, i, j);
    (
      this.lines.geometry.getAttribute("position") as THREE.BufferAttribute
    ).needsUpdate = true;

    const r = 0.075 * this.opts.scale;
    this.map(flat, 0, 0, v);
    this.headCircle.position.set(v.x, v.y + r * 0.45, v.z);
    this.headCircle.scale.setScalar(r);
    this.headCircle.visible = true;
  }

  setVisible(b: boolean) {
    this.group.visible = b;
  }
  setOpts(o: Partial<SkeletonOpts>) {
    Object.assign(this.opts, o);
  }
}
