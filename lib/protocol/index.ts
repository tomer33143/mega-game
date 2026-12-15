export const PROTOCOL_VERSION = 1 as const;

export type RoomPhase = 'lobby' | 'playing';

export type RejectReason =
  | 'NAME_TAKEN'
  | 'ROOM_FULL'
  | 'GAME_STARTED'
  | 'INVALID_NAME'
  | 'INVALID_TOKEN'
  | 'HOST_DECLINED'
  | 'ROOM_CLOSED';

export interface PublicPlayer {
  id: string;
  name: string;
  color: string;
  avatar: string;
  connected: boolean;
  joinedAt: number;
}

export interface PublicRoomState {
  code: string;
  phase: RoomPhase;
  createdAt: number;
  minPlayers: number;
  maxPlayers: number;
  players: PublicPlayer[];
}

export interface JoinRequestMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'JOIN_REQUEST';
  name: string;
  sessionId: string;
  handshakeId: string;
  playerId?: string;
  token?: string;
  avatar?: string;
  color?: string;
}

export interface JoinAcceptedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'JOIN_ACCEPTED';
  playerId: string;
  secret: string;
  sessionId: string;
  state: PublicRoomState;
}

export interface JoinRejectedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'JOIN_REJECTED';
  reason: RejectReason;
  message: string;
  sessionId: string;
}

export interface JoinPendingApprovalMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'JOIN_PENDING_APPROVAL';
  name: string;
  sessionId: string;
  message: string;
}

export interface PlayerListMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PLAYER_LIST';
  players: PublicPlayer[];
  minPlayers: number;
  maxPlayers: number;
}

export interface HostStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'HOST_STATE';
  code: string;
  phase: RoomPhase;
  createdAt: number;
  minPlayers: number;
  maxPlayers: number;
}

export interface PingMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PING';
  ts: number;
  from: 'host' | 'player';
  playerId?: string;
  sessionId?: string;
}

export interface PongMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PONG';
  ts: number;
  from: 'host' | 'player';
  playerId?: string;
  sessionId?: string;
}

export interface SessionReplacedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'SESSION_REPLACED';
  playerId: string;
  newSessionId: string;
}

export interface PlayerKickedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PLAYER_KICKED';
  playerId: string;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Stage 2: evening economy (see docs/protocol.md §4)
// ---------------------------------------------------------------------------

export type EveningPhaseName =
  'lobby' | 'choosing' | 'betting' | 'reveal' | 'playing' | 'results' | 'wheel' | 'finished';

export interface PublicGameInfo {
  id: string;
  name: string;
  emoji: string;
}

/** Public view of a running coin-flip game (M4). Guesses stay secret until the reveal. */
export interface PublicCoinFlipState {
  flip: number;
  totalFlips: number;
  stage: 'guessing' | 'flipping' | 'reveal' | 'done';
  remainingMs: number | null;
  stageDurationMs: number | null;
  /** Who already guessed this flip (not what). */
  guessed: string[];
  /** Everyone's guess for this flip — only once the coin has landed. */
  guesses: Record<string, 'heads' | 'tails'> | null;
  /** This flip's result — only once the coin has landed. */
  result: 'heads' | 'tails' | null;
  /** Results of all landed flips. */
  results: Array<'heads' | 'tails'>;
  correct: string[];
  scores: Record<string, number>;
}

export interface PublicEveningState {
  phase: EveningPhaseName;
  gameNumber: number;
  totalGames: number;
  isFinalGame: boolean;
  /** Milliseconds left in the current timed phase when the message was sent. */
  remainingMs: number | null;
  /** Full length of the current timed phase, for progress rings. */
  phaseDurationMs: number | null;
  /** Chips per player. During betting this is the pre-round wallet, so locked amounts stay secret. */
  wallets: Record<string, number>;
  currentGame: PublicGameInfo | null;
  choice: {
    options: PublicGameInfo[];
    chooserId: string | null;
    picked: string | null;
    pickedBy: 'player' | 'wheel' | null;
  } | null;
  betting: {
    roundId: string;
    capMultiplier: number;
    /** 'choosing' until the player locks; amounts stay hidden until the reveal. */
    status: Record<string, 'choosing' | 'locked'>;
    /** Revealed amounts (0 = not betting); null while betting is open. */
    amounts: Record<string, number> | null;
    pot: number | null;
  } | null;
  result: {
    gameNumber: number;
    game: PublicGameInfo;
    ranking: string[][];
    bets: Record<string, number>;
    payouts: Record<string, number>;
    net: Record<string, number>;
    potTotal: number;
    potWinnerId: string | null;
    refunded: boolean;
  } | null;
  wheel: {
    queue: string[];
    current: {
      playerId: string;
      status: 'waiting' | 'spun';
      prizeIndex: number | null;
      chips: number | null;
      power: number | null;
    } | null;
    prizes: number[];
    chances: number[];
  } | null;
  /** Running coin-flip game, while phase is 'playing'. */
  coinFlip: PublicCoinFlipState | null;
}

/** Host → everyone (room channel). Sent whenever the evening changes. */
export interface EveningStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'EVENING_STATE';
  state: PublicEveningState;
}

/** Host → one player (private channel): that player's own wallet and bet. */
export interface WalletStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'WALLET_STATE';
  playerId: string;
  /** Chips available right now (after any locked bet). */
  balance: number;
  /** Current round, if betting is relevant. */
  roundId: string | null;
  /** Wallet the bet limits are computed from (balance before this round's bet). */
  betBase: number;
  minBet: number;
  maxBet: number;
  /** Final locked bet in this round (0 = not betting), or null if not locked yet. */
  lockedBet: number | null;
  /** Last accepted unconfirmed slider value. */
  draft: number | null;
}

/** Player → host (actions channel). confirm=false is a slider draft, true is hold-to-lock. */
export interface BetRequestMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'BET_REQUEST';
  playerId: string;
  token: string;
  roundId: string;
  amount: number;
  confirm: boolean;
}

/** Host → one player (private channel): answer to BET_REQUEST. */
export interface BetAckMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'BET_ACK';
  roundId: string;
  ok: boolean;
  reason?: string;
  amount: number;
  confirm: boolean;
}

/** Player → host: the previous pot winner picks the next game. */
export interface GameChoiceMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'GAME_CHOICE';
  playerId: string;
  token: string;
  gameId: string;
}

/** Player → host: secret heads/tails guess for the current flip. */
export interface CoinGuessMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'COIN_GUESS';
  playerId: string;
  token: string;
  flip: number;
  side: 'heads' | 'tails';
}

/** Player → host: a bankrupt player pulls the wheel. */
export interface WheelSpinRequestMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'WHEEL_SPIN_REQUEST';
  playerId: string;
  token: string;
  /** How hard the finger pulled, 0..1 (cosmetic). */
  power?: number;
}

export type ProtocolMessage =
  | JoinRequestMessage
  | JoinAcceptedMessage
  | JoinRejectedMessage
  | JoinPendingApprovalMessage
  | PlayerListMessage
  | HostStateMessage
  | PingMessage
  | PongMessage
  | SessionReplacedMessage
  | PlayerKickedMessage
  | EveningStateMessage
  | WalletStateMessage
  | BetRequestMessage
  | BetAckMessage
  | GameChoiceMessage
  | WheelSpinRequestMessage
  | CoinGuessMessage;

export type PublicChannelMessage =
  PlayerListMessage | HostStateMessage | EveningStateMessage | PingMessage | PongMessage;

export type ActionChannelMessage =
  | JoinRequestMessage
  | BetRequestMessage
  | GameChoiceMessage
  | WheelSpinRequestMessage
  | CoinGuessMessage
  | PingMessage
  | PongMessage;

export type PrivateChannelMessage =
  | JoinAcceptedMessage
  | JoinRejectedMessage
  | JoinPendingApprovalMessage
  | SessionReplacedMessage
  | PlayerKickedMessage
  | WalletStateMessage
  | BetAckMessage
  | PingMessage
  | PongMessage;

/**
 * Channel naming conventions (M1.1):
 * - Public room channel: `room:{CODE}` (Host broadcasts public state; players listen & track Presence)
 * - Player -> Host actions channel: `room:{CODE}:actions` (Only Host listens)
 * - Handshake channel (pre-secret): `room:{CODE}:h:{handshakeId}`
 * - Private player channel: `room:{CODE}:p:{secret}` (Secret string acts as capability token)
 */
export function getRoomPublicChannel(code: string): string {
  return `room:${code.toUpperCase()}`;
}

export function getRoomActionsChannel(code: string): string {
  return `room:${code.toUpperCase()}:actions`;
}

export function getHandshakeChannel(code: string, handshakeId: string): string {
  return `room:${code.toUpperCase()}:h:${handshakeId}`;
}

export function getPlayerPrivateChannel(code: string, secret: string): string {
  return `room:${code.toUpperCase()}:p:${secret}`;
}

export function isValidProtocolMessage(value: unknown): value is ProtocolMessage {
  if (!value || typeof value !== 'object') return false;
  const msg = value as Record<string, unknown>;
  return msg.v === PROTOCOL_VERSION && typeof msg.type === 'string';
}
