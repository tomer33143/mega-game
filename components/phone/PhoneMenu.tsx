'use client';

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui';
import { RulesPhone } from '@/components/rules/GameRules';
import { setPhonePrefs, usePhonePrefs } from '@/lib/device/phonePrefs';
import type { PublicEveningState, PublicPlayer } from '@/lib/protocol';
import { setVibration, soundManager, vibrate, vibrationOn } from '@/lib/sound';
import { PhoneSheet } from './PhoneSheet';
import { Standings } from './Standings';
import styles from './PhoneMenu.module.css';

type Tab = 'table' | 'rules' | 'invite' | 'settings';
const TAB: Record<Tab, string> = {
  table: '🏆 מצב הערב',
  rules: '📖 חוקים',
  invite: '📷 להזמין',
  settings: '⚙️ הגדרות',
};

/**
 * The room's code in the phone's bar opens this: the evening's table, the rules of the game
 * that is on, a QR for whoever just came in, and how this phone behaves.
 */
export function PhoneMenu({
  code,
  evening,
  players,
  me,
  onLeave,
}: {
  code: string;
  evening: PublicEveningState | null;
  players: PublicPlayer[];
  me: PublicPlayer;
  onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('invite');
  // While a game runs the wallets may tell what the TV has not shown yet (a roulette ball
  // still rolling): the table stands as it was before the game.
  const still = useRef<Record<string, number> | null>(null);
  const live = !!evening && ['choosing', 'results', 'halftime', 'finished'].includes(evening.phase);
  if (evening && (live || !still.current)) still.current = evening.wallets;
  const gameId = evening?.currentGame?.id ?? evening?.choice?.picked ?? null;
  const tabs: Tab[] = [
    ...(evening && still.current ? (['table'] as const) : []),
    ...(gameId ? (['rules'] as const) : []),
    'invite',
    'settings',
  ];
  const now = tabs.includes(tab) ? tab : tabs[0];
  return (
    <>
      <button
        type="button"
        className={styles.badge}
        aria-label={`תפריט, חדר ${code}`}
        onClick={() => {
          soundManager.play('click');
          setTab(tabs[0]);
          setOpen(true);
        }}
      >
        <span aria-hidden>☰</span>
        <bdi dir="ltr">{code}</bdi>
      </button>
      <PhoneSheet open={open} onClose={() => setOpen(false)} accent={me.color} title={TAB[now]}>
        <div className={styles.menu}>
          <div className={styles.tabs} role="tablist">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={t === now}
                aria-label={TAB[t]}
                onClick={() => {
                  vibrate(8);
                  setTab(t);
                }}
              >
                <span aria-hidden>{TAB[t].split(' ')[0]}</span>
                <small>{TAB[t].split(' ').slice(1).join(' ')}</small>
              </button>
            ))}
          </div>
          {now === 'table' && (
            <>
              <Standings wallets={still.current!} players={players} meId={me.id} />
              {!live && <p className={styles.note}>המצב לפני המשחק הזה</p>}
            </>
          )}
          {now === 'rules' && gameId && <RulesPhone gameId={gameId} live />}
          {now === 'invite' && <Invite code={code} />}
          {now === 'settings' && <Settings onLeave={onLeave} />}
        </div>
      </PhoneSheet>
    </>
  );
}

function Invite({ code }: { code: string }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/j/${code}`;
  useEffect(() => {
    let on = true;
    QRCode.toDataURL(url, { width: 480, margin: 2, color: { dark: '#060711', light: '#ffffff' } })
      .then((d) => on && setQr(d))
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [url]);
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'מגה גיים', text: 'בואו לשחק איתנו!', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Closed without sharing.
    }
  };
  return (
    <div className={styles.invite}>
      {qr && <img src={qr} alt={`קוד QR לחדר ${code}`} width={480} height={480} />}
      <div>
        <p>מי שיושב/ת לידך סורק/ת מכאן ונכנס/ת ישר לחדר</p>
        <b dir="ltr">{code}</b>
        <Button variant="secondary" size="md" onClick={() => void share()}>
          {copied ? 'הקישור הועתק ✓' : 'לשלוח קישור'}
        </Button>
      </div>
    </div>
  );
}

/** One switch with a name and what it does. */
export function Switch({
  on,
  onChange,
  title,
  hint,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  title: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={styles.switch}
      onClick={() => onChange(!on)}
    >
      <span>
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </span>
      <i aria-hidden />
    </button>
  );
}

function Settings({ onLeave }: { onLeave: () => void }) {
  const prefs = usePhonePrefs();
  const [buzz, setBuzz] = useState(vibrationOn);
  const [sound, setSound] = useState(() => !soundManager.isMuted());
  const [sure, setSure] = useState(false);
  const canBuzz = typeof navigator !== 'undefined' && 'vibrate' in navigator;
  return (
    <div className={styles.settings}>
      <Switch
        on={sound}
        title="🔊 צלילים בטלפון"
        onChange={(on) => {
          setSound(on);
          soundManager.setMuted(!on);
          soundManager.play('click');
        }}
      />
      {canBuzz && (
        <Switch
          on={buzz}
          title="📳 רטט"
          onChange={(on) => {
            setBuzz(on);
            setVibration(on);
            vibrate(30);
          }}
        />
      )}
      <Switch
        on={prefs.lefty}
        title="🖐️ מצב שמאלי"
        hint="הג׳ויסטיק מימין והכפתורים משמאל"
        onChange={(lefty) => setPhonePrefs({ lefty })}
      />
      <Switch
        on={prefs.big}
        title="🔎 כפתורים גדולים"
        hint="במשחקי הג׳ויסטיק"
        onChange={(big) => setPhonePrefs({ big })}
      />
      {sure ? (
        <div className={styles.sure}>
          <p>לצאת מהחדר? הצ׳יפים שלך יוצאים איתך.</p>
          <Button variant="danger" size="md" onClick={onLeave}>
            כן, לצאת
          </Button>
          <Button variant="ghost" size="md" onClick={() => setSure(false)}>
            נשארים
          </Button>
        </div>
      ) : (
        <Button variant="ghost" size="md" onClick={() => setSure(true)}>
          🚪 יציאה מהחדר
        </Button>
      )}
    </div>
  );
}
