import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppNavigator } from "./AppNavigator";
import { AppNavigator as NativeAppNavigator } from "./AppNavigator.native";
import { inTheme, renderPage } from "../testing/testRender";
import { setViewport } from "../testing/testScreen";
import { Wordmark as NativeWordmark } from "./Wordmark.native";
import { YourStoriesLink as NativeYourStoriesLink } from "./YourStoriesLink.native";

interface StandInScreenProps {
  name: string;
  options: object;
  children?: ReactNode;
  dangerouslySingular?: (name: string, params: { storyId: string }) => string;
}

const screens = vi.hoisted(() => new Map<string, { title?: string; headerBackTitle?: string }>());
const sharedPages = vi.hoisted(
  () => new Map<string, (name: string, params: { storyId: string }) => string>(),
);
const stack = vi.hoisted((): { listeners: object; options: object } => ({
  listeners: {},
  options: {},
}));
const scheme = vi.hoisted((): { now: "dark" | "light" } => ({ now: "light" }));
const navigate = vi.hoisted(() => vi.fn<(path: string) => void>());
const openNotifiedStory = vi.hoisted(() => vi.fn<() => void>());

vi.mock("react-native", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-native")>()),
  useColorScheme: () => scheme.now,
}));
vi.mock("expo-router", () => ({
  Slot: () => <p>the routed page</p>,
  useRouter: () => ({ navigate }),
  Stack: Object.assign(
    ({
      children,
      screenListeners,
      screenOptions,
    }: {
      children: ReactNode;
      screenListeners: object;
      screenOptions: object;
    }) => {
      stack.listeners = screenListeners;
      stack.options = screenOptions;

      return <>{children}</>;
    },
    {
      Screen: ({ name, options, children, dangerouslySingular: pageFor }: StandInScreenProps) => {
        screens.set(name, options);
        if (pageFor !== undefined) {
          sharedPages.set(name, pageFor);
        }

        return children === undefined ? null : <header aria-label={name}>{children}</header>;
      },
      Toolbar: Object.assign(({ children }: { children: ReactNode }) => <>{children}</>, {
        Button: ({
          accessibilityLabel,
          onPress,
        }: {
          accessibilityLabel: string;
          onPress: () => void;
        }) => <button aria-label={accessibilityLabel} onClick={onPress} />,
      }),
    },
  ),
}));
vi.mock("../../client/platform/platformNotificationTap.native", () => ({ openNotifiedStory }));

describe("app navigation", () => {
  afterEach(() => {
    scheme.now = "light";
  });

  it("renders the routed page in place in a browser, which has its own history and URLs", () => {
    const { getByText } = render(<AppNavigator />);

    expect(getByText("the routed page")).toBeTruthy();
  });

  // Pins each route's header title and the story's back title: the native header replaces the
  // wordmark and "Your stories" link, so without these the iOS pages would have no name and no
  // way back.
  it("titles every route's native header, with a large title on a phone's home page", () => {
    setViewport(820, 1180);
    const tablet = renderPage(<NativeAppNavigator />);
    expect(screens.get("index")).toMatchObject({ headerLargeTitleEnabled: false });
    tablet.unmount();

    setViewport(390, 844);
    renderPage(<NativeAppNavigator />);

    expect(screens.get("index")).toMatchObject({
      title: "And then…",
      headerLargeTitleEnabled: true,
      headerTitleStyle: { fontFamily: "SourceSerif4_600SemiBold" },
      headerLargeTitleStyle: { fontFamily: "SourceSerif4_600SemiBold" },
    });
    expect(screens.get("[storyId]")).toMatchObject({ headerBackTitle: "Your stories" });
    expect(screens.get("new-story")).toMatchObject({
      title: "New story",
      headerBackTitle: "Your stories",
    });
    expect(screens.get("sign-in")).toMatchObject({ title: "Sign in" });
    expect(screens.get("settings")).toMatchObject({
      title: "Settings",
      headerBackTitle: "Your stories",
    });
    expect(screens.get("+not-found")).toMatchObject({
      title: "",
      headerBackTitle: "Your stories",
    });
  });

  // Pins that the native header follows the app's theme. Without it, a dark app's header can tell
  // iOS that it is light.
  it("tells iOS whether the header is light or dark", () => {
    const { rerender } = renderPage(<NativeAppNavigator />);
    expect(stack.options).toMatchObject({ headerUserInterfaceStyle: "light" });

    scheme.now = "dark";
    rerender(inTheme(<NativeAppNavigator />));
    expect(stack.options).toMatchObject({ headerUserInterfaceStyle: "dark" });
  });

  it("opens Settings from the home page's header, and from no other", async () => {
    renderPage(<NativeAppNavigator />);

    expect(screen.getAllByRole("banner")).toHaveLength(1);
    expect(screen.getByRole("banner", { name: "index" })).toContainElement(
      screen.getByRole("button", { name: "Settings" }),
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Settings" }));

    expect(navigate).toHaveBeenCalledExactlyOnceWith("/settings");
  });

  // Pins that opening one story from another, by a link or a notification, does not stack pages. The
  // router reuses the page whose name here is the same, so one name for every story means one page.
  it("shows every story in one page on iOS", () => {
    renderPage(<NativeAppNavigator />);
    const pageFor = sharedPages.get("[storyId]");

    expect(pageFor?.("[storyId]", { storyId: "abc12" })).toBeDefined();
    expect(pageFor?.("[storyId]", { storyId: "abc12" })).toBe(
      pageFor?.("[storyId]", { storyId: "xyz89" }),
    );
  });

  // Pins that a page coming into view opens a tapped notification's story: a tap that launched the
  // app waits for the first page, because the router can open nothing before it.
  it("looks for a tapped notification each time a page comes into view on iOS", () => {
    renderPage(<NativeAppNavigator />);

    expect(stack.listeners).toEqual({ focus: openNotifiedStory });
  });

  // Pins that the pages draw no name or way back of their own on iOS, where the header owns both.
  it("draws no wordmark or link home in a store app", () => {
    const { container } = render(
      <>
        <NativeWordmark />
        <NativeYourStoriesLink />
      </>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
