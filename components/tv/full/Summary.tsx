'use client';

import React from 'react';
import { Avatar } from '@/components/avatar';
import { chipsText, DUEL_WORDS } from '@/components/full/words';
import { ltr } from '@/lib/ltr';
import { TITLES } from '@/lib/evening/titles';
import type { PublicPlayer } from '@/lib/protocol';
import type { PublicFull, PublicFullSummary } from '@/lib/protocol/full';
import styles from './Full.module.css';

type ById = Map<string, PublicPlayer>;

const W = 1000;
const H = 420;
const PAD = { top: 26, bottom: 34, start: 78, end: 190 };

/** Label heights that do not touch, as close as possible to where the lines end. */
export function spreadLabels(ys: number[], gap: number, min: number, max: number): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  let last = min - gap;
  for (const o of order) {
    o.y = Math.max(o.y, last + gap);
    last = o.y;
  }
  let next = max + gap;
  for (const o of [...order].reverse()) {
    o.y = Math.min(o.y, next - gap);
    next = o.y;
  }
  const out = [...ys];
  for (const o of order) out[o.i] = o.y;
  return out;
}

const niceStep = (max: number) => {
  const raw = Math.max(1, max / 4);
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
};

/** Everyone's chips over the night: a line each, named at its end. Time runs to the right. */
export function ChipsChart({ chart, byId }: { chart: PublicFullSummary['chart']; byId: ById }) {
  const last = chart[chart.length - 1];
  const ids = Object.keys(last.wallets).filter((id) => byId.has(id));
  const tMax = Math.max(1, last.t);
  const step = niceStep(Math.max(1, ...chart.flatMap((m) => ids.map((id) => m.wallets[id] ?? 0))));
  const top =
    Math.ceil(Math.max(1, ...chart.flatMap((m) => ids.map((id) => m.wallets[id] ?? 0))) / step) *
    step;
  const x = (t: number) => PAD.start + (t / tMax) * (W - PAD.start - PAD.end);
  const y = (v: number) => H - PAD.bottom - (v / top) * (H - PAD.top - PAD.bottom);
  const ends = spreadLabels(
    ids.map((id) => y(last.wallets[id])),
    30,
    PAD.top,
    H - PAD.bottom,
  );
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={styles.chart}
      role="img"
      aria-label="הצ׳יפים של כולם לאורך הערב"
      direction="ltr"
    >
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD.start} x2={W - PAD.end} y1={y(v)} y2={y(v)} className={styles.grid} />
          <text x={PAD.start - 10} y={y(v) + 6} textAnchor="end" className={styles.axis}>
            {chipsText(v)}
          </text>
        </g>
      ))}
      <text x={PAD.start} y={H - 6} className={styles.axis}>
        0
      </text>
      <text x={W - PAD.end} y={H - 6} textAnchor="end" className={styles.axis}>
        {`${Math.round(tMax / 60_000)}′`}
      </text>
      {ids.map((id, i) => {
        const p = byId.get(id)!;
        const points = chart
          .filter((m) => id in m.wallets)
          .map((m) => `${x(m.t).toFixed(1)},${y(m.wallets[id]).toFixed(1)}`);
        return (
          <g key={id}>
            <polyline points={points.join(' ')} className={styles.lineEdge} />
            <polyline
              points={points.join(' ')}
              className={styles.line}
              stroke={p.color}
              pathLength={1}
              style={{ animationDelay: `${i * 0.1}s` }}
            />
            <circle cx={x(last.t)} cy={y(last.wallets[id])} r={6} fill={p.color} />
            <line
              x1={x(last.t) + 8}
              y1={y(last.wallets[id])}
              x2={x(last.t) + 22}
              y2={ends[i]}
              stroke={p.color}
              strokeWidth={1.5}
            />
            <foreignObject x={x(last.t) + 24} y={ends[i] - 15} width={PAD.end - 28} height={30}>
              <span className={styles.lineName}>
                <Avatar value={p.avatar} color={p.color} />
                <span>{p.name}</span>
              </span>
            </foreignObject>
          </g>
        );
      })}
    </svg>
  );
}

function Titles({ summary, byId }: { summary: PublicFullSummary; byId: ById }) {
  return (
    <ul className={styles.titles} data-many={summary.titles.length > 6 ? '' : undefined}>
      {summary.titles.map((t, i) => {
        const p = byId.get(t.id);
        return (
          <li key={t.id} style={{ animationDelay: `${0.6 + i * 0.18}s` }}>
            <span className={styles.face}>
              <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
            </span>
            <span className={styles.rowName}>
              <b>{p?.name}</b>
              <small>
                {TITLES[t.title].emoji} {TITLES[t.title].text}
              </small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The middle of the evening: who rose, who fell, a title for everyone, and then the wheel. */
export function Halftime({ full, byId }: { full: PublicFull; byId: ById }) {
  const s = full.summary;
  if (!s) return null;
  return (
    <div className={styles.root}>
      <h2 className={styles.title}>⏳ מחצית! ככה זה נראה</h2>
      <div className={styles.half}>
        <ol
          className={styles.table}
          style={{ ['--rows' as string]: Math.ceil(s.table.length / 2) }}
          data-many={s.table.length > 6 ? '' : undefined}
        >
          {s.table.map((r, i) => {
            const p = byId.get(r.id);
            const title = s.titles.find((t) => t.id === r.id)?.title;
            return (
              <li
                key={r.id}
                style={{
                  ['--c' as string]: p?.color,
                  animationDelay: `${(s.table.length - i) * 0.25}s`,
                }}
              >
                <b className={styles.place}>{r.place}</b>
                <span className={styles.face}>
                  <Avatar value={p?.avatar ?? '❔'} color={p?.color} />
                </span>
                <span className={styles.rowName}>
                  <b>{p?.name}</b>
                  {title && (
                    <small>
                      {TITLES[title].emoji} {TITLES[title].text}
                    </small>
                  )}
                </span>
                <span data-up={r.up > 0 ? '' : undefined} data-down={r.up < 0 ? '' : undefined}>
                  {r.up > 0 ? `▲ ${r.up}` : r.up < 0 ? `▼ ${-r.up}` : '–'}
                </span>
                <span className={styles.rowChips}>🪙 {chipsText(r.chips)}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className={styles.lead}>🎡 ועכשיו גלגל הלוזרים: סיבוב מתנה למי שבתחתית הטבלה</p>
    </div>
  );
}

/** Under the podium: the night as a chart, the big way up, the moment, the titles. */
export function FullSummary({ full, byId }: { full: PublicFull; byId: ById }) {
  const s = full.summary;
  if (!s) return null;
  const name = (id: string) => byId.get(id)?.name ?? '?';
  return (
    <div className={styles.summary}>
      <div className={styles.summaryChart}>
        <h3>📈 הצ׳יפים לאורך הערב</h3>
        <ChipsChart chart={s.chart} byId={byId} />
        <div className={styles.moments}>
          {s.upset && (
            <span>
              🔄 <b>המהפך הגדול:</b> {name(s.upset.id)} ממקום {s.upset.from} למקום {s.upset.to}
            </span>
          )}
          {s.moment && (
            <span>
              ⚡ <b>רגע הערב:</b> {name(s.moment.id)}, {ltr(`+${chipsText(s.moment.chips)}`)}
              {s.moment.what === 'duel' || s.moment.what === 'king'
                ? ` ב${s.moment.what === 'king' ? DUEL_WORDS.king.name : 'דו-קרב'}`
                : s.moment.game
                  ? ` ב${s.moment.game}`
                  : ''}
            </span>
          )}
        </div>
      </div>
      <Titles summary={s} byId={byId} />
    </div>
  );
}
