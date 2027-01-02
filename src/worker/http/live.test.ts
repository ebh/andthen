import { describe, expect, it } from "vitest";

import { NON_PARTICIPANT_SOCKETS_PER_ADDRESS, NON_PARTICIPANT_SOCKETS_PER_STORY } from "../config";
import {
  addressGroup,
  hasRoomFor,
  socketTags,
  upgradeRequestForRoom,
  upgradeResponseHeaders,
} from "./live";

function upgrade(subprotocols?: string): Request {
  const headers = new Headers({ Upgrade: "websocket", Cookie: "andthen_bt=abc" });
  if (subprotocols !== undefined) {
    headers.set("Sec-WebSocket-Protocol", subprotocols);
  }

  return new Request("http://localhost/api/stories/abcde/live", { headers });
}

const forParticipant = (request: Request) =>
  upgradeRequestForRoom(request, { isParticipant: true });

describe("upgradeRequestForRoom", () => {
  it("cuts the session token from the offered subprotocols and keeps the rest", () => {
    const forRoom = forParticipant(upgrade("andthen-live, a.b.c"));

    expect(forRoom.headers.get("Sec-WebSocket-Protocol")).toBe("andthen-live");
    expect(forRoom.headers.get("Upgrade")).toBe("websocket");
    expect(forRoom.headers.get("Cookie")).toBe("andthen_bt=abc");
    expect(forRoom.url).toBe("http://localhost/api/stories/abcde/live");
  });

  it("leaves an offer of andthen-live alone as it is", () => {
    const forRoom = forParticipant(upgrade("andthen-live"));

    expect(forRoom.headers.get("Sec-WebSocket-Protocol")).toBe("andthen-live");
  });

  it("drops subprotocols that do not include andthen-live, so a token can't reach the room", () => {
    const forRoom = forParticipant(upgrade("a.b.c"));

    expect(forRoom.headers.has("Sec-WebSocket-Protocol")).toBe(false);
  });

  it("sends no subprotocol when none was offered", () => {
    expect(forParticipant(upgrade()).headers.has("Sec-WebSocket-Protocol")).toBe(false);
  });
});

describe("upgradeResponseHeaders", () => {
  it("answers andthen-live alone when it was offered, with or without a token", () => {
    for (const offered of ["andthen-live", "andthen-live, a.b.c"]) {
      const headers = upgradeResponseHeaders(upgrade(offered));

      expect(headers.get("Sec-WebSocket-Protocol")).toBe("andthen-live");
    }
  });

  it("answers no subprotocol when andthen-live was not offered", () => {
    for (const offered of [undefined, "a.b.c"]) {
      expect(upgradeResponseHeaders(upgrade(offered)).has("Sec-WebSocket-Protocol")).toBe(false);
    }
  });
});

function from(headers: Record<string, string>, isParticipant: boolean): string[] {
  const request = new Request("http://localhost/api/stories/abcde/live", { headers });

  return socketTags(upgradeRequestForRoom(request, { isParticipant }));
}

describe("socketTags", () => {
  it("marks someone who is not in the story with where they are", () => {
    expect(from({ "CF-Connecting-IP": "203.0.113.7" }, false)).toEqual([
      "non-participant",
      "from:203.0.113.7",
    ]);
  });

  // Pins that a caller can't choose to be counted, or not, by sending the header themselves.
  it("drops the mark a caller sends", () => {
    const forged = { "X-Non-Participant-Address": "198.51.100.1" };

    expect(from(forged, true)).toEqual([]);
    expect(from(forged, false)).toEqual(["non-participant", "from:unknown"]);
  });
});

describe("addressGroup", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "::ffff:203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
    ["2001:0DB8:0001:0002::9", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
  ])("counts %s as %s", (address, group) => {
    expect(addressGroup(address)).toBe(group);
  });

  it("counts callers with no address together", () => {
    expect(addressGroup(null)).toBe("unknown");
  });
});

const sockets = (count: number, readyState = 1) =>
  Array.from({ length: count }, () => ({ readyState }));

describe("hasRoomFor", () => {
  const tags = ["non-participant", "from:203.0.113.7"];
  const holding = (all: number, fromAddress: number, readyState = 1) =>
    hasRoomFor(tags, (tag) => sockets(tag === "non-participant" ? all : fromAddress, readyState));

  it("takes a socket until the story or the address has its fill", () => {
    const perStory = NON_PARTICIPANT_SOCKETS_PER_STORY;
    const perAddress = NON_PARTICIPANT_SOCKETS_PER_ADDRESS;

    expect(holding(perStory - 1, perAddress - 1)).toBe(true);
    expect(holding(perStory, 0)).toBe(false);
    expect(holding(perAddress, perAddress)).toBe(false);
  });

  it("does not count a socket that is closing", () => {
    expect(holding(NON_PARTICIPANT_SOCKETS_PER_STORY, NON_PARTICIPANT_SOCKETS_PER_ADDRESS, 2)).toBe(
      true,
    );
  });

  it("never refuses a participant", () => {
    expect(hasRoomFor([], () => sockets(NON_PARTICIPANT_SOCKETS_PER_STORY))).toBe(true);
  });
});
