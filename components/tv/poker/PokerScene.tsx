'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PublicPokerState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';

/**
 * The 3D poker table (stage 3, M5): an oval of dark green felt with a neon rim
 * under spotlights, a procedural dealer (drawn male/female per session), 3D
 * cards and chip stacks, deal / flop / collect / push animations, a spotlight
 * and a green→red timer ring on the player to act, and a slow close-up in an
 * all-in run-out. Renders only the PUBLIC state: the TV never sees hole cards.
 *
 * Seat labels are HTML (crisp Hebrew text): every frame the scene projects each
 * seat's anchor point and moves the matching element from `anchors`.
 */
export interface PokerSceneProps {
  view: PublicPokerState;
  colors: Record<string, string>;
  lowQuality: boolean;
  onQualityDrop: () => void;
  anchors: React.MutableRefObject<Map<string, HTMLElement>>;
}

// --- table geometry ------------------------------------------------------------------
const RX = 4.3; // table half-width (x)
const RZ = 2.45; // table half-depth (z)
const CARD_W = 0.46;
const CARD_H = 0.64;
const CHIP_R = 0.15;
const CHIP_T = 0.045;
const DEALER_POS = new THREE.Vector3(0, 0, -RZ - 0.55);
const DEALER_HAND = new THREE.Vector3(0, 0.35, -RZ + 0.35);
const POT_POS = new THREE.Vector3(0, 0, 0.95);
const BOARD_SCALE = 1.45;
const CHIP_COLORS = [0xe8173f, 0x1f6dff, 0x18a957, 0x1b1b24, 0x8b2cff, 0xf2a900];

/** Seats around the oval, leaving the far side to the dealer. Angle 0 = nearest the camera. */
export function seatAngles(n: number): number[] {
  if (n <= 1) return [0];
  if (n === 2) return [-1.1, 1.1];
  const span = (n >= 7 ? 290 : 250) * (Math.PI / 180);
  return Array.from({ length: n }, (_, i) => -span / 2 + (span * i) / (n - 1));
}

const onOval = (angle: number, scale: number, y = 0) =>
  new THREE.Vector3(Math.sin(angle) * RX * scale, y, Math.cos(angle) * RZ * scale);

// --- textures -------------------------------------------------------------------------
const SUIT: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const RANK: Record<string, string> = { T: '10' };

function cardTexture(card: string | null): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 356;
  const g = c.getContext('2d')!;
  const r = 22;
  g.beginPath();
  g.roundRect(4, 4, 248, 348, r);
  if (!card) {
    const grad = g.createRadialGradient(128, 150, 10, 128, 178, 200);
    grad.addColorStop(0, '#ff4fa8');
    grad.addColorStop(1, '#7d0c48');
    g.fillStyle = '#ffffff';
    g.fill();
    g.beginPath();
    g.roundRect(16, 16, 224, 324, r - 8);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 6;
    for (let i = -400; i < 400; i += 22) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 356, 356);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.font = '900 64px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('MG', 128, 178);
  } else {
    g.fillStyle = '#fbfbff';
    g.fill();
    const red = card[1] === 'h' || card[1] === 'd';
    g.fillStyle = red ? '#e0193f' : '#15151d';
    const rank = RANK[card[0]] ?? card[0];
    const suit = SUIT[card[1]];
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 92px sans-serif';
    g.fillText(rank, 62, 70);
    g.font = '900 70px sans-serif';
    g.fillText(suit, 62, 150);
    g.font = '900 170px sans-serif';
    g.fillText(suit, 150, 250);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function feltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(256, 256, 30, 256, 256, 360);
  grad.addColorStop(0, '#16804c');
  grad.addColorStop(1, '#06341d');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  // Felt grain.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  g.lineWidth = 4;
  g.beginPath();
  g.ellipse(256, 256, 160, 160, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.1)';
  g.font = '900 44px sans-serif';
  g.textAlign = 'center';
  g.fillText('MEGA POKER', 256, 380);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// --- tweens ---------------------------------------------------------------------------
interface Tween {
  obj: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromRotX?: number;
  toRotX?: number;
  start: number;
  dur: number;
  arc: number;
  onDone?: () => void;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function PokerScene(props: PokerSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const low = propsRef.current.lowQuality;

    // --- renderer / scene / camera ----------------------------------------------------
    const renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? 1 : 2));
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x05060f, 14, 30);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    const camHome = new THREE.Vector3(0, 7.4, 7.6);
    const lookHome = new THREE.Vector3(0, 0, 0.35);
    const camClose = new THREE.Vector3(0, 5.6, 5.4);
    const lookClose = new THREE.Vector3(0, 0, -0.4);
    camera.position.copy(camHome);
    const lookAt = lookHome.clone();
    camera.lookAt(lookAt);

    // --- room and table ---------------------------------------------------------------------
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(16, 64),
      new THREE.MeshStandardMaterial({ color: 0x0a0c1a, roughness: 0.4, metalness: 0.5 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.2;
    floor.receiveShadow = true;
    scene.add(floor);

    const tableShape = new THREE.Shape();
    tableShape.absellipse(0, 0, RX, RZ, 0, Math.PI * 2, false, 0);
    const feltTex = feltTexture();
    const feltGeo = new THREE.ShapeGeometry(tableShape, 64);
    // UVs from x/z so the felt texture covers the oval.
    const uv = feltGeo.attributes.uv as THREE.BufferAttribute;
    const pos = feltGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, pos.getX(i) / (RX * 2) + 0.5, pos.getY(i) / (RZ * 2) + 0.5);
    const felt = new THREE.Mesh(
      feltGeo,
      new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95, metalness: 0 }),
    );
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    scene.add(felt);

    // Padded rail: a torus squashed into the oval.
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.055, 18, 120),
      new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 0.45, metalness: 0.15 }),
    );
    rail.rotation.x = Math.PI / 2;
    rail.scale.set(RX + 0.2, RZ + 0.2, 3);
    rail.position.y = 0.04;
    rail.castShadow = !low;
    scene.add(rail);

    // Neon rim.
    const neon = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.012, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff }),
    );
    neon.rotation.x = Math.PI / 2;
    neon.scale.set(RX + 0.42, RZ + 0.42, 1);
    neon.position.y = 0.09;
    scene.add(neon);
    const neonGlow = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.05, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.25 }),
    );
    neonGlow.rotation.x = Math.PI / 2;
    neonGlow.scale.copy(neon.scale);
    neonGlow.position.y = 0.09;
    scene.add(neonGlow);

    // Table base.
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 0.7, 1.2, 48),
      new THREE.MeshStandardMaterial({ color: 0x12121c, roughness: 0.6, metalness: 0.4 }),
    );
    base.scale.set(RX * 0.9, 1, RZ * 0.9);
    base.position.y = -0.62;
    scene.add(base);

    // --- lights ---------------------------------------------------------------------------
    scene.add(new THREE.AmbientLight(0x8090ff, 0.32));
    const key = new THREE.SpotLight(0xfff1d6, 320, 30, Math.PI / 5, 0.5, 1.5);
    key.position.set(0, 12, 1.5);
    key.target.position.set(0, 0, 0);
    key.castShadow = !low;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key, key.target);
    const rimL = new THREE.PointLight(0xff2e93, 30, 18);
    rimL.position.set(-7, 3, -3);
    const rimR = new THREE.PointLight(0x00f0ff, 30, 18);
    rimR.position.set(7, 3, -3);
    scene.add(rimL, rimR);
    // Follows the player to act.
    const turnSpot = new THREE.SpotLight(0xfff6c8, 0, 14, Math.PI / 14, 0.6, 1.2);
    turnSpot.position.set(0, 9, 2);
    scene.add(turnSpot, turnSpot.target);

    // --- dealer (procedural, original) ------------------------------------------------------
    const dealer = new THREE.Group();
    dealer.position.copy(DEALER_POS);
    const skin = new THREE.MeshStandardMaterial({ color: 0xe0a77f, roughness: 0.7 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf4f4f8, roughness: 0.8 });
    const vest = new THREE.MeshStandardMaterial({ color: 0x141420, roughness: 0.5 });
    const red = new THREE.MeshStandardMaterial({ color: 0xe8173f, roughness: 0.4 });
    const female = propsRef.current.view.dealer === 'female';
    const hairMat = new THREE.MeshStandardMaterial({
      color: female ? 0x5a2a12 : 0x1d140e,
      roughness: 0.8,
    });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.25, 24), shirt);
    torso.position.y = 0.45;
    const vestMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.435, 0.535, 1.0, 24, 1, true, -1.2, 2.4 + Math.PI),
      vest,
    );
    vestMesh.position.y = 0.36;
    vestMesh.rotation.y = Math.PI;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.2, 12), skin);
    neck.position.y = 1.14;
    const head = new THREE.Group();
    head.position.y = 1.48;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.31, 32, 24), skin);
    skull.scale.set(0.95, 1.08, 0.98);
    head.add(skull);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 });
    for (const x of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), eyeMat);
      eye.position.set(x, 0.04, 0.28);
      head.add(eye);
    }
    const smile = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.012, 6, 16, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0x8a2a2a }),
    );
    smile.position.set(0, -0.1, 0.285);
    smile.rotation.z = Math.PI;
    head.add(smile);
    const hairTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.33, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      hairMat,
    );
    hairTop.position.y = 0.06;
    hairTop.rotation.x = -0.25;
    head.add(hairTop);
    if (female) {
      const long = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.36, 0.7, 24, 1, true, Math.PI / 2, Math.PI),
        hairMat,
      );
      long.position.set(0, -0.2, -0.04);
      head.add(long);
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), hairMat);
      bun.position.set(0, 0.28, -0.2);
      head.add(bun);
    }
    const bow = new THREE.Group();
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.14, 4), red);
      wing.rotation.z = (s * Math.PI) / 2;
      wing.position.x = s * 0.07;
      bow.add(wing);
    }
    bow.position.set(0, 1.03, 0.36);
    const arms: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.5, 0.95, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.5, 6, 12), shirt);
      upper.position.y = -0.3;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), skin);
      hand.position.y = -0.66;
      shoulder.add(upper, hand);
      shoulder.rotation.x = -0.9;
      shoulder.rotation.z = s * 0.2;
      arms.push(shoulder);
      dealer.add(shoulder);
    }
    dealer.add(torso, vestMesh, neck, head, bow);
    dealer.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = !low;
    });
    scene.add(dealer);
    let dealPulse = 0; // seconds of "dealing" arm motion left

    // --- shared card / chip resources -----------------------------------------------------
    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const texCache = new Map<string, THREE.CanvasTexture>();
    const tex = (card: string | null) => {
      const k = card ?? 'back';
      if (!texCache.has(k)) texCache.set(k, cardTexture(card));
      return texCache.get(k)!;
    };
    const backMat = new THREE.MeshStandardMaterial({ map: tex(null), roughness: 0.5 });
    /** A two-sided card: front face up when rotation.x = -π/2. */
    const makeCard = () => {
      const g = new THREE.Group();
      const front = new THREE.Mesh(cardGeo, new THREE.MeshStandardMaterial({ roughness: 0.45 }));
      const back = new THREE.Mesh(cardGeo, backMat);
      back.rotation.y = Math.PI;
      front.castShadow = back.castShadow = !low;
      g.add(front, back);
      g.userData.front = front;
      g.userData.card = undefined as string | null | undefined;
      return g;
    };
    const setFace = (g: THREE.Group, card: string | null) => {
      if (g.userData.card === card) return;
      g.userData.card = card;
      const m = (g.userData.front as THREE.Mesh).material as THREE.MeshStandardMaterial;
      m.map = tex(card);
      m.needsUpdate = true;
    };

    const chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_T, 20);
    const chipMats = CHIP_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.1 }),
    );
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const edgeGeo = new THREE.TorusGeometry(CHIP_R * 0.98, CHIP_T * 0.18, 4, 20);
    const chipCount = (v: number) =>
      v <= 0 ? 0 : Math.min(18, Math.max(1, Math.round(Math.sqrt(v) / 2)));
    /** A chip pile for `value`: one column, or several for big amounts. */
    const buildPile = (group: THREE.Group, value: number, columns = 1) => {
      group.clear();
      const total = chipCount(value) * columns;
      const perCol = Math.ceil(total / columns);
      for (let i = 0; i < total; i++) {
        const col = Math.floor(i / perCol);
        const h = i % perCol;
        const chip = new THREE.Mesh(chipGeo, chipMats[(col + Math.floor(h / 4)) % chipMats.length]);
        const ang = (col / Math.max(1, columns)) * Math.PI * 2;
        const r = columns > 1 ? CHIP_R * 2.3 : 0;
        chip.position.set(
          Math.cos(ang) * r + (h % 2) * 0.006,
          CHIP_T / 2 + h * CHIP_T,
          Math.sin(ang) * r,
        );
        chip.castShadow = !low && h === perCol - 1;
        const edge = new THREE.Mesh(edgeGeo, edgeMat);
        edge.rotation.x = Math.PI / 2;
        chip.add(edge);
        group.add(chip);
      }
      group.userData.value = value;
    };

    // --- dynamic objects --------------------------------------------------------------------
    interface SeatObj {
      id: string;
      angle: number;
      cards: [THREE.Group, THREE.Group];
      stack: THREE.Group;
      bet: THREE.Group;
      anchor: THREE.Vector3;
      cardHome: [THREE.Vector3, THREE.Vector3];
      betHome: THREE.Vector3;
    }
    let seats: SeatObj[] = [];
    const seatRoot = new THREE.Group();
    scene.add(seatRoot);
    const board = Array.from({ length: 5 }, () => makeCard());
    const boardHome = board.map(
      (_, i) => new THREE.Vector3((i - 2) * (CARD_W + 0.1) * BOARD_SCALE, 0.012, -0.35),
    );
    board.forEach((c) => {
      c.scale.setScalar(BOARD_SCALE);
      c.visible = false;
      scene.add(c);
    });
    const pot = new THREE.Group();
    pot.position.copy(POT_POS);
    scene.add(pot);
    const flying = new THREE.Group(); // chips pushed to winners
    scene.add(flying);

    // Timer ring (segments, green → red).
    const ring = new THREE.Group();
    const SEG = 48;
    const segGeo = new THREE.BoxGeometry(0.09, 0.02, 0.035);
    const segs = Array.from({ length: SEG }, (_, i) => {
      const m = new THREE.Mesh(segGeo, new THREE.MeshBasicMaterial({ color: 0x39ff14 }));
      const a = (i / SEG) * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.62, 0.02, Math.sin(a) * 0.62);
      m.rotation.y = -a + Math.PI / 2;
      ring.add(m);
      return m;
    });
    ring.visible = false;
    scene.add(ring);

    // Pot flames (sprites) when the pot gets big.
    const flameTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255,240,180,1)');
      grad.addColorStop(0.4, 'rgba(255,140,20,0.8)');
      grad.addColorStop(1, 'rgba(255,40,0,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    })();
    const FLAMES = low ? 14 : 40;
    const flames = Array.from({ length: FLAMES }, () => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: flameTex,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
        }),
      );
      s.userData.seed = Math.random();
      s.visible = false;
      scene.add(s);
      return s;
    });

    const tweens: Tween[] = [];
    const addTween = (t: Omit<Tween, 'from'> & { from?: THREE.Vector3 }) => {
      for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].obj === t.obj) tweens.splice(i, 1);
      tweens.push({ ...t, from: t.from ?? t.obj.position.clone() });
    };

    // --- sync with the public state -------------------------------------------------------
    let last: PublicPokerState | null = null;

    const layoutSeats = (v: PublicPokerState) => {
      for (const s of seats) {
        s.cards.forEach((c) => seatRoot.remove(c));
        seatRoot.remove(s.stack, s.bet);
      }
      const angles = seatAngles(v.seats.length);
      seats = v.seats.map((seat, i) => {
        const angle = angles[i];
        const cardBase = onOval(angle, 0.74, 0.012);
        const side = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle)).multiplyScalar(0.17);
        const cards: [THREE.Group, THREE.Group] = [makeCard(), makeCard()];
        const homes: [THREE.Vector3, THREE.Vector3] = [
          cardBase.clone().sub(side),
          cardBase.clone().add(side),
        ];
        cards.forEach((c, k) => {
          c.position.copy(homes[k]);
          c.rotation.set(Math.PI / 2, 0, -angle + (k ? 0.08 : -0.08));
          c.visible = false;
          seatRoot.add(c);
        });
        const stack = new THREE.Group();
        stack.position.copy(onOval(angle, 0.92, 0).add(side.clone().multiplyScalar(-2.6)));
        const bet = new THREE.Group();
        const betHome = onOval(angle, 0.52, 0);
        bet.position.copy(betHome);
        seatRoot.add(stack, bet);
        return {
          id: seat.id,
          angle,
          cards,
          stack,
          bet,
          anchor: onOval(angle, 1.2, 0.2),
          cardHome: homes,
          betHome,
        };
      });
    };

    const sync = (v: PublicPokerState, now: number) => {
      const ids = v.seats.map((s) => s.id).join('|');
      if (!last || last.seats.map((s) => s.id).join('|') !== ids) layoutSeats(v);
      const newHand = !last || last.handNo !== v.handNo;
      const ev = v.event;
      const newEvent = !last || last.event.seq !== ev.seq;

      if (newHand) {
        seats.forEach((o) =>
          o.cards.forEach((c) => {
            c.userData.dealt = false;
            setFace(c, null);
            c.rotation.x = Math.PI / 2;
          }),
        );
        board.forEach((c) => {
          c.visible = false;
          c.userData.card = undefined;
        });
        flying.clear();
      }

      v.seats.forEach((s, i) => {
        const o = seats[i];
        // Stacks and bets.
        if (o.stack.userData.value !== s.stack) buildPile(o.stack, s.stack);
        if (o.bet.userData.value !== s.bet && !o.bet.userData.collecting) {
          const grew = s.bet > (o.bet.userData.value ?? 0);
          buildPile(o.bet, s.bet);
          if (grew && last) {
            // Chips slide from the stack into the bet.
            addTween({
              obj: o.bet,
              from: o.stack.position.clone(),
              to: o.betHome,
              start: now,
              dur: 380,
              arc: 0.4,
            });
            soundManager.chip(Math.min(1, s.bet / 400));
          }
        }
        // Hole cards: face down while in the hand; face up when revealed.
        o.cards.forEach((c, k) => {
          const show = s.hasCards || !!s.cards;
          const face = s.cards ? s.cards[k] : null;
          if (!show) {
            c.visible = false;
            return;
          }
          if (newHand && !c.userData.dealt) {
            // Deal from the dealer's hand, one round at a time.
            c.visible = true;
            const delay = (k * v.seats.length + i) * 110;
            c.position.copy(DEALER_HAND);
            c.rotation.x = Math.PI / 2;
            addTween({
              obj: c,
              from: DEALER_HAND.clone(),
              to: o.cardHome[k],
              start: now + delay,
              dur: 420,
              arc: 0.6,
            });
            setTimeout(() => soundManager.effect('card'), delay);
            dealPulse = Math.max(dealPulse, (v.seats.length * 2 * 110 + 400) / 1000);
          }
          c.userData.dealt = true;
          c.visible = true;
          if (face !== (c.userData.card ?? null)) {
            setFace(c, face);
            // Flip: face up = rotation.x -π/2 (lying on the felt).
            const lift = c.position.clone().setY(0.35);
            addTween({
              obj: c,
              from: c.position.clone(),
              to: lift,
              start: now,
              dur: 220,
              arc: 0,
              fromRotX: c.rotation.x,
              toRotX: face ? -Math.PI / 2 : Math.PI / 2,
              onDone: () =>
                addTween({ obj: c, to: o.cardHome[k], start: performance.now(), dur: 220, arc: 0 }),
            });
          }
          if (s.folded) c.visible = false;
        });
      });

      // Board cards: deal + flip.
      v.board.forEach((card, i) => {
        const c = board[i];
        if (c.userData.card === card && c.visible) return;
        setFace(c, card);
        c.visible = true;
        const delay = (i - (last?.board.length ?? 0)) * 160;
        c.position.copy(DEALER_HAND);
        c.rotation.x = Math.PI / 2;
        addTween({
          obj: c,
          from: DEALER_HAND.clone(),
          to: boardHome[i],
          start: now + Math.max(0, delay),
          dur: 520,
          arc: 0.5,
          fromRotX: Math.PI / 2,
          toRotX: -Math.PI / 2,
        });
        setTimeout(() => soundManager.effect('card'), Math.max(0, delay));
        dealPulse = Math.max(dealPulse, 0.8);
      });
      for (let i = v.board.length; i < 5; i++) board[i].visible = false;

      // Pot: collected chips; bets slide in when a street ends.
      const potValue = v.step === 'showdown' || v.step === 'done' ? 0 : v.collected;
      if (pot.userData.value !== potValue) {
        const prevPot = pot.userData.value ?? 0;
        buildPile(pot, potValue, potValue > 300 ? 4 : potValue > 80 ? 2 : 1);
        if (last && potValue > prevPot) {
          seats.forEach((o, i) => {
            if ((last!.seats[i]?.bet ?? 0) > 0) {
              o.bet.userData.collecting = true;
              addTween({
                obj: o.bet,
                from: o.betHome.clone(),
                to: POT_POS.clone(),
                start: now,
                dur: 420,
                arc: 0.2,
                onDone: () => {
                  o.bet.userData.collecting = false;
                  buildPile(o.bet, 0);
                  o.bet.position.copy(o.betHome);
                },
              });
            }
          });
          soundManager.chip(0.8);
        }
      }

      // Push the pot to the winners.
      if (newEvent && (ev.type === 'showdown' || ev.type === 'win') && v.lastHand) {
        flying.clear();
        Object.entries(v.lastHand.won).forEach(([id, amount], k) => {
          const o = seats.find((x) => x.id === id);
          if (!o || amount <= 0) return;
          const pile = new THREE.Group();
          buildPile(pile, amount, amount > 300 ? 3 : 1);
          pile.position.copy(POT_POS);
          flying.add(pile);
          const delay = (ev.type === 'showdown' ? 1600 : 500) + k * 300;
          addTween({
            obj: pile,
            from: POT_POS.clone(),
            to: o.stack.position.clone(),
            start: now + delay,
            dur: 900,
            arc: 0.9,
            onDone: () => {
              flying.remove(pile);
            },
          });
          setTimeout(() => soundManager.effect('win'), delay + 700);
        });
      }

      // Sounds for actions.
      if (newEvent && last && ev.type === 'action') {
        if (ev.action === 'check') soundManager.effect('knock');
        if (ev.action === 'fold') soundManager.effect('card');
        if (ev.action === 'allin') soundManager.effect('fire');
      }
      if (newEvent && last && ev.type === 'runout') soundManager.effect('reveal');
      last = v;
    };

    // --- resize -------------------------------------------------------------------------
    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // --- loop -------------------------------------------------------------------------
    let raf = 0;
    let lastFrame = performance.now();
    let fpsStart = performance.now();
    let frames = 0;
    let slow = 0;
    let degraded = low;
    let lastView: PublicPokerState | null = null;
    let beatAt = 0;
    const tmp = new THREE.Vector3();

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const gap = t - lastFrame;
      const dt = Math.min(0.05, gap / 1000);
      lastFrame = t;
      if (document.hidden || gap > 250) {
        frames = 0;
        fpsStart = t;
      }
      frames++;
      if (t - fpsStart > 2000) {
        const fps = (frames * 1000) / (t - fpsStart);
        slow = fps < 40 ? slow + 1 : 0;
        if (!degraded && slow >= 2) {
          degraded = true;
          renderer.setPixelRatio(1);
          // Turning shadows off at runtime: drop the light's shadow and recompile the
          // materials, or they keep sampling a frozen shadow map (ghost shadows).
          renderer.shadowMap.enabled = false;
          key.castShadow = false;
          scene.traverse((o) => {
            const m = (o as THREE.Mesh).material;
            for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
          });
          propsRef.current.onQualityDrop();
        }
        frames = 0;
        fpsStart = t;
      }

      const p = propsRef.current;
      const v = p.view;
      if (v !== lastView) {
        sync(v, t);
        lastView = v;
      }

      // Tweens.
      for (let i = tweens.length - 1; i >= 0; i--) {
        const tw = tweens[i];
        if (t < tw.start) continue;
        const k = Math.min(1, (t - tw.start) / tw.dur);
        const e = ease(k);
        tw.obj.position.lerpVectors(tw.from, tw.to, e);
        tw.obj.position.y += Math.sin(Math.PI * k) * tw.arc;
        if (tw.fromRotX !== undefined && tw.toRotX !== undefined)
          tw.obj.rotation.x = tw.fromRotX + (tw.toRotX - tw.fromRotX) * e;
        if (k >= 1) {
          tweens.splice(i, 1);
          tw.onDone?.();
        }
      }

      // Dealer: breathing, looks at the player to act, deals with the right arm.
      const time = t / 1000;
      dealer.scale.y = 1 + Math.sin(time * 1.6) * 0.012;
      dealPulse = Math.max(0, dealPulse - dt);
      const toAct = v.toActId ? seats.find((s) => s.id === v.toActId) : null;
      const lookYaw = toAct ? Math.sin(toAct.angle) * 0.5 : Math.sin(time * 0.4) * 0.12;
      head.rotation.y += (lookYaw - head.rotation.y) * Math.min(1, dt * 4);
      const dealing = dealPulse > 0;
      arms[1].rotation.x +=
        ((dealing ? -1.5 + Math.sin(time * 18) * 0.35 : -0.9) - arms[1].rotation.x) *
        Math.min(1, dt * 10);
      arms[0].rotation.x += ((dealing ? -1.2 : -0.9) - arms[0].rotation.x) * Math.min(1, dt * 6);

      // Spotlight + timer ring on the player to act.
      if (toAct && v.turnRemainingMs !== null) {
        ring.visible = true;
        ring.position.copy(onOval(toAct.angle, 0.8, 0.01));
        const turnKey = `${v.event.seq}:${v.toActId}`;
        if (ring.userData.key !== turnKey) {
          ring.userData.key = turnKey;
          ring.userData.at = t;
          ring.userData.total = v.turnRemainingMs;
        }
        const left = Math.max(0, ring.userData.total - (t - ring.userData.at));
        const frac = left / (v.turnSeconds * 1000);
        const lit = Math.ceil(frac * SEG);
        const col = new THREE.Color().setHSL(0.33 * frac, 1, 0.5);
        segs.forEach((m, i) => {
          m.visible = i < lit;
          (m.material as THREE.MeshBasicMaterial).color.copy(col);
        });
        turnSpot.target.position.copy(ring.position);
        turnSpot.position.set(ring.position.x * 0.6, 9, ring.position.z * 0.6 + 1);
        turnSpot.intensity += (220 - turnSpot.intensity) * Math.min(1, dt * 5);
      } else {
        ring.visible = false;
        turnSpot.intensity += (0 - turnSpot.intensity) * Math.min(1, dt * 5);
      }

      // Big pot: it burns.
      const potSize = v.pot;
      const hot = potSize >= 600 && v.step !== 'showdown' && v.step !== 'done';
      flames.forEach((f, i) => {
        f.visible = hot;
        if (!hot) return;
        const seed = f.userData.seed as number;
        const life = (time * (0.8 + seed) + seed * 7) % 1;
        const a = seed * Math.PI * 2 + i;
        f.position.set(
          POT_POS.x + Math.cos(a) * 0.25 * (1 - life),
          0.1 + life * 1.1,
          POT_POS.z + Math.sin(a) * 0.2 * (1 - life),
        );
        const sc = 0.5 * (1 - life) + 0.1;
        f.scale.set(sc, sc * 1.4, 1);
        (f.material as THREE.SpriteMaterial).opacity = 1 - life;
      });

      // All-in run-out: slow close-up and a heartbeat.
      const drama = v.runout || (v.step === 'showdown' && !!v.lastHand?.showdown);
      const camTo = drama ? camClose : camHome;
      const lookTo = drama ? lookClose : lookHome;
      const camSpeed = drama ? 0.9 : 1.6;
      camera.position.lerp(camTo, Math.min(1, dt * camSpeed));
      lookAt.lerp(lookTo, Math.min(1, dt * camSpeed));
      camera.lookAt(lookAt);
      if (v.runout && t > beatAt) {
        soundManager.effect('heartbeat');
        beatAt = t + 900;
      }
      neon.material.color.setHSL(
        drama ? 0.95 : 0.51,
        1,
        0.5 + Math.sin(time * (drama ? 6 : 1.5)) * 0.08,
      );
      (neonGlow.material as THREE.MeshBasicMaterial).color.copy(neon.material.color);

      // Move the HTML seat labels.
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      for (const s of seats) {
        const el = p.anchors.current.get(s.id);
        if (!el) continue;
        tmp.copy(s.anchor).project(camera);
        el.style.transform = `translate(${((tmp.x + 1) / 2) * w}px, ${((1 - tmp.y) / 2) * h}px) translate(-50%, -50%)`;
      }
      const potEl = p.anchors.current.get('__pot');
      if (potEl) {
        tmp
          .copy(POT_POS)
          .setZ(POT_POS.z + 0.45)
          .project(camera);
        potEl.style.transform = `translate(${((tmp.x + 1) / 2) * w}px, ${((1 - tmp.y) / 2) * h}px) translate(-50%, -50%)`;
      }

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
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
      texCache.forEach((t) => t.dispose());
      feltTex.dispose();
      flameTex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
    // The scene is built once; it reads the latest props every frame.
  }, []);

  return <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />;
}
