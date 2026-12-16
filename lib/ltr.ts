/**
 * Stage 5.5: numbers with signs ("2.50×", "3:2", "+120") inside Hebrew text can
 * flip around in RTL ("×2.50"). Wrapping them in a left-to-right isolate (LRI ... PDI)
 * keeps them in one piece, in strings and in JSX text alike.
 */
export const ltr = (s: string | number): string => `\u2066${s}\u2069`;

/** A crash multiplier, isolated: "2.50×". */
export const multText = (m: number, digits = 2): string => ltr(`${m.toFixed(digits)}×`);
