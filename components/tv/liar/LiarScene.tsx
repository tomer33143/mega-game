'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { dieCanvas } from '@/components/liar/dice';
import { cupLiftAt, liftOrder, verdictAt, REVEAL_ZOOM_MS } from '@/components/liar/timeline';
import { fitFov } from '@/components/ui/fitFov';
import { watchSize } from '@/components/ui/watchSize';

/**
 * Stage 7, "שקרן!": the table in Three.js. A round dark-wood table with a gold
 * step-pattern inlay under warm spotlights; a leather cup per player in their colour
 * round the edge; the current bid as a big floating die in the middle; a coloured
 * spotlight on whoever is in turn.
 *
 * The reveal (from the props, timed by components/liar/timeline): the camera moves
 * in, the cups lift one by one, the dice that count glow gold and jump, then the
 * loser's die turns red and sinks in a puff of red smoke (or a gold die pops in for a
 * right "בול!"). Cups shake when a round is rolled. Seats that are out lie on their
 * side, grey.
 *
 * `onLayout` gets every seat's rim point and `__center` (in % of the box), projected from the
 * scene, so the HTML labels sit on the cups on any screen.
 */

export interface SceneSeat {
  id: string;
  color: string;
  dice: number;
  out: boolean;
}

export interface SceneReveal {
  key: string;
  dice: Record<string, number[]>;
  face: number;
  jokers: boolean;
  bidder: string;
  loser: string | null;
  gainer: string | null;
  /** How many dice the loser loses (2 for a right "בול!", stage 7.5). */
  lost?: number;
}

interface Props {
  seats: SceneSeat[];
  turn: string | null;
  bid: { count: number; face: number } | null;
  jokers: boolean;
  reveal: SceneReveal | null;
  /** Changes when a new round is rolled: the cups shake. */
  rollKey: string;
  onLayout?: (points: Record<string, ScenePoint>) => void;
}

/**
 * A seat on screen, in % of the box: `x`/`y` the rim point behind its cup (for the info
 * chip outside the table), and (stage 11) the cup itself: `tx`/`ty` its top, `bx`/`by` the
 * middle of its body, `w` its width (% of the box width). They follow the cup as it lifts.
 */
export interface ScenePoint {
  x: number;
  y: number;
  tx?: number;
  ty?: number;
  bx?: number;
  by?: number;
  w?: number;
}

/** Stage 11: the labels are on the cups now, so the table can be big again. */
const TABLE_FOV = 43;
const TABLE_R = 3.4;
const CUP_R = 2.45;
/** Where a seat's label meets the table edge (just past the rail). */
const RIM_R = TABLE_R + 0.12;
const DIE = 0.27;
/** Dice under a cup: [across, inward] from its centre (two rows, up to 6). */
const CLUSTER: Array<[number, number]> = [
  [-0.16, -0.12],
  [0.16, -0.12],
  [0, 0.16],
  [-0.32, 0.16],
  [0.32, 0.16],
  [0, -0.4],
];

function tableTexture(): THREE.CanvasTexture {
  const px = 1024;
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const g = c.getContext('2d')!;
  const m = px / 2;
  // Dark wood: rings and grain.
  const base = g.createRadialGradient(m, m, 0, m, m, m);
  base.addColorStop(0, '#4a2a16');
  base.addColorStop(0.7, '#2e1a0d');
  base.addColorStop(1, '#1c0f07');
  g.fillStyle = base;
  g.fillRect(0, 0, px, px);
  g.globalAlpha = 0.08;
  for (let r = 20; r < m; r += 9 + (r % 7)) {
    g.strokeStyle = r % 2 ? '#000' : '#7a4a26';
    g.lineWidth = 2 + (r % 5);
    g.beginPath();
    g.arc(m + Math.sin(r) * 6, m + Math.cos(r) * 6, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
  // Gold step pattern (a stepped meander) round two bands.
  const band = (r0: number, r1: number, steps: number) => {
    g.strokeStyle = '#d9a93c';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(m, m, r0, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(m, m, r1, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#c8962f';
    const mid = (r0 + r1) / 2;
    const h = (r1 - r0) * 0.32;
    for (let i = 0; i < steps; i++) {
      const a0 = (i / steps) * Math.PI * 2;
      const a1 = ((i + 0.5) / steps) * Math.PI * 2;
      g.beginPath();
      g.moveTo(m + (mid - h) * Math.cos(a0), m + (mid - h) * Math.sin(a0));
      g.lineTo(m + (mid + h) * Math.cos(a0), m + (mid + h) * Math.sin(a0));
      g.lineTo(m + (mid + h) * Math.cos(a1), m + (mid + h) * Math.sin(a1));
      g.lineTo(m + mid * Math.cos(a1), m + mid * Math.sin(a1));
      g.lineTo(m + mid * Math.cos(a0 + (a1 - a0) * 0.5), m + mid * Math.sin(a0 + (a1 - a0) * 0.5));
      g.closePath();
      g.fill();
    }
  };
  band(m * 0.88, m * 0.97, 72);
  band(m * 0.3, m * 0.36, 28);
  // A sun in the middle.
  g.strokeStyle = 'rgba(217,169,60,0.55)';
  g.lineWidth = 3;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(m + m * 0.12 * Math.cos(a), m + m * 0.12 * Math.sin(a));
    g.lineTo(m + m * 0.26 * Math.cos(a), m + m * 0.26 * Math.sin(a));
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Faces of a die so that `top` is up (+y) and toward the camera (+z). */
function faceOrder(top: number, front: number): number[] {
  const sides = [1, 2, 3, 4, 5, 6].filter(
    (f) => f !== top && f !== 7 - top && f !== front && f !== 7 - front,
  );
  const side = sides[0] ?? 2;
  // BoxGeometry material order: +x, -x, +y, -y, +z, -z.
  return [side, 7 - side, top, 7 - top, front, 7 - front];
}

interface CupObj {
  group: THREE.Group;
  cup: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  band: THREE.MeshStandardMaterial;
  dice: THREE.Group;
  angle: number;
}

export function LiarScene({ seats, turn, bid, jokers, reveal, rollKey, onLayout }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const props = useRef({ seats, turn, bid, jokers, reveal, rollKey, onLayout });
  props.current = { seats, turn, bid, jokers, reveal, rollKey, onLayout };

  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the CSS table behind stays, with the labels
    }
    const maxDpr = 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);
    el.dataset.gl = '';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    const camFar = new THREE.Vector3(0, 5.5, 6.1);
    const camNear = new THREE.Vector3(0, 5.1, 5.5);
    const look = new THREE.Vector3(0, 0, 0.95);
    camera.position.copy(camFar);
    camera.lookAt(look);

    scene.add(new THREE.AmbientLight(0xffe8cc, 0.35));
    const hemi = new THREE.HemisphereLight(0xffd9a0, 0x1a0c05, 0.35);
    scene.add(hemi);
    const key = new THREE.SpotLight(0xffd8a0, 60, 20, Math.PI / 5, 0.5, 1.6);
    key.position.set(0, 8, 1.5);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key, key.target);
    const turnLight = new THREE.SpotLight(0xffffff, 0, 12, Math.PI / 12, 0.4, 1.2);
    turnLight.position.set(0, 7, 0);
    scene.add(turnLight, turnLight.target);

    // The table.
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(TABLE_R, 96),
      new THREE.MeshStandardMaterial({ map: tableTexture(), roughness: 0.55, metalness: 0.08 }),
    );
    top.rotation.x = -Math.PI / 2;
    top.receiveShadow = true;
    scene.add(top);
    const edge = new THREE.Mesh(
      new THREE.CylinderGeometry(TABLE_R, TABLE_R * 0.96, 0.35, 96, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x24130a, roughness: 0.6 }),
    );
    edge.position.y = -0.175;
    scene.add(edge);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(TABLE_R, 0.07, 12, 128),
      new THREE.MeshStandardMaterial({ color: 0xd9a93c, metalness: 0.9, roughness: 0.3 }),
    );
    rim.rotation.x = Math.PI / 2;
    scene.add(rim);

    // Dice materials, cached per colour and face (and a gold-glow variant).
    const tex = new Map<string, THREE.MeshStandardMaterial>();
    const faceMat = (face: number, color: string, joker: boolean, glow = false) => {
      const k = `${face}|${color}|${joker}|${glow}`;
      let m = tex.get(k);
      if (!m) {
        const t = new THREE.CanvasTexture(dieCanvas(face, color, joker));
        t.colorSpace = THREE.SRGBColorSpace;
        m = new THREE.MeshStandardMaterial({
          map: t,
          roughness: 0.35,
          metalness: 0.05,
          emissive: glow ? new THREE.Color(0xffc93c) : new THREE.Color(0x000000),
          emissiveIntensity: glow ? 0.55 : 0,
        });
        tex.set(k, m);
      }
      return m;
    };
    const dieGeo = new RoundedBoxGeometry(DIE, DIE, DIE, 3, DIE * 0.18);
    const makeDie = (topFace: number, color: string, joker: boolean, glow = false) => {
      const mats = faceOrder(topFace, topFace === 2 ? 3 : 2).map((f) =>
        faceMat(f, color, joker, glow),
      );
      const d = new THREE.Mesh(dieGeo, mats);
      d.castShadow = true;
      return d;
    };

    // The cup: a lathe, open end down, with two gold bands.
    const cupProfile: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const y = (i / 24) * 0.95;
      cupProfile.push(new THREE.Vector2(0.48 - 0.12 * (y / 0.95) + 0.015 * Math.sin(y * 20), y));
    }
    cupProfile.push(new THREE.Vector2(0.0, 0.95));
    const cupGeo = new THREE.LatheGeometry(cupProfile, 48);
    const bandGeo = new THREE.TorusGeometry(0.47, 0.025, 8, 48);
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0xd9a93c,
      metalness: 0.9,
      roughness: 0.3,
    });

    let cups = new Map<string, CupObj>();
    let cupsKey = '';
    const buildCups = () => {
      const { seats: list } = props.current;
      const k = list.map((s) => `${s.id}:${s.color}`).join(',');
      if (k === cupsKey) return;
      cupsKey = k;
      for (const c of cups.values()) scene.remove(c.group);
      cups = new Map();
      list.forEach((s, i) => {
        const angle = (i / list.length) * Math.PI * 2;
        const group = new THREE.Group();
        group.position.set(CUP_R * Math.sin(angle), 0, CUP_R * Math.cos(angle));
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(s.color),
          roughness: 0.42,
          metalness: 0.1,
          emissive: new THREE.Color(s.color),
          emissiveIntensity: 0.12,
          side: THREE.DoubleSide,
        });
        const cup = new THREE.Mesh(cupGeo, mat);
        cup.castShadow = true;
        // Turn to face out first, then tip back when lifted.
        cup.rotation.order = 'YXZ';
        const band = bandMat.clone();
        const b1 = new THREE.Mesh(bandGeo, band);
        b1.rotation.x = Math.PI / 2;
        b1.position.y = 0.12;
        const b2 = b1.clone();
        b2.scale.setScalar(0.8);
        b2.position.y = 0.8;
        cup.add(b1, b2);
        const dice = new THREE.Group();
        group.add(cup, dice);
        scene.add(group);
        cups.set(s.id, { group, cup, mat, band, dice, angle });
      });
    };

    // The bid die in the middle.
    const bidGroup = new THREE.Group();
    bidGroup.position.set(0, 0.85, 0);
    scene.add(bidGroup);
    let bidKey = '';
    let bidPop = 0;
    const bigGeo = new RoundedBoxGeometry(0.85, 0.85, 0.85, 4, 0.14);
    const buildBid = () => {
      const { bid: b, jokers: j } = props.current;
      const k = b ? `${b.count}:${b.face}:${j}` : '';
      if (k === bidKey) return;
      bidKey = k;
      bidGroup.clear();
      if (!b) return;
      const mats = faceOrder(b.face, b.face).map((f) => faceMat(f, '#f4f1ea', j));
      // Same face on top and front: whichever way it is seen.
      mats[4] = faceMat(b.face, '#f4f1ea', j);
      const d = new THREE.Mesh(bigGeo, mats);
      d.castShadow = true;
      bidGroup.add(d);
      bidPop = 1;
    };

    // Red smoke for the lost die.
    const smokeTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,60,60,0.9)');
      gr.addColorStop(1, 'rgba(255,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    const puffs: Array<{ s: THREE.Sprite; v: THREE.Vector3; life: number }> = [];
    const smoke = (at: THREE.Vector3) => {
      for (let i = 0; i < 18; i++) {
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false }),
        );
        s.position.copy(at);
        s.scale.setScalar(0.3);
        scene.add(s);
        puffs.push({
          s,
          v: new THREE.Vector3(
            (Math.random() - 0.5) * 0.8,
            0.8 + Math.random() * 0.8,
            (Math.random() - 0.5) * 0.8,
          ),
          life: 1,
        });
      }
    };

    // The reveal: dice under each cup, laid out when the reveal arrives.
    let revealKey = '';
    let revealStart = 0;
    let revealOrder: string[] = [];
    let verdictDone = false;
    const matchDice = new Map<string, THREE.Mesh[]>();
    let lostDice: THREE.Mesh[] = [];
    let gainedDie: THREE.Mesh | null = null;
    const buildReveal = (t: number) => {
      const r = props.current.reveal;
      const k = r?.key ?? '';
      if (k === revealKey) return;
      revealKey = k;
      matchDice.clear();
      lostDice = [];
      gainedDie = null;
      verdictDone = false;
      for (const c of cups.values()) c.dice.clear();
      if (!r) return;
      revealStart = t;
      const ids = props.current.seats.map((s) => s.id);
      revealOrder = liftOrder(ids, r.bidder);
      for (const s of props.current.seats) {
        const c = cups.get(s.id);
        const values = r.dice[s.id] ?? [];
        if (!c) continue;
        // Where the cup stood: a small cluster (two rows), as they were under it.
        const inward = new THREE.Vector3(-Math.sin(c.angle), 0, -Math.cos(c.angle));
        const across = new THREE.Vector3(Math.cos(c.angle), 0, -Math.sin(c.angle));
        const matches: THREE.Mesh[] = [];
        values.forEach((v, j) => {
          const counts = v === r.face || (r.jokers && r.face !== 1 && v === 1);
          const d = makeDie(v, s.color, r.jokers);
          const [ax, iz] = CLUSTER[j] ?? [0, 0];
          d.position.copy(across).multiplyScalar(ax).addScaledVector(inward, iz);
          d.position.y = DIE / 2;
          d.rotation.y = -c.angle + (Math.random() - 0.5) * 0.4;
          d.userData = { counts, value: v, color: s.color };
          c.dice.add(d);
          if (counts) matches.push(d);
          if (r.loser === s.id && j >= values.length - (r.lost ?? 1)) lostDice.push(d);
        });
        matchDice.set(s.id, matches);
        if (r.gainer === s.id) {
          const g = makeDie(1, s.color, r.jokers, true);
          const [ax, iz] = CLUSTER[values.length] ?? [0, 0.45];
          g.position.copy(across).multiplyScalar(ax).addScaledVector(inward, iz);
          g.position.y = DIE / 2;
          g.scale.setScalar(0.001);
          c.dice.add(g);
          gainedDie = g;
        }
      }
    };

    // Shaking cups for a new roll.
    let rollKeySeen = props.current.rollKey;
    let shakeUntil = 0;

    let lastLayout = '';
    const layout = () => {
      const cb = props.current.onLayout;
      if (!cb) return;
      const out: Record<string, ScenePoint> = {};
      const v = new THREE.Vector3();
      const pct = (w: THREE.Vector3) => {
        v.copy(w).project(camera);
        return { x: ((v.x + 1) / 2) * 100, y: ((1 - v.y) / 2) * 100 };
      };
      const wv = new THREE.Vector3();
      for (const [id, c] of cups) {
        // Stage 10: the rim point behind the seat's cup; the stage puts the label outside
        // the table from there (`placeOutside`), never over a cup, the dice or a label.
        // Far seats: up at the top of the cup (it stands above the rim on screen); near
        // seats: down at the table's lower edge.
        const cz = Math.cos(c.angle);
        const y = 0.2 + Math.max(0, -cz) * 1.9 - Math.max(0, cz) * 0.5;
        v.set(RIM_R * Math.sin(c.angle), y, RIM_R * cz).project(camera);
        const rim = { x: ((v.x + 1) / 2) * 100, y: ((1 - v.y) / 2) * 100 };
        // Stage 11: the cup's top, body and width, from where it really is (it lifts).
        c.cup.updateWorldMatrix(true, false);
        const top = pct(c.cup.localToWorld(wv.set(0, 1.02, 0)));
        const body = pct(c.cup.localToWorld(wv.set(0, 0.4, 0)));
        const left = pct(c.cup.localToWorld(wv.set(-0.46, 0.4, 0)));
        const right = pct(c.cup.localToWorld(wv.set(0.46, 0.4, 0)));
        out[id] = {
          ...rim,
          tx: top.x,
          ty: top.y,
          bx: body.x,
          by: body.y,
          w: Math.hypot(right.x - left.x, right.y - left.y),
        };
      }
      v.set(0, 0.2, 0).project(camera);
      out.__center = { x: ((v.x + 1) / 2) * 100, y: ((1 - v.y) / 2) * 100 };
      const k = Object.entries(out)
        .map(([id, p]) => `${id}${p.x.toFixed(1)},${p.y.toFixed(1)},${p.ty?.toFixed(1)}`)
        .join('|');
      if (k !== lastLayout) {
        lastLayout = k;
        cb(out);
      }
    };

    let aspect = 1;
    const resize = (cw: number, ch: number, dpr: number) => {
      const w = cw || 1;
      const h = ch || 1;
      renderer.setPixelRatio(Math.min(dpr, maxDpr));
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      aspect = w / h;
      camera.aspect = aspect;
      camera.fov = fitFov(TABLE_FOV, aspect, 1.55);
      camera.updateProjectionMatrix();
    };
    const unwatch = watchSize(el, resize);

    buildCups();
    buildBid();

    let raf = 0;
    let last = performance.now();
    const turnColor = new THREE.Color();
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const p = props.current;
      buildCups();
      buildBid();
      buildReveal(t);
      if (p.rollKey !== rollKeySeen) {
        rollKeySeen = p.rollKey;
        if (p.rollKey) shakeUntil = t + 2000;
      }

      // Camera: in for the reveal, back out after it.
      const since = p.reveal ? t - revealStart : -1;
      const zoom = p.reveal ? Math.min(1, since / REVEAL_ZOOM_MS) : 0;
      const target = camFar.clone().lerp(camNear, zoom * 0.85);
      camera.position.lerp(target, Math.min(1, dt * 3));
      camera.lookAt(look);

      // Cups.
      const shaking = t < shakeUntil;
      for (const s of p.seats) {
        const c = cups.get(s.id);
        if (!c) continue;
        const orderI = revealOrder.indexOf(s.id);
        let lift = 0;
        if (p.reveal && orderI >= 0 && !s.out) {
          const lt = since - cupLiftAt(orderI);
          lift = Math.max(0, Math.min(1, lt / 380));
        }
        const wasOut = s.out && !(p.reveal && p.reveal.loser === s.id);
        if (wasOut) {
          // Out of the game: the cup lies on its side, grey.
          c.cup.rotation.set(0, 0, Math.PI / 2.1);
          c.cup.position.set(0, 0.45, 0);
          c.mat.color.set(0x555555);
          c.mat.emissiveIntensity = 0;
          c.mat.transparent = true;
          c.mat.opacity = 0.45;
        } else {
          c.mat.color.set(s.color);
          // A lifted cup fades, so it never hides the dice (the front cup above all).
          c.mat.transparent = lift > 0;
          c.mat.opacity = 1 - lift * 0.8;
          c.mat.depthWrite = lift < 0.5;
          c.band.transparent = lift > 0;
          c.band.opacity = c.mat.opacity;
          const wob = shaking ? Math.sin(t / 38 + c.angle * 3) * 0.12 : 0;
          const hop = shaking ? Math.abs(Math.sin(t / 60 + c.angle)) * 0.12 : 0;
          c.cup.position.set(0, hop + lift * 1.05, 0);
          // Tip the lifted cup away from the middle (it faces out: rotation y first).
          c.cup.rotation.set(
            wob + lift * 0.32,
            c.angle,
            shaking ? Math.cos(t / 45 + c.angle) * 0.1 : 0,
          );
          const isTurn = p.turn === s.id && !p.reveal;
          c.mat.emissiveIntensity = isTurn ? 0.35 + 0.15 * Math.sin(t / 200) : 0.12;
        }
        c.dice.visible = !!p.reveal && lift > 0.3;
        // Matching dice glow and jump just after their cup lifts.
        const matches = matchDice.get(s.id) ?? [];
        if (p.reveal && orderI >= 0) {
          const jt = since - cupLiftAt(orderI) - 260;
          for (const d of matches) {
            if (jt > 0 && !d.userData.lit) {
              d.userData.lit = true;
              const order = faceOrder(d.userData.value, d.userData.value === 2 ? 3 : 2);
              d.material = order.map((f) => faceMat(f, d.userData.color, p.reveal!.jokers, true));
            }
            const k = jt / 450;
            d.position.y = DIE / 2 + (k > 0 && k < 1 ? Math.sin(k * Math.PI) * 0.35 : 0);
          }
        }
      }

      // The verdict: the lost die turns red and sinks; a gained die pops in.
      if (p.reveal) {
        const vt = since - verdictAt(p.seats.length);
        if (vt > 0 && !verdictDone) {
          verdictDone = true;
          for (const ld of lostDice) {
            ld.material = (ld.material as THREE.Material[]).map(
              () =>
                new THREE.MeshStandardMaterial({
                  color: 0xc8102e,
                  emissive: 0xff1a1a,
                  emissiveIntensity: 0.6,
                }),
            );
            const w = new THREE.Vector3();
            ld.getWorldPosition(w);
            smoke(w);
          }
        }
        if (vt > 0)
          for (const ld of lostDice) {
            const k = Math.min(1, vt / 1200);
            ld.scale.setScalar(Math.max(0.001, 1 - k));
            ld.position.y = DIE / 2 - k * 0.2;
          }
        if (vt > 0 && gainedDie) {
          const gd = gainedDie as THREE.Mesh;
          const k = Math.min(1, vt / 500);
          gd.scale.setScalar(Math.max(0.001, k * (1 + 0.3 * Math.sin(k * Math.PI))));
        }
      }

      // Smoke.
      for (let i = puffs.length - 1; i >= 0; i--) {
        const pf = puffs[i];
        pf.life -= dt * 0.8;
        pf.s.position.addScaledVector(pf.v, dt);
        pf.s.scale.setScalar(0.2 + (1 - pf.life) * 0.55);
        (pf.s.material as THREE.SpriteMaterial).opacity = Math.max(0, pf.life);
        if (pf.life <= 0) {
          scene.remove(pf.s);
          pf.s.material.dispose();
          puffs.splice(i, 1);
        }
      }

      // The bid die: floats, turns a little, pops on a new bid.
      bidPop = Math.max(0, bidPop - dt * 2.5);
      bidGroup.visible = !!p.bid && !p.reveal;
      bidGroup.position.y = 0.85 + Math.sin(t / 600) * 0.06 + bidPop * 0.3;
      bidGroup.rotation.set(-0.35, Math.sin(t / 1400) * 0.35, 0);
      bidGroup.scale.setScalar(1 + bidPop * 0.35);

      // The spotlight on the player in turn.
      const tc = p.turn && !p.reveal ? cups.get(p.turn) : null;
      if (tc) {
        turnColor.set(p.seats.find((s) => s.id === p.turn)?.color ?? '#ffffff');
        turnLight.color.lerp(turnColor, Math.min(1, dt * 6));
        turnLight.target.position.lerp(tc.group.position, Math.min(1, dt * 6));
        turnLight.position.set(
          turnLight.target.position.x * 0.6,
          7,
          turnLight.target.position.z * 0.6,
        );
        turnLight.intensity += (80 - turnLight.intensity) * Math.min(1, dt * 5);
      } else {
        turnLight.intensity *= 1 - Math.min(1, dt * 5);
      }

      renderer.render(scene, camera);
      layout();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      for (const m of tex.values()) {
        m.map?.dispose();
        m.dispose();
      }
      smokeTex.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mount} style={{ position: 'absolute', inset: 0 }} />;
}
