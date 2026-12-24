import {
  keepSocketOpen,
  liveUrl,
  openSocketWithSession,
  refetchWhenTurnEnds,
  type LiveDeps,
  type LiveSocket,
  type SocketHandlers,
} from "../api/live";
import { storeAppConnection } from "../platform/storeAppConnection";
import { livePage, storeAppHeaders } from "../api/storeAppRequest";
import { getSessionToken } from "./sessionToken";

/** What keeps an open story page up to date. */
export interface StoryLive {
  /** Says when the current turn ends, in epoch ms, or null while the story waits for a joiner. */
  setTurnEnd: (endsAt: number | null) => void;
  /** Closes the socket and drops the timer. */
  stop: () => void;
}

/** What to do when the story may have changed. */
export interface StoryLiveListener {
  /** A push from the server, or a reconnect. */
  refetch: () => void;
  /** The turn has run out. Called again every few seconds until `setTurnEnd` gives a new end. */
  turnEnded: () => void;
}

/** Tells `listener` whenever the story may have changed. Runs until it is stopped. */
export function startStoryLive(
  storyId: string,
  endsAt: number | null,
  { refetch, turnEnded }: StoryLiveListener,
): StoryLive {
  const closeSocket = keepSocketOpen(
    { url: liveUrl(livePage(storeAppConnection, window.location), storyId), refetch },
    browserDeps,
  );
  let timedEnd = endsAt;
  let cancelTimer = refetchWhenTurnEnds(endsAt, turnEnded, browserDeps);

  return {
    setTurnEnd(next) {
      // The timer re-arms itself while the turn stays the same, so only a new end restarts it.
      if (next === timedEnd) {
        return;
      }

      timedEnd = next;
      cancelTimer();
      cancelTimer = refetchWhenTurnEnds(next, turnEnded, browserDeps);
    },
    stop() {
      closeSocket();
      cancelTimer();
    },
  };
}

const browserDeps: LiveDeps<ReturnType<typeof setTimeout>> = {
  openSocket: (url, handlers) =>
    openSocketWithSession(
      url,
      handlers,
      getSessionToken,
      () => storeAppHeaders(storeAppConnection),
      createSocket,
    ),
  setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimer: (timer) => {
    clearTimeout(timer);
  },
  random: () => Math.random(),
  now: () => Date.now(),
};

function createSocket(
  url: string,
  protocols: string[],
  handlers: SocketHandlers,
  headers: Record<string, string>,
): LiveSocket {
  // React Native's WebSocket takes upgrade headers as a third argument; a browser's ignores it.
  const Socket: new (
    url: string,
    protocols: string[],
    options: { headers: Record<string, string> },
  ) => WebSocket = WebSocket;
  const socket = new Socket(url, protocols, { headers });
  socket.addEventListener("open", handlers.onOpen);
  socket.addEventListener("message", (event) => {
    handlers.onMessage(event.data);
  });
  socket.addEventListener("close", handlers.onClose);

  return {
    send: (text) => {
      socket.send(text);
    },
    close: () => {
      socket.close();
    },
  };
}
