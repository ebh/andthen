import { useEffect, useEffectEvent } from "react";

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
import { getSessionToken } from "../services/sessionToken";

interface StoryLiveOptions {
  storyId: string;
  /** When the current turn ends, in epoch ms; null while the story waits for a joiner. */
  endsAt: number | null;
  /** Reloads the story. Called on connect, on every live message and when the turn ends. */
  refetch: () => void;
}

/** Refetches the story whenever it may have changed: a push from the server, a reconnect, or a turn timing out. */
export function useStoryLive({ storyId, endsAt, refetch }: StoryLiveOptions): void {
  // The latest callback without re-running the effects (and reconnecting) on every render.
  const refetchLatest = useEffectEvent(refetch);

  useEffect(
    () =>
      keepSocketOpen(
        {
          url: liveUrl(livePage(storeAppConnection, window.location), storyId),
          refetch: refetchLatest,
        },
        browserDeps,
      ),
    [storyId],
  );

  useEffect(() => refetchWhenTurnEnds(endsAt, refetchLatest, browserDeps), [endsAt]);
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
