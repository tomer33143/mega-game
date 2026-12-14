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
  | PlayerKickedMessage;

export type PublicChannelMessage = PlayerListMessage | HostStateMessage | PingMessage | PongMessage;

export type ActionChannelMessage = JoinRequestMessage | PingMessage | PongMessage;

export type PrivateChannelMessage =
  | JoinAcceptedMessage
  | JoinRejectedMessage
  | JoinPendingApprovalMessage
  | SessionReplacedMessage
  | PlayerKickedMessage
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
