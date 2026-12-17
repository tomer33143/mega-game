'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { watchSize } from '@/components/ui/watchSize';

/**
 * Stage 6, "חטוף!": the stick in the middle of the table in Three.js. A carved
 * wooden stick with glowing neon grooves and an energy ring that spins around it.
 * `hit` (a key) makes it jump and flash in `hitColor` when someone grabs it.
 */
export function TotemScene({ hit, hitColor }: { hit: string; hitColor: string }) {
  const mount = useRef<HTMLDivElement>(null);
  const api = useRef<{ pulse: (color: string) => void } | null>(null);

  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // no WebGL: the CSS stick behind stays visible
    }
    let maxDpr = 2;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    el.appendChild(renderer.domElement);
    el.dataset.gl = '';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 2.2, 6.4);
    camera.lookAt(0, 1.05, 0);

    scene.add(new THREE.AmbientLight(0x8899ff, 0.55));
    const key = new THREE.DirectionalLight(0xffe2b0, 1.6);
    key.position.set(2, 5, 4);
    scene.add(key);
    const rim = new THREE.PointLight(0x55ff88, 2.2, 10);
    rim.position.set(-2, 2, -1.5);
    scene.add(rim);

    // The carved stick: a lathe profile with bulges, wood-coloured.
    const profile: THREE.Vector2[] = [];
    for (let i = 0; i <= 40; i++) {
      const y = (i / 40) * 2.4;
      const r =
        0.2 +
        0.05 * Math.sin(y * 9) +
        (y < 0.25 ? 0.12 * (1 - y / 0.25) : 0) +
        (y > 2.2 ? -0.08 * ((y - 2.2) / 0.2) : 0);
      profile.push(new THREE.Vector2(Math.max(0.05, r), y));
    }
    const wood = new THREE.MeshStandardMaterial({
      color: 0xa8642c,
      roughness: 0.55,
      metalness: 0.05,
    });
    const stick = new THREE.Mesh(new THREE.LatheGeometry(profile, 48), wood);
    const group = new THREE.Group();
    group.add(stick);

    // Neon grooves.
    const neon = new THREE.MeshBasicMaterial({ color: 0x7dff9a });
    const grooves: THREE.Mesh[] = [];
    for (const y of [0.55, 1.05, 1.55, 2.0]) {
      const g = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.022, 10, 48), neon);
      g.rotation.x = Math.PI / 2;
      g.position.y = y;
      group.add(g);
      grooves.push(g);
    }
    // Energy ring around the base.
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7dff9a,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.03, 8, 96, Math.PI * 1.6), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.08;
    group.add(ring);
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.018, 8, 96, Math.PI * 1.2),
      ringMat,
    );
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.2;
    group.add(ring2);
    scene.add(group);

    let flash = 0;
    const flashColor = new THREE.Color(0x7dff9a);
    const base = new THREE.Color(0x7dff9a);
    api.current = {
      pulse: (color: string) => {
        flash = 1;
        flashColor.set(color);
      },
    };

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
    const unwatch = watchSize(el, resize);

    let raf = 0;
    let last = performance.now();
    const loop = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      ring.rotation.z += dt * 1.6;
      ring2.rotation.z -= dt * 2.4;
      group.rotation.y += dt * 0.35;
      flash = Math.max(0, flash - dt * 1.4);
      const c = base.clone().lerp(flashColor, Math.min(1, flash * 1.5));
      neon.color.copy(c);
      ringMat.color.copy(c);
      rim.color.copy(c);
      rim.intensity = 2.2 + flash * 8;
      group.position.y = Math.sin(t / 700) * 0.04 + flash * 0.35 * Math.sin(flash * Math.PI);
      group.scale.setScalar(1 + flash * 0.12);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      unwatch();
      api.current = null;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    if (hit) api.current?.pulse(hitColor);
  }, [hit, hitColor]);

  return <div ref={mount} style={{ position: 'absolute', inset: 0 }} />;
}
