import { useEffect, useRef, useState } from 'react';
import { LINK_OPEN_TIMEOUT_MS, openPhoneLink, type PhoneLink } from '@/lib/minigames/net/rtc';
import type { RtcAnswerMessage } from '@/lib/protocol';

/** Opens the phone's direct link to the TV, watches it, and opens it again when it dies. */
export function usePhoneLink({
  onRtcOffer,
  rtcAnswer,
  onHint,
  reliable = false,
  keep = false,
}: {
  onRtcOffer: (linkId: string, sdp: string) => void;
  rtcAnswer: RtcAnswerMessage | null;
  onHint?: (m: unknown[]) => void;
  /** Everything arrives, in order (the drawing); else only the newest matters. */
  reliable?: boolean;
  /** A line for the whole evening: it never stops trying, only slower. */
  keep?: boolean;
}) {
  const hintRef = useRef(onHint);
  hintRef.current = onHint;
  const linkRef = useRef<PhoneLink | null>(null);
  const [open, setOpen] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const offerRef = useRef(onRtcOffer);
  offerRef.current = onRtcOffer;
  useEffect(() => {
    let mounted = true;
    let gen = 0;
    let tries = 0;
    let startedAt = 0;
    let deadSince = 0;
    const connect = async () => {
      const mine = ++gen;
      tries += 1;
      startedAt = Date.now();
      linkRef.current?.close();
      linkRef.current = null;
      const l = await openPhoneLink({
        sendOffer: (id, sdp) => offerRef.current(id, sdp),
        reliable,
        quick: keep,
        onHint: (m) => hintRef.current?.(m),
        onStatus: (s) => {
          if (mounted && mine === gen && s === 'open') tries = 0;
        },
      });
      if (!mounted || mine !== gen) l?.close();
      else linkRef.current = l;
    };
    void connect();
    // Watch the link: dead or silent, the room channel carries the joystick (see
    // `sendInput`) and a new link is opened.
    const watch = setInterval(() => {
      const now = Date.now();
      const good = linkRef.current?.alive() ?? false;
      setOpen(good);
      setConnecting(now - startedAt < LINK_OPEN_TIMEOUT_MS);
      if (good) {
        deadSince = 0;
        return;
      }
      if (!deadSince) deadSince = now;
      if (now - startedAt > LINK_OPEN_TIMEOUT_MS + 1000 && now - deadSince > 2000)
        if (tries < 6 || (keep && now - startedAt > 30_000)) void connect();
    }, 300);
    return () => {
      mounted = false;
      clearInterval(watch);
      linkRef.current?.close();
      linkRef.current = null;
    };
  }, [reliable, keep]);
  useEffect(() => {
    const l = linkRef.current;
    if (rtcAnswer && l && rtcAnswer.linkId === l.linkId) void l.accept(rtcAnswer.sdp);
  }, [rtcAnswer]);
  return { linkRef, open, connecting };
}
