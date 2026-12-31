import type { FullAction } from '@/lib/evening/full';
import type { NightStats } from '@/lib/evening/night';
import type { PublicFull } from './full';
import type { RemoteControlMessage } from './remote';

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
  /** Stage 10: a bot (display only; no game logic reads it). */
  isBot?: boolean;
  /** Named on the TV: this phone may drive the TV with the remote. */
  isManager?: boolean;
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
  at?: number;
  players: PublicPlayer[];
  minPlayers: number;
  maxPlayers: number;
}

export interface HostStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'HOST_STATE';
  at?: number;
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
  /**
   * Stage 6.5: the phone is going to sleep (screen locked, app in the background).
   * The TV marks the player asleep a moment later unless it hears from them again.
   */
  away?: boolean;
  /**
   * The newest state this phone has (`at` of each kind). Behind what the TV sent: the TV
   * sends it all again.
   */
  seen?: { evening: number; wallet: number; game: number; room?: number };
}

/** Host → one player: "got your tap" (or why it did not count). See `lib/net/outbox.ts`. */
export interface ActionAckMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'ACTION_ACK';
  n: string;
  ok: boolean;
  code?: string;
}

/** Stage 18, player → host: what time is it on the TV? (`lib/net/hostClock.ts`) */
export interface ClockPingMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'CLOCK_PING';
  playerId: string;
  token: string;
  /** The phone's clock when it asked; comes back as is. */
  t: number;
}

/** Stage 18, host → everyone: the answers to all the phones that asked, together. */
export interface ClockPongMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'CLOCK_PONG';
  /** The TV's clock when this message left. */
  at: number;
  /** Per question: who asked, their `t`, and the TV's clock when it arrived. */
  list: Array<{ id: string; t: number; heard: number }>;
}

export interface SessionReplacedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'SESSION_REPLACED';
  playerId: string;
  newSessionId: string;
  /** Stage 4.5: only the phone whose session this was acts on it. */
  oldSessionId?: string;
}

/** Host → player: the color they picked is taken (stage 4.5). */
export interface ProfileRejectedMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PROFILE_REJECTED';
  playerId: string;
  message: string;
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
  | 'lobby'
  | 'choosing'
  | 'betting'
  | 'buyin'
  | 'reveal'
  | 'playing'
  | 'results'
  | 'wheel'
  | 'duel'
  | 'halftime'
  | 'finished';

export interface PublicGameInfo {
  id: string;
  name: string;
  emoji: string;
  /** Stage 4 category ('casino' | 'trivia'). */
  category: string;
  kind: 'ranked' | 'pure' | 'house' | 'prize';
}

/** A card on the game-vote screen (stage 3). */
export interface PublicGameOption extends PublicGameInfo {
  minPlayers: number;
  blurb: string;
  /** Why it cannot be picked now (greyed card), or null. */
  disabled: string | null;
  /** Live vote count. */
  votes: number;
  /** Stage 20, a card of the full evening. Null minutes and pot = the closed card. */
  card?: { minutes: number | null; pot: number | null; mystery: boolean };
}

/** Public view of the running game, by game (`kind` = GameId). */
export interface PublicGameView {
  kind: string;
  view: unknown;
}

export interface PublicTableWallet {
  start: number;
  stake: number;
  cap: number;
  capped: boolean;
}

export interface PublicEveningState {
  phase: EveningPhaseName;
  gameNumber: number;
  /** 0 = no limit (the host decides when the evening ends). */
  totalGames: number;
  isFinalGame: boolean;
  /** The host marked the next (or current) game as the last one. */
  finalAt: number | null;
  /** Stage 4.5: the host pressed "exit the game"; this is the last round. */
  exitPending?: boolean;
  /** Stage 7.5: the host pressed "עצור": the game stands still. */
  paused?: boolean;
  /** No countdown between games: the vote and results wait for everyone. */
  waitForPlayers: boolean;
  /** Games played, wins and the biggest win of the evening so far. */
  night?: NightStats | null;
  /** Players who tapped "continue" on the current results. */
  readyIds: string[];
  /** Milliseconds left in the current timed phase when the message was sent. */
  remainingMs: number | null;
  /** Full length of the current timed phase, for progress rings. */
  phaseDurationMs: number | null;
  /** Chips per player. During betting this is the pre-round wallet, so locked amounts stay secret. */
  wallets: Record<string, number>;
  /** Joined mid-evening; they enter (with a wallet) at the next betting phase. */
  pendingIds: string[];
  /** What a late joiner would start with right now. */
  lateJoinChips: number;
  currentGame: PublicGameInfo | null;
  /** Stage 9: who is in the running game (an asleep phone at the start only watches). */
  gamePlayers?: string[] | null;
  /**
   * Stage 20, house games: everyone's table wallet. `stake` is what they may still bet (the
   * most they can lose), `cap` the most the game can win them, `capped` = reached it.
   */
  tables: Record<string, PublicTableWallet> | null;
  /** The vote on the next game (stage 3). */
  choice: {
    /** Stage 4: 'host' = the host picks on the TV, phones wait. */
    chooser: 'host' | 'vote';
    options: PublicGameOption[];
    /** playerId → gameId (votes are public: everyone sees who leads). */
    votes: Record<string, string>;
    picked: string | null;
    pickedBy: 'vote' | 'wheel' | 'host' | 'player' | null;
    /** The games the wheel chose between (a tie, or nobody voted). */
    wheelFrom: string[] | null;
    /** Stage 7.5: the picked game's rules are on the TV until the host starts it. */
    rules?: boolean;
    /** Stage 20: the last place's power in this vote; a veto (`open`) comes before it. */
    power?: { id: string; kind: 'double' | 'veto'; open: boolean } | null;
    /** Stage 20: no vote, this player picks from `options`. */
    picker?: { id: string; why: 'leader' | 'power' | 'crown' } | null;
    /** Stage 20: "עוד פעם!", the last game again. */
    again?: boolean;
  } | null;
  /** Stage 20: the full evening, when one is on. */
  full?: PublicFull | null;
  /** Pure gambling game seating (buy-in phase and while it runs). */
  table: {
    tableId: string;
    gameId: string;
    seated: string[];
    spectators: string[];
    /** Who locked a buy-in (amounts stay private until the game starts). */
    locked: Record<string, boolean>;
    /** Chips bought in, once the buy-in closed. */
    buyIns: Record<string, number> | null;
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
    /** Pure gambling game: bets = buy-ins, payouts = final stacks. */
    pure: boolean;
    /** Stage 4: 'house' (bets = wagered vs the house), 'prize' (payouts = trivia prize). */
    mode: 'ranked' | 'pure' | 'house' | 'prize';
    /** Prize games: points per player. */
    scores: Record<string, number> | null;
    /** Stage 20: what came on top of the pot (already inside `payouts`). */
    bonuses: Record<string, { moment?: number; joker?: number; bounty?: number }> | null;
    /** M6: near misses, audience bets and duels of this game. */
    extras: PublicExtrasResult | null;
  } | null;
  /** M6 extras, always present during an evening. */
  extras: PublicEveningExtras;
  wheel: {
    queue: string[];
    /** A gift spin for the last places ("גלגל הלוזרים"), not a bankruptcy. */
    bonus: boolean;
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
  /** Running game on the common interface (poker, trivia...), while phase is 'playing'. */
  game: PublicGameView | null;
}

export interface PublicChallenge {
  id: string;
  fromId: string;
  toId: string;
  amount: number;
  status: 'pending' | 'accepted' | 'declined' | 'expired' | 'settled' | 'refunded';
  winnerId: string | null;
}

export interface PublicEveningExtras {
  /** Head-to-head challenges of the current game (public, like the bets after the reveal). */
  challenges: PublicChallenge[];
  /** Audience bets of the current game; open while `remainingMs` > 0. */
  audience: {
    open: boolean;
    remainingMs: number | null;
    bets: Record<string, { targetId: string; amount: number }>;
    min: number;
    max: number;
  };
  challengeAmounts: number[];
}

export interface PublicExtrasResult {
  nearMiss: string[];
  audience: {
    bets: Record<string, { targetId: string; amount: number }>;
    payouts: Record<string, number>;
    refunded: boolean;
  } | null;
  challenges: PublicChallenge[];
}

/** Host → everyone (room channel). Sent whenever the evening changes. */
export interface EveningStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'EVENING_STATE';
  /** The TV's stamp: always growing, the newest wins. */
  at?: number;
  state: PublicEveningState;
}

/** Host → one player (private channel): that player's own wallet and bet. */
export interface WalletStateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'WALLET_STATE';
  at?: number;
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
  /** Pure game buy-in (only while the buy-in is open and I have a seat). */
  buyIn: {
    tableId: string;
    min: number;
    max: number;
    draft: number | null;
    locked: number | null;
  } | null;
}

/** Player → host: change my avatar and/or neon color (any phase). */
export interface ProfileUpdateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'PROFILE_UPDATE';
  playerId: string;
  token: string;
  avatar?: string;
  color?: string;
}

/** Player → host: "continue" on the results screen (no timer between games). */
export interface ReadyNextMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'READY_NEXT';
  playerId: string;
  token: string;
  gameNumber: number;
}

/** Player → host: "יציאה מהחדר". The player leaves the room on the TV as well. */
export interface LeaveRoomMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'LEAVE_ROOM';
  playerId: string;
  token: string;
}

/** Player → host: an emoji that floats over the player on the TV (stage 4.5 M6, rate limited). */
export interface ReactionMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'REACTION';
  playerId: string;
  token: string;
  emoji: string;
}

/** Player → host: vote for the next game (stage 3). */
export interface GameVoteMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'GAME_VOTE';
  playerId: string;
  token: string;
  gameId: string;
}

/** Player → host: everything else of a full evening (stage 20): "אני כאן", a veto, a joker… */
export interface EveningActionMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'EVENING_ACTION';
  playerId: string;
  token: string;
  gameNumber: number;
  action: FullAction;
}

/** Player → host: buy-in slider (confirm=false) or lock (confirm=true) for a pure game. */
export interface BuyInRequestMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'BUY_IN_REQUEST';
  playerId: string;
  token: string;
  tableId: string;
  amount: number;
  confirm: boolean;
}

/** Player → host: an action in the running game (poker move, pre-action...). */
export interface GameActionMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'GAME_ACTION';
  playerId: string;
  token: string;
  /** The evening's game number, so a late message never hits the next game. */
  gameNumber: number;
  action: unknown;
}

/**
 * Stage 11, player → host: a WebRTC offer for the mini games' input link (a data
 * channel straight to the TV, unordered and without retransmits). The room channel
 * only carries this handshake; the joystick then goes over the link.
 */
export interface RtcOfferMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'RTC_OFFER';
  playerId: string;
  token: string;
  /** A new id per attempt, so an old answer never meets a new connection. */
  linkId: string;
  sdp: string;
  /**
   * The manager's remote has a link of its own, beside the game's. `talk` is the line every
   * phone keeps open the whole evening: taps one way, states the other.
   */
  use?: 'remote' | 'talk';
  /** With an empty `sdp`: addresses of this phone that were found after the offer had left. */
  more?: RTCIceCandidateInit[];
}

/** Stage 11, host → one player (private channel): the answer to `RTC_OFFER`. */
export interface RtcAnswerMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'RTC_ANSWER';
  linkId: string;
  sdp: string;
  /** With an empty `sdp`: addresses of the TV that were found after the answer had left. */
  more?: RTCIceCandidateInit[];
}

/** Host → one player (private channel): that player's secret view of the game (poker cards). */
export interface GamePrivateMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'GAME_PRIVATE';
  at?: number;
  playerId: string;
  gameNumber: number;
  kind: string;
  view: unknown;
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

/** Player → host: challenge another player to a duel on the coming game (betting phase). */
export interface ChallengeSendMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'CHALLENGE_SEND';
  playerId: string;
  token: string;
  toId: string;
  amount: number;
}

/** Player → host: accept or decline a challenge addressed to me. */
export interface ChallengeRespondMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'CHALLENGE_RESPOND';
  playerId: string;
  token: string;
  challengeId: string;
  accept: boolean;
}

/** Player → host: a non-bettor bets a little on who will win the game. */
export interface AudienceBetMessage {
  v: typeof PROTOCOL_VERSION;
  type: 'AUDIENCE_BET';
  playerId: string;
  token: string;
  targetId: string;
  amount: number;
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
  | SessionReplacedMessage
  | PlayerKickedMessage
  | ProfileRejectedMessage
  | EveningStateMessage
  | WalletStateMessage
  | BetRequestMessage
  | BetAckMessage
  | GameChoiceMessage
  | WheelSpinRequestMessage
  | ChallengeSendMessage
  | ChallengeRespondMessage
  | AudienceBetMessage
  | GameVoteMessage
  | EveningActionMessage
  | BuyInRequestMessage
  | GameActionMessage
  | ProfileUpdateMessage
  | ReadyNextMessage
  | ReactionMessage
  | GamePrivateMessage
  | RtcOfferMessage
  | ActionAckMessage
  | RtcAnswerMessage
  | RemoteControlMessage
  | LeaveRoomMessage
  | ClockPingMessage
  | ClockPongMessage;

export type PublicChannelMessage =
  PlayerListMessage | HostStateMessage | EveningStateMessage | ClockPongMessage | PingMessage;

export type ActionChannelMessage =
  | JoinRequestMessage
  | BetRequestMessage
  | GameChoiceMessage
  | WheelSpinRequestMessage
  | ChallengeSendMessage
  | ChallengeRespondMessage
  | AudienceBetMessage
  | GameVoteMessage
  | EveningActionMessage
  | BuyInRequestMessage
  | GameActionMessage
  | ProfileUpdateMessage
  | ReadyNextMessage
  | ReactionMessage
  | RtcOfferMessage
  | RemoteControlMessage
  | ClockPingMessage
  | LeaveRoomMessage
  | PingMessage;

export type PrivateChannelMessage =
  | JoinAcceptedMessage
  | JoinRejectedMessage
  | JoinPendingApprovalMessage
  | SessionReplacedMessage
  | PlayerKickedMessage
  | ProfileRejectedMessage
  | WalletStateMessage
  | BetAckMessage
  | GamePrivateMessage
  | RtcAnswerMessage
  | ActionAckMessage
  | PlayerListMessage
  | HostStateMessage
  | EveningStateMessage
  | ClockPongMessage
  | PingMessage;

/**
 * Channel naming conventions (M1.1):
 * - Public room channel: `room:{CODE}` (Presence; public state only when many phones have no line)
 * - Way in: `room:{CODE}:actions` (JOIN_REQUEST; a phone leaves it once it is in)
 * - Handshake channel (pre-secret): `room:{CODE}:h:{handshakeId}`
 * - Private player channel: `room:{CODE}:p:{secret}` (both ways; the secret is the capability token)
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

export * from './poker';
export * from './trivia';
export * from './crash';
export * from './hilo';
export * from './scratch';
export * from './roulette';
export * from './blackjack';
export * from './clue';
export * from './triples';
export * from './grab';
export * from './liar';
export * from './cards';
export * from './minigames';
export * from './impostor';
export * from './memory';
export * from './stop';
export * from './cups';
export * from './double';
export * from './town';
export * from './sketch';
export * from './mostme';
export * from './remote';
export * from './aim';
export * from './full';
