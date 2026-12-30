'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { fitFov } from '@/components/ui/fitFov';
import { watchSize } from '@/components/ui/watchSize';
import { CUPS_REVEAL } from '@/lib/economy/config';
import { CUP_COUNT, type PublicCupsState } from '@/lib/protocol/cups';
import { paintFlat } from './flat';
import { buildMagician } from './magician';
import { BALL_R, CUP_H, CUP_R, GOLD_AT, slotX, tablePose } from './pose';

/**
 * Stage 23: the magician's table in Three.js. Every frame is drawn from the view and the
 * clock (`tablePose`), so a pause freezes it and a refreshed TV goes on in the middle of a
 * move. Without WebGL the same numbers are drawn flat.
 */
export function CupsScene({
  view,
  pausedAt,
  onSlots,
}: {
  view: PublicCupsState;
  pausedAt: number | null;
  /** Where the five places are on the screen, in % of the box, for the labels below them. */
  onSlots: (slots: Array<{ x: number; y: number }>) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const live = useRef({ view, pausedAt, onSlots });
  live.current = { view, pausedAt, onSlots };

  useEffect(() => {
    const el = mount.current!;
    const clock = () => live.current.pausedAt ?? Date.now();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      return flat(el, clock, () => live.current);
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x12071f);
    const camera = new THREE.PerspectiveCamera(33, 2, 0.1, 60);
    camera.position.set(0, 4.5, 10.6);
    camera.lookAt(0, 1.5, 0);

    scene.add(new THREE.HemisphereLight(0xe8dcff, 0x2a1030, 1.1));
    const key = new THREE.SpotLight(0xfff0d8, 170, 26, 0.62, 0.55, 1.7);
    key.position.set(-3.2, 8.4, 6.5);
    key.target.position.set(0, 0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    const rim = new THREE.SpotLight(0xa06bff, 120, 20, 0.8, 0.7, 1.6);
    rim.position.set(5, 6.5, -3.5);
    rim.target.position.set(0, 2, -2);
    for (const x of [-6.5, 6.5]) {
      const wash = new THREE.SpotLight(0xff5c9a, 110, 16, 0.7, 0.9, 1.5);
      wash.position.set(x, 0.2, 1.2);
      wash.target.position.set(x * 0.85, 4.2, -4.6);
      scene.add(wash, wash.target);
    }
    const face = new THREE.PointLight(0xffd9b0, 9, 7, 1.8);
    face.position.set(0, 3.1, 1.6);
    scene.add(key, key.target, rim, rim.target, face);

    // Velvet curtains in folds.
    const curtain = new THREE.PlaneGeometry(26, 13, 260, 1);
    const pos = curtain.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(x * 3.1) * 0.24 + Math.sin(x * 7.3 + 1) * 0.08);
    }
    curtain.computeVertexNormals();
    const drape = new THREE.Mesh(
      curtain,
      new THREE.MeshStandardMaterial({ color: 0x7d1238, roughness: 0.75 }),
    );
    drape.position.set(0, 4, -4.6);
    drape.receiveShadow = true;
    scene.add(drape);

    // The table: dark velvet with a gold edge and hanging cloth.
    const W = 11.4;
    const D = 5;
    const felt = new THREE.MeshStandardMaterial({ map: velvet(), roughness: 0.92 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(W, 0.16, D), felt);
    top.position.set(0, -0.08, 0.35);
    top.receiveShadow = true;
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf2c14e,
      roughness: 0.32,
      metalness: 0.6,
      emissive: 0x5a3700,
      emissiveIntensity: 0.5,
    });
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 0.09, D + 0.12), goldMat);
    trim.position.set(0, -0.14, 0.35);
    const cloth = new THREE.Mesh(
      new THREE.BoxGeometry(W - 0.1, 2.4, D - 0.1),
      new THREE.MeshStandardMaterial({ color: 0x2c1460, roughness: 0.85 }),
    );
    cloth.position.set(0, -1.36, 0.35);
    scene.add(top, trim, cloth);

    const magician = buildMagician();
    const body = new THREE.Group();
    body.position.set(0, 0.62, -2.5);
    body.scale.setScalar(1.08);
    body.add(magician.root);
    scene.add(body);

    // The cups: all alike, wider at the mouth, with gold bands.
    const wall: THREE.Vector2[] = [];
    const SIDE = CUP_H - 0.1;
    const r = (y: number) => CUP_R - 0.19 * (y / CUP_H);
    for (let i = 0; i <= 14; i++) wall.push(new THREE.Vector2(r((i / 14) * SIDE), (i / 14) * SIDE));
    wall.push(
      new THREE.Vector2(0.45, CUP_H - 0.025),
      new THREE.Vector2(0.35, CUP_H),
      new THREE.Vector2(0, CUP_H),
    );
    const outer = new THREE.LatheGeometry(wall, 56);
    const inner = new THREE.CylinderGeometry(0.5, CUP_R - 0.04, SIDE - 0.03, 48, 1, true);
    const deep = new THREE.CircleGeometry(0.5, 40);
    const cupMat = new THREE.MeshStandardMaterial({
      color: 0x2257d8,
      roughness: 0.28,
      metalness: 0.25,
    });
    const inMat = new THREE.MeshStandardMaterial({
      color: 0x0c1c4e,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    const cups = Array.from({ length: CUP_COUNT }, () => {
      const g = new THREE.Group();
      const o = new THREE.Mesh(outer, cupMat);
      o.castShadow = true;
      o.receiveShadow = true;
      const i = new THREE.Mesh(inner, inMat);
      i.position.y = (SIDE - 0.03) / 2;
      const d = new THREE.Mesh(deep, inMat);
      d.position.y = SIDE - 0.04;
      d.rotation.x = Math.PI / 2;
      const ring = (y: number, thick: number) => {
        const t = new THREE.Mesh(new THREE.TorusGeometry(r(y) + 0.005, thick, 12, 56), goldMat);
        t.rotation.x = Math.PI / 2;
        t.position.y = y;
        return t;
      };
      g.add(o, i, d, ring(0.04, 0.06), ring(0.38, 0.026), ring(1.27, 0.042));
      scene.add(g);
      return g;
    });

    const ballMat = new THREE.MeshStandardMaterial({ color: 0xff1f38, roughness: 0.22 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 30), ballMat);
    ball.castShadow = true;
    const glow = new THREE.PointLight(0xffc53a, 0, 5, 1.6);
    scene.add(ball, glow);
    const RED = new THREE.Color(0xff1f38);
    const GOLD = new THREE.Color(0xffa200);

    // Sparks: a small pool, thrown where magic happens.
    const dot = spark();
    const sparks = Array.from({ length: 90 }, () => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: dot,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      s.visible = false;
      scene.add(s);
      return { s, v: new THREE.Vector3(), life: 0, size: 0.2 };
    });
    let nextSpark = 0;
    const throwSpark = (at: THREE.Vector3, color: number, power: number, size = 0.24) => {
      const p = sparks[nextSpark++ % sparks.length];
      p.s.visible = true;
      p.s.position.copy(at);
      (p.s.material as THREE.SpriteMaterial).color.set(color);
      p.v.set((Math.random() - 0.5) * power, Math.random() * power, (Math.random() - 0.3) * power);
      p.life = 1;
      p.size = size * (0.6 + Math.random() * 0.8);
    };

    const place = new THREE.Vector3();
    const unwatch = watchSize(el, (w, h, dpr) => {
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(dpr, 2, 2560 / w));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = fitFov(33, w / h, 1.95);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      live.current.onSlots(
        cups.map((_, i) => {
          place.set(slotX(i), 0, 0.95).project(camera);
          return { x: ((place.x + 1) / 2) * 100, y: ((1 - place.y) / 2) * 100 };
        }),
      );
    });

    const hands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
    const look = new THREE.Vector3();
    const at = new THREE.Vector3();
    let last = 0;
    let boom = '';
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const { view: v, pausedAt: paused } = live.current;
      const now = clock();
      const dt = last ? Math.min(0.05, Math.abs(now - last) / 1000) : 0.016;
      last = now;
      const t = (now - v.stageStartedAt) / 1000;
      const p = tablePose(v, now);

      cups.forEach((g, i) => {
        const c = p.cups[i];
        g.position.set(c.x, c.y, c.z);
        g.rotation.x = -c.tilt * 1.42;
        // A cup in a hurry leans into its move a little.
        g.rotation.z = c.moving ? Math.sin((c.x + i) * 2) * 0.03 : 0;
      });
      ball.visible = p.ball.seen;
      ball.position.set(p.ball.x, p.ball.y, p.ball.z);
      ballMat.color.lerpColors(RED, GOLD, p.ball.gold);
      ballMat.metalness = p.ball.gold * 0.3;
      ballMat.emissive.copy(ballMat.color).multiplyScalar(0.1 + p.ball.gold * 0.22);
      glow.position.set(p.ball.x, p.ball.y + 0.5, p.ball.z + 0.7);
      glow.intensity = p.ball.seen ? p.ball.gold * 5 : 0;

      const ballCup = p.cups[p.ballCup];
      const found = v.stage === 'reveal' && t > CUPS_REVEAL.ball;
      const busy = v.stage === 'shuffle' && !!p.hands;
      if (busy) {
        const [a, b] = p.hands!.map((i) => p.cups[i]);
        // The hand on the left takes the cup that is more to the left now.
        const [l, rr] = a.x <= b.x ? [a, b] : [b, a];
        hands[0].set(l.x, CUP_H + 0.02, l.z - 0.05);
        hands[1].set(rr.x, CUP_H + 0.02, rr.z - 0.05);
        look.set((a.x + b.x) / 2, 0.4, 1.4);
      } else if (v.stage === 'show' && t < 0.25 + (v.gold ? GOLD_AT + 1 : 2.4)) {
        // Look here: the wand on the ball.
        const reach = p.ball.x + 0.55;
        hands[0].set(-3, 2.1 + Math.sin(now / 420) * 0.08, 0);
        hands[1].set(reach, 2.75 + Math.sin(now / 260) * 0.07, -0.15);
        look.set(p.ball.x, 0.6, 2);
      } else if (found) {
        hands[0].set(-2.9, 3 + Math.sin(now / 190) * 0.18, 0);
        hands[1].set(ballCup.x + 0.75, 3.35 + Math.sin(now / 190) * 0.1, -0.4);
        look.set(ballCup.x, 0.6, 3);
      } else {
        // "Well? Where is it?"
        const sway = Math.sin(now / 520) * 0.1;
        hands[0].set(-3.1, 2.25 + sway, 0.25);
        hands[1].set(3.1, 2.25 - sway, 0.25);
        look.set(Math.sin(now / 900) * 3, 1.6, 9);
      }
      magician.pose(now / 1000, paused ? 0 : dt, {
        hands,
        look,
        wand: !busy,
        joy: found || (v.gold && v.stage === 'show' && t > GOLD_AT) ? 1 : 0.15,
        speed: busy ? 26 : 6,
      });

      // Magic: the wand twinkles, the ball turns to gold, the found ball bursts.
      if (!paused) {
        if (!busy && Math.random() < dt * 9) throwSpark(magician.wandTip(at), 0xffe28a, 0.7, 0.16);
        const mark = `${v.round}:${v.stage}`;
        const burst =
          (v.gold && v.stage === 'show' && t > GOLD_AT && t < GOLD_AT + 1) ||
          (found && t < CUPS_REVEAL.ball + 1);
        if (burst && boom !== mark) {
          boom = mark;
          at.copy(ball.position).setZ(ball.position.z + 0.3);
          for (let i = 0; i < 55; i++) throwSpark(at, i % 3 ? 0xffc93c : 0xffffff, 4.2, 0.34);
        }
        if (p.ball.gold > 0.5 && p.ball.seen && Math.random() < dt * 14) {
          at.copy(ball.position);
          at.x += (Math.random() - 0.5) * 0.6;
          throwSpark(at, 0xffd95e, 0.8, 0.2);
        }
      }
      for (const s of sparks) {
        if (s.life <= 0) continue;
        s.life -= dt * 1.1;
        s.v.y -= dt * 2.4;
        s.s.position.addScaledVector(s.v, dt);
        s.s.scale.setScalar(Math.max(0.001, s.size * s.life));
        if (s.life <= 0) s.s.visible = false;
      }
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | undefined;
        (mat as THREE.MeshStandardMaterial | undefined)?.map?.dispose();
        mat?.dispose();
      });
      key.shadow.dispose();
      renderer.dispose();
      // Give the picture's memory back now, not whenever the browser gets to it.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mount} style={{ position: 'absolute', inset: 0 }} />;
}

/** No 3D on this TV: the same table, flat. */
function flat(
  el: HTMLElement,
  clock: () => number,
  live: () => {
    view: PublicCupsState;
    onSlots: (slots: Array<{ x: number; y: number }>) => void;
  },
) {
  const c = document.createElement('canvas');
  c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  el.appendChild(c);
  const g = c.getContext('2d')!;
  const unwatch = watchSize(el, (w, h, dpr) => {
    const k = Math.min(dpr, 2560 / Math.max(1, w));
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    live().onSlots(
      Array.from({ length: CUP_COUNT }, (_, i) => ({ x: 50 + (slotX(i) / 11.4) * 100, y: 80 })),
    );
  });
  let raf = 0;
  const loop = () => {
    paintFlat(g, c.width, c.height, tablePose(live().view, clock()));
    raf = requestAnimationFrame(loop);
  };
  loop();
  return () => {
    cancelAnimationFrame(raf);
    unwatch();
    c.remove();
  };
}

/** Deep violet velvet with a gold frame and small stars. */
function velvet(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1400;
  c.height = 600;
  const g = c.getContext('2d')!;
  const back = g.createRadialGradient(700, 300, 60, 700, 300, 760);
  back.addColorStop(0, '#5a2fb0');
  back.addColorStop(1, '#2a1264');
  g.fillStyle = back;
  g.fillRect(0, 0, 1400, 600);
  g.strokeStyle = '#e8b843';
  g.lineWidth = 7;
  g.strokeRect(34, 34, 1332, 532);
  g.lineWidth = 2;
  g.strokeRect(50, 50, 1300, 500);
  g.fillStyle = 'rgba(255,214,120,0.5)';
  for (let i = 0; i < 70; i++) {
    const x = 80 + ((i * 373) % 1240);
    const y = 80 + ((i * 191) % 440);
    const s = 2 + (i % 4);
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const q = k % 2 ? s * 0.4 : s * 1.6;
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function spark(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
