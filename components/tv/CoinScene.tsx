'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CoinFlipStage as Stage, CoinSide } from '@/lib/games/coinFlip';
import { soundManager } from '@/lib/sound';
import { watchSize } from '@/components/ui/watchSize';

export interface CoinSceneProps {
  stage: Stage;
  /** Result of the current flip (host-side state; the TV is the host). */
  result: CoinSide | null;
  /** Host clock time the toss animation started (ms). */
  tossStartedAt: number | null;
  tossDurationMs: number;
  flip: number;
  lowQuality: boolean;
  onQualityDrop: () => void;
  /** Chips in the pot: drawn as 3D chip stacks around the landing spot. */
  pot: number;
}

// Toss timeline, as fractions of the toss duration.
const T_LAUNCH = 0.06;
const T_LAND = 0.78;
const T_SETTLE = 0.95;
const PEAK = 4.6;
const COIN_R = 1;
const COIN_H = 0.13;
const REST_Y = COIN_H / 2;

function faceTexture(label: string, sub: string): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size * 0.4, size * 0.35, 20, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#fff3b0');
  grad.addColorStop(0.45, '#f4c542');
  grad.addColorStop(0.85, '#b8860b');
  grad.addColorStop(1, '#7a5600');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  // Rims
  g.strokeStyle = '#8a6200';
  g.lineWidth = 18;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 26, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#ffe58a';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 44, 0, Math.PI * 2);
  g.stroke();
  // Dots around the rim
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.fillStyle = i % 2 ? '#ffe58a' : '#9a7000';
    g.beginPath();
    g.arc(size / 2 + Math.cos(a) * 205, size / 2 + Math.sin(a) * 205, 6, 0, Math.PI * 2);
    g.fill();
  }
  // Engraved label: dark offset + light top = embossed look
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 190px Rubik, Heebo, Arial, sans-serif';
  g.fillStyle = 'rgba(90, 55, 0, 0.85)';
  g.fillText(label, size / 2 + 6, size / 2 + 6);
  g.fillStyle = '#fff6d0';
  g.fillText(label, size / 2, size / 2);
  g.font = '700 48px Rubik, Heebo, Arial, sans-serif';
  g.fillStyle = '#7a5600';
  g.fillText(sub, size / 2, size / 2 + 132);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.center.set(0.5, 0.5);
  return tex;
}

function edgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 16;
  const g = c.getContext('2d')!;
  for (let x = 0; x < 512; x += 8) {
    g.fillStyle = (x / 8) % 2 ? '#c9971a' : '#f6d365';
    g.fillRect(x, 0, 8, 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

// --- pot: 3D casino chips ------------------------------------------------------------
const CHIP_R = 0.5;
const CHIP_H = 0.11;
const POT_COLORS = ['#ffb800', '#ff2e5b', '#00c8e0', '#9b5cff', '#2bd977', '#ff8a1f'];
/** Stacks around the landing spot: four behind the coin in an arc, two at the front sides. */
const POT_STACKS = [
  { x: -1.95, z: -1.25, h: 0.9 },
  { x: -0.72, z: -2.05, h: 1.3 },
  { x: 0.72, z: -2.05, h: 1.1 },
  { x: 1.95, z: -1.25, h: 0.85 },
  { x: -2.5, z: 0.75, h: 0.5 },
  { x: 2.5, z: 0.7, h: 0.55 },
];

/** How many chips the pile shows for a pot (log scale: 50 and 5,000 both look right). */
function potChipCount(amount: number): number {
  if (amount <= 0) return 0;
  return Math.round(Math.min(90, 18 + 26 * Math.log10(1 + amount / 15)));
}

function chipEdgeTexture(color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 16);
  g.fillStyle = '#f4f4f4';
  for (let i = 0; i < 8; i++) g.fillRect(i * 32 + 10, 0, 12, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function chipTopTexture(color: string): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const m = size / 2;
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  // edge spots
  g.fillStyle = '#f4f4f4';
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(m, m);
    g.arc(m, m, m, a0, a0 + 0.28);
    g.fill();
  }
  // inlay
  g.fillStyle = color;
  g.beginPath();
  g.arc(m, m, m * 0.72, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 4;
  g.beginPath();
  g.arc(m, m, m * 0.58, 0, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/**
 * Slow-motion time warp: the animation clock runs at normal speed for the climb
 * and slows down dramatically on the way down, right before landing.
 */
function warp(t: number): number {
  const slowStart = 0.42;
  if (t < slowStart) return t * 1.18;
  const base = slowStart * 1.18;
  const rest = (t - slowStart) / (1 - slowStart);
  // ease-out: fast → slow, reaching 1 at t = 1
  return base + (1 - base) * (1 - Math.pow(1 - rest, 2.2));
}

export function CoinScene(props: CoinSceneProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const buildPotRef = useRef<((amount: number) => void) | null>(null);
  useEffect(() => {
    buildPotRef.current?.(props.pot);
  }, [props.pot]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // --- renderer / scene / camera ---------------------------------------------
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    let maxDpr = propsRef.current.lowQuality ? 1 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.shadowMap.enabled = !propsRef.current.lowQuality;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x05060f, 12, 26);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    const camHome = new THREE.Vector3(0, 4.4, 8.6);
    const lookHome = new THREE.Vector3(0, 1.4, 0);
    camera.position.copy(camHome);
    camera.lookAt(lookHome);

    // --- stage -------------------------------------------------------------------
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(7, 96),
      new THREE.MeshStandardMaterial({ color: 0x0b0e1e, roughness: 0.35, metalness: 0.6 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ringMat = (color: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.035, 12, 160), ringMat(0x00f0ff));
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.01;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.025, 12, 160), ringMat(0xff2e93));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.01;
    scene.add(ring1, ring2);

    scene.add(new THREE.AmbientLight(0x8090ff, 0.25));
    const key = new THREE.SpotLight(0xfff1d6, 260, 30, Math.PI / 7, 0.45, 1.6);
    key.position.set(0, 11, 2.5);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    scene.add(key, key.target);
    const rimPink = new THREE.SpotLight(0xff2e93, 90, 30, Math.PI / 6, 0.6, 1.5);
    rimPink.position.set(-7, 6, -3);
    const rimCyan = new THREE.SpotLight(0x00f0ff, 90, 30, Math.PI / 6, 0.6, 1.5);
    rimCyan.position.set(7, 6, -3);
    scene.add(rimPink, rimCyan);
    const sweep = new THREE.SpotLight(0xffffff, 40, 25, Math.PI / 12, 0.5, 1.4);
    sweep.position.set(0, 9, 6);
    scene.add(sweep, sweep.target);

    // --- coin ----------------------------------------------------------------------
    const headsTex = faceTexture('עץ', 'מגה גיים');
    const tailsTex = faceTexture('פלי', 'מגה גיים');
    tailsTex.rotation = Math.PI; // bottom cap is mirrored; keep the text upright when it faces up
    const gold = { metalness: 1, roughness: 0.22, envMapIntensity: 1.2 };
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(COIN_R, COIN_R, COIN_H, 96, 1), [
      new THREE.MeshStandardMaterial({ ...gold, map: edgeTexture(), color: 0xffd36a }),
      new THREE.MeshStandardMaterial({ ...gold, map: headsTex, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ ...gold, map: tailsTex, roughness: 0.3 }),
    ]);
    coin.castShadow = true;
    const coinPivot = new THREE.Group();
    coinPivot.add(coin);
    scene.add(coinPivot);

    // --- pot: chip stacks that rain down when the game starts ----------------------
    const chipGeo = new THREE.CylinderGeometry(CHIP_R, CHIP_R, CHIP_H, 48, 1);
    const chipMats = POT_COLORS.map((color) => {
      const edgeTex = chipEdgeTexture(color);
      const topTex = chipTopTexture(color);
      // Self-lit from the texture so the colors stay saturated under the spotlights.
      const side = new THREE.MeshStandardMaterial({
        map: edgeTex,
        emissiveMap: edgeTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.18,
        roughness: 0.45,
        metalness: 0.1,
      });
      const top = new THREE.MeshStandardMaterial({
        map: topTex,
        emissiveMap: topTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.22,
        roughness: 0.35,
        metalness: 0.15,
      });
      return [side, top, top];
    });
    const potGroup = new THREE.Group();
    scene.add(potGroup);
    let potChips: Array<{ mesh: THREE.Mesh; y: number; at: number }> = [];
    let builtPot = -1;
    const buildPot = (amount: number) => {
      if (amount === builtPot) return;
      builtPot = amount;
      potGroup.clear();
      potChips = [];
      const total = potChipCount(amount);
      const weight = POT_STACKS.reduce((a, s) => a + s.h, 0);
      const start = performance.now() + 250;
      let order = 0;
      POT_STACKS.forEach((s, si) => {
        const n = Math.round((total * s.h) / weight);
        for (let i = 0; i < n; i++) {
          const mesh = new THREE.Mesh(chipGeo, chipMats[si % chipMats.length]);
          const y = CHIP_H / 2 + i * CHIP_H;
          mesh.position.set(
            s.x + (Math.random() - 0.5) * 0.06,
            y + 6,
            s.z + (Math.random() - 0.5) * 0.06,
          );
          mesh.rotation.y = Math.random() * Math.PI * 2;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          potGroup.add(mesh);
          potChips.push({ mesh, y, at: start + (order++ / Math.max(1, total)) * 1600 });
        }
      });
    };
    buildPot(propsRef.current.pot);
    buildPotRef.current = buildPot;

    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(1.9, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffb800,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.02;
    scene.add(glow);

    // --- particles: floating dust + landing burst ---------------------------------
    const DUST = propsRef.current.lowQuality ? 120 : 420;
    const dustGeo = new THREE.BufferGeometry();
    const dustPos = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 16;
      dustPos[i * 3 + 1] = Math.random() * 8;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 10;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x9fe8ff,
        size: 0.05,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scene.add(dust);

    const BURST = 160;
    const burstGeo = new THREE.BufferGeometry();
    const burstPos = new Float32Array(BURST * 3);
    const burstVel = new Float32Array(BURST * 3);
    burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPos, 3));
    const burstMat = new THREE.PointsMaterial({
      color: 0xffd24a,
      size: 0.09,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    scene.add(new THREE.Points(burstGeo, burstMat));
    let burstAt = -1;
    const fireBurst = (now: number) => {
      burstAt = now;
      for (let i = 0; i < BURST; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.5 + Math.random() * 3.5;
        burstPos.set([0, 0.15, 0], i * 3);
        burstVel.set([Math.cos(a) * sp, 2 + Math.random() * 4, Math.sin(a) * sp], i * 3);
      }
      burstGeo.attributes.position.needsUpdate = true;
    };

    // --- sizing -------------------------------------------------------------------------
    const resize = (cw: number, ch: number, dpr: number) => {
      const w = cw || 1;
      const h = ch || 1;
      renderer.setPixelRatio(Math.min(dpr, maxDpr));
      // The canvas fills its box by CSS; setSize must not pin it in pixels (stage 6.5).
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    // Resize, fullscreen and pixel-ratio changes, one call per frame (stage 6.5).
    const unwatch = watchSize(mount, resize);

    // --- animation state -----------------------------------------------------------
    let raf = 0;
    let lastFrame = performance.now();
    let fpsWindowStart = performance.now();
    let frames = 0;
    let degraded = propsRef.current.lowQuality;
    let slowWindows = 0;
    let soundState = { flip: -1, whoosh: false, shimmer: false, land: false };
    const lookAt = lookHome.clone();

    const loop = (frameTime: number) => {
      raf = requestAnimationFrame(loop);
      const gap = frameTime - lastFrame;
      const dt = Math.min(0.05, gap / 1000);
      lastFrame = frameTime;
      // A hidden / throttled tab is not a slow device: restart the measurement.
      if (document.hidden || gap > 250) {
        frames = 0;
        fpsWindowStart = frameTime;
      }
      const p = propsRef.current;
      const now = Date.now();
      const time = frameTime / 1000;

      // Auto low-quality mode: if the frame rate sags, drop shadows & resolution.
      frames++;
      if (frameTime - fpsWindowStart > 2000) {
        const fps = (frames * 1000) / (frameTime - fpsWindowStart);
        slowWindows = fps < 40 ? slowWindows + 1 : 0;
        if (!degraded && slowWindows >= 2) {
          degraded = true;
          maxDpr = 1;
          renderer.setPixelRatio(1);
          renderer.shadowMap.enabled = false;
          key.castShadow = false;
          // Recompile so no material keeps sampling the frozen shadow map.
          scene.traverse((o) => {
            const m = (o as THREE.Mesh).material;
            for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
          });
          dust.visible = false;
          p.onQualityDrop();
        }
        frames = 0;
        fpsWindowStart = frameTime;
      }

      if (soundState.flip !== p.flip)
        soundState = { flip: p.flip, whoosh: false, shimmer: false, land: false };

      // --- coin pose by stage ---
      let camPull = 0; // 0 = home, 1 = zoomed on the coin
      let glowTarget = 0;
      const tossing = p.stage === 'flipping' && p.tossStartedAt !== null && p.result;
      if (tossing) {
        const t = clamp01((now - p.tossStartedAt!) / p.tossDurationMs);
        const finalRot = Math.PI * 2 * 8 + (p.result === 'tails' ? Math.PI : 0);
        if (t < T_LAUNCH) {
          // crouch before the throw
          const k = t / T_LAUNCH;
          coinPivot.position.set(0, REST_Y - Math.sin(k * Math.PI) * 0.04, 0);
          coin.rotation.set(0, 0, 0);
        } else if (t < T_LAND) {
          if (!soundState.whoosh) {
            soundState.whoosh = true;
            soundManager.effect('whoosh');
          }
          const k = warp((t - T_LAUNCH) / (T_LAND - T_LAUNCH));
          if (k > 0.55 && !soundState.shimmer) {
            soundState.shimmer = true;
            soundManager.effect('shimmer');
          }
          // arc: up and slightly forward, then down
          const y = REST_Y + 4 * PEAK * k * (1 - k);
          coinPivot.position.set(Math.sin(k * Math.PI) * 0.5, y, Math.sin(k * Math.PI) * 0.8);
          coin.rotation.set(finalRot * easeOutCubic(k), 0, Math.sin(k * Math.PI * 3) * 0.25);
          camPull = clamp01((k - 0.5) / 0.5);
        } else {
          if (!soundState.land) {
            soundState.land = true;
            soundManager.effect('land');
            fireBurst(frameTime);
          }
          // bounce twice and settle with a wobble
          const k = clamp01((t - T_LAND) / (T_SETTLE - T_LAND));
          const bounce = Math.abs(Math.sin(k * Math.PI * 2)) * 0.45 * Math.pow(1 - k, 2);
          coinPivot.position.set(0, REST_Y + bounce, 0);
          const wobble = Math.sin(k * Math.PI * 7) * 0.22 * Math.pow(1 - k, 2);
          coin.rotation.set(finalRot + wobble, 0, wobble * 0.6);
          camPull = 1;
          glowTarget = k;
        }
      } else if ((p.stage === 'reveal' || p.stage === 'done') && p.result) {
        coinPivot.position.set(0, REST_Y, 0);
        coin.rotation.set(p.result === 'tails' ? Math.PI : 0, 0, 0);
        camPull = 1;
        glowTarget = 0.7 + Math.sin(time * 4) * 0.3;
      } else {
        // guessing: hover and turn slowly so both faces show
        coinPivot.position.set(0, 1.9 + Math.sin(time * 1.6) * 0.18, 0);
        coin.rotation.set(Math.PI / 2 + Math.sin(time * 0.9) * 0.25, 0, time * 1.4);
      }

      // camera: dolly towards the coin for the slow-motion and the result
      const eased = easeOutCubic(camPull);
      camera.position.set(0, camHome.y - eased * 1.6, camHome.z - eased * 3.4);
      lookAt.set(0, lookHome.y - eased * 1.1, 0);
      camera.lookAt(lookAt);

      // light dressing
      sweep.target.position.set(Math.sin(time * 0.7) * 3, 0, Math.cos(time * 0.5) * 2);
      ring1.rotation.z = time * 0.2;
      ring2.rotation.z = -time * 0.12;
      (ring1.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(time * 3) * 0.3;
      const glowMat = glow.material as THREE.MeshBasicMaterial;
      glowMat.opacity += (glowTarget * 0.55 - glowMat.opacity) * Math.min(1, dt * 6);

      // dust drift
      if (dust.visible) {
        const arr = dustGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < DUST; i++) {
          arr[i * 3 + 1] += dt * 0.25;
          if (arr[i * 3 + 1] > 8) arr[i * 3 + 1] = 0;
        }
        dustGeo.attributes.position.needsUpdate = true;
      }

      // pot chips raining into their stacks
      for (const c of potChips) {
        const k = clamp01((frameTime - c.at) / 420);
        if (k >= 1) {
          if (c.mesh.position.y !== c.y) c.mesh.position.y = c.y;
          continue;
        }
        // fall with a little bounce at the end
        const fall = Math.pow(1 - k, 2) * 6;
        const bounce = k > 0.8 ? Math.sin(((k - 0.8) / 0.2) * Math.PI) * 0.05 : 0;
        c.mesh.position.y = c.y + fall + bounce;
      }

      // landing burst
      if (burstAt > 0) {
        const age = (frameTime - burstAt) / 1000;
        burstMat.opacity = Math.max(0, 1 - age / 1.4);
        for (let i = 0; i < BURST; i++) {
          burstVel[i * 3 + 1] -= 9.8 * dt;
          burstPos[i * 3] += burstVel[i * 3] * dt;
          burstPos[i * 3 + 1] = Math.max(0.02, burstPos[i * 3 + 1] + burstVel[i * 3 + 1] * dt);
          burstPos[i * 3 + 2] += burstVel[i * 3 + 2] * dt;
        }
        burstGeo.attributes.position.needsUpdate = true;
        if (age > 1.5) burstAt = -1;
      }

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
      buildPotRef.current = null;
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : mesh.material
            ? [mesh.material]
            : [];
        mats.forEach((m) => {
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        });
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />;
}
