'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PEN, PEN_METER_MS } from '@/lib/economy/config';
import { GOAL_H, GOAL_HALF, keeperPose, PEN_BALL_R, powerAt } from '@/lib/games/soccer/penalty';
import type { PenResult, PublicSoccerWorld } from '@/lib/protocol';
import { fitFov } from '@/components/ui/fitFov';
import { watchSize } from '@/components/ui/watchSize';
import { soundManager } from '@/lib/sound';
import { shade, uiFont } from '../fx2d';
import { TEAM_COLOR } from '../teamColor';
import { Figure, v } from './figure';
import { arriveMs, ballAt, caught, ease, keeperAt, shooterAt, SPOT_Z } from './moves';

/**
 * A penalty in three dimensions, from behind the shooter: the run-up, the ball in the air with
 * the camera after it, the dive, the net that swells, and a cut to whoever is happy. Every
 * picture is a function of the host's clock and the state (`moves.ts`), and everything here is
 * drawn in code: no models, no pictures.
 */

export type LivePens = NonNullable<PublicSoccerWorld['pens']>;

interface Props {
  /** The newest state (30 times a second, without a React render). */
  read: () => LivePens | null;
  colorOf: (id: string) => string;
  numberOf: (id: string) => number;
  /** The ball got there. */
  onArrive: (turn: number, result: PenResult) => void;
  /** No WebGL here. */
  onFail: () => void;
}

function tex(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function grassTexture() {
  // 40 × 40 metres; the goal line is at 28 m from the top... of the picture's far side.
  const S = 2048;
  const m = S / 40;
  return tex(S, S, (g) => {
    for (let i = 0; i < 20; i++) {
      g.fillStyle = i % 2 ? '#2f9e48' : '#288f41';
      g.fillRect(0, i * 2 * m, S, 2 * m);
    }
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 60000; i++) {
      g.fillStyle = i % 2 ? 'rgba(0,50,10,0.11)' : 'rgba(210,255,150,0.08)';
      g.fillRect(rnd() * S, rnd() * S, 2, 5);
    }
    const line = 28 * m - 16 * m;
    g.strokeStyle = 'rgba(255,255,255,0.92)';
    g.lineWidth = 0.12 * m;
    g.beginPath();
    g.moveTo(0, line);
    g.lineTo(S, line);
    g.stroke();
    g.strokeRect(S / 2 - 5.4 * m, line, 10.8 * m, 4 * m);
    g.strokeRect(S / 2 - 10.5 * m, line, 21 * m, 12.4 * m);
    g.beginPath();
    g.arc(S / 2, line + SPOT_Z * m, 6.4 * m, Math.PI * 0.27, Math.PI * 0.73);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(S / 2, line + SPOT_Z * m, 0.13 * m, 0, Math.PI * 2);
    g.fill();
  });
}

/** One of the three layers of fans: each bobs on its own. */
function crowdTexture(layer: number) {
  let seed = 17 + layer * 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const W = 2048;
  const H = 512;
  const r = 15;
  return tex(W, H, (g) => {
    for (let row = 0; row < 14; row++) {
      if (row % 3 !== layer) continue;
      for (let x = rnd() * r; x < W; x += r * (2.1 + rnd() * 0.8)) {
        const y = r * 1.6 + row * r * 2.3;
        const red = x < W / 2 ? rnd() < 0.85 : rnd() < 0.15;
        const k = -0.62 + row * 0.03 + rnd() * 0.16;
        g.fillStyle = shade(rnd() < 0.86 ? TEAM_COLOR[red ? 'red' : 'blue'] : '#f1f1f7', k);
        g.beginPath();
        g.roundRect(x - r, y + r * 0.4, r * 2, r * 2.8, r * 0.7);
        g.fill();
        if (rnd() < 0.3) {
          g.strokeStyle = g.fillStyle;
          g.lineWidth = r * 0.5;
          g.beginPath();
          g.moveTo(x - r * 0.8, y + r);
          g.lineTo(x - r * 1.2, y - r * 1.2);
          g.moveTo(x + r * 0.8, y + r);
          g.lineTo(x + r * 1.2, y - r * 1.2);
          g.stroke();
        }
        g.fillStyle = shade(
          ['#f1c597', '#c98a5b', '#8a5a3a', '#ffdcb8'][Math.floor(rnd() * 4)],
          k + 0.1,
        );
        g.beginPath();
        g.arc(x, y, r * 0.74, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = shade(
          ['#2a1a12', '#5b3218', '#e0b050', '#1a1a22'][Math.floor(rnd() * 4)],
          -0.4,
        );
        g.beginPath();
        g.arc(x, y - r * 0.12, r * 0.76, Math.PI, Math.PI * 2);
        g.fill();
      }
    }
  });
}

const softDot = () =>
  tex(64, 64, (g) => {
    const s = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    s.addColorStop(0, 'rgba(255,255,255,1)');
    s.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, 64, 64);
  });

/** Bits that fly out of a place and fall: positions are a function of the time since. */
class Burst {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: Array<{ v: THREE.Vector3; r: number; s: number }> = [];
  private readonly o = new THREE.Object3D();
  constructor(
    private readonly n: number,
    colors: string[],
    size: [number, number],
    speed: [number, number, number],
    private readonly fall: number,
    private readonly life: number,
  ) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(size[0], size[1]),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      n,
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < n; i++) {
      this.bits.push({
        v: v(
          (Math.random() - 0.5) * 2 * speed[0],
          (0.35 + Math.random() * 0.65) * speed[1],
          (Math.random() - 0.35) * speed[2],
        ),
        r: Math.random() * 6,
        s: 0.6 + Math.random() * 0.8,
      });
      this.mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    }
  }
  paint(colors: string[]) {
    for (let i = 0; i < this.n; i++)
      this.mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  at(s: number, from: THREE.Vector3[]) {
    const on = s > 0 && s < this.life;
    this.mesh.visible = on;
    if (!on) return;
    const drag = (1 - Math.exp(-s * 1.4)) / 1.4;
    for (let i = 0; i < this.n; i++) {
      const b = this.bits[i];
      const p = from[i % from.length];
      this.o.position.set(
        p.x + b.v.x * drag,
        Math.max(0.02, p.y + b.v.y * drag - this.fall * s * s * 0.5),
        p.z + b.v.z * drag,
      );
      this.o.rotation.set(b.r + s * 5, b.r * 2 + s * 4, b.r);
      this.o.scale.setScalar(b.s * Math.min(1, (this.life - s) * 2));
      this.o.updateMatrix();
      this.mesh.setMatrixAt(i, this.o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** The net: lines between a grid of points, pushed out where the ball lands in it. */
class Net {
  readonly mesh: THREE.LineSegments;
  private readonly rest: Float32Array;
  private readonly pos: THREE.BufferAttribute;
  private moved = false;
  constructor() {
    const D = 1.55;
    const pts: number[] = [];
    // u along, w up/back: each sheet is a grid.
    const sheet = (
      at: (u: number, w: number) => [number, number, number],
      nu: number,
      nw: number,
    ) => {
      const seg = (a: [number, number, number], b: [number, number, number]) =>
        pts.push(...a, ...b);
      for (let i = 0; i <= nu; i++)
        for (let j = 0; j <= nw; j++) {
          if (i < nu) seg(at(i / nu, j / nw), at((i + 1) / nu, j / nw));
          if (j < nw) seg(at(i / nu, j / nw), at(i / nu, (j + 1) / nw));
        }
    };
    const back = (y: number) => -D + (y / GOAL_H) * 0.55;
    sheet((u, w) => [(u * 2 - 1) * GOAL_HALF, w * GOAL_H * 0.97, back(w * GOAL_H)], 44, 16);
    sheet((u, w) => [(u * 2 - 1) * GOAL_HALF, GOAL_H - w * 0.07, w * back(GOAL_H)], 44, 6);
    for (const s of [-1, 1])
      sheet((u, w) => [s * GOAL_HALF, w * GOAL_H, u * back(w * GOAL_H)], 9, 16);
    this.rest = new Float32Array(pts);
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(pts), 3);
    geo.setAttribute('position', this.pos);
    this.mesh = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ color: 0xf2f6ff, transparent: true, opacity: 0.5 }),
    );
    this.mesh.frustumCulled = false;
  }
  /** `push`: how far, now, at (x, y). */
  set(x: number, y: number, push: number) {
    if (Math.abs(push) < 0.004 && !this.moved) return;
    this.moved = Math.abs(push) >= 0.004;
    const a = this.pos.array as Float32Array;
    for (let i = 0; i < a.length; i += 3) {
      const rx = this.rest[i];
      const ry = this.rest[i + 1];
      const rz = this.rest[i + 2];
      const d = (rx - x) * (rx - x) + (ry - y) * (ry - y) * 1.3;
      const k = Math.exp(-d / 0.9) * push * Math.min(1, -rz);
      a[i] = rx + (x - rx) * k * 0.12;
      a[i + 1] = ry;
      a[i + 2] = rz - k;
    }
    this.pos.needsUpdate = true;
  }
}

export function PenaltyScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = mount.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      live.current.onFail();
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070b24');
    scene.fog = new THREE.Fog('#0b1236', 22, 46);
    const camera = new THREE.PerspectiveCamera(24, 2, 0.1, 80);

    // --- light: floodlights from behind us, a cool edge from the far stand ---
    scene.add(new THREE.HemisphereLight(0xcfdcff, 0x1d4a2a, 1.15));
    const key = new THREE.DirectionalLight(0xfff3d6, 2.5);
    key.position.set(-6, 12, 15);
    key.target.position.set(0, 0, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 10, bottom: -8, near: 2, far: 40 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0x7fa8ff, 1.5);
    rim.position.set(7, 8, -10);
    // On the faces, when the camera turns round to the happy one.
    const face = new THREE.DirectionalLight(0xfff0dc, 1.1);
    face.position.set(5, 5, -7);
    scene.add(key, key.target, rim, face);

    // --- the pitch and the stadium ---
    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 0.95 }),
    );
    grass.rotation.x = -Math.PI / 2;
    // The goal line of the picture (12 m from its far edge) is at z = 0.
    grass.position.z = 8;
    grass.receiveShadow = true;
    scene.add(grass);

    const boards = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 0.95),
      new THREE.MeshBasicMaterial({
        map: tex(4096, 108, (g) => {
          const b = g.createLinearGradient(0, 0, 0, 108);
          b.addColorStop(0, '#2b2f86');
          b.addColorStop(1, '#10123f');
          g.fillStyle = b;
          g.fillRect(0, 0, 4096, 108);
          g.font = `900 70px ${uiFont()}`;
          g.direction = 'rtl';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          const words = ['מגה גיים', 'פנדלים!', 'מגה גיים', 'קדימה!'];
          for (let i = 0; i < 10; i++) {
            g.fillStyle = ['#ffd34d', '#ff7ab0', '#7fe3ff', '#9dff8a'][i % 4];
            g.fillText(words[i % 4], 205 + i * 410, 58);
          }
        }),
      }),
    );
    boards.position.set(0, 0.48, -4.6);
    scene.add(boards);

    const crowd: THREE.Mesh[] = [];
    const stand = (w: number, x: number, z: number, turn: number) => {
      const group = new THREE.Group();
      const wall = new THREE.Mesh(
        new THREE.PlaneGeometry(w, 11),
        new THREE.MeshBasicMaterial({ color: '#0c1030' }),
      );
      wall.position.set(0, 5.4, -0.2);
      group.add(wall);
      crowdMaps.forEach((map, i) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, w / 4),
          // Dim, so the two players stand out.
          new THREE.MeshBasicMaterial({
            map,
            color: 0x5d6188,
            transparent: true,
            depthWrite: false,
          }),
        );
        m.position.set(0, 1 + w / 8, i * 0.02);
        m.renderOrder = i + 1;
        group.add(m);
        crowd.push(m);
      });
      group.position.set(x, 0, z);
      group.rotation.y = turn;
      scene.add(group);
    };
    const crowdMaps = [0, 1, 2].map(crowdTexture);
    stand(34, 0, -6, 0);
    // Behind us: seen when the camera turns round.
    stand(40, 0, 22, Math.PI);
    stand(26, -16, 5, Math.PI / 2.5);
    stand(26, 16, 5, -Math.PI / 2.5);

    const dot = softDot();
    const lamps: THREE.Sprite[] = [];
    for (const [x, y] of [
      [-10.5, 8.2],
      [-8.9, 8.2],
      [8.9, 8.2],
      [10.5, 8.2],
    ]) {
      for (const [s, o] of [
        [4.4, 0.5],
        [1.2, 1],
      ]) {
        const l = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: dot,
            color: s > 2 ? 0x9db8ff : 0xffffff,
            transparent: true,
            opacity: o,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
          }),
        );
        l.position.set(x, y, -5.8);
        l.scale.setScalar(s);
        lamps.push(l);
        scene.add(l);
      }
    }
    // Camera flashes in the stand.
    const flashes = Array.from({ length: 10 }, () => {
      const f = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: dot,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      scene.add(f);
      return f;
    });

    // --- the goal ---
    const white = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.3,
      metalness: 0.1,
    });
    const R = 0.065;
    const post = new THREE.CylinderGeometry(R, R, GOAL_H + R, 20);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(post, white);
      p.position.set(s * (GOAL_HALF + R), (GOAL_H + R) / 2, 0);
      p.castShadow = true;
      scene.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(R, R, GOAL_HALF * 2 + R * 4, 20), white);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, GOAL_H + R, 0);
    bar.castShadow = true;
    scene.add(bar);
    const net = new Net();
    scene.add(net.mesh);

    // --- the ball: white with dark patches, and its trail ---
    const ball = new THREE.Group();
    const skin = new THREE.Mesh(
      new THREE.SphereGeometry(PEN_BALL_R, 28, 20),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35 }),
    );
    skin.castShadow = true;
    ball.add(skin);
    const ico = new THREE.IcosahedronGeometry(PEN_BALL_R * 1.004, 0).getAttribute('position');
    const patchGeo = new THREE.CircleGeometry(PEN_BALL_R * 0.36, 5);
    const patchMat = new THREE.MeshStandardMaterial({ color: '#1a1f33', roughness: 0.4 });
    const seenAt = new Set<string>();
    for (let i = 0; i < ico.count; i++) {
      const n = v(ico.getX(i), ico.getY(i), ico.getZ(i));
      const k = n
        .toArray()
        .map((q) => q.toFixed(3))
        .join();
      if (seenAt.has(k)) continue;
      seenAt.add(k);
      const p = new THREE.Mesh(patchGeo, patchMat);
      p.position.copy(n);
      p.lookAt(n.clone().multiplyScalar(2));
      ball.add(p);
    }
    scene.add(ball);
    const trail = Array.from({ length: 12 }, (_, i) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: dot,
          color: 0xffe2a0,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      s.scale.setScalar(0.46 * (1 - i / 14));
      scene.add(s);
      return s;
    });

    const confetti = new Burst(260, ['#fff'], [0.13, 0.09], [4.2, 7, 4], 1.5, 3.4);
    const tufts = new Burst(
      36,
      ['#4fc25f', '#2a8a3c', '#8a6a3a'],
      [0.05, 0.05],
      [1.5, 2.6, 2],
      8,
      0.9,
    );
    const sparks = new Burst(40, ['#ffffff', '#ffe27a'], [0.05, 0.05], [3, 3, 3], 5, 0.7);
    scene.add(confetti.mesh, tufts.mesh, sparks.mesh);
    const corners = [v(-GOAL_HALF - 0.6, 0.2, 0.2), v(GOAL_HALF + 0.6, 0.2, 0.2)];

    // --- the two of this kick ---
    let shooter: Figure | null = null;
    let keeper: Figure | null = null;
    let castKey = '';
    const cast = (p: LivePens) => {
      const k = `${p.shooter}|${p.keeper}|${p.side}`;
      if (k === castKey) return;
      castKey = k;
      shooter?.dispose();
      keeper?.dispose();
      const { colorOf, numberOf } = live.current;
      const make = (id: string | null, side: 'red' | 'blue', gloves: boolean) => {
        const team = TEAM_COLOR[side];
        const f = new Figure({
          shirt: gloves ? shade(team, 0.3) : team,
          dark: shade(team, -0.62),
          hair: id ? colorOf(id) : '#888888',
          number: gloves ? 1 : id ? numberOf(id) : 9,
          gloves,
        });
        scene.add(f.group);
        return f;
      };
      shooter = make(p.shooter, p.side, false);
      keeper = make(p.keeper, p.side === 'red' ? 'blue' : 'red', true);
      const c = TEAM_COLOR[p.side];
      confetti.paint([c, '#ffffff', '#ffd34d', shade(c, 0.4)]);
    };

    // --- the camera ---
    const pos = v(0, 1.7, SPOT_Z + 8.4);
    const look = v(0, 1, 0);
    let baseFov = 24;
    const shot = (
      px: number,
      py: number,
      pz: number,
      lx: number,
      ly: number,
      lz: number,
      fov: number,
    ) => ({
      pos: v(px, py, pz),
      look: v(lx, ly, lz),
      fov,
    });
    type View = ReturnType<typeof shot>;
    const between = (a: View, b: View, k: number): View => ({
      pos: a.pos.clone().lerp(b.pos, k),
      look: a.look.clone().lerp(b.look, k),
      fov: a.fov + (b.fov - a.fov) * k,
    });
    const MAIN = shot(0.95, 1.72, SPOT_Z + 8.6, -0.12, 1.08, 0, 25);
    const INTRO = shot(3.6, 0.7, 5.6, -0.2, 1.15, 0.2, 34);

    const cameraAt = (p: LivePens, ms: number, now: number): View => {
      if (p.stage === 'ready') {
        const k = ease((now - p.stageAt - 500) / 1200);
        const drift = (now - p.stageAt) / 1000;
        return between({ ...INTRO, pos: INTRO.pos.clone().add(v(-drift * 0.3, 0, 0)) }, MAIN, k);
      }
      if (p.stage === 'power' || p.stage === 'aim') {
        const k = ease((now - p.stageAt) / 4000) * (p.stage === 'aim' ? 1 : 0.4);
        return between(MAIN, shot(0.8, 1.6, SPOT_Z + 8, -0.1, 1.08, 0, 23.5), k);
      }
      if (ms < 0 || !p.shot || p.power === null)
        return between(
          shot(0.8, 1.6, SPOT_Z + 8, -0.1, 1.08, 0, 23.5),
          shot(1.05, 1.45, SPOT_Z + 6.6, -0.05, 1.05, 0, 25),
          ease(1 + ms / PEN.runMs),
        );
      const A = arriveMs(p.power);
      const { aim, result } = p.shot;
      // After the ball, low, toward the goal.
      const chase = between(
        shot(1.05, 1.45, SPOT_Z + 6.6, -0.05, 1.05, 0, 25),
        shot(1.95 - aim.x * 0.05, 1.45, SPOT_Z + 0.9, aim.x * 0.36, 1.1, 0, 36),
        ease(ms / A),
      );
      const after = ms - A;
      if (after < 0) return chase;
      if (after < 1050) {
        chase.pos.z -= ease(after / 1050) * 0.7;
        return chase;
      }
      const t = (after - 1050) / 1000;
      if (result === 'goal')
        return shot(1.1 - t * 0.35, 1.25, SPOT_Z - 3.9, -0.32, 1.32, SPOT_Z, 36);
      if (result === 'save') {
        const { x } = keeperAt(A, p.shot, p.power, false, now).pelvis;
        return shot(x * 0.7 + 0.8 - t * 0.3, 1.15, 5.4, x, 1.15, 0.5, 34);
      }
      return shot(1.2 - t * 0.3, 1.45, SPOT_Z - 3.4, -0.34, 1.35, SPOT_Z, 34);
    };

    const stop = watchSize(el, (w, h, dpr) => {
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(dpr, w > 2200 ? 1 : 1.75));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      renderer.shadowMap.needsUpdate = true;
    });

    let raf = 0;
    let struck = -1;
    let landed = -1;
    let flash = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const p = live.current.read();
      if (!p || !camera.aspect) return;
      const now = Date.now();
      cast(p);
      // Milliseconds since the ball was hit (negative before).
      const ms =
        p.stage === 'run'
          ? Math.min(-1, now - p.stageAt - PEN.runMs)
          : p.stage === 'fly'
            ? now - p.stageAt
            : p.stage === 'result'
              ? now - p.stageAt + PEN.flyMs
              : -99999;
      const power = p.power ?? 0.5;
      const eager = p.stage === 'power' ? 0.4 + powerAt((now - p.stageAt) % PEN_METER_MS) : 0.3;
      const joy = !!p.shot && ms > arriveMs(power) && p.shot.result !== 'post';

      shooter?.set(shooterAt(ms, p.shot, power, now, eager));
      keeper?.set(keeperAt(ms, p.shot, power, true, now));

      // The ball, rolling the way it flies.
      const at = p.shot ? ballAt(ms, p.shot, power) : v(0, PEN_BALL_R, SPOT_Z);
      ball.position.copy(at);
      const roll = p.shot && ms > 0 ? Math.min(ms, arriveMs(power) + 900) / 1000 : 0;
      ball.rotation.set(-roll * 17, roll * 4 * Math.sign(p.shot?.aim.x ?? 0), 0);
      const A = arriveMs(power);
      trail.forEach((s, i) => {
        const t = ms - (i + 1) * 21;
        const on = !!p.shot && t > 0 && ms < A + 90;
        s.visible = on;
        if (!on) return;
        s.position.copy(ballAt(t, p.shot!, power));
        s.material.opacity = (0.5 * power + 0.18) * (1 - i / 12);
      });

      // What the ball does to the world.
      const after = (ms - A) / 1000;
      const isGoal = p.shot?.result === 'goal';
      net.set(
        p.shot?.aim.x ?? 0,
        p.shot?.aim.y ?? 0,
        isGoal && after > 0
          ? (1 - Math.exp(-after * 16)) * Math.exp(-after * 2.1) * (0.75 + power * 0.5) +
              Math.sin(after * 15) * Math.exp(-after * 3.2) * 0.16
          : 0,
      );
      confetti.at(isGoal ? after : 0, corners);
      tufts.at(p.shot ? ms / 1000 : 0, [v(0, 0.05, SPOT_Z)]);
      const hard =
        p.shot?.result === 'post' || (p.shot?.result === 'save' && !caught(p.shot, power));
      sparks.at(hard ? after : 0, p.shot ? [v(p.shot.aim.x, p.shot.aim.y, 0.25)] : corners);

      crowd.forEach((m, i) => {
        const amp = joy ? 0.42 : p.stage === 'run' || p.stage === 'fly' ? 0.05 : 0.1;
        m.position.y =
          1 +
          (m.geometry as THREE.PlaneGeometry).parameters.height / 2 +
          Math.abs(Math.sin(now / (joy ? 150 : 480) + i * 1.3)) * amp;
      });
      const cell = Math.floor(now / 160);
      flashes.forEach((f, i) => {
        const n = (cell * 31 + i * 977) % (joy ? 2 : 7);
        f.visible = n === 0;
        f.position.set(
          (((cell + i) * 7919) % 300) / 10 - 15,
          2 + (((cell + i) * 131) % 50) / 10,
          -5.6,
        );
        f.material.opacity = 1 - (now % 160) / 160;
        f.scale.setScalar(0.9);
      });

      // Once each: the boot, and the ball getting there.
      if (p.shot && ms > 0 && struck !== p.turn) {
        struck = p.turn;
        if (ms < 400) soundManager.effect('kick');
      }
      if (p.shot && after > 0 && landed !== p.turn) {
        landed = p.turn;
        live.current.onArrive(p.turn, p.shot.result);
        flash = now;
        if (after < 0.5) {
          if (isGoal) soundManager.effect('goal');
          else {
            soundManager.effect(
              p.shot.result === 'post' ? 'knock' : p.shot.result === 'save' ? 'grab' : 'swing',
            );
            soundManager.effect(p.shot.result === 'save' ? 'cheer' : 'murmur');
          }
        }
      }

      const c = cameraAt(p, ms, now);
      pos.copy(c.pos);
      look.copy(c.look);
      const jolt = Math.max(0, 1 - (now - flash) / 420) * (p.shot?.result === 'miss' ? 0 : 0.055);
      camera.position.set(
        pos.x + Math.sin(now / 13) * jolt,
        pos.y + Math.cos(now / 17) * jolt,
        pos.z,
      );
      camera.lookAt(look);
      baseFov = c.fov;
      camera.fov = fitFov(baseFov, camera.aspect, 1.9);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      el.dataset.drawn = '';
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      stop();
      shooter?.dispose();
      keeper?.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const x of [m.material].flat()) {
          (x as THREE.MeshBasicMaterial | undefined)?.map?.dispose();
          x?.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mount} style={{ position: 'absolute', inset: 0 }} />;
}

/** Without WebGL: the same kick on a flat goal. */
export function FlatPenalty({ pens }: { pens: LivePens }) {
  const { shot, power } = pens;
  const pose = keeperPose(shot?.dive ?? null, shot?.aim ?? { x: 0, y: 1 }, power ?? 0.5);
  return (
    <svg
      viewBox="-6 -4.2 12 5"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        background: '#123a2a',
      }}
    >
      <path
        d={`M${-GOAL_HALF} 0V${-GOAL_H}H${GOAL_HALF}V0`}
        fill="none"
        stroke="#fff"
        strokeWidth="0.14"
      />
      <g stroke={TEAM_COLOR[pens.side === 'red' ? 'blue' : 'red']} strokeLinecap="round">
        <path
          d={`M${pose.head.x} ${-pose.head.y}L${pose.feet.x} ${-pose.feet.y}`}
          strokeWidth="0.54"
        />
        <path
          d={`M${pose.shoulder.x} ${-pose.shoulder.y}L${pose.hand.x} ${-pose.hand.y}`}
          strokeWidth="0.28"
        />
      </g>
      <circle cx={shot?.aim.x ?? 0} cy={shot ? -shot.aim.y : 0.6} r={PEN_BALL_R} fill="#fff" />
    </svg>
  );
}
