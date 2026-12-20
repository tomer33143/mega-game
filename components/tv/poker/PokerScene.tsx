'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PublicPokerState } from '@/lib/protocol';
import { soundManager } from '@/lib/sound';
import { cardDataUrl } from '@/components/poker/cardSvg';
import { placeOutside } from '../outsideLabels';
import {
  drawTvCard,
  fourColorDeck,
  onFourColorChange,
  TV_CARD_H,
  TV_CARD_W,
} from '@/components/poker/tvCard';
import { buildDealer } from './dealerModel';
import { fitFov } from '@/components/ui/fitFov';
import { watchSize } from '@/components/ui/watchSize';

/** The scene's width : height on a 1920×1080 TV, where the camera was tuned. */
const TABLE_ASPECT = 2.4;
/** Stage 10: a little wider than before (36°), so the seat labels fit outside the rail. */
const TABLE_FOV = 42;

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
/** Board cards: 30% larger than before (1.45) and tilted toward the camera (stage 4.5). */
const BOARD_SCALE = 1.9;
const BOARD_TILT = (25 * Math.PI) / 180;
const BOARD_FACE_UP = -Math.PI / 2 + BOARD_TILT;
/** Raise the tilted board card so its near edge stays above the felt. */
const BOARD_Y = 0.012 + ((CARD_H * BOARD_SCALE) / 2) * Math.sin(BOARD_TILT);
const CHIP_COLORS = [0xe8173f, 0x1f6dff, 0x18a957, 0x1b1b24, 0x8b2cff, 0xf2a900];

/** Seats around the oval, leaving the far side to the dealer. Angle 0 = nearest the camera. */
export function seatAngles(n: number): number[] {
  if (n <= 1) return [0];
  if (n === 2) return [-1.1, 1.1];
  const span = (n >= 7 ? 290 : 250) * (Math.PI / 180);
  return Array.from({ length: n }, (_, i) => -span / 2 + (span * i) / (n - 1));
}

const TABLE_CENTER = new THREE.Vector3(0, 0.15, 0);
/** The HUD line at the top of the poker stage stays free of seat labels. */
const LABEL_TOP_PX = 58;
const onOval = (angle: number, scale: number, y = 0) =>
  new THREE.Vector3(Math.sin(angle) * RX * scale, y, Math.cos(angle) * RZ * scale);

// --- textures -------------------------------------------------------------------------

let cardAnisotropy = 8;
/** The renderer's max anisotropy, so cards stay sharp at a grazing angle. */
export function setCardAnisotropy(n: number) {
  cardAnisotropy = Math.max(1, n);
}

/**
 * A card texture for the 3D tables: a 512×716 canvas with the same card faces as the card
 * games and the phone (`cardSvg`: pips in the classic layout, drawn court cards, an index in
 * both corners; stage 10, after "the poker cards don't look good"). `drawTvCard` paints
 * first (and the back), and the SVG face is drawn over it once it loads. With mipmaps and
 * max anisotropy. `userData.redraw()` repaints it (four-color deck on or off).
 */
export function cardTexture(card: string | null): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = TV_CARD_W;
  c.height = TV_CARD_H;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  let gen = 0;
  const paint = () => {
    drawTvCard(g, card);
    tex.needsUpdate = true;
    if (!card || typeof Image === 'undefined') return;
    const mine = ++gen;
    const img = new Image();
    img.onload = () => {
      if (mine !== gen) return;
      g.clearRect(0, 0, TV_CARD_W, TV_CARD_H);
      g.drawImage(img, 0, 0, TV_CARD_W, TV_CARD_H);
      tex.needsUpdate = true;
    };
    img.src = cardDataUrl(card, false, fourColorDeck());
  };
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = cardAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData.redraw = paint;
  paint();
  return tex;
}

/** Cards ignore lights, tone mapping and fog: pure white, true colors. */
export function cardMaterial(map: THREE.Texture | null = null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
}

/** A soft rounded glow for a winning card (used additively, tinted gold). */
export function cardGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.filter = 'blur(12px)';
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(22, 22, 84, 116, 16);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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
    let maxDpr = low ? 1 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    setCardAnisotropy(renderer.capabilities.getMaxAnisotropy());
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

    // --- dealer (procedural, see dealerModel.ts) ---------------------------------------------
    const female = propsRef.current.view.dealer === 'female';
    const rig = buildDealer(female, low);
    const dealer = rig.root;
    const { head, arms } = rig;
    dealer.position.copy(DEALER_POS);
    scene.add(dealer);
    let dealPulse = 0; // seconds of "dealing" arm motion left

    // --- shared card / chip resources -----------------------------------------------------
    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const texCache = new Map<string, THREE.CanvasTexture>();
    const offFour = onFourColorChange(() =>
      texCache.forEach((t) => (t.userData.redraw as (() => void) | undefined)?.()),
    );
    const tex = (card: string | null) => {
      const k = card ?? 'back';
      if (!texCache.has(k)) texCache.set(k, cardTexture(card));
      return texCache.get(k)!;
    };
    const backMat = cardMaterial(tex(null));
    const glowTex = cardGlowTexture();
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffc23d,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const glowGeo = new THREE.PlaneGeometry(CARD_W * 1.45, CARD_H * 1.35);
    /** A two-sided card: front face up when rotation.x = -π/2. */
    const makeCard = () => {
      const g = new THREE.Group();
      const front = new THREE.Mesh(cardGeo, cardMaterial());
      const back = new THREE.Mesh(cardGeo, backMat);
      back.rotation.y = Math.PI;
      front.castShadow = back.castShadow = !low;
      // Gold glow behind the card, shown on the showdown winner's cards.
      const glow = new THREE.Mesh(glowGeo, glowMat);
      glow.position.z = -0.004;
      glow.visible = false;
      g.add(glow, front, back);
      g.userData.front = front;
      g.userData.glow = glow;
      g.userData.card = undefined as string | null | undefined;
      return g;
    };
    const setFace = (g: THREE.Group, card: string | null) => {
      if (g.userData.card === card) return;
      g.userData.card = card;
      const m = (g.userData.front as THREE.Mesh).material as THREE.MeshBasicMaterial;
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
      (_, i) => new THREE.Vector3((i - 2) * (CARD_W + 0.08) * BOARD_SCALE, BOARD_Y, -0.45),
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
          anchor: onOval(angle, 1.1, 0.15),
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
          toRotX: BOARD_FACE_UP,
        });
        setTimeout(() => soundManager.effect('card'), Math.max(0, delay));
        dealPulse = Math.max(dealPulse, 0.8);
      });
      for (let i = v.board.length; i < 5; i++) board[i].visible = false;

      // Showdown: the winners' cards glow gold.
      const lh = v.lastHand;
      const glowIds =
        lh && lh.showdown && lh.handNo === v.handNo
          ? // Pots someone else could win too (an uncalled bet coming back is not a win).
            new Set(
              lh.pots
                .filter((p) => p.eligible.length >= 2)
                .flatMap((p) => Object.keys(p.shares).filter((id) => p.shares[id] > 0)),
            )
          : null;
      v.seats.forEach((s, i) => {
        const on = !!glowIds?.has(s.id) && !!s.cards;
        seats[i]?.cards.forEach((c) => ((c.userData.glow as THREE.Mesh).visible = on));
      });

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
    const resize = (cw: number, ch: number, dpr: number) => {
      const w = cw || 1;
      const h = ch || 1;
      renderer.setPixelRatio(Math.min(dpr, maxDpr));
      // The canvas fills its box by CSS; setSize must not pin it in pixels (stage 6.5).
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      // Narrow screens see the whole table too (stage 6.5).
      camera.fov = fitFov(TABLE_FOV, camera.aspect, TABLE_ASPECT);
      camera.updateProjectionMatrix();
    };
    // Resize, fullscreen and pixel-ratio changes, one call per frame (stage 6.5).
    const unwatch = watchSize(mount, resize);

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
          maxDpr = 1;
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
      rig.blink(time);
      glowMat.opacity = 0.75 + Math.sin(time * 4) * 0.25;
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
      // Stage 10: outside the rail, never over the cards, chips or each other.
      const toScreen = (v: THREE.Vector3) => {
        tmp.copy(v).project(camera);
        return { x: ((tmp.x + 1) / 2) * w, y: ((1 - tmp.y) / 2) * h };
      };
      const labels: { id: string; el: HTMLElement; rim: { x: number; y: number } }[] = [];
      for (const s of seats) {
        const el = p.anchors.current.get(s.id);
        if (el) labels.push({ id: s.id, el, rim: toScreen(s.anchor) });
      }
      if (labels.length && w && h)
        placeOutside(labels, toScreen(TABLE_CENTER), w, h, {
          top: LABEL_TOP_PX,
          bottom: 8,
          side: 8,
        });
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
      texCache.forEach((t) => t.dispose());
      offFour();
      glowTex.dispose();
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
