'use client';

import React, { useRef } from 'react';
import { normalizeRoomCodeInput, ROOM_CODE_LENGTH } from '@/lib/host';
import styles from './CodeInputBoxes.module.css';

interface CodeInputBoxesProps {
  value: string;
  onChange: (nextCode: string) => void;
  onComplete?: (code: string) => void;
}

export function CodeInputBoxes({ value, onChange, onComplete }: CodeInputBoxesProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: ROOM_CODE_LENGTH }, (_, idx) => value[idx] ?? '');

  const setCharAt = (idx: number, raw: string) => {
    const cleaned = normalizeRoomCodeInput(raw);
    if (!cleaned) {
      const nextArr = [...chars];
      nextArr[idx] = '';
      onChange(nextArr.join(''));
      return;
    }

    // Handle multi-char paste
    if (cleaned.length > 1) {
      const sliced = cleaned.slice(0, ROOM_CODE_LENGTH);
      onChange(sliced);
      const focusIdx = Math.min(sliced.length, ROOM_CODE_LENGTH - 1);
      refs.current[focusIdx]?.focus();
      if (sliced.length === ROOM_CODE_LENGTH) {
        onComplete?.(sliced);
      }
      return;
    }

    const nextArr = [...chars];
    nextArr[idx] = cleaned[0];
    const joined = nextArr.join('').slice(0, ROOM_CODE_LENGTH);
    onChange(joined);

    if (idx < ROOM_CODE_LENGTH - 1) {
      refs.current[idx + 1]?.focus();
    }
    if (joined.length === ROOM_CODE_LENGTH) {
      onComplete?.(joined);
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !chars[idx] && idx > 0) {
      e.preventDefault();
      const nextArr = [...chars];
      nextArr[idx - 1] = '';
      onChange(nextArr.join(''));
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < ROOM_CODE_LENGTH - 1) {
      refs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = normalizeRoomCodeInput(e.clipboardData.getData('text'));
    if (!pasted) return;
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, ROOM_CODE_LENGTH - 1);
    refs.current[focusIdx]?.focus();
    if (pasted.length === ROOM_CODE_LENGTH) {
      onComplete?.(pasted);
    }
  };

  return (
    <div className={styles.grid} aria-label="קוד חדר בן 6 תווים">
      {chars.map((ch, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          lang="en"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={6}
          value={ch}
          aria-label={`תו ${idx + 1} מתוך ${ROOM_CODE_LENGTH}`}
          className={`${styles.box} ${ch ? styles.boxFilled : ''}`}
          onChange={(e) => setCharAt(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
        />
      ))}
    </div>
  );
}
