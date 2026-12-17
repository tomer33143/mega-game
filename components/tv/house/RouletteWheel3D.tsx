'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { pocketColor, WHEEL_ORDER } from '@/lib/games/roulette/table';
import type { RouletteStage } from '@/lib/protocol/roulette';
import { soundManager } from '@/lib/sound';
import { fitFov } from '@/components/ui/fitFov';
import { watchSize } from '@/components/ui/watchSize';

const N = 37;
const STEP = (Math.PI * 2) / N;
/** Radii of the wheel parts (world units). */
const R = {
  bowl: 1.62,
  track: 1.36,
  deflect: 1.18,
  numbersOut: 1.08,
  numbersIn: 0.9,
  pocketsOut: 0.9,
  pocketsIn: 0.68,
  cone: 0.66,
  ball: 0.034,
};
const POCKET_R = (R.pocketsOut + R.pocketsIn) / 2;
const ROTOR_SPEED = 0.45; // rad/s

/** A point on the wheel at world angle `a` (same convention as RingGeometry laid flat). */
const at = (a: number, r: number, y: number) =>
  new THREE.Vector3(Math.cos(a) * r, y, -Math.sin(a) * r);

const COLORS = { red: 0xb3121f, black: 0x121218, green: 0x0b7d40 };

function woodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#5a2a10');
  grad.addColorStop(0.5, '#7a3c17');
  grad.addColorStop(1, '#4e230c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 64);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${30 + Math.random() * 30},${10 + Math.random() * 10},0,${0.15 + Math.random() * 0.25})`;
    g.lineWidth = 0.5 + Math.random() * 1.5;
    g.beginPath();
    const y = Math.random() * 64;
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 40 + i) * 3);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function numberTexture(n: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 96;
  const g = c.getContext('2d')!;
  const col = pocketColor(n);
  g.fillStyle = col === 'red' ? '#b3121f' : col === 'green' ? '#0b7d40' : '#121218';
  g.fillRect(0, 0, 64, 96);
  g.fillStyle = '#f5e6c0';
  g.font = 'bold 44px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 32, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface WheelProps {
  stage: RouletteStage;
  /** Result stage: the number to land on. */
  result: number | null;
  /** Previous result, where the ball rests between spins. */
  rest: number | null;
  settleMs: number;
  /** ms since the current stage began. */
  sinceStageMs: number;
  lowQuality?: boolean;
}

/**
 * A European roulette wheel in wood and gold. The ball circles while the
 * number is still undrawn, and when the result arrives it eases (relative to
 * the turning rotor) into that pocket, so it always lands there naturally.
 * The camera follows the ball in for the landing.
 */
export function RouletteWheel3D(props: WheelProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const low = !!propsRef.current.lowQuality;
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    let maxDpr = low ? 1 : 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 50);
    const camHome = new THREE.Vector3(0, 4.3, 3.45);
    const lookHome = new THREE.Vector3(0, -0.1, 0.05);
    camera.position.copy(camHome);
    camera.lookAt(lookHome);

    scene.add(new THREE.AmbientLight(0xffe7c4, 0.35));
    const key = new THREE.SpotLight(0xfff1d6, 60, 14, Math.PI / 5, 0.5, 1.4);
    key.position.set(0.6, 5, 1.2);
    key.castShadow = !low;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key, key.target);
    const rim = new THREE.PointLight(0xffb347, 6, 8);
    rim.position.set(-2.2, 1.4, -1.6);
    scene.add(rim);

    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 1, roughness: 0.22 });
    const wood = new THREE.MeshStandardMaterial({
      map: woodTexture(),
      roughness: 0.45,
      metalness: 0.05,
    });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 0.35 });

    // --- the bowl (static) ------------------------------------------------------------
    const bowlProfile = [
      new THREE.Vector2(R.bowl + 0.12, -0.25),
      new THREE.Vector2(R.bowl + 0.14, 0.06),
      new THREE.Vector2(R.bowl, 0.1),
      new THREE.Vector2(R.track + 0.06, 0.04),
      new THREE.Vector2(R.track, 0.0),
      new THREE.Vector2(R.deflect, -0.08),
      new THREE.Vector2(R.numbersOut + 0.02, -0.12),
    ];
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlProfile, 128), wood);
    bowl.receiveShadow = true;
    scene.add(bowl);
    const trackRing = new THREE.Mesh(
      new THREE.LatheGeometry(
        [new THREE.Vector2(R.track + 0.07, 0.045), new THREE.Vector2(R.deflect, -0.075)],
        128,
      ),
      darkWood,
    );
    trackRing.receiveShadow = true;
    scene.add(trackRing);
    const goldRim = new THREE.Mesh(new THREE.TorusGeometry(R.bowl + 0.13, 0.025, 12, 160), gold);
    goldRim.rotation.x = Math.PI / 2;
    goldRim.position.y = 0.07;
    scene.add(goldRim);
    // Diamonds (deflectors) on the track.
    for (let i = 0; i < 8; i++) {
      const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), gold);
      d.scale.set(1, 0.5, 1.8);
      const a = (i / 8) * Math.PI * 2;
      d.position.copy(at(a, R.deflect + 0.07, -0.05));
      d.rotation.y = a;
      d.castShadow = true;
      scene.add(d);
    }

    // --- the rotor (turns) ---------------------------------------------------------------
    const rotor = new THREE.Group();
    rotor.position.y = -0.14;
    scene.add(rotor);
    const flat = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.receiveShadow = true;
      rotor.add(m);
      return m;
    };
    flat(new THREE.CircleGeometry(R.numbersOut + 0.01, 96), darkWood, -0.002);
    WHEEL_ORDER.forEach((n, i) => {
      const a0 = i * STEP - STEP / 2;
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS[pocketColor(n)],
        roughness: 0.35,
        metalness: 0.1,
      });
      // Pocket floor, a little lower than the numbers.
      flat(new THREE.RingGeometry(R.pocketsIn, R.pocketsOut, 3, 1, a0, STEP), mat, -0.03);
      // Number plate.
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(
          STEP * ((R.numbersOut + R.numbersIn) / 2) * 0.98,
          R.numbersOut - R.numbersIn,
        ),
        new THREE.MeshStandardMaterial({ map: numberTexture(n), roughness: 0.4 }),
      );
      const holder = new THREE.Group();
      holder.rotation.y = i * STEP - Math.PI / 2;
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(0, 0.001, -(R.numbersOut + R.numbersIn) / 2);
      // Face outward: the plate's "up" points away from the centre.
      holder.add(plate);
      rotor.add(holder);
      // Gold frets between pockets.
      const fret = new THREE.Mesh(
        new THREE.BoxGeometry(R.pocketsOut - R.pocketsIn + 0.02, 0.05, 0.012),
        gold,
      );
      fret.position.copy(at(a0, POCKET_R, 0));
      fret.rotation.y = a0;
      fret.castShadow = true;
      rotor.add(fret);
    });
    const ringIn = new THREE.Mesh(new THREE.TorusGeometry(R.pocketsIn, 0.014, 8, 128), gold);
    ringIn.rotation.x = Math.PI / 2;
    rotor.add(ringIn);
    const ringOut = new THREE.Mesh(new THREE.TorusGeometry(R.pocketsOut, 0.012, 8, 128), gold);
    ringOut.rotation.x = Math.PI / 2;
    rotor.add(ringOut);
    // Centre cone and turret.
    const cone = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(R.cone, -0.02),
          new THREE.Vector2(R.cone * 0.6, 0.08),
          new THREE.Vector2(0.14, 0.14),
          new THREE.Vector2(0.0, 0.15),
        ],
        96,
      ),
      wood,
    );
    cone.castShadow = true;
    rotor.add(cone);
    const turret = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.26, 24), gold);
    stem.position.y = 0.26;
    turret.add(stem);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 24, 16), gold);
    knob.position.y = 0.41;
    turret.add(knob);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 12), gold);
      arm.rotation.z = Math.PI / 2;
      arm.rotation.y = (i * Math.PI) / 2;
      arm.position.y = 0.3;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), gold);
      tip.position.copy(at((i * Math.PI) / 2, 0.21, 0.3));
      turret.add(arm, tip);
    }
    turret.children.forEach((c) => (c.castShadow = true));
    rotor.add(turret);

    // --- the ball ------------------------------------------------------------------------
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(R.ball, 24, 16),
      new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.15, metalness: 0.05 }),
    );
    ball.castShadow = true;
    scene.add(ball);

    const resize = (cw: number, ch: number, dpr: number) => {
      const w = cw || 1;
      const h = ch || 1;
      renderer.setPixelRatio(Math.min(dpr, maxDpr));
      // The canvas fills its box by CSS; setSize must not pin it in pixels (stage 6.5).
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = w / Math.max(1, h);
      // A narrow, tall box (4:3 TV) would cut the wheel's sides: widen the view (stage 6.5).
      camera.fov = fitFov(36, camera.aspect, 1.25);
      camera.updateProjectionMatrix();
    };
    // Resize, fullscreen and pixel-ratio changes, one call per frame (stage 6.5).
    const unwatch = watchSize(mount, resize);

    // --- motion -----------------------------------------------------------------------------
    let rho = 0; // rotor angle
    // Ball angle relative to the rotor, and its relative speed.
    const pocketGamma = (n: number | null) =>
      n === null ? 0 : WHEEL_ORDER.indexOf(n as never) * STEP;
    let gamma = pocketGamma(propsRef.current.rest);
    let vGamma = 0;
    let mode: 'rest' | 'spin' | 'settle' | 'landed' = 'rest';
    let settle: { g0: number; delta: number; start: number; dur: number; target: number } | null =
      null;
    let last = performance.now();
    let raf = 0;
    let lastRound = '';
    const lookAt = lookHome.clone();

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const p = propsRef.current;
      rho += ROTOR_SPEED * dt;
      rotor.rotation.y = rho;

      // Stage changes.
      const stageKey = `${p.stage}:${p.result}`;
      if (stageKey !== lastRound) {
        lastRound = stageKey;
        if (p.stage === 'spinning' && mode !== 'spin') {
          mode = 'spin';
          vGamma = -6.5;
          soundManager.effect('ball');
        }
        if (p.stage === 'result' && p.result !== null && mode !== 'settle' && mode !== 'landed') {
          const left = Math.max(0.6, (p.settleMs - p.sinceStageMs) / 1000);
          if (mode !== 'spin') {
            // Came in late (a refresh): start circling now.
            vGamma = -5;
          }
          const target = pocketGamma(p.result);
          // Ease-out cubic starts at 3Δ/D: pick the lap that matches the current speed.
          const want = (vGamma * left) / 3;
          const base = target - gamma;
          const k = Math.round((want - base) / (Math.PI * 2));
          let delta = base + k * Math.PI * 2;
          if (delta > -Math.PI) delta -= Math.PI * 2;
          settle = { g0: gamma, delta, start: t, dur: left * 1000, target };
          mode = 'settle';
        }
        if (p.stage === 'betting') {
          mode = 'rest';
          gamma = pocketGamma(p.rest);
        }
      }

      let radius = POCKET_R;
      let y = -0.14 - 0.01;
      if (mode === 'spin') {
        vGamma = Math.min(-3.2, vGamma + 0.35 * dt);
        gamma += vGamma * dt;
        radius = R.track - 0.05;
        y = 0.02;
      } else if (mode === 'settle' && settle) {
        const s = Math.min(1, (t - settle.start) / settle.dur);
        const ease = 1 - Math.pow(1 - s, 3);
        gamma = settle.g0 + settle.delta * ease;
        // Off the track at 45%, down the slope, a couple of bounces, into the pocket.
        if (s < 0.45) {
          radius = R.track - 0.05;
          y = 0.02;
        } else {
          const d = (s - 0.45) / 0.55;
          const drop = Math.min(1, d * 1.6);
          const bounce = Math.abs(Math.sin(d * Math.PI * 3.2)) * (1 - d) * 0.06;
          radius = R.track - 0.05 + (POCKET_R - (R.track - 0.05)) * drop + bounce * 0.8;
          y = 0.02 + (-0.15 - 0.02) * drop + bounce;
        }
        if (s >= 1) {
          mode = 'landed';
          gamma = settle.target;
          soundManager.effect('land');
        }
      }
      ball.position.copy(at(rho + gamma, radius, y + R.ball));

      // Camera: follow the ball in for the landing, then back out.
      const zoomIn =
        (mode === 'settle' && settle && (t - settle.start) / settle.dur > 0.35) ||
        (mode === 'landed' && p.stage === 'result' && p.sinceStageMs < p.settleMs + 2600);
      const camTarget = zoomIn
        ? ball.position
            .clone()
            .multiplyScalar(0.55)
            .add(new THREE.Vector3(0, 1.35, 0.9))
        : camHome;
      const lookTarget = zoomIn ? ball.position : lookHome;
      const k = 1 - Math.pow(0.0025, dt);
      camera.position.lerp(camTarget, k);
      lookAt.lerp(lookTarget, k);
      camera.lookAt(lookAt);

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
        for (const m of mats) {
          (m as THREE.MeshStandardMaterial).map?.dispose();
          m.dispose();
        }
      });
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  // Absolute, like the other scenes: the canvas must never feed back into the height of
  // its own box (with a content-sized stage it grew a little on every frame).
  return <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />;
}
