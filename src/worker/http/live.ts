import { LIVE_SUBPROTOCOL, readOfferedSubprotocols } from "../../shared/liveSubprotocol";
import { nextTurnChangeAt, type TurnState } from "../../shared/turnOrder";
import type { AppContext } from "./http";

/** What a StoryRoom needs to change the story's turn by itself when its time comes. */
export interface RoomTimer {
  storyId: string;
  /** The app's origin, so a timeout push opens the story on the host that served it. */
  origin: string;
  /** When the saved turn next changes by itself, in epoch milliseconds, or null if it never does. */
  deadline: number | null;
}

/**
 * Tells the story's StoryRoom that the story changed: it pushes the saved turn's version to every
 * open socket and tells it the saved turn's deadline, for its alarm. Returns at once: the
 * call runs under `waitUntil`, so a slow or hung room can't delay a write that is already
 * committed. A failure is logged and swallowed, since clients still catch up on their next
 * refetch or reconnect.
 */
export function notifyRoom(c: AppContext, storyId: string, saved: TurnState): void {
  const timer: RoomTimer = {
    storyId,
    origin: new URL(c.req.url).origin,
    deadline: nextTurnChangeAt(saved),
  };
  c.executionCtx.waitUntil(sendNotification(c.env.STORY_ROOM, saved.turnVersion, timer));
}

/**
 * Tells a story's open pages that what they show changed while its turn did not, so the room's
 * timer is left alone.
 */
export function refreshRoom(c: AppContext, storyId: string, turnVersion: number): void {
  c.executionCtx.waitUntil(sendRefresh(c.env.STORY_ROOM, storyId, turnVersion));
}

const SUBPROTOCOL_HEADER = "Sec-WebSocket-Protocol";

/**
 * The upgrade request as the story's room should see it. The room never needs the session token
 * that rode in the offered subprotocols, so it is cut from what the room is sent.
 */
export function upgradeRequestForRoom(request: Request): Request {
  const headers = new Headers(request.headers);
  if (readOfferedSubprotocols(headers.get(SUBPROTOCOL_HEADER)).offersLive) {
    headers.set(SUBPROTOCOL_HEADER, LIVE_SUBPROTOCOL);
  } else {
    headers.delete(SUBPROTOCOL_HEADER);
  }

  return new Request(request, { headers });
}

/**
 * Headers for the room's `101` answer. A browser closes a socket whose answer isn't one of the
 * subprotocols it offered, so a client that offered `LIVE_SUBPROTOCOL` gets exactly that back.
 */
export function upgradeResponseHeaders(request: Request): Headers {
  const headers = new Headers();
  if (readOfferedSubprotocols(request.headers.get(SUBPROTOCOL_HEADER)).offersLive) {
    headers.set(SUBPROTOCOL_HEADER, LIVE_SUBPROTOCOL);
  }

  return headers;
}

async function sendNotification(
  rooms: Env["STORY_ROOM"],
  turnVersion: number,
  timer: RoomTimer,
): Promise<void> {
  try {
    await rooms.getByName(timer.storyId).notify({ version: turnVersion }, timer);
  } catch (error) {
    console.error("StoryRoom notify failed", error);
  }
}

async function sendRefresh(
  rooms: Env["STORY_ROOM"],
  storyId: string,
  turnVersion: number,
): Promise<void> {
  try {
    await rooms.getByName(storyId).refresh({ version: turnVersion });
  } catch (error) {
    console.error("StoryRoom refresh failed", error);
  }
}
