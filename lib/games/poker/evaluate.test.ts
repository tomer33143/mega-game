import { describe, expect, it } from 'vitest';
import { compareHands, evaluateHand, HandCategory } from './evaluate';

const h = (s: string) => evaluateHand(s.split(' '));

describe('poker hand evaluator', () => {
  it('finds every category with a Hebrew name', () => {
    expect(h('As Ks Qs Js Ts 2d 3c')).toMatchObject({
      category: HandCategory.StraightFlush,
      name: 'רויאל פלאש!',
    });
    expect(h('9h 8h 7h 6h 5h Ac Ad').category).toBe(HandCategory.StraightFlush);
    expect(h('Kc Kd Kh Ks 2c 3d 4h')).toMatchObject({
      category: HandCategory.Quads,
      name: 'רביעיית מלכים',
    });
    expect(h('Kc Kd Kh 7s 7c 2d 4h')).toMatchObject({
      category: HandCategory.FullHouse,
      name: 'פול האוס: מלכים על שביעיות',
    });
    expect(h('2h 9h Jh Qh 4h Ac Kd').category).toBe(HandCategory.Flush);
    expect(h('9c Td Jh Qs Kc 2d 2h')).toMatchObject({
      category: HandCategory.Straight,
      name: 'סטרייט עד המלך',
    });
    expect(h('Qc Qd Qh 7s 2c 3d 9h').name).toBe('שלישיית מלכות');
    expect(h('Qc Qd 7h 7s 2c 3d 9h').name).toBe('שני זוגות: מלכות ושביעיות');
    expect(h('Kc Kd 7h 8s 2c 3d 9h').name).toBe('זוג מלכים');
    expect(h('Ac Jd 7h 8s 2c 3d 9h').name).toBe('קלף גבוה: אס');
  });

  it('plays the ace low in the wheel straight (A-2-3-4-5)', () => {
    const wheel = h('Ac 2d 3h 4s 5c Kd Qh');
    expect(wheel.category).toBe(HandCategory.Straight);
    expect(wheel.score).toEqual([HandCategory.Straight, 5]);
    expect(wheel.name).toBe('סטרייט עד ה5');
    // A six-high straight beats the wheel.
    expect(compareHands(h('2d 3h 4s 5c 6d Kd Qh'), wheel)).toBeGreaterThan(0);
    // Steel wheel (straight flush to the five).
    expect(h('As 2s 3s 4s 5s Kd Qh').category).toBe(HandCategory.StraightFlush);
  });

  it('breaks ties with kickers and spots exact ties', () => {
    expect(compareHands(h('Ac Ad Kh 8s 2c 3d 9h'), h('As Ah Qh 8d 2c 3d 9h'))).toBeGreaterThan(0);
    // Two pair: the fifth card decides.
    expect(compareHands(h('Kc Kd 7h 7s Ac 3d 2h'), h('Ks Kh 7d 7c Qc 3d 2h'))).toBeGreaterThan(0);
    // The board plays: a tie.
    expect(compareHands(h('2c 3d Ah Kh Qh Jh Th'), h('4c 5d Ah Kh Qh Jh Th'))).toBe(0);
    // Higher full house by the trips.
    expect(compareHands(h('3c 3d 3h 2s 2c 9d Th'), h('2h 2d 2c As Ac 9d Th'))).toBeGreaterThan(0);
    // Flush vs flush: second card.
    expect(compareHands(h('Ah Qh 9h 5h 2h'), h('Ah Jh 9h 5h 2h'))).toBeGreaterThan(0);
  });

  it('uses the best five of seven', () => {
    const v = h('Ah Kh 2h 3h 7h 9c 9d');
    expect(v.category).toBe(HandCategory.Flush);
    expect(v.best).toHaveLength(5);
  });

  it('names a hand from two cards (before the flop)', () => {
    expect(h('Kc Kd').name).toBe('זוג מלכים');
    expect(h('Ac 7d').name).toBe('קלף גבוה: אס');
  });
});
