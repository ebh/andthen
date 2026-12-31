import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setSessionSource } from "./sessionToken";
import { startStoryLive } from "./storyLive";

const sockets: FakeSocket[] = [];

class FakeSocket extends EventTarget {
  closed = false;
  sent: string[] = [];

  constructor(
    readonly url: string,
    readonly protocols: string[],
    readonly options: unknown,
  ) {
    super();
    sockets.push(this);
  }

  send(text: string): void {
    this.sent.push(text);
  }

  close(): void {
    this.closed = true;
  }

  open(): void {
    this.dispatchEvent(new Event("open"));
  }

  receive(data: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  vi.stubGlobal("WebSocket", FakeSocket);
  sockets.length = 0;
});

afterEach(() => {
  setSessionSource(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

/** What a browser says when the page is shown again. */
function comeBack(): void {
  document.dispatchEvent(new Event("visibilitychange"));
}

async function live(endsAt: number | null = null) {
  const refetch = vi.fn<() => void>();
  const turnEnded = vi.fn<() => void>();
  const storyLive = startStoryLive("abc12", endsAt, { refetch, turnEnded });

  await settle();

  return { refetch, turnEnded, ...storyLive };
}

describe("startStoryLive socket", () => {
  it("connects to the story's live address on the page's own host", async () => {
    await live();

    expect(sockets.map((socket) => socket.url)).toEqual([
      `ws://${window.location.host}/api/stories/abc12/live`,
    ]);
  });

  it("offers only the live subprotocol when nobody is signed in", async () => {
    await live();

    expect(sockets[0]?.protocols).toEqual(["andthen-live"]);
  });

  it("passes React Native's header option, empty on the web", async () => {
    await live();

    expect(sockets[0]?.options).toEqual({ headers: {} });
  });

  it("offers the session token after the live subprotocol when signed in", async () => {
    setSessionSource({
      isLoaded: true,
      isSignedIn: false,
      getToken: () => Promise.resolve("tok-1"),
    });

    await live();

    expect(sockets[0]?.protocols).toEqual(["andthen-live", "tok-1"]);
  });

  it("refetches when the socket opens, so a change missed while offline is caught", async () => {
    const { refetch } = await live();

    sockets[0]?.open();

    expect(refetch).toHaveBeenCalledOnce();
  });

  it("refetches on a live message and ignores anything else", async () => {
    const { refetch } = await live();
    sockets[0]?.open();
    refetch.mockClear();

    sockets[0]?.receive("not json");
    expect(refetch).not.toHaveBeenCalled();

    sockets[0]?.receive(JSON.stringify({ version: 4 }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("closes the socket when stopped and does not reconnect", async () => {
    const { stop } = await live();

    stop();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.closed).toBe(true);
  });

  it("reconnects after the socket drops", async () => {
    await live();

    sockets[0]?.dispatchEvent(new Event("close"));
    await vi.advanceTimersByTimeAsync(500);

    expect(sockets).toHaveLength(2);
  });

  it("connects again when the session token never arrives", async () => {
    const getToken = vi
      .fn<() => Promise<string | null>>()
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValue("tok-1");
    setSessionSource({ isLoaded: true, isSignedIn: false, getToken });
    const { stop } = await live();
    expect(sockets).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(16_000);

    expect(sockets.map((socket) => socket.protocols)).toEqual([["andthen-live", "tok-1"]]);
    stop();
  });
});

describe("startStoryLive when the reader comes back", () => {
  // Pins that the story does not wait on the socket, which may have died while the app was away.
  it("refetches at once, before any socket has opened", async () => {
    const { refetch, turnEnded, stop } = await live();

    comeBack();

    expect(refetch).toHaveBeenCalledOnce();
    expect(turnEnded).not.toHaveBeenCalled();
    stop();
  });

  it("pings the open socket", async () => {
    const { stop } = await live();
    sockets[0]?.open();

    comeBack();

    expect(sockets[0]?.sent).toEqual(["ping"]);
    stop();
  });

  it("hears nothing once stopped", async () => {
    const { refetch, stop } = await live();
    stop();

    comeBack();

    expect(refetch).not.toHaveBeenCalled();
  });
});

describe("startStoryLive turn end", () => {
  it("says so shortly after the turn ends, since no message announces a timeout", async () => {
    const { turnEnded } = await live(1_000_000 + 60_000);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(turnEnded).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(turnEnded).toHaveBeenCalledOnce();
  });

  it("schedules nothing for a story that waits for a joiner", async () => {
    const { turnEnded } = await live(null);

    await vi.advanceTimersByTimeAsync(24 * 3_600_000);

    expect(turnEnded).not.toHaveBeenCalled();
  });

  it("drops the pending timer when the turn moves on, and times the new turn", async () => {
    const { setTurnEnd, turnEnded } = await live(1_000_000 + 60_000);

    setTurnEnd(1_000_000 + 120_000);
    await settle();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(turnEnded).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(turnEnded).toHaveBeenCalledOnce();
  });

  // Pins that a refetch which finds the same turn leaves the timer's own retry running: starting
  // it afresh each time would refetch every second for as long as the client's clock runs ahead.
  it("keeps its retry pace while the turn's end stays the same", async () => {
    const { setTurnEnd, turnEnded } = await live(1_000_000 + 60_000);
    turnEnded.mockImplementation(() => {
      setTurnEnd(1_000_000 + 60_000);
    });

    await vi.advanceTimersByTimeAsync(61_000);
    expect(turnEnded).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(4_999);
    expect(turnEnded).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1);
    expect(turnEnded).toHaveBeenCalledTimes(2);
  });

  it("drops the pending timer when stopped", async () => {
    const { stop, turnEnded } = await live(1_000_000 + 60_000);

    stop();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(turnEnded).not.toHaveBeenCalled();
  });
});
