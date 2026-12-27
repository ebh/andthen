import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement, ReactNode } from "react";
import { Linking } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tellDataDeleted } from "../../client/services/dataDeleted";
import { dataDeletion } from "../../client/services/dataDeletion";
import { jsonResponse } from "../../client/testing/testFixtures";
import { clerk, resetClerk, signInAs, signOut } from "../testing/clerkStub";
import { push } from "../testing/routerStub";
import { renderPage } from "../testing/testRender";
import { Settings } from "./Settings";

const openLegalPage = vi.hoisted(() => vi.fn<(url: string) => void>());
const announce = vi.hoisted(() => vi.fn<(text: string) => void>());

interface Modifier {
  name?: string;
  isHidden?: boolean;
  minHeight?: number;
  tag?: string;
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
  Picker: ({
    label,
    selection,
    onSelectionChange,
    children,
  }: {
    label: string;
    selection: string;
    onSelectionChange: (value: string) => void;
    children: ReactElement<{ children: string; modifiers: Modifier[] }>[];
  }) => (
    <div role="radiogroup" aria-label={label}>
      {children.map(({ props }) => {
        const value = props.modifiers.find(({ tag }) => tag !== undefined)?.tag ?? "";

        return (
          <button
            key={value}
            role="radio"
            aria-checked={value === selection}
            onClick={() => {
              onSelectionChange(value);
            }}
          >
            {props.children}
          </button>
        );
      })}
    </div>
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
  labelsHidden: nothing,
  listRowBackground: nothing,
  listSectionMargins: nothing,
  listStyle: nothing,
  multilineTextAlignment: nothing,
  padding: nothing,
  pickerStyle: nothing,
  onGeometryChange: (tellHeight: Modifier["tellHeight"]) => ({ tellHeight }),
  scrollContentBackground: nothing,
  shapes: { rectangle: nothing },
  tag: (tag: string) => ({ tag }),
}));
/** The page asks it whether there is anything to delete, with a request like the suggestions' own. */
vi.mock("../../client/services/heldData", async () => {
  const { createStore } = await import("../../client/services/store");

  return { createHeldData: () => createStore(false) };
});
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);
vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../shell/SettingsPage", () => import("../shell/SettingsPage.native"));
vi.mock("../shell/PageBar", () => ({
  PageBar: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));
vi.mock("../../client/platform/platformLegalPage", () => ({ openLegalPage }));
vi.mock("../../client/platform/platformAnnounce", () => ({ announce }));

const fetchMock = vi.fn<typeof fetch>();
const says = (suggestionConsent: boolean): Response =>
  jsonResponse(200, { displayName: null, suggestionConsent });

const fails = (): Response => jsonResponse(500, { error: "internal_error" });

/** Where the next group starts: under the row, whose texts are given, and the notes held open below it. */
const nextGroupAt = (rowTexts: string): number =>
  rowTexts.length + Number(screen.getByTestId("notes").getAttribute("data-room"));
const STOP_ROW = "Stop using AI suggestionsStopping…";

beforeEach(() => {
  resetClerk();
  signOut();
  dataDeletion.finish();
  tellDataDeleted();
  fetchMock.mockReset();
  announce.mockClear();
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

  // Pins that a failure is in view wherever the list is scrolled to, once for each failure, and that
  // VoiceOver hears of a deletion that ended once its reader had gone back home.
  it("says in an alert that a deletion failed, at once or on the next visit", async () => {
    signInAs("user_ana");
    const third = Promise.withResolvers<Response>();
    const answers = [Promise.resolve(fails()), Promise.resolve(fails()), third.promise];
    fetchMock.mockImplementation((_url, init) =>
      init?.method === "DELETE"
        ? (answers.shift() ?? Promise.reject(new Error("one deletion too many")))
        : Promise.resolve(says(false)),
    );
    const page = renderPage(<Settings />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      (await alert("Delete your account?")).getByRole("button", { name: "Delete my account" }),
    );
    const failed = await alert("Couldn’t finish deleting");
    expect(failed.getByText("Some of it may already be gone.")).toBeInTheDocument();
    expect(announce).not.toHaveBeenCalled();

    await user.click(failed.getByRole("button", { name: "Try again" }));
    await user.click(
      (await alert("Couldn’t finish deleting")).getByRole("button", { name: "Cancel" }),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      screen.getByText("Couldn’t finish deleting. Some of it may already be gone. Try again."),
    ).toBeInTheDocument();
    page.unmount();
    const read = renderPage(<Settings />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    read.unmount();
    third.resolve(fails());
    await waitFor(() => {
      expect(announce).toHaveBeenLastCalledWith("Couldn’t finish deleting.");
    });
    renderPage(<Settings />);
    expect(await alert("Couldn’t finish deleting")).toBeDefined();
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

  // Pins the ways on from an account whose session ended before its deletion was confirmed: to sign in,
  // and to what only the person can do at Apple.
  it("offers a sign-in and Apple's help page once the session of a failed deletion ends", async () => {
    signInAs("user_ana");
    clerk.email = "ana@example.com";
    clerk.providers = ["apple"];
    fetchMock.mockResolvedValue(jsonResponse(500, { error: "internal_error" }));
    const open = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    renderPage(<Settings />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Delete my account" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Delete my account",
      }),
    );
    await user.click(
      (await alert("Couldn’t finish deleting")).getByRole("button", { name: "Cancel" }),
    );
    act(() => {
      signOut();
    });
    // They have read that it failed.
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Apple’s help page" }));
    expect(open).toHaveBeenCalledExactlyOnceWith("https://support.apple.com/en-us/102571");
    push.mockClear();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(push).toHaveBeenLastCalledWith("/sign-in?from=settings");
    await user.click(screen.getByRole("button", { name: "Sign in to check" }));
    await waitFor(() => {
      expect(push).toHaveBeenLastCalledWith("/sign-in");
    });
    open.mockRestore();
  });

  it("changes the appearance at once", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);
    const user = userEvent.setup();
    const choices = within(screen.getByRole("radiogroup", { name: "Appearance" }));
    expect(choices.getByRole("radio", { checked: true })).toHaveTextContent("System");

    await user.click(choices.getByRole("radio", { name: "Dark" }));

    expect(choices.getByRole("radio", { checked: true })).toHaveTextContent("Dark");
    await user.click(choices.getByRole("radio", { name: "System" }));
  });

  it("opens the policies in the app", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    renderPage(<Settings />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Terms of service" }));

    expect(openLegalPage).toHaveBeenCalledExactlyOnceWith("/legal/terms-of-service");
  });
});

async function alert(title: string) {
  return within(await screen.findByRole("alertdialog", { name: title }));
}
