'use client';

import React, { useEffect, useState } from 'react';
import { debugEnabled, debugEntries, onDebugLog } from '@/lib/debug/log';

/** The `?debug=1` connection log overlay (stage 4.5). Renders nothing otherwise. */
export function DebugLog({ who }: { who: string }) {
  const [, setN] = useState(0);
  const [open, setOpen] = useState(true);
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOn(debugEnabled());
    return onDebugLog(() => setN((n) => n + 1));
  }, []);
  if (!on) return null;
  const list = debugEntries().slice(-40).reverse();
  return (
    <div
      dir="ltr"
      style={{
        position: 'fixed',
        bottom: 8,
        left: 8,
        zIndex: 9999,
        maxWidth: 'min(520px, 92vw)',
        maxHeight: open ? '40vh' : 28,
        overflow: 'hidden',
        background: 'rgba(0,0,0,0.85)',
        color: '#9f9',
        font: '11px/1.35 ui-monospace, monospace',
        borderRadius: 8,
        border: '1px solid #3a3',
        pointerEvents: 'auto',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          all: 'unset',
          cursor: 'pointer',
          display: 'block',
          padding: '4px 8px',
          color: '#fff',
        }}
      >
        debug · {who} · {debugEntries().length} {open ? '▾' : '▸'}
      </button>
      {open && (
        <div style={{ padding: '0 8px 6px', overflow: 'auto', maxHeight: 'calc(40vh - 28px)' }}>
          {list.map((e, i) => (
            <div key={i}>
              {new Date(e.at).toLocaleTimeString('en-GB')}.{String(e.at % 1000).padStart(3, '0')}{' '}
              {e.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
