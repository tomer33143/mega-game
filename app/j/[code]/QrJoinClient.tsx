'use client';

import React, { useEffect, useState } from 'react';
import { PhoneController } from '@/components/phone';
import { normalizeRoomCodeInput, ROOM_CODE_LENGTH } from '@/lib/host';

export function QrJoinClient({ fallbackCode }: { fallbackCode: string }) {
  const [resolvedCode, setResolvedCode] = useState<string>(() => {
    const clean = normalizeRoomCodeInput(fallbackCode);
    return clean.length === ROOM_CODE_LENGTH && clean !== 'J2N' ? clean : '';
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const parts = window.location.pathname.split('/').filter(Boolean);
    // Expected path: /j/{CODE}
    const candidate = parts[1] ?? fallbackCode;
    const clean = normalizeRoomCodeInput(candidate);
    if (clean.length === ROOM_CODE_LENGTH && candidate.toLowerCase() !== 'join') {
      setResolvedCode(clean);
    }
    setReady(true);
  }, [fallbackCode]);

  if (!ready) {
    return null;
  }

  return <PhoneController initialCode={resolvedCode || undefined} />;
}
