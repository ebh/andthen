import { render, screen, type RenderResult } from "@testing-library/react";
import { useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { TamaguiProvider } from "tamagui";
import { vi } from "vitest";

import { tamaguiConfig } from "../../../tamagui.config";
import { blockIdFor, type Block } from "../../client/logic/blocks";
import { AccountSessionContext } from "../../client/hooks/useAccountSession";
import { EARLY_PRESS_MS } from "../../client/hooks/useIgnoreEarlyPress";
import { BlocksContext, type BlocksValue } from "../../client/hooks/useBlocks";
import { accountSession, clerk } from "./clerkStub";

/**
 * Renders a page inside the app's Tamagui provider and `light` theme, as the root layout does,
 * with the session `setSignedIn` last set and a user who blocks nobody. Pass `blocks` to stand in for a user who does.
 */
export function renderPage(page: ReactElement, blocks: BlocksValue = fakeBlocks()): RenderResult {
  return render(inTheme(page, blocks));
}

/** The page inside the provider, for `rerender`, which does not add one. */
export function inTheme(page: ReactElement, blocks: BlocksValue = fakeBlocks()): ReactElement {
  return (
    <TamaguiProvider config={tamaguiConfig} defaultTheme="light">
      <FakeAccountSession>
        <BlocksContext.Provider value={blocks}>{page}</BlocksContext.Provider>
      </FakeAccountSession>
    </TamaguiProvider>
  );
}

function FakeAccountSession({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(accountSession.subscribe, accountSession.getSnapshot);
  const value = useMemo(
    () => ({
      ...state,
      session: accountSession,
      end: async (beforehand?: () => Promise<void>) => {
        await beforehand?.();
        await clerk.removeSessions();
      },
    }),
    [state],
  );

  return <AccountSessionContext.Provider value={value}>{children}</AccountSessionContext.Provider>;
}

/** A user whose blocks have loaded and who has changed nothing. Pass fields to override them. */
export function fakeBlocks(overrides: Partial<BlocksValue> & { blocked?: readonly Block[] } = {}) {
  const { blocked = [], ...value } = overrides;

  return {
    status: "ready",
    blockIdFor: (userId) => blockIdFor(blocked, userId),
    vouchesFor: () => true,
    authorsSeen: () => undefined,
    change: () => Promise.resolve({ type: "done" }),
    tryAgain: () => undefined,
    reloading: false,
    retrying: false,
    working: null,
    error: null,
    ...value,
  } satisfies BlocksValue;
}

/** The question on the page, once it is open and old enough to be answered. */
export async function answerableQuestion(name?: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole("alertdialog", name === undefined ? {} : { name });
  letEarlyPressesPass();

  return dialog;
}

/** What scrolls on a page inside `PageScroll`. */
export function scrollingElement(): HTMLElement {
  const scroller = [...document.querySelectorAll("div")].find(
    (element) => getComputedStyle(element).overflowY === "auto",
  );
  if (scroller === undefined) {
    throw new Error("The page has nothing that scrolls.");
  }

  return scroller;
}

const readClock = performance.now.bind(performance);
let skippedMs = 0;

/** Ages what is on screen past the first moment, in which `useIgnoreEarlyPress` ignores a press. */
export function letEarlyPressesPass(): void {
  skippedMs += EARLY_PRESS_MS;
  vi.spyOn(performance, "now").mockImplementation(() => readClock() + skippedMs);
}

/** What lays `element` out beside its neighbours: a theme's own element draws no box. */
export function holderOf(element: HTMLElement): HTMLElement {
  let holder = element.parentElement;
  while (holder !== null && getComputedStyle(holder).display === "contents") {
    holder = holder.parentElement;
  }
  if (holder === null) {
    throw new Error("Nothing holds this element.");
  }

  return holder;
}
