'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PublicBlackjackState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { BLACKJACK_DEALER_PAUSE_SECONDS } from '@/lib/economy/config';
import { buildDealer } from '../poker/dealerModel';
import { cardMaterial, cardTexture, setCardAnisotropy } from '../poker/PokerScene';
import { onFourColorChange } from '@/components/poker/tvCard';
import { fitFov } from '@/components/ui/fitFov';
import { placeOutside } from '../outsideLabels';
import { watchSize } from '@/components/ui/watchSize';

/** The scene's width : height on a 1920×1080 TV, where the camera was tuned. */
const TABLE_ASPECT = 2.4;
/** Stage 10: wider than before (36°), so the seat labels fit outside the rail. */
const TABLE_FOV = 44;
/** The status line at the top of the stage stays free of seat labels. */
const LABEL_TOP_PX = 60;

/**
 * The 3D blackjack table (stage 4): a half-moon of deep blue felt with the arc
 * "BLACKJACK" printed on it, the same procedural dealer as poker,
 * a shoe, and cards dealt one by one to every seat. The hole card turns in slow
 * motion under a close-up. Seat labels are HTML, moved every frame to their
 * projected anchors (like the poker table).
 */
export interface BlackjackSceneProps {
  view: PublicBlackjackState;
  /** Seat order (player ids). */
  seats: string[];
  colors: Record<string, string>;
  female: boolean;
  lowQuality: boolean;
  anchors: React.MutableRefObject<Map<string, HTMLElement>>;
}

const RX = 4.7;
const RZ = 4.1;
const EDGE_Z = -1.9;
const CARD_W = 0.64;
const CARD_H = 0.9;
const DEALER_POS = new THREE.Vector3(0, 0, EDGE_Z - 0.6);
const DEALER_CARDS = new THREE.Vector3(0, 0.012, EDGE_Z + 0.75);
const SHOE_POS = new THREE.Vector3(2.5, 0.25, EDGE_Z + 0.6);

/** Seat angles on the arc, left to right as seen from the TV. */
export function seatAngles(n: number): number[] {
  if (n <= 1) return [0];
  const span = Math.min(130, 30 + n * 17) * (Math.PI / 180);
  return Array.from({ length: n }, (_, i) => -span / 2 + (span * i) / (n - 1));
}
const onArc = (a: number, k: number, y = 0) =>
  new THREE.Vector3(Math.sin(a) * RX * k, y, EDGE_Z + Math.cos(a) * RZ * k);

function feltTexture(): THREE.CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S * 0.55);
  grad.addColorStop(0, '#1458b0');
  grad.addColorStop(1, '#04204a');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.045})`;
    g.fillRect(Math.random() * S, Math.random() * S, 2, 2);
  }
  // One big straight word, as on a real table (stage 10: arched lines were hard to read
  // from the couch). It sits between the dealer's cards and the players' spots, where no
  // card or label lands (the canvas' lower half is the table, its bottom the players).
  g.save();
  g.font = '900 98px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(4, 20, 44, 0.85)';
  g.strokeText('BLACKJACK', S / 2, S / 2 + 212);
  g.fillStyle = '#f3d27a';
  g.fillText('BLACKJACK', S / 2, S / 2 + 212);
  g.restore();
  // A thin gold line under the word.
  g.strokeStyle = 'rgba(243,210,122,0.55)';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(S / 2 - 250, S / 2 + 268);
  g.lineTo(S / 2 + 250, S / 2 + 268);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

interface Tween {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromRot: THREE.Euler;
  toRot: THREE.Euler;
  start: number;
  dur: number;
  arc: number;
  onStart?: () => void;
  started?: boolean;
  onDone?: () => void;
}
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function BlackjackScene(props: BlackjackSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const low = propsRef.current.lowQuality;

    const renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: true });
    let maxDpr = low ? 1 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    setCardAnisotropy(renderer.capabilities.getMaxAnisotropy());
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    const camHome = new THREE.Vector3(0, 6.3, 5.9);
    const lookHome = new THREE.Vector3(0, 0, 0.1);
    const camClose = new THREE.Vector3(0, 3.9, 2.5);
    const lookClose = DEALER_CARDS.clone().add(new THREE.Vector3(0, 0.25, 0.1));
    camera.position.copy(camHome);
    const lookAt = lookHome.clone();
    camera.lookAt(lookAt);

    // --- room and table -------------------------------------------------------------------
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(16, 64),
      new THREE.ShadowMaterial({ opacity: 0.6 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.2;
    floor.receiveShadow = true;
    scene.add(floor);

    const shape = new THREE.Shape();
    shape.moveTo(-RX, 0);
    shape.absellipse(0, 0, RX, RZ, Math.PI, Math.PI * 2, false, 0);
    shape.lineTo(-RX, 0);
    const feltGeo = new THREE.ShapeGeometry(shape, 80);
    const uv = feltGeo.attributes.uv as THREE.BufferAttribute;
    const pos = feltGeo.attributes.position as THREE.BufferAttribute;
    const half = Math.max(RX, RZ);
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, pos.getX(i) / (half * 2) + 0.5, pos.getY(i) / (half * 2) + 0.5);
    const felt = new THREE.Mesh(
      feltGeo,
      new THREE.MeshStandardMaterial({
        map: feltTexture(),
        color: 0x9a9a9a,
        roughness: 1,
        envMapIntensity: 0.25,
      }),
    );
    felt.rotation.x = -Math.PI / 2;
    felt.position.z = EDGE_Z;
    felt.receiveShadow = true;
    scene.add(felt);

    // Padded rail along the arc, and the dealer's straight edge.
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x3a1c0a,
      roughness: 0.4,
      metalness: 0.1,
    });
    const railPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 96;
      railPts.push(onArc(a, 1.02, 0.06));
    }
    const rail = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 160, 0.12, 16, false),
      railMat,
    );
    rail.castShadow = !low;
    scene.add(rail);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(RX * 2 + 0.3, 0.14, 0.22), railMat);
    edge.position.set(0, 0.05, EDGE_Z - 0.05);
    scene.add(edge);
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4a640,
      metalness: 1,
      roughness: 0.25,
    });
    const goldPts = railPts.map((p) => p.clone().setY(0.17));
    const goldLine = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(goldPts), 160, 0.012, 8, false),
      goldMat,
    );
    scene.add(goldLine);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 0.7, 1.2, 48, 1, false, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x12121c, roughness: 0.6, metalness: 0.4 }),
    );
    base.scale.set(RX * 0.85, 1, RZ * 0.85);
    base.position.set(0, -0.62, EDGE_Z);
    scene.add(base);

    // Shoe.
    // A wedge of dark red lacquer with gold corners, the deck showing in its open mouth.
    const shoe = new THREE.Group();
    const profile = new THREE.Shape();
    profile.moveTo(-0.5, -0.19);
    profile.lineTo(0.56, -0.19);
    profile.lineTo(0.3, 0.06);
    profile.lineTo(-0.5, 0.3);
    const wedge = (width: number, material: THREE.Material) => {
      const g = new THREE.ExtrudeGeometry(profile, { depth: width, bevelEnabled: false });
      g.translate(0, 0, -width / 2);
      const m = new THREE.Mesh(g, material);
      // Its mouth (the low end) looks at the players.
      m.rotation.y = -Math.PI / 2;
      m.castShadow = !low;
      shoe.add(m);
      return m;
    };
    wedge(0.56, new THREE.MeshStandardMaterial({ color: 0x7c1230, roughness: 0.28 }));
    const gold = new THREE.MeshStandardMaterial({
      color: 0xe9b84a,
      roughness: 0.3,
      metalness: 0.55,
    });
    for (const side of [-0.31, 0.31]) {
      const plate = wedge(0.06, gold);
      plate.position.x = side;
      plate.scale.setScalar(1.06);
    }
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.05, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xfaf6ea, roughness: 0.7 }),
    );
    deck.position.set(0, -0.02, 0.46);
    deck.rotation.x = 0.75;
    shoe.add(deck);
    shoe.position.copy(SHOE_POS);
    shoe.rotation.y = -0.5;
    scene.add(shoe);

    // --- lights ---------------------------------------------------------------------------
    scene.add(new THREE.AmbientLight(0x8090ff, 0.3));
    const key = new THREE.SpotLight(0xfff1d6, 300, 30, Math.PI / 5, 0.5, 1.5);
    key.position.set(0, 12, 2);
    key.castShadow = !low;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key, key.target);
    const rimL = new THREE.PointLight(0xffb800, 26, 18);
    rimL.position.set(-7, 3, -3);
    const rimR = new THREE.PointLight(0x3b82f6, 26, 18);
    rimR.position.set(7, 3, -3);
    scene.add(rimL, rimR);
    // Glow under the seat that has a natural / the table on a dealer bust.
    const glow = new THREE.PointLight(0xffd34d, 0, 3.5);
    glow.position.y = 0.6;
    scene.add(glow);
    const bustLight = new THREE.PointLight(0xff2a2a, 0, 3);
    bustLight.position.y = 0.5;
    scene.add(bustLight);

    // --- dealer ---------------------------------------------------------------------------
    const rig = buildDealer(propsRef.current.female, low);
    rig.root.position.copy(DEALER_POS);
    scene.add(rig.root);
    let dealPulse = 0;

    // --- cards ----------------------------------------------------------------------------
    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const texCache = new Map<string, THREE.CanvasTexture>();
    const tex = (card: string | null) => {
      const k = card ?? 'back';
      if (!texCache.has(k)) texCache.set(k, cardTexture(card));
      return texCache.get(k)!;
    };
    const backMat = cardMaterial(tex(null));
    const offFour = onFourColorChange(() =>
      texCache.forEach((t) => (t.userData.redraw as (() => void) | undefined)?.()),
    );
    const makeCard = (card: string | null) => {
      const g = new THREE.Group();
      const front = new THREE.Mesh(cardGeo, cardMaterial(card ? tex(card) : null));
      const back = new THREE.Mesh(cardGeo, backMat);
      back.rotation.y = Math.PI;
      front.castShadow = back.castShadow = !low;
      g.add(front, back);
      g.userData.front = front;
      g.userData.card = card;
      return g;
    };
    const setFace = (g: THREE.Group, card: string | null) => {
      if (g.userData.card === card) return;
      g.userData.card = card;
      const m = (g.userData.front as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.map = card ? tex(card) : null;
      m.needsUpdate = true;
    };
    const FACE_UP = new THREE.Euler(-Math.PI / 2, 0, 0);
    const FACE_DOWN = new THREE.Euler(Math.PI / 2, 0, Math.PI);

    const cards = new Map<string, THREE.Group>();
    const tweens: Tween[] = [];
    let dealQueueAt = 0;

    // Chips on each seat's betting spot.
    const chipGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.045, 24);
    const chipEdge = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const stacks = new Map<string, THREE.Group>();

    const seatPos = (id: string) => {
      const order = propsRef.current.seats;
      const angles = seatAngles(order.length);
      const i = order.indexOf(id);
      return i < 0 ? null : { angle: angles[i], spot: onArc(angles[i], 0.84, 0.012) };
    };
    /** Where card j of hand h of a seat lies. */
    const cardSpot = (id: string, h: number, hands: number, j: number) => {
      const s = seatPos(id);
      if (!s) return null;
      const side = new THREE.Vector3(Math.cos(s.angle), 0, -Math.sin(s.angle));
      const toCenter = new THREE.Vector3(-Math.sin(s.angle), 0, -Math.cos(s.angle));
      // Up to 12 seats: past 7 the seats are close, so cards fan tighter and a
      // split hand sits in front of the first (toward the dealer) instead of beside it.
      const crowded = propsRef.current.seats.length > 7;
      const step = crowded ? 0.17 : 0.26;
      const handOffset = hands > 1 && !crowded ? (h - (hands - 1) / 2) * 0.95 : 0;
      const handDepth = hands > 1 && crowded ? h * 0.62 : 0;
      return s.spot
        .clone()
        .add(toCenter.clone().multiplyScalar(0.5 + handDepth))
        .add(side.clone().multiplyScalar(handOffset + j * step - (crowded ? 0.12 : 0)))
        .add(toCenter.clone().multiplyScalar(-j * 0.06))
        .setY(0.012 + j * 0.004);
    };

    const resize = (cw: number, ch: number, dpr: number) => {
      const w = cw || 1;
      const h = ch || 1;
      renderer.setPixelRatio(Math.min(dpr, maxDpr));
      // The canvas fills its box by CSS; setSize must not pin it in pixels (stage 6.5).
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / Math.max(1, h);
      // Narrow screens see the whole table too (stage 6.5).
      camera.fov = fitFov(TABLE_FOV, camera.aspect, TABLE_ASPECT);
      camera.updateProjectionMatrix();
    };
    // Resize, fullscreen and pixel-ratio changes, one call per frame (stage 6.5).
    const unwatch = watchSize(mount, resize);

    let lastHand = -1;
    let lastStage = '';
    let holeFlipAt = 0;

    /** Brings the 3D cards in line with the view (new cards fly from the shoe). */
    const sync = (t: number) => {
      const v = propsRef.current.view;
      if (v.hand !== lastHand) {
        // New hand: sweep the old cards away.
        for (const [k, g] of cards) {
          tweens.push({
            obj: g,
            from: g.position.clone(),
            to: SHOE_POS.clone().add(new THREE.Vector3(-0.6, -0.1, -0.4)),
            fromRot: g.rotation.clone(),
            toRot: FACE_DOWN,
            start: t,
            dur: 500,
            arc: 0.3,
            onDone: () => scene.remove(g),
          });
          cards.delete(k);
        }
        lastHand = v.hand;
      }
      const want = new Map<string, { card: string | null; pos: THREE.Vector3; order: number }>();
      const order = propsRef.current.seats;
      // Deal order: round by round, seats then dealer.
      for (const [id, seat] of Object.entries(v.seats)) {
        seat.hands.forEach((h, hi) =>
          h.cards.forEach((c, j) => {
            const p = cardSpot(id, hi, seat.hands.length, j);
            if (p)
              want.set(`${id}:${hi}:${j}`, { card: c, pos: p, order: j * 10 + order.indexOf(id) });
          }),
        );
      }
      v.dealer.forEach((c, j) => {
        const p = DEALER_CARDS.clone().add(new THREE.Vector3((j - 0.5) * 0.42, 0.004 * j, 0));
        want.set(`d:${j}`, { card: c, pos: p, order: j * 10 + 9 });
      });
      // A split moves a seat's second card into a new hand: carry its 3D card to the
      // new slot (it slides there) instead of leaving the old face in the first hand.
      for (const [k, w] of want) {
        if (k.startsWith('d:') || cards.get(k)?.userData.card === w.card) continue;
        const seat = k.slice(0, k.indexOf(':') + 1);
        const from = [...cards.keys()].find(
          (k2) =>
            k2 !== k &&
            k2.startsWith(seat) &&
            cards.get(k2)!.userData.card === w.card &&
            want.get(k2)?.card !== w.card,
        );
        if (!from) continue;
        const moving = cards.get(from)!;
        const stale = cards.get(k);
        cards.set(k, moving);
        if (stale) cards.set(from, stale);
        else cards.delete(from);
      }
      // Any card still showing another face (e.g. a refresh mid-split) is corrected.
      for (const [k, w] of want) {
        const g = cards.get(k);
        if (g && !k.startsWith('d:') && g.userData.card !== w.card) setFace(g, w.card);
      }
      const fresh = [...want.entries()]
        .filter(([k]) => !cards.has(k))
        .sort((a, b) => a[1].order - b[1].order);
      dealQueueAt = Math.max(dealQueueAt, t);
      for (const [k, w] of fresh) {
        const g = makeCard(w.card);
        if (!k.startsWith('d:') && order.length > 7) g.scale.setScalar(0.78);
        g.position.copy(SHOE_POS);
        g.rotation.copy(FACE_DOWN);
        scene.add(g);
        cards.set(k, g);
        const isHole = k === 'd:1' && w.card === null;
        tweens.push({
          obj: g,
          from: SHOE_POS.clone(),
          to: w.pos,
          fromRot: FACE_DOWN,
          toRot: isHole ? FACE_DOWN : FACE_UP,
          start: dealQueueAt,
          dur: 520,
          arc: 0.45,
          onStart: () => {
            soundManager.effect('card');
            dealPulse = 0.4;
          },
        });
        dealQueueAt += 420;
      }
      // Moved cards (a split) and the hole card turning.
      for (const [k, w] of want) {
        const g = cards.get(k)!;
        if (k === 'd:1' && w.card && g.userData.card === null) {
          setFace(g, w.card);
          holeFlipAt = t;
          tweens.push({
            obj: g,
            from: g.position.clone(),
            to: w.pos,
            fromRot: FACE_DOWN,
            toRot: FACE_UP,
            // The table breathes first (the last player's card lands), then the slow turn.
            start: t + BLACKJACK_DEALER_PAUSE_SECONDS * 1000,
            dur: 1600,
            arc: 0.5,
            onStart: () => soundManager.effect('reveal'),
          });
        } else if (!tweens.some((tw) => tw.obj === g) && g.position.distanceTo(w.pos) > 0.01) {
          tweens.push({
            obj: g,
            from: g.position.clone(),
            to: w.pos,
            fromRot: g.rotation.clone(),
            toRot: FACE_UP,
            start: t,
            dur: 350,
            arc: 0.15,
          });
        }
      }
      // Bet stacks.
      const ids = new Set(Object.keys(v.bets));
      for (const [id, g] of stacks)
        if (!ids.has(id)) {
          scene.remove(g);
          stacks.delete(id);
        }
      for (const id of ids) {
        const s = seatPos(id);
        if (!s) continue;
        const amount = v.seats[id]?.hands.reduce((a, h) => a + h.bet, 0) ?? v.bets[id];
        const n = Math.min(14, 2 + Math.round(Math.log2(Math.max(1, amount / 10)) * 2));
        let g = stacks.get(id);
        if (!g || g.userData.n !== n) {
          if (g) scene.remove(g);
          g = new THREE.Group();
          const col = new THREE.Color(propsRef.current.colors[id] ?? '#ffb800');
          const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 });
          for (let i = 0; i < n; i++) {
            const chip = new THREE.Mesh(chipGeo, i % 3 === 2 ? chipEdge : mat);
            chip.position.y = 0.025 + i * 0.047;
            chip.castShadow = !low;
            g.add(chip);
          }
          g.userData.n = n;
          g.position
            .copy(s.spot)
            .add(new THREE.Vector3(Math.cos(s.angle) * 0.55, 0, -Math.sin(s.angle) * 0.55));
          scene.add(g);
          stacks.set(id, g);
          soundManager.chip(0.4);
        }
      }
    };

    let raf = 0;
    let last = performance.now();
    const tmp = new THREE.Vector3();
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const v = propsRef.current.view;
      const stageKey = `${v.hand}:${v.stage}:${JSON.stringify(v.dealer)}:${Object.values(v.seats)
        .map((s) => s.hands.map((h) => h.cards.length).join(','))
        .join('|')}:${Object.keys(v.bets).length}`;
      if (stageKey !== lastStage) {
        lastStage = stageKey;
        sync(t);
      }

      for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i];
        if (t < tw.start) continue;
        if (!tw.started) {
          tw.started = true;
          tw.onStart?.();
        }
        const k = Math.min(1, (t - tw.start) / tw.dur);
        const e = ease(k);
        tw.obj.position.lerpVectors(tw.from, tw.to, e);
        tw.obj.position.y += Math.sin(Math.PI * k) * tw.arc;
        tw.obj.rotation.set(
          tw.fromRot.x + (tw.toRot.x - tw.fromRot.x) * e,
          tw.fromRot.y + (tw.toRot.y - tw.fromRot.y) * e,
          tw.fromRot.z + (tw.toRot.z - tw.fromRot.z) * e,
        );
        if (k >= 1) {
          tweens.splice(i, 1);
          tw.onDone?.();
        }
      }

      // Dealer life.
      const time = t / 1000;
      rig.root.scale.y = 1 + Math.sin(time * 1.6) * 0.012;
      rig.blink(time);
      dealPulse = Math.max(0, dealPulse - dt);
      const dealing = dealPulse > 0;
      rig.arms[1].rotation.x +=
        ((dealing ? -1.5 + Math.sin(time * 18) * 0.35 : -0.9) - rig.arms[1].rotation.x) *
        Math.min(1, dt * 10);
      rig.arms[0].rotation.x +=
        ((dealing ? -1.2 : -0.9) - rig.arms[0].rotation.x) * Math.min(1, dt * 6);
      const lookYaw = v.stage === 'dealer' ? 0 : Math.sin(time * 0.4) * 0.15;
      rig.head.rotation.y += (lookYaw - rig.head.rotation.y) * Math.min(1, dt * 4);

      // Camera: close-up on the dealer's cards while the hole card turns and the dealer draws.
      const close = v.stage === 'dealer' && t - holeFlipAt < 6000;
      camera.position.lerp(close ? camClose : camHome, 1 - Math.pow(0.02, dt));
      lookAt.lerp(close ? lookClose : lookHome, 1 - Math.pow(0.02, dt));
      camera.lookAt(lookAt);

      // Gold glow on naturals, red on busts, the whole table on a dealer bust.
      const naturals = Object.entries(v.seats).filter(([, s]) => s.hands.some((h) => h.natural));
      const busts = Object.entries(v.seats).filter(([, s]) => s.hands.some((h) => h.total > 21));
      const dealerBust = v.stage === 'settle' && (v.dealerTotal ?? 0) > 21;
      if (naturals.length) {
        const s = seatPos(naturals[0][0]);
        if (s) glow.position.set(s.spot.x, 0.7, s.spot.z);
      }
      glow.intensity +=
        ((naturals.length ? 9 + Math.sin(time * 6) * 3 : 0) - glow.intensity) * Math.min(1, dt * 5);
      if (busts.length) {
        const s = seatPos(busts[busts.length - 1][0]);
        if (s) bustLight.position.set(s.spot.x, 0.6, s.spot.z);
      }
      bustLight.intensity += ((busts.length ? 6 : 0) - bustLight.intensity) * Math.min(1, dt * 6);
      rimL.intensity = dealerBust ? 40 + Math.sin(time * 10) * 20 : 26;
      rimR.intensity = dealerBust ? 40 + Math.cos(time * 10) * 20 : 26;

      // HTML labels follow their 3D anchors.
      // Layout size, not the on-screen rect: the labels live inside the TV's FitBox,
      // which would shrink an on-screen size a second time (stage 6.5).
      const rect = { width: mount.clientWidth, height: mount.clientHeight };
      const toScreen = (v: THREE.Vector3) => {
        tmp.copy(v).project(camera);
        return { x: ((tmp.x + 1) / 2) * rect.width, y: ((1 - tmp.y) / 2) * rect.height };
      };
      // Stage 10: the seat labels sit outside the rail (never over cards, chips or each
      // other); the dealer's total stays beside the dealer's cards.
      const labels: { id: string; el: HTMLElement; rim: { x: number; y: number } }[] = [];
      for (const [id, el] of propsRef.current.anchors.current) {
        if (!rect.width || !rect.height) {
          el.style.opacity = '0';
          continue;
        }
        if (id === '__dealer') {
          const d = toScreen(DEALER_CARDS.clone().add(new THREE.Vector3(-1.25, 0, 0)));
          el.style.opacity = '1';
          el.style.transform = `translate(-50%, -50%) translate(${d.x}px, ${d.y}px)`;
          continue;
        }
        const s = seatPos(id);
        if (!s) {
          el.style.opacity = '0';
          continue;
        }
        // A full table does not fit around the close-up: its labels step aside.
        el.style.opacity = close && Object.keys(v.seats).length > 7 ? '0' : '1';
        labels.push({ id, el, rim: toScreen(onArc(s.angle, 1.04, 0.06)) });
      }
      if (labels.length)
        placeOutside(labels, toScreen(new THREE.Vector3(0, 0, EDGE_Z)), rect.width, rect.height, {
          top: LABEL_TOP_PX,
          bottom: 6,
          side: 6,
        });

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : mesh.material
            ? [mesh.material]
            : [];
        for (const m of mats) m.dispose();
      });
      for (const t of texCache.values()) t.dispose();
      offFour();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />;
}
