import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getRoomPublicChannel } from '@/lib/protocol';

export interface PresenceEntry {
  role: 'host' | 'player';
  playerId?: string;
  name?: string;
  sessionId?: string;
  joinedAt: number;
}

export type PresenceStateMap = Record<string, PresenceEntry[]>;

export type ChannelStatus = 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED';

export interface RealtimeChannelHandle {
  name: string;
  mode: 'supabase' | 'local';
  unsubscribe: () => Promise<void>;
  /** Internal implementation details */
  _supabaseChannel?: RealtimeChannel;
  _localChannel?: BroadcastChannel;
  _localPresence?: Map<string, PresenceEntry>;
  _localListeners?: Map<string, Set<(payload: unknown) => void>>;
  _presenceListeners?: Set<(state: PresenceStateMap) => void>;
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(SUPABASE_URL) &&
    Boolean(SUPABASE_ANON_KEY) &&
    !SUPABASE_URL.includes('your-project-ref') &&
    !SUPABASE_URL.includes('placeholder') &&
    !SUPABASE_ANON_KEY.includes('your-supabase-anon-key') &&
    !SUPABASE_ANON_KEY.includes('placeholder')
  );
}

let cachedClient: SupabaseClient | null = null;

/** The screen tests set this in localStorage: no message of theirs may count on the real server. */
export const LOCAL_ONLY_KEY = 'mega_game_local_only';

function localOnly(): boolean {
  try {
    return window.localStorage.getItem(LOCAL_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}

/** Messages sent to and heard from Supabase by this page: that is what it bills. */
export const traffic = { sent: 0, heard: 0 };

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured() || localOnly()) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
        // A socket the wifi dropped without a word is found out in 10-20 seconds, not 60.
        heartbeatIntervalMs: 10_000,
      },
    });
  }
  return cachedClient;
}

/**
 * Drops the socket itself; the next channel opens a new one. For a phone that moved to another
 * network: the old socket still says "open", and nothing sent on it arrives.
 */
export function resetSocket(): void {
  const rt = cachedClient?.realtime;
  if (!rt) return;
  rt.disconnect();
  // Or the new socket would be taken for one that did not answer.
  rt.pendingHeartbeatRef = null;
}

// Local BroadcastChannel registry for offline/demo mode when Supabase keys aren't configured
const localPresenceRegistry = new Map<string, Map<string, PresenceEntry>>();

function getOrCreateLocalPresence(channelName: string): Map<string, PresenceEntry> {
  let map = localPresenceRegistry.get(channelName);
  if (!map) {
    map = new Map<string, PresenceEntry>();
    localPresenceRegistry.set(channelName, map);
  }
  return map;
}

function toPresenceStateMap(map: Map<string, PresenceEntry>): PresenceStateMap {
  const out: PresenceStateMap = {};
  map.forEach((entry, key) => {
    out[key] = [entry];
  });
  return out;
}

export interface JoinChannelOptions {
  presenceKey?: string;
  onStatus?: (status: ChannelStatus) => void;
  onPresenceSync?: (state: PresenceStateMap) => void;
}

export function joinChannel(
  channelName: string,
  options: JoinChannelOptions = {},
): RealtimeChannelHandle {
  const client = getSupabaseClient();

  if (client) {
    const channel = client.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: options.presenceKey ? { key: options.presenceKey } : undefined,
      },
    });

    if (options.onPresenceSync) {
      channel.on('presence', { event: 'sync' }, () => {
        const rawState = channel.presenceState<PresenceEntry>();
        options.onPresenceSync?.(rawState);
      });
    }

    channel.subscribe((status) => {
      options.onStatus?.(status as ChannelStatus);
    });

    return {
      name: channelName,
      mode: 'supabase',
      _supabaseChannel: channel,
      unsubscribe: async () => {
        await client.removeChannel(channel);
      },
    };
  }

  // Fallback: browser BroadcastChannel (works across tabs on same origin without Supabase keys)
  const localListeners = new Map<string, Set<(payload: unknown) => void>>();
  const presenceListeners = new Set<(state: PresenceStateMap) => void>();
  if (options.onPresenceSync) {
    presenceListeners.add(options.onPresenceSync);
  }
  const presenceMap = getOrCreateLocalPresence(channelName);
  const bc =
    typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(`mega_game_${channelName}`)
      : undefined;

  if (bc) {
    bc.onmessage = (ev: MessageEvent) => {
      const data = ev.data as {
        kind: 'broadcast' | 'presence_join' | 'presence_leave';
        event?: string;
        payload?: unknown;
        key?: string;
        entry?: PresenceEntry;
      };
      if (!data) return;

      if (data.kind === 'broadcast' && data.event) {
        const handlers = localListeners.get(data.event);
        handlers?.forEach((fn) => fn(data.payload));
      } else if (data.kind === 'presence_join' && data.key && data.entry) {
        presenceMap.set(data.key, data.entry);
        const snap = toPresenceStateMap(presenceMap);
        presenceListeners.forEach((fn) => fn(snap));
      } else if (data.kind === 'presence_leave' && data.key) {
        presenceMap.delete(data.key);
        const snap = toPresenceStateMap(presenceMap);
        presenceListeners.forEach((fn) => fn(snap));
      }
    };
  }

  const handle: RealtimeChannelHandle = {
    name: channelName,
    mode: 'local',
    _localChannel: bc,
    _localPresence: presenceMap,
    _localListeners: localListeners,
    _presenceListeners: presenceListeners,
    unsubscribe: async () => {
      if (options.presenceKey) {
        presenceMap.delete(options.presenceKey);
        bc?.postMessage({ kind: 'presence_leave', key: options.presenceKey });
      }
      bc?.close();
    },
  };

  queueMicrotask(() => {
    options.onStatus?.('SUBSCRIBED');
    if (options.onPresenceSync && presenceMap.size > 0) {
      options.onPresenceSync(toPresenceStateMap(presenceMap));
    }
  });

  return handle;
}

export async function send(
  handle: RealtimeChannelHandle,
  event: string,
  payload: unknown,
): Promise<boolean> {
  if (handle.mode === 'supabase' && handle._supabaseChannel) {
    traffic.sent += 1;
    try {
      const status = await handle._supabaseChannel.send({
        type: 'broadcast',
        event,
        payload,
      });
      // 'ok' | 'timed out' | 'rate limited' | 'error': the caller may retry.
      return status === 'ok';
    } catch {
      return false;
    }
  }

  handle._localChannel?.postMessage({
    kind: 'broadcast',
    event,
    payload,
  });
  return true;
}

export function onMessage<T = unknown>(
  handle: RealtimeChannelHandle,
  event: string,
  handler: (payload: T) => void,
): () => void {
  if (handle.mode === 'supabase' && handle._supabaseChannel) {
    handle._supabaseChannel.on('broadcast', { event }, ({ payload }) => {
      traffic.heard += 1;
      handler(payload as T);
    });
    return () => {
      // Supabase v2 removes listeners when channel is unsubscribed
    };
  }

  const map = handle._localListeners;
  if (!map) return () => {};
  let set = map.get(event);
  if (!set) {
    set = new Set();
    map.set(event, set);
  }
  const wrapped = (p: unknown) => handler(p as T);
  set.add(wrapped);
  return () => {
    set?.delete(wrapped);
  };
}

export async function trackPresence(
  handle: RealtimeChannelHandle,
  state: PresenceEntry,
  presenceKey?: string,
): Promise<void> {
  if (handle.mode === 'supabase' && handle._supabaseChannel) {
    await handle._supabaseChannel.track(state);
    return;
  }

  const key = presenceKey ?? state.playerId ?? state.sessionId ?? state.role;
  handle._localPresence?.set(key, state);
  handle._localChannel?.postMessage({
    kind: 'presence_join',
    key,
    entry: state,
  });
  if (handle._localPresence) {
    const snap = toPresenceStateMap(handle._localPresence);
    handle._presenceListeners?.forEach((fn) => fn(snap));
  }
}

export function getPresenceEntries(state: PresenceStateMap): PresenceEntry[] {
  const entries: PresenceEntry[] = [];
  Object.values(state).forEach((list) => {
    if (Array.isArray(list)) {
      list.forEach((item) => entries.push(item));
    }
  });
  return entries;
}

/**
 * M1.4: Before claiming a room code, the host subscribes briefly to check Presence.
 * If another host is already present on `room:{CODE}`, returns true so a new code is rolled.
 */
export async function checkRoomHasActiveHost(code: string, timeoutMs = 750): Promise<boolean> {
  if (!isSupabaseConfigured()) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channelName = getRoomPublicChannel(code);

    const handle = joinChannel(channelName, {
      onPresenceSync: (state) => {
        const entries = getPresenceEntries(state);
        const hasHost = entries.some((entry) => entry.role === 'host');
        if (hasHost && !settled) {
          settled = true;
          if (timer) clearTimeout(timer);
          void handle.unsubscribe();
          resolve(true);
        }
      },
      onStatus: (status) => {
        if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !settled) {
          settled = true;
          if (timer) clearTimeout(timer);
          void handle.unsubscribe();
          resolve(false);
        }
      },
    });

    timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        void handle.unsubscribe();
        resolve(false);
      }
    }, timeoutMs);
  });
}
