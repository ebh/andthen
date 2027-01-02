import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import { dismissTo, params, replace } from "../testing/routerStub";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { ContinueFromBrowser, OpenFromBrowser } from "./ArrivedFromBrowser";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

const phone = vi.hoisted(() => ({
  appSecret: { read: () => Promise.resolve("s"), forget: () => Promise.resolve() },
}));
const appSecret = phone.appSecret;
// Only a store app keeps a secret.
vi.mock("../../client/platform/platformAppSecret", () => ({
  get appSecret() {
    return phone.appSecret;
  },
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  setViewport(390, 844);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  for (const spy of [replace, dismissTo]) {
    spy.mockClear();
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  phone.appSecret = appSecret;
  for (const name of Object.keys(params)) {
    Reflect.deleteProperty(params, name);
  }
});

const ben = (overrides: object = {}): Response =>
  jsonResponse(200, {
    displayName: "Ben",
    storyId: "abc12",
    opening: "The lighthouse went dark.",
    openingAuthorId: "u-ada",
    storyCount: 1,
    needsMerge: false,
    ...overrides,
  });
const redeemed = (): Response => jsonResponse(200, { storyId: "abc12", canUndo: true });
const sent = () => fetchMock.mock.calls.map(([url, init]) => [url, init?.body]);

it("asks who a link from a page opens as, and opens their story", async () => {
  params["#"] = "pass-1";
  fetchMock.mockResolvedValueOnce(ben());
  const seen = vi.fn<(userIds: readonly string[]) => void>();
  renderPage(<OpenFromBrowser />, fakeBlocks({ authorsSeen: seen }));
  expect(screen.getByRole("status")).toHaveTextContent("Opening And then…");

  const title = await screen.findByRole("heading", { level: 2, name: "Open as Ben?" });
  expect(title).toHaveFocus();
  expect(screen.getByText("“The lighthouse went dark.”")).toBeInTheDocument();
  expect(seen).toHaveBeenCalledExactlyOnceWith(["u-ada"]);

  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Open as Ben" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Can’t reach the server.");

  fetchMock.mockResolvedValueOnce(redeemed());
  await user.click(screen.getByRole("button", { name: "Open as Ben" }));
  await waitFor(() => {
    expect(replace).toHaveBeenCalledExactlyOnceWith("/abc12");
  });
  expect(sent()).toEqual([
    ["/api/handovers/preview", JSON.stringify({ secret: "pass-1" })],
    ["/api/handovers/redeem", JSON.stringify({ secret: "pass-1", mergeStories: false })],
    ["/api/handovers/redeem", JSON.stringify({ secret: "pass-1", mergeStories: false })],
  ]);
});

it("goes home unchanged when the answer is not now", async () => {
  params["#"] = "pass-1";
  fetchMock.mockResolvedValueOnce(ben());
  renderPage(<OpenFromBrowser />);

  await userEvent.click(await screen.findByRole("button", { name: "Not now" }));

  expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/");
  expect(sent()).toHaveLength(1);
});

it("hides an opening by someone this person blocked", async () => {
  params["#"] = "pass-1";
  fetchMock.mockResolvedValueOnce(ben());
  renderPage(<OpenFromBrowser />, fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "u-ada" }] }));

  await screen.findByRole("heading", { level: 2, name: "Open as Ben?" });

  expect(screen.queryByText(/lighthouse/)).not.toBeInTheDocument();
});

it("comes back from the browser without a question, and says what to do when the link has gone", async () => {
  params["pass"] = "pass-2";
  fetchMock.mockResolvedValueOnce(ben());
  fetchMock.mockResolvedValueOnce(jsonResponse(200, { storyId: null, canUndo: true }));
  const page = renderPage(<ContinueFromBrowser />);
  await waitFor(() => {
    expect(dismissTo).toHaveBeenCalledExactlyOnceWith("/");
  });
  page.unmount();

  fetchMock.mockResolvedValueOnce(jsonResponse(410, { error: "handover_invalid" }));
  renderPage(<ContinueFromBrowser />);
  expect(
    await screen.findByRole("heading", { level: 2, name: "This link has stopped working" }),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Go to your stories" }));
  expect(dismissTo).toHaveBeenCalledTimes(2);
});

it("tries again after a failure, and asks before it puts stories together", async () => {
  params["pass"] = "pass-3";
  fetchMock.mockRejectedValueOnce(new TypeError("offline"));
  renderPage(<ContinueFromBrowser />);
  const again = await screen.findByRole("button", { name: "Try again" });

  fetchMock.mockResolvedValueOnce(ben({ needsMerge: true }));
  await userEvent.click(again);

  expect(
    await screen.findByRole("heading", { level: 2, name: "Put your stories together?" }),
  ).toBeInTheDocument();
  expect(screen.getByText("You can’t undo this.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Put them together" })).toBeInTheDocument();
});

it("is no page without a pass, or in a browser", () => {
  const { unmount } = renderPage(<OpenFromBrowser />);
  expect(screen.getByRole("heading", { level: 2, name: "Nothing here" })).toBeInTheDocument();
  unmount();

  params["pass"] = "pass-4";
  Reflect.set(phone, "appSecret", null);
  renderPage(<ContinueFromBrowser />);
  expect(screen.getByRole("heading", { level: 2, name: "Nothing here" })).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});
