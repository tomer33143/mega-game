/** Is this phone's evening-long line to the TV up? Set by `PhoneController`. */
export const line = {
  alive: (): boolean => false,
  /** Where the TV's small hints go when they come here and not on the game's own link. */
  hint: null as ((m: unknown[]) => void) | null,
  /** Whoever opens a link waits here for the TV's answers (`usePhoneLink`). */
  answers: new Set<(m: { linkId: string; sdp: string; more?: RTCIceCandidateInit[] }) => void>(),
};
