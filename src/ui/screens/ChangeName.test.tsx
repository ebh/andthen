import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { keptName } from "../../client/services/ownName";
import { jsonResponse } from "../../client/testing/testFixtures";
import { fakeBlocks, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { ChangeName } from "./ChangeName";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

vi.setConfig({ testTimeout: 15_000 });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  setViewport(390, 844);
  keptName.drop();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const named = (displayName: string | null): Response => jsonResponse(200, { displayName });
const fails = (): Response => jsonResponse(500, { error: "internal_error" });
const kept = (storyId: string, opening: string, openingAuthorId: string) => ({
  storyId,
  displayName: "Ben",
  opening,
  openingAuthorId,
  openingIsMine: false,
});

/** What the page has sent to change the name, oldest first. */
const sent = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([url, init]) => [url, init?.body]);

it("changes the name in every story, through each refusal, and says which stories keep the old one", async () => {
  fetchMock.mockResolvedValueOnce(named("Ben"));
  const seen = vi.fn<(userIds: readonly string[]) => void>();
  renderPage(
    <ChangeName />,
    fakeBlocks({ blocked: [{ id: "b1", blockedUserId: "u-blocked" }], authorsSeen: seen }),
  );
  const user = userEvent.setup();

  const name = await screen.findByRole("textbox", { name: "Your name" });
  expect(name).toHaveValue("Ben");
  expect(screen.getByRole("heading", { level: 2, name: "Change your name" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back to Settings" })).toHaveAttribute(
    "href",
    "/settings",
  );
  expect(screen.getByRole("radio", { name: "All my stories, past ones too" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Future stories only" })).not.toBeChecked();
  expect(
    screen.getByRole("radio", { name: "All my stories, past ones too" }),
  ).toHaveAccessibleDescription("This includes stories where you chose another name.");

  // Nothing is changed yet, so a press goes to the name and sends nothing.
  await user.click(screen.getByRole("button", { name: "Change my name" }));
  expect(name).toHaveFocus();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(sent()).toEqual([]);

  // With nothing in it, the field says what it needs and a press goes there.
  await user.clear(name);
  await user.click(screen.getByRole("button", { name: "Change my name" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a name.");
  expect(name).toHaveFocus();
  await user.type(name, "Tom");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(sent()).toEqual([]);

  // What is wrong with the name shows under the field, and the rest by the button.
  fetchMock.mockResolvedValueOnce(
    jsonResponse(400, { error: "text_not_allowed", field: "displayName" }),
  );
  await user.click(screen.getByRole("button", { name: "Change my name" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That name breaks the rules.");
  expect(name).toHaveAccessibleDescription(/^That name breaks the rules/);
  fetchMock.mockResolvedValueOnce(fails());
  await user.click(screen.getByRole("button", { name: "Change my name" }));
  expect(await screen.findByText("Couldn’t change your name. Try again.")).toBeInTheDocument();

  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  await user.type(name, "{Enter}");
  const changing = screen.getByRole("button", { name: "Changing…" });
  expect(changing).toHaveAttribute("aria-busy", "true");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(changing);
  expect(sent()).toHaveLength(3);
  expect(sent().at(-1)).toEqual([
    "/api/users/me",
    JSON.stringify({ displayName: "Tom", useDisplayNameIn: "all_stories" }),
  ]);
  answer.resolve(
    jsonResponse(200, {
      renamedStoryCount: 2,
      storiesWithNameTaken: [
        kept("abc12", "The bell rang <b>once</b>.", "u-other"),
        kept("def34", "Hidden words.", "u-blocked"),
      ],
    }),
  );

  const result = await screen.findByText("You’re now Tom. Your new stories will use it too.");
  expect(result).toHaveFocus();
  expect(
    screen.getByText(
      "2 stories still have your old name, because each already has a writer called Tom.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("The bell rang <b>once</b>.")).toBeInTheDocument();
  expect(screen.queryByText("Hidden words.")).not.toBeInTheDocument();
  expect(screen.getAllByText("You’re still Ben here.")).toHaveLength(2);
  expect(seen).toHaveBeenCalledWith(["u-other", "u-blocked"]);
  expect(screen.queryByRole("button", { name: "Change my name" })).not.toBeInTheDocument();
  expect(keptName.get()).toEqual({ type: "loaded", displayName: "Tom" });

  // Another name starts the form again.
  await user.clear(name);
  await user.type(name, "Zoe");
  expect(screen.queryByText(/^You’re now Tom\./)).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Future stories only" }));
  fetchMock.mockResolvedValueOnce(
    jsonResponse(200, { renamedStoryCount: 0, storiesWithNameTaken: [] }),
  );
  await user.click(screen.getByRole("button", { name: "Change my name" }));
  expect(
    await screen.findByText(
      "New stories will use Zoe. The stories you’re in now keep the name they have.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/old name/)).not.toBeInTheDocument();
  expect(sent().at(-1)?.[1]).toBe(
    JSON.stringify({ displayName: "Zoe", useDisplayNameIn: "future_stories" }),
  );
});

// Pins that a kept name which has since changed elsewhere is never sent back over the newer one.
it("fills in the newer name when it arrives, and sends that", async () => {
  keptName.keep({ type: "loaded", displayName: "Ben" });
  const me = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(me.promise);
  renderPage(<ChangeName />);
  const name = screen.getByRole("textbox", { name: "Your name" });
  expect(name).toHaveValue("Ben");

  me.resolve(named("Tom"));
  await vi.waitFor(() => {
    expect(name).toHaveValue("Tom");
  });
  fetchMock.mockResolvedValueOnce(
    jsonResponse(200, { renamedStoryCount: 0, storiesWithNameTaken: [] }),
  );
  // The choice that is already made counts once it is pressed.
  const user = userEvent.setup();
  await user.click(screen.getByRole("radio", { name: "All my stories, past ones too" }));
  await user.click(screen.getByRole("button", { name: "Change my name" }));

  expect(sent().at(-1)?.[1]).toBe(
    JSON.stringify({ displayName: "Tom", useDisplayNameIn: "all_stories" }),
  );
});

it("offers to load the name again, and no form to someone who has none", async () => {
  const first = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(first.promise);
  renderPage(<ChangeName />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading…");

  first.resolve(fails());
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Couldn’t load your name.");
  fetchMock.mockResolvedValueOnce(named(null));
  await userEvent.setup().click(within(alert).getByRole("button", { name: "Try again" }));

  expect(await screen.findByText(/^You haven’t chosen a name yet\./)).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
