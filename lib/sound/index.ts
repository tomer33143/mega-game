'use client';

import { Howl, Howler } from 'howler';

type SoundEffectName = 'join' | 'click' | 'transition' | 'error';

class SoundManager {
  private muted = false;
  private ctx: AudioContext | null = null;
  private cache = new Map<SoundEffectName, Howl>();

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    Howler.mute(muted);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Generates a lightweight WAV data-URI played through Howler.js
   * so there are zero missing binary audio dependencies while preserving Howler control.
   */
  private createToneHowl(
    frequencies: number[],
    durationSec: number,
    gainLevel = 0.22,
  ): Howl | null {
    if (typeof window === 'undefined') return null;
    try {
      const sampleRate = 22050;
      const numSamples = Math.floor(sampleRate * durationSec);
      const buffer = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buffer);

      const writeStr = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      const step = Math.max(1, Math.floor(numSamples / frequencies.length));
      for (let i = 0; i < numSamples; i++) {
        const freqIdx = Math.min(frequencies.length - 1, Math.floor(i / step));
        const freq = frequencies[freqIdx];
        const t = i / sampleRate;
        const envelope = Math.min(1, i / 300) * Math.max(0, 1 - i / numSamples);
        const sample = Math.sin(2 * Math.PI * freq * t) * gainLevel * envelope;
        view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true);
      }

      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const uri = `data:audio/wav;base64,${btoa(binary)}`;
      return new Howl({ src: [uri], format: ['wav'], volume: 0.7 });
    } catch {
      return null;
    }
  }

  public play(name: SoundEffectName): void {
    if (this.muted || typeof window === 'undefined') return;
    this.getAudioContext();

    let howl = this.cache.get(name) ?? null;
    if (!howl) {
      if (name === 'join') {
        howl = this.createToneHowl([523.25, 659.25, 783.99, 1046.5], 0.36, 0.25);
      } else if (name === 'click') {
        howl = this.createToneHowl([640, 820], 0.08, 0.16);
      } else if (name === 'transition') {
        howl = this.createToneHowl([392, 523.25, 659.25, 987.77], 0.45, 0.22);
      } else if (name === 'error') {
        howl = this.createToneHowl([260, 196], 0.22, 0.2);
      }
      if (howl) {
        this.cache.set(name, howl);
      }
    }

    howl?.play();
  }
}

export const soundManager = new SoundManager();

export function triggerSuccessHaptic(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([25, 30, 45]);
    } catch {
      // Ignore unsupported environments
    }
  }
}
