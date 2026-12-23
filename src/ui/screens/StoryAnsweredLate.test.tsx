import { act, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { announcement } from "../../client/platform/platformAnnounce";
import {
  ME,
  OTHER,
  THIRD,
  jsonResponse,
  noContentResponse,
  storyView,
} from "../../client/testing/testFixtures";
import { params } from "../testing/routerStub";
import { inTheme, renderPage } from "../testing/testRender";
import { Story } from "./Story";

const alert = vi.hoisted((): { answers: Map<string, () => void> } => ({ answers: new Map() }));

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../../client/services/storyLive", () => ({
  startStoryLive: () => ({ setTurnEnd: () => undefined, stop: () => undefined }),
}));
// A store app's alert keeps the answers it opened with, whatever the page shows by then.
vi.mock("../shell/Question", () => ({
  Question: ({ open, agree, onAgree }: { open: boolean; agree: string; onAgree: () => void }) => {
    if (open) {
      alert.answers.set(agree, onAgree);
    }

    return null;
  },
}));

afterEach(() => {
  alert.answers.clear();
  vi.unstubAllGlobals();
});

const view = storyView({ participants: [ME, OTHER, THIRD], holderId: OTHER, lastWriterId: ME });
const OPEN = jsonResponse(200, view);
const NOT_JOINED = jsonResponse(403, { error: "not_participant" });

// Pins that an answer given once a link has opened another story changes neither story, and that
// the page then on screen says so.
it.each([
  {
    title: "leaving, over a story",
    ask: "Leave story",
    agree: "Leave story",
    next: OPEN,
    says: "You opened another page first, so you didn’t leave that story.",
  },
  {
    title: "leaving, over a story to join",
    ask: "Leave story",
    agree: "Leave story",
    next: NOT_JOINED,
    says: "You opened another page first, so you didn’t leave that story.",
  },
  {
    title: "skipping, over a story",
    ask: /^Skip .*turn$/,
    agree: "Skip turn",
    next: OPEN,
    says: "You opened another page first, so you didn’t skip that turn.",
  },
])("does nothing but say so when the answer comes late: $title", async (late) => {
  const written = stubApi({ abc12: OPEN.clone(), xyz89: late.next.clone() });
  params["storyId"] = "abc12";
  const { rerender } = renderPage(<Story />);
  await press(/Story details$/);
  await press(late.ask);

  params["storyId"] = "xyz89";
  rerender(inTheme(<Story />));
  await act(pause);
  await answer(late.agree);

  expect(
    await screen.findByText(late.says, { ignore: "[role=status], [role=status] *" }),
  ).toBeInTheDocument();
  expect(announcement.getSnapshot().trimEnd()).toBe(late.says);
  expect(written).toEqual([]);
});

it("leaves the story while its page is still up", async () => {
  const written = stubApi({ abc12: OPEN.clone() });
  params["storyId"] = "abc12";
  renderPage(<Story />);
  await press(/Story details$/);
  await press("Leave story");

  await answer("Leave story");

  expect(written).toEqual(["/api/stories/abc12/leave"]);
});

function stubApi(stories: { [storyId: string]: Response }): string[] {
  const written: string[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const story = stories[url.replace("/api/stories/", "")];
    if (init?.method === "POST") {
      written.push(url);

      return Promise.resolve(noContentResponse());
    }

    return Promise.resolve(story?.clone() ?? jsonResponse(200, { displayName: "Ana" }));
  });

  return written;
}

async function press(name: string | RegExp): Promise<void> {
  const button = await screen.findByRole("button", { name });
  act(() => {
    button.click();
  });
}

async function answer(agree: string): Promise<void> {
  const agreeTo = alert.answers.get(agree);
  if (agreeTo === undefined) {
    throw new Error(`Nobody was asked "${agree}"`);
  }

  await act(async () => {
    agreeTo();
    await pause();
  });
}

function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}
