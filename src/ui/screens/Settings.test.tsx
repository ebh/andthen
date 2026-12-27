import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tellDataDeleted } from "../../client/services/dataDeleted";
import { jsonResponse } from "../../client/testing/testFixtures";
import { refocus } from "../testing/routerStub";
import { renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { Settings } from "./Settings";

/** The page asks it whether there is anything to delete, with a request like the suggestions' own. */
vi.mock("../../client/services/heldData", async () => {
  const { createStore } = await import("../../client/services/store");

  return { createHeldData: () => createStore(false) };
});
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);

vi.setConfig({ testTimeout: 15_000 });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  tellDataDeleted();
  setViewport(390, 844);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const says = (suggestionConsent: boolean): Response =>
  jsonResponse(200, { displayName: null, suggestionConsent });
const fails = (): Response => jsonResponse(500, { error: "internal_error" });

function inFlight() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(promise);

  return resolve;
}

/** The page keeps room for what it may come to show with hidden copies of it. */
const SEEN = { ignore: "[aria-hidden] *" };

const suggestions = () => within(screen.getByRole("group", { name: "AI suggestions" }));

const appearance = () => screen.getByRole("group", { name: "Appearance" });
const appearanceName = () => within(appearance()).getByRole("heading", { name: "Appearance" });

describe("Settings", () => {
  // Pins that each choice can be made by its words or from the keyboard, and says that it is made. The
  // arrow keys only move focus until #638 is fixed.
  it("changes the appearance at once, by a press or from the keyboard", async () => {
    fetchMock.mockResolvedValue(says(false));
    renderPage(<Settings />);
    const user = userEvent.setup();
    const choices = within(screen.getByRole("radiogroup", { name: "Appearance" }));
    expect(choices.getByRole("radio", { name: "System" })).toBeChecked();

    await user.click(choices.getByText("Light"));
    expect(choices.getByRole("radio", { name: "Light" })).toBeChecked();
    expect(choices.getByRole("radio", { name: "System" })).not.toBeChecked();

    await user.click(choices.getByRole("radio", { name: "Light" }));
    await user.keyboard("{ArrowDown}");
    await waitFor(() => {
      expect(choices.getByRole("radio", { name: "Dark" })).toHaveFocus();
    });
    await user.keyboard(" ");
    expect(choices.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(window.localStorage.getItem("appearance")).toBe("dark");

    await user.click(choices.getByText("System"));
    expect(window.localStorage.getItem("appearance")).toBe("system");
  });

  // Pins the two layouts: a phone has no width to spare for a column of names.
  it("puts each group's name above its controls on a phone, and beside them on a desk", () => {
    fetchMock.mockResolvedValue(says(false));
    const phone = renderPage(<Settings />);
    expect(appearance()).toHaveStyle({ flexDirection: "column" });
    expect(appearanceName()).not.toHaveStyle({ width: "208px" });
    phone.unmount();

    setViewport(1280, 800);
    renderPage(<Settings />);

    expect(appearance()).toHaveStyle({ flexDirection: "row" });
    expect(appearanceName()).toHaveStyle({ width: "208px", flexShrink: "0" });
  });

  // Pins the one job of the page: a consent can be taken back, through each way that can fail, and a
  // reader who can't see it change is told, by focus or by a role that is read out.
  it("stops AI suggestions, through a failure to load and a failure to stop", async () => {
    const first = inFlight();
    const page = renderPage(<Settings />);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { level: 2, name: "Settings" })).toHaveFocus();
    expect(suggestions().getByRole("status")).toHaveTextContent("Loading…");
    expect(suggestions().queryByRole("button")).not.toBeInTheDocument();

    first(fails());
    expect(await suggestions().findByRole("alert")).toHaveTextContent(
      "Couldn’t load your AI suggestions setting.",
    );
    // The alert does not change, so a second failure is read out by the page's other means.
    fetchMock.mockResolvedValueOnce(fails());
    await user.click(suggestions().getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual([
        "Couldn’t load your AI suggestions setting.",
      ]);
    });
    expect(suggestions().getByRole("button", { name: "Try again" })).toHaveFocus();

    const again = inFlight();
    await user.click(suggestions().getByRole("button", { name: "Try again" }));
    expect(suggestions().getByRole("button", { name: "Loading…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    again(says(true));

    const stop = await suggestions().findByRole("button", { name: "Stop using AI suggestions" });
    // Not on the button that came in place of the one pressed: a second press would stop suggestions.
    await waitFor(() => {
      expect(suggestions().getByText(/^You agreed to send story text to AI/, SEEN)).toHaveFocus();
    });
    expect(suggestions().queryByRole("alert")).not.toBeInTheDocument();

    const failing = inFlight();
    await user.click(stop);
    expect(suggestions().getByRole("button", { name: "Stopping…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    failing(fails());
    expect(await suggestions().findByRole("alert")).toHaveTextContent(
      "Couldn’t stop AI suggestions. Try again.",
    );
    expect(suggestions().getByRole("button", { name: "Stop using AI suggestions" })).toHaveFocus();
    // Its alert is new, so it is read out already, and must not be said twice.
    expect(screen.queryByRole("status")).not.toHaveTextContent("Couldn’t stop AI suggestions");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await user.keyboard("{Enter}");
    const result = await suggestions().findByRole("status");
    expect(result).toHaveTextContent(
      "You’ve stopped using AI suggestions. Nothing more is sent for you unless you agree again.",
    );
    await waitFor(() => {
      expect(result).toHaveFocus();
    });
    expect(suggestions().queryByRole("button")).not.toBeInTheDocument();
    expect(
      suggestions().getByText(/^When other writers ask for suggestions/, SEEN),
    ).toBeInTheDocument();

    // The next visit has the answer at once, and no word of what the last one did.
    page.unmount();
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);
    expect(suggestions().getByRole("status")).toHaveTextContent(
      "On your turn, you can ask AI for suggestions. You’ll be asked to agree first.",
    );
  });

  it("asks again when its reader comes back to it, though it opened with an answer", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    const first = renderPage(<Settings />);
    await suggestions().findByText(/^On your turn/, SEEN);
    first.unmount();
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);
    // It can only say this, so it keeps no room for more.
    expect(suggestions().getByText(/^On your turn/)).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(says(true));
    refocus();

    expect(
      await suggestions().findByRole("button", { name: "Stop using AI suggestions" }),
    ).toBeInTheDocument();
  });

  // Pins that the way to write to us and the policies need nothing from the server, and that Back from a
  // policy is back to here.
  it.each([
    ["a phone", 390, 844],
    ["a desk", 1280, 800],
  ])(
    "links to the contact address, and to the policies in the same tab, on %s, whatever else fails",
    async (_on, w, h) => {
      setViewport(w, h);
      fetchMock.mockResolvedValue(fails());
      renderPage(<Settings />);
      await suggestions().findByRole("alert");

      const help = within(screen.getByRole("group", { name: "Help" }));
      expect(help.getByText("Questions or feedback?")).toBeInTheDocument();
      expect(help.getByRole("link", { name: "support@andthen.page" })).toHaveAttribute(
        "href",
        "mailto:support@andthen.page",
      );
      const policies = within(screen.getByRole("group", { name: "Privacy and terms" }));
      const links = policies.getAllByRole("link");
      expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
        ["Privacy policy", "/legal/privacy-policy"],
        ["Terms of service", "/legal/terms-of-service"],
      ]);
      links.forEach((link) => {
        expect(link).not.toHaveAttribute("target");
      });
      expect(screen.getByRole("link", { name: "Your stories" })).toHaveAttribute("href", "/");
    },
  );

  // Pins the place of someone who uses a keyboard: the policy is another page, so leaving for it
  // takes this one away.
  it("gives focus back to the policy that was opened, once", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(says(false)));
    const first = renderPage(<Settings />);
    await userEvent.setup().click(screen.getByRole("link", { name: "Terms of service" }));
    first.unmount();

    const back = renderPage(<Settings />);
    expect(screen.getByRole("link", { name: "Terms of service" })).toHaveFocus();
    back.unmount();

    renderPage(<Settings />);
    expect(screen.getByRole("heading", { level: 2, name: "Settings" })).toHaveFocus();
  });
});
