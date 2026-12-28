import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * A footballer for the penalty scene, built in code. A pose is a handful of points in the
 * world (pelvis, neck, head, hands, feet); elbows and knees are worked out, and every part is
 * stretched between its points. So a keeper in the air is exactly the body the game counted.
 */
export type V = THREE.Vector3;
export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export interface Pose {
  pelvis: V;
  neck: V;
  head: V;
  handL: V;
  handR: V;
  footL: V;
  footR: V;
  /** Where the chest looks. */
  face: V;
}

export const PARTS = [
  'pelvis',
  'neck',
  'head',
  'handL',
  'handR',
  'footL',
  'footR',
  'face',
] as const;

export function blend(a: Pose, b: Pose, k: number): Pose {
  const out = {} as Pose;
  for (const p of PARTS) out[p] = a[p].clone().lerp(b[p], k);
  return out;
}

export interface Look {
  shirt: string;
  dark: string;
  hair: string;
  number: number;
  gloves: boolean;
}

const SKIN = '#eebd92';
const UP = v(0, 1, 0);

const cyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1);
const taper = new THREE.CylinderGeometry(1, 0.78, 1, 14, 1);
const ball = new THREE.SphereGeometry(1, 18, 14);

function numberTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.font = '900 104px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.strokeText(String(n), 64, 70);
  g.fillStyle = '#fff';
  g.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Figure {
  readonly group = new THREE.Group();
  private readonly own: Array<{ dispose(): void }> = [];
  private readonly torso = new THREE.Group();
  private readonly hips: THREE.Mesh;
  private readonly skull = new THREE.Group();
  private readonly bones: Record<string, THREE.Mesh> = {};
  private readonly m = new THREE.Matrix4();

  constructor(look: Look) {
    const mat = (color: string, roughness = 0.62) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness });
      this.own.push(m);
      return m;
    };
    const shirt = mat(look.shirt);
    const dark = mat(look.dark);
    const white = mat('#f4f6ff');
    const skin = mat(SKIN, 0.7);
    const hair = mat(look.hair, 0.8);
    const boot = mat('#17132b', 0.35);
    const glove = look.gloves ? mat('#ffe03a', 0.5) : skin;
    const shorts = look.gloves ? dark : white;

    const add = (name: string, geo: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = true;
      this.bones[name] = mesh;
      this.group.add(mesh);
    };
    const chest = new RoundedBoxGeometry(0.46, 0.62, 0.27, 5, 0.12);
    const hipGeo = new RoundedBoxGeometry(0.4, 0.27, 0.28, 4, 0.1);
    this.own.push(chest, hipGeo);
    const body = new THREE.Mesh(chest, shirt);
    body.castShadow = true;
    body.receiveShadow = true;
    this.torso.add(body);
    // A white stripe on the front, the number on the back.
    const stripeGeo = new THREE.PlaneGeometry(0.07, 0.5);
    const front = new THREE.Mesh(stripeGeo, white);
    front.position.set(0, 0, 0.138);
    const tex = numberTexture(look.number);
    const numMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.95 });
    const numGeo = new THREE.PlaneGeometry(0.34, 0.34);
    const back = new THREE.Mesh(numGeo, numMat);
    back.rotation.y = Math.PI;
    back.position.set(0, 0.06, -0.139);
    this.own.push(stripeGeo, tex, numMat, numGeo);
    this.torso.add(front, back);
    this.hips = new THREE.Mesh(hipGeo, shorts);
    this.hips.castShadow = true;
    this.group.add(this.torso, this.hips, this.skull);

    // The head: a face with eyes, brows and a smile, ears and hair.
    const head = new THREE.Mesh(ball, skin);
    head.scale.set(0.15, 0.172, 0.155);
    head.castShadow = true;
    const capGeo = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    const cap = new THREE.Mesh(capGeo, hair);
    cap.scale.set(0.163, 0.186, 0.17);
    cap.rotation.x = -0.42;
    cap.position.y = 0.012;
    cap.castShadow = true;
    this.own.push(capGeo);
    this.skull.add(head, cap);
    const eye = mat('#1d1230', 0.2);
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(ball, eye);
      e.scale.set(0.02, 0.028, 0.012);
      e.position.set(s * 0.055, 0.005, 0.146);
      const ear = new THREE.Mesh(ball, skin);
      ear.scale.set(0.025, 0.04, 0.03);
      ear.position.set(s * 0.15, 0, 0);
      const brow = new THREE.Mesh(ball, hair);
      brow.scale.set(0.034, 0.009, 0.012);
      brow.position.set(s * 0.056, 0.05, 0.143);
      this.skull.add(e, ear, brow);
    }
    const smileGeo = new THREE.TorusGeometry(0.036, 0.008, 6, 14, Math.PI);
    const smile = new THREE.Mesh(smileGeo, eye);
    smile.rotation.z = Math.PI;
    smile.position.set(0, -0.055, 0.142);
    this.own.push(smileGeo);
    this.skull.add(smile);

    add('neck', cyl, skin);
    for (const s of ['L', 'R']) {
      add(`upArm${s}`, taper, shirt);
      add(`shoulder${s}`, ball, shirt);
      add(`foreArm${s}`, taper, look.gloves ? shirt : skin);
      add(`elbow${s}`, ball, look.gloves ? shirt : skin);
      add(`hand${s}`, ball, glove);
      add(`thigh${s}`, taper, look.gloves ? dark : skin);
      add(`leg${s}`, taper, shorts);
      add(`knee${s}`, ball, skin);
      add(`shin${s}`, taper, shirt);
      add(`boot${s}`, ball, boot);
    }
  }

  private bone(name: string, a: V, b: V, r: number) {
    const mesh = this.bones[name];
    const d = b.clone().sub(a);
    const len = d.length() || 0.001;
    mesh.position.copy(a).addScaledVector(d, 0.5);
    // The wide end of a part is at `a`.
    mesh.quaternion.setFromUnitVectors(UP, d.multiplyScalar(-1 / len));
    mesh.scale.set(r, len, r);
  }

  private dot(name: string, at: V, r: number) {
    this.bones[name].position.copy(at);
    this.bones[name].scale.setScalar(r);
  }

  /** The joint between `a` and `c`, bent toward `way`. */
  private bend(a: V, c: V, l1: number, l2: number, way: V): V {
    const d = c.clone().sub(a);
    const len = d.length() || 0.001;
    d.multiplyScalar(1 / len);
    const reach = Math.min(len, (l1 + l2) * 0.999);
    const along = (l1 * l1 - l2 * l2 + reach * reach) / (2 * reach);
    const up = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = way.clone().addScaledVector(d, -way.dot(d));
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
    side.normalize();
    // Stretched further than the bones: the joint stays in the middle.
    return a
      .clone()
      .addScaledVector(d, len > reach ? len / 2 : along)
      .addScaledVector(side, up);
  }

  set(p: Pose) {
    const up = p.neck.clone().sub(p.pelvis).normalize();
    const right = p.face.clone().cross(up);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const front = up.clone().cross(right).normalize();
    // The model looks to +z, so its x is the figure's left.
    const left = right.clone().negate();
    this.m.makeBasis(left, up, front);
    this.torso.quaternion.setFromRotationMatrix(this.m);
    this.torso.position.copy(p.neck).addScaledVector(up, -0.27);
    this.hips.quaternion.copy(this.torso.quaternion);
    this.hips.position.copy(p.pelvis);
    this.skull.position.copy(p.head);
    this.skull.quaternion.copy(this.torso.quaternion);
    this.bone('neck', p.head, p.neck, 0.062);
    for (const s of ['L', 'R'] as const) {
      const k = s === 'R' ? 1 : -1;
      const shoulder = p.neck
        .clone()
        .addScaledVector(up, -0.06)
        .addScaledVector(right, k * 0.23);
      const hand = s === 'R' ? p.handR : p.handL;
      const elbowWay = right
        .clone()
        .multiplyScalar(k)
        .addScaledVector(front, -0.7)
        .addScaledVector(UP, -0.5);
      const elbow = this.bend(shoulder, hand, 0.3, 0.3, elbowWay);
      this.dot(`shoulder${s}`, shoulder, 0.092);
      this.bone(`upArm${s}`, shoulder, elbow, 0.088);
      this.dot(`elbow${s}`, elbow, 0.062);
      this.bone(`foreArm${s}`, elbow, hand, 0.06);
      this.dot(
        `hand${s}`,
        hand,
        this.bones.handL.material === this.bones.neck.material ? 0.068 : 0.112,
      );
      const hip = p.pelvis
        .clone()
        .addScaledVector(right, k * 0.11)
        .addScaledVector(up, -0.06);
      const foot = s === 'R' ? p.footR : p.footL;
      const knee = this.bend(hip, foot, 0.44, 0.44, front);
      this.bone(`thigh${s}`, hip, knee, 0.094);
      this.bone(`leg${s}`, hip, hip.clone().lerp(knee, 0.6), 0.122);
      this.dot(`knee${s}`, knee, 0.075);
      this.bone(`shin${s}`, knee, foot, 0.082);
      const boot = this.bones[`boot${s}`];
      boot.position.copy(foot).addScaledVector(front, 0.055);
      boot.quaternion.copy(this.torso.quaternion);
      boot.scale.set(0.068, 0.062, 0.145);
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const o of this.own) o.dispose();
  }
}
