/** The manager's phone as the TV's remote (docs/protocol.md 8.11). */
export type RemoteDir = 'up' | 'down' | 'left' | 'right';

export type RemoteOp =
  /** The ring moves to the next button that way. */
  | ['go', RemoteDir]
  /** Press the button in the ring. */
  | ['ok']
  /** What Backspace does on the TV: one screen back, or "no" in a question. */
  | ['back']
  /** What P does on the TV: pause and go on. */
  | ['pause']
  /** The mouse, in thousandths of the TV's width. */
  | ['move', number, number]
  /** A mouse click where the pointer is. */
  | ['tap'];

/** Player → host, when there is no direct link. Only the manager's is listened to. */
export interface RemoteControlMessage {
  v: 1;
  type: 'REMOTE_CONTROL';
  playerId: string;
  token: string;
  ops: RemoteOp[];
}
