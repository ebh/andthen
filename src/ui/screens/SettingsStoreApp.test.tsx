import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Linking } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tellDataDeleted } from "../../client/services/dataDeleted";
import { jsonResponse } from "../../client/testing/testFixtures";
import { clerk, resetClerk, signInAs, signOut } from "../testing/clerkStub";
import { renderPage } from "../testing/testRender";
import { Settings } from "./Settings";

const openLegalPage = vi.hoisted(() => vi.fn<(url: string) => void>());
const announce = vi.hoisted(() => vi.fn<(text: string) => void>());

interface Modifier {
  name?: string;
  isHidden?: boolean;
  minHeight?: number;
  tellHeight?: (size: { height: number }) => void;
}

interface ViewProps {
  children?: ReactNode;
  modifiers?: Modifier[];
}

function View({ children, modifiers }: ViewProps) {
  const minHeight = modifiers?.find((modifier) => modifier.minHeight !== undefined)?.minHeight;

  return (
    <div
      hidden={isHidden(modifiers)}
      ref={(element) => {
        if (element !== null) {
          modifiers
            ?.find(({ tellHeight }) => tellHeight !== undefined)
            ?.tellHeight?.({ height: element.textContent.length });
        }
      }}
      {...(minHeight !== undefined && { "data-testid": "notes", "data-room": minHeight })}
    >
      {children}
    </div>
  );
}

function isHidden(modifiers: Modifier[] | undefined): boolean {
  return modifiers?.some((modifier) => modifier.isHidden === true) === true;
}

function nothing() {
  return {};
}

// The system's list only exists on a device. This stands in for it with the parts a person meets, and
// measures each part as tall as its text is long.
vi.mock("@expo/ui/swift-ui", () => ({
  Host: View,
  List: View,
  Group: View,
  HStack: View,
  VStack: View,
  ZStack: View,
  Spacer: () => null,
  Image: () => null,
  ProgressView: () => <progress />,
  Text: ({ children, modifiers }: ViewProps & { children: string }) => (
    <span hidden={isHidden(modifiers)}>{children}</span>
  ),
  Section: ({
    header,
    footer,
    children,
  }: {
    header: ReactNode;
    footer?: ReactNode;
    children: ReactNode;
  }) => (
    <section>
      <h2>{header}</h2>
      {children}
      <footer>{footer}</footer>
    </section>
  ),
  Button: ({ children, modifiers, onPress }: ViewProps & { onPress: () => void }) => (
    <button aria-label={modifiers?.find(({ name }) => name !== undefined)?.name} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  Animation: { default: {} },
  accessibilityAddTraits: nothing,
  accessibilityHidden: nothing,
  accessibilityLabel: (name: string) => ({ name }),
  animation: nothing,
  buttonStyle: nothing,
  contentShape: nothing,
  disabled: nothing,
  fixedSize: nothing,
  font: nothing,
  foregroundStyle: nothing,
  frame: ({ minHeight }: { minHeight?: number }) => ({ minHeight }),
  hidden: (hides: boolean) => ({ isHidden: hides }),
  listRowBackground: nothing,
  listSectionMargins: nothing,
  listStyle: nothing,
  multilineTextAlignment: nothing,
  padding: nothing,
  onGeometryChange: (tellHeight: Modifier["tellHeight"]) => ({ tellHeight }),
  scrollContentBackground: nothing,
  shapes: { rectangle: nothing },
}));
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../shell/SettingsPage", () => import("../shell/SettingsPage.native"));
vi.mock("../shell/PageBar", () => ({
  PageBar: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("../../client/platform/platformLegalPage", () => ({ openLegalPage }));
vi.mock("../../client/platform/platformAnnounce", () => ({ announce }));

const fetchMock = vi.fn<typeof fetch>();
const says = (suggestionConsent: boolean): Response =>
  jsonResponse(200, { displayName: null, suggestionConsent });

/** Where the next group starts: under the row, whose texts are given, and the notes held open below it. */
const nextGroupAt = (rowTexts: string): number =>
  rowTexts.length + Number(screen.getByTestId("notes").getAttribute("data-room"));
const STOP_ROW = "Stop using AI suggestionsStopping…";

beforeEach(() => {
  resetClerk();
  signOut();
  tellDataDeleted();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Settings in a store app", () => {
  // Pins that VoiceOver hears each outcome, as focus does not move there, and that what is under the
  // suggestions holds still through every state.
  it("stops AI suggestions, through a failure to load and a failure to stop", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }));
    renderPage(<Settings />);
    const user = userEvent.setup();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Settings");
    expect(screen.getByText("Loading…", { ignore: "[hidden] *" })).toBeInTheDocument();
    await screen.findByText("Couldn’t load your AI suggestions setting.", { ignore: "[hidden] *" });
    const place = nextGroupAt("Couldn’t load your AI suggestions setting.");

    fetchMock.mockResolvedValueOnce(says(true));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const stop = await screen.findByRole("button", { name: "Stop using AI suggestions" });
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith(expect.stringMatching(/^You agreed to send/));
    });
    expect(place).toBeGreaterThan(STOP_ROW.length);
    expect(nextGroupAt(STOP_ROW)).toBe(place);

    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: "internal_error" }));
    await user.click(stop);
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith("Couldn’t stop AI suggestions. Try again.");
    });
    expect(nextGroupAt(STOP_ROW)).toBe(place);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await user.click(screen.getByRole("button", { name: "Stop using AI suggestions" }));
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith(
        "You’ve stopped using AI suggestions. Nothing more is sent for you unless you agree again.",
      );
    });
    expect(
      screen.queryByRole("button", { name: "Stop using AI suggestions" }),
    ).not.toBeInTheDocument();
    expect(nextGroupAt("You’ve stopped using AI suggestions.")).toBe(place);
  });

  // Pins that VoiceOver hears what became of a press, and not what the page shows by then.
  it("tells someone who has left the page that the stop failed, or that it worked", async () => {
    fetchMock.mockResolvedValueOnce(says(true));
    const page = renderPage(<Settings />);
    const user = userEvent.setup();
    const first = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(first.promise);
    await user.click(await screen.findByRole("button", { name: "Stop using AI suggestions" }));
    page.unmount();
    first.resolve(jsonResponse(500, { error: "internal_error" }));
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith("Couldn’t stop AI suggestions. Try again.");
    });

    fetchMock.mockResolvedValueOnce(says(true));
    const next = renderPage(<Settings />);
    expect(
      screen.getByText("Couldn’t stop AI suggestions. Try again.", { ignore: "[hidden] *" }),
    ).toBeInTheDocument();
    const second = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(second.promise);
    await user.click(screen.getByRole("button", { name: "Stop using AI suggestions" }));
    next.unmount();
    second.resolve(new Response(null, { status: 204 }));
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith(expect.stringMatching(/^You’ve stopped/));
    });
  });

  // Pins that the address can be read off the row, for a phone with no mail app to open.
  it("opens a message to the contact address, which the row shows", async () => {
    const open = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);

    expect(screen.getByText("support@andthen.page")).toBeInTheDocument();
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Questions or feedback? support@andthen.page" }));

    expect(open).toHaveBeenCalledExactlyOnceWith("mailto:support@andthen.page");
    open.mockRestore();
  });

  // Pins that a second press of "Sign out" lands on words, which are not in a row of their own.
  it("puts what is said after a sign-out under the way to sign in", async () => {
    signInAs("user_ana");
    vi.mocked(clerk.removeSessions).mockImplementation(() => {
      signOut();

      return Promise.resolve();
    });
    fetchMock.mockImplementation(() => Promise.resolve(says(false)));
    renderPage(<Settings />);

    await userEvent.setup().click(await screen.findByRole("button", { name: "Sign out" }));

    const said = await screen.findByText(
      "You’re signed out. An account keeps your stories on all your devices.",
    );
    expect(said.closest("footer")).toBeInTheDocument();
  });

  it("opens the policies in the app", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Terms of service" }));

    expect(openLegalPage).toHaveBeenCalledExactlyOnceWith("/legal/terms-of-service");
  });
});
