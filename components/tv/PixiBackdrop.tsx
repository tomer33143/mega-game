'use client';

import React, { useEffect, useRef } from 'react';
import * as PIXI from 'pixi.js';

interface PixiBackdropProps {
  lowQuality?: boolean;
  onQualityDrop?: () => void;
}

interface ParticleItem {
  gfx: PIXI.Graphics;
  vx: number;
  vy: number;
  baseAlpha: number;
  phase: number;
}

/**
 * M5: Live PixiJS background for the TV stage with subtle neon particles
 * and automatic FPS degradation to low-quality mode when frame rate drops.
 */
export function PixiBackdrop({ lowQuality = false, onQualityDrop }: PixiBackdropProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const droppedRef = useRef(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || typeof window === 'undefined') return;

    let app: PIXI.Application | null = null;
    try {
      app = new PIXI.Application({
        resizeTo: window,
        backgroundAlpha: 0,
        antialias: !lowQuality,
        powerPreference: 'high-performance',
        resolution: lowQuality ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
        autoDensity: true,
      });
    } catch {
      return;
    }

    const view = app.view as HTMLCanvasElement;
    view.style.position = 'fixed';
    view.style.inset = '0';
    view.style.width = '100%';
    view.style.height = '100%';
    view.style.pointerEvents = 'none';
    view.style.zIndex = '0';
    container.appendChild(view);

    const colors = [0x00f0ff, 0xff2e93, 0xa855f7, 0x39ff14];
    const particleCount = lowQuality ? 16 : 42;
    const particles: ParticleItem[] = [];

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;

    for (let i = 0; i < particleCount; i++) {
      const gfx = new PIXI.Graphics();
      const color = colors[i % colors.length];
      const radius = lowQuality ? 2.5 + (i % 3) : 2 + Math.random() * 5.5;
      const baseAlpha = lowQuality ? 0.22 : 0.16 + Math.random() * 0.35;

      gfx.beginFill(color, 1);
      gfx.drawCircle(0, 0, radius);
      gfx.endFill();

      if (!lowQuality && i % 4 === 0) {
        gfx.beginFill(color, 0.14);
        gfx.drawCircle(0, 0, radius * 3.4);
        gfx.endFill();
      }

      gfx.x = Math.random() * width;
      gfx.y = Math.random() * height;
      gfx.alpha = baseAlpha;
      app.stage.addChild(gfx);

      particles.push({
        gfx,
        vx: (Math.random() - 0.5) * 0.45,
        vy: -0.18 - Math.random() * 0.38,
        baseAlpha,
        phase: Math.random() * Math.PI * 2,
      });
    }

    let lowFpsFrames = 0;
    let tickCount = 0;

    const tickerFn = (delta: number) => {
      tickCount += 1;
      const w = app?.screen.width || window.innerWidth;
      const h = app?.screen.height || window.innerHeight;

      for (const p of particles) {
        p.gfx.x += p.vx * delta;
        p.gfx.y += p.vy * delta;
        p.phase += 0.02 * delta;
        p.gfx.alpha = p.baseAlpha * (0.72 + 0.28 * Math.sin(p.phase));

        if (p.gfx.y < -24) p.gfx.y = h + 24;
        if (p.gfx.x < -24) p.gfx.x = w + 24;
        if (p.gfx.x > w + 24) p.gfx.x = -24;
      }

      // Auto-detect sustained low FPS (< 38fps) after initial warmup
      if (!lowQuality && !droppedRef.current && tickCount > 90 && app) {
        if (app.ticker.FPS < 38) {
          lowFpsFrames += 1;
          if (lowFpsFrames >= 90) {
            droppedRef.current = true;
            onQualityDrop?.();
          }
        } else {
          lowFpsFrames = Math.max(0, lowFpsFrames - 1);
        }
      }
    };

    app.ticker.add(tickerFn);
    // Stage 6.5: fullscreen resizes at once (resizeTo waits for the window's resize).
    const onFullscreen = () => app?.resize();
    document.addEventListener('fullscreenchange', onFullscreen);

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreen);
      if (app) {
        app.ticker.remove(tickerFn);
        app.destroy(true, { children: true, texture: true, baseTexture: true });
      }
      if (view.parentNode === container) {
        container.removeChild(view);
      }
    };
  }, [lowQuality, onQualityDrop]);

  return <div ref={hostRef} aria-hidden="true" />;
}
