'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrDisplayProps {
  joinUrl: string;
}

export function QrDisplay({ joinUrl }: QrDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(joinUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#060711',
        light: '#f4f7ff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [joinUrl]);

  return (
    <div
      style={{
        width: 210,
        height: 210,
        borderRadius: '20px',
        background: '#f4f7ff',
        padding: '10px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: '0 0 28px rgba(0, 240, 255, 0.35)',
      }}
    >
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={`קוד QR להצטרפות: ${joinUrl}`}
          width={190}
          height={190}
          style={{ display: 'block', borderRadius: '10px' }}
        />
      ) : (
        <span style={{ color: '#060711', fontWeight: 700 }}>מייצר QR...</span>
      )}
    </div>
  );
}
