import { useEffect, useRef, useState } from 'react';
import {
  LINK_TRIES,
  openPhoneLink,
  type PhoneLink,
  type SendDescription,
} from '@/lib/minigames/net/rtc';
import { line } from '@/lib/net/line';

/** A try that did not open by then gets another one beside it. */
const TRY_AGAIN_MS = 5000;
/** The evening's line is quiet, but not closed: a short hiccup is not worth a new one. */
const HICCUP_MS = 2500;
/** A game's own link is a bonus over the evening's line: not tried for ever. */
const MAX_TRIES = 6;

/** Opens the phone's direct link to the TV, watches it, and opens it again when it dies. */
export function usePhoneLink({
  onRtcOffer,
  onHint,
  reliable = false,
  keep = false,
  canTry = line.alive,
  onOpen,
  kick = 0,
}: {
  onRtcOffer: SendDescription;
  onHint?: (m: unknown[]) => void;
  /** Everything arrives, in order (the drawing); else only the newest matters. */
  reliable?: boolean;
  /** The line of the whole evening: it never stops trying. */
  keep?: boolean;
  /** Is there a way to ask the TV now? (By default: over the evening's line.) */
  canTry?: () => boolean;
  /** A link has just opened. */
  onOpen?: (l: PhoneLink) => void;
  /** Changes when the TV is known to be there: if there is no link, try at once. */
  kick?: number;
}) {
  const cb = useRef({ onRtcOffer, onHint, canTry, onOpen });
  cb.current = { onRtcOffer, onHint, canTry, onOpen };
  const linkRef = useRef<PhoneLink | null>(null);
  const nowRef = useRef<() => void>(() => undefined);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let mounted = true;
    let tries = 0;
    let startedAt = 0;
    let goodAt = 0;
    /** Still opening, oldest first. */
    let opening: PhoneLink[] = [];
    const closeOthers = () => {
      for (const l of opening) l.close();
      opening = [];
    };
    const connect = async () => {
      tries += 1;
      startedAt = Date.now();
      let mine: PhoneLink | null = null;
      mine = await openPhoneLink({
        sendOffer: (...a) => cb.current.onRtcOffer(...a),
        reliable,
        quick: keep,
        onHint: (m) => cb.current.onHint?.(m),
        onStatus: (s) => {
          if (!mounted || !mine) return;
          if (s === 'open') {
            // The old one stayed until now: nothing was cut in between.
            opening = opening.filter((l) => l !== mine);
            closeOthers();
            linkRef.current?.close();
            linkRef.current = mine;
            tries = 0;
            setOpen(true);
            cb.current.onOpen?.(mine);
          } else if (s === 'failed') opening = opening.filter((l) => l !== mine);
        },
      });
      if (!mine) return;
      if (!mounted) return mine.close();
      opening.push(mine);
      while (opening.length > LINK_TRIES) opening.shift()!.close();
    };
    nowRef.current = () => {
      // (One that has only just left is not repeated.)
      if (!linkRef.current?.alive() && Date.now() - startedAt > 1000) void connect();
    };
    void connect();
    const hear = (m: { linkId: string; sdp: string; more?: RTCIceCandidateInit[] }) => {
      const l = opening.find((x) => x.linkId === m.linkId);
      if (!l) return;
      if (m.sdp) void l.accept(m.sdp);
      if (Array.isArray(m.more)) l.more(m.more);
    };
    line.answers.add(hear);
    const watch = setInterval(() => {
      const good = linkRef.current?.alive() ?? false;
      setOpen(good);
      // It came back by itself: the new ones are not needed.
      if (good) {
        tries = 0;
        goodAt = Date.now();
        return closeOthers();
      }
      if (Date.now() - startedAt < TRY_AGAIN_MS || (!keep && tries >= MAX_TRIES)) return;
      if (keep && !linkRef.current?.dead() && Date.now() - goodAt < HICCUP_MS) return;
      if (cb.current.canTry()) void connect();
    }, 300);
    return () => {
      mounted = false;
      clearInterval(watch);
      line.answers.delete(hear);
      closeOthers();
      linkRef.current?.close();
      linkRef.current = null;
    };
  }, [reliable, keep]);
  const kicked = useRef(kick);
  useEffect(() => {
    if (kicked.current === kick) return;
    kicked.current = kick;
    nowRef.current();
  }, [kick]);
  return { linkRef, open };
}
