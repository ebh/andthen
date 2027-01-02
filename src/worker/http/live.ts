import { LIVE_SUBPROTOCOL, readOfferedSubprotocols } from "../../shared/liveSubprotocol";
import { nextTurnChangeAt, type TurnState } from "../../shared/turnOrder";
import { NON_PARTICIPANT_SOCKETS_PER_ADDRESS, NON_PARTICIPANT_SOCKETS_PER_STORY } from "../config";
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

// Tells the room that a socket is for someone who is not in the story, and where from.
const NON_PARTICIPANT_HEADER = "X-Non-Participant-Address";
const NON_PARTICIPANT_TAG = "non-participant";

/**
 * The upgrade request as the story's room should see it. The room never needs the session token
 * that rode in the offered subprotocols, so it is cut from what the room is sent. Only this sets
 * the header that marks someone who is not in the story: a caller's own is dropped.
 */
export function upgradeRequestForRoom(
  request: Request,
  { isParticipant }: { isParticipant: boolean },
): Request {
  const headers = new Headers(request.headers);
  headers.delete(NON_PARTICIPANT_HEADER);
  if (!isParticipant) {
    headers.set(NON_PARTICIPANT_HEADER, addressGroup(request.headers.get("CF-Connecting-IP")));
  }
  if (readOfferedSubprotocols(headers.get(SUBPROTOCOL_HEADER)).offersLive) {
    headers.set(SUBPROTOCOL_HEADER, LIVE_SUBPROTOCOL);
  } else {
    headers.delete(SUBPROTOCOL_HEADER);
  }

  return new Request(request, { headers });
}

/**
 * What a limit on one caller counts by. An IPv6 address counts by its first four groups, because
 * one connection usually holds all the addresses under them.
 */
export function addressGroup(address: string | null): string {
  if (address === null) {
    return "unknown";
  }
  // An IPv4 address, on its own or written inside an IPv6 one.
  if (address.includes(".")) {
    return address;
  }
  const [head = "", tail] = address.split("::");
  const groups = head.split(":").filter((group) => group !== "");
  if (tail !== undefined) {
    const last = tail.split(":").filter((group) => group !== "");
    groups.push(...Array<string>(8 - groups.length - last.length).fill("0"), ...last);
  }

  return groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
}

/**
 * The tags the room gives the socket an upgrade asks for: none for a participant, else one for
 * everyone who is not in the story and one for the caller's address.
 */
export function socketTags(forRoom: Request): string[] {
  const address = forRoom.headers.get(NON_PARTICIPANT_HEADER);

  return address === null ? [] : [NON_PARTICIPANT_TAG, `from:${address}`];
}

// `WebSocket.OPEN`. A socket that is closing can still be listed.
const OPEN = 1;

/**
 * Whether the room may take a socket with these tags: it counts the open sockets that already
 * have each one.
 */
export function hasRoomFor(
  tags: readonly string[],
  socketsTagged: (tag: string) => readonly { readyState: number }[],
): boolean {
  return tags.every((tag) => {
    const limit =
      tag === NON_PARTICIPANT_TAG
        ? NON_PARTICIPANT_SOCKETS_PER_STORY
        : NON_PARTICIPANT_SOCKETS_PER_ADDRESS;

    return socketsTagged(tag).filter((socket) => socket.readyState === OPEN).length < limit;
  });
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
