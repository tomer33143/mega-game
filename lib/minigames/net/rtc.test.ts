import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostLinks, LINK_OPEN_TIMEOUT_MS, LINK_TRIES } from './rtc';

/** Just enough of a browser's connection to open, close and find addresses by hand. */
class FakePc {
  static all: FakePc[] = [];
  iceGatheringState = 'new';
  localDescription: { sdp: string } | null = null;
  closed = false;
  added: unknown[] = [];
  onicecandidate: ((e: unknown) => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  ondatachannel: ((e: unknown) => void) | null = null;
  constructor() {
    FakePc.all.push(this);
  }
  async setRemoteDescription() {}
  async createAnswer() {
    return { sdp: 'answer' };
  }
  async setLocalDescription(d: { sdp: string }) {
    this.localDescription = d;
  }
  async addIceCandidate(c: unknown) {
    this.added.push(c);
  }
  close() {
    this.closed = true;
  }
  find(candidate: string) {
    this.onicecandidate?.({ candidate: { candidate, toJSON: () => ({ candidate }) } });
  }
  open(label = 'draw') {
    const dc = { label, readyState: 'open', send: vi.fn(), close: vi.fn(), bufferedAmount: 0 };
    this.ondatachannel?.({ channel: dc });
    return dc;
  }
}

describe("the TV's links", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakePc.all = [];
    vi.stubGlobal('RTCPeerConnection', FakePc);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const make = () => {
    const opened = vi.fn();
    const reply = vi.fn();
    const links = new HostLinks(() => undefined, undefined, opened);
    return { links, opened, reply };
  };

  it('keeps the old link until a new one is open', async () => {
    const { links, opened, reply } = make();
    void links.accept('p', 'one', 'offer', reply);
    await vi.advanceTimersByTimeAsync(1300);
    const first = FakePc.all[0].open();
    expect(links.alive('p')).toBe(true);
    void links.accept('p', 'two', 'offer', reply);
    await vi.advanceTimersByTimeAsync(500);
    expect(links.alive('p')).toBe(true);
    expect(FakePc.all[0].closed).toBe(false);
    const second = FakePc.all[1].open();
    expect(FakePc.all[0].closed).toBe(true);
    links.sendTo('p', ['x']);
    expect(first.send).not.toHaveBeenCalledWith('["x"]');
    expect(second.send).toHaveBeenCalledWith('["x"]');
    expect(opened).toHaveBeenCalledTimes(2);
    links.closeAll();
  });

  it('answers the same offer once, and holds only a few tries', async () => {
    const { links, opened, reply } = make();
    for (const id of ['a', 'a', 'b', 'c', 'd']) void links.accept('p', id, 'offer', reply);
    await vi.advanceTimersByTimeAsync(1300);
    expect(FakePc.all.length).toBe(4);
    expect(FakePc.all.filter((p) => !p.closed).length).toBe(LINK_TRIES);
    await vi.advanceTimersByTimeAsync(LINK_OPEN_TIMEOUT_MS);
    expect(FakePc.all.every((p) => p.closed)).toBe(true);
    expect(opened).not.toHaveBeenCalled();
    links.closeAll();
  });

  it('answers soon after its internet address is known, and sends late ones together', async () => {
    const { links, reply } = make();
    void links.accept('p', 'a', 'offer', reply);
    await vi.advanceTimersByTimeAsync(10);
    const pc = FakePc.all[0];
    pc.find('candidate:1 1 udp 1 x.local 5 typ host');
    pc.find('candidate:2 1 udp 1 1.2.3.4 5 typ srflx raddr 0.0.0.0');
    await vi.advanceTimersByTimeAsync(300);
    expect(reply.mock.calls).toEqual([['a', 'answer']]);
    pc.find('late1');
    pc.find('late2');
    await vi.advanceTimersByTimeAsync(300);
    expect(reply.mock.calls[1]).toEqual([
      'a',
      '',
      [{ candidate: 'late1' }, { candidate: 'late2' }],
    ]);
    links.more('p', 'a', [{ candidate: 'theirs' }]);
    expect(pc.added).toEqual([{ candidate: 'theirs' }]);
    links.closeAll();
  });
});
