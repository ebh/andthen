import { act, render, screen, waitFor } from "@testing-library/react";
import { Linking } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { devAppLink } from "../../shared/devDeviceTokenLink";
import { replaceDeviceToken } from "../../client/platform/storeAppConnection";
import { DevDeviceTokenGate } from "./DevDeviceTokenGate";

vi.mock("../../client/platform/storeAppConnection", () => ({
  replaceDeviceToken: vi.fn<(token: string) => Promise<void>>(),
}));

const TOKEN = "ab".repeat(32);
const OTHER_TOKEN = "cd".repeat(32);

let onUrl: (event: { url: string }) => void = () => undefined;
const subscribedTo: string[] = [];
const remove = vi.fn<() => void>();

beforeEach(() => {
  vi.mocked(replaceDeviceToken).mockReset().mockResolvedValue(undefined);
  remove.mockReset();
  subscribedTo.length = 0;
  vi.spyOn(Linking, "addEventListener").mockImplementation((type, handler) => {
    subscribedTo.push(type);
    onUrl = handler;

    return { remove };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DevDeviceTokenGate", () => {
  // Pins the order that makes a development link work: the token is stored before the screens
  // render, so their first request already carries it. Without it the story would open as the
  // writer the app had before, and show the wrong state. A link opened while the app runs swaps
  // the token and remounts the screens, so they fetch again.
  it("applies the opening link's token before it shows the screens, and again for a later link", async () => {
    vi.spyOn(Linking, "getInitialURL").mockResolvedValue(devAppLink("abc12", TOKEN));
    const mounted = vi.fn<() => void>();
    const countMount = (element: HTMLElement | null) => {
      if (element !== null) {
        mounted();
      }
    };

    const { unmount } = render(
      <DevDeviceTokenGate>
        <p ref={countMount}>screen</p>
      </DevDeviceTokenGate>,
    );

    expect(screen.queryByText("screen")).not.toBeInTheDocument();
    expect(await screen.findByText("screen")).toBeInTheDocument();
    expect(replaceDeviceToken).toHaveBeenCalledExactlyOnceWith(TOKEN);
    expect(subscribedTo).toEqual(["url"]);
    expect(mounted).toHaveBeenCalledOnce();

    await act(async () => {
      onUrl({ url: devAppLink("abc12", OTHER_TOKEN) });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(replaceDeviceToken).toHaveBeenLastCalledWith(OTHER_TOKEN);
    });
    await waitFor(() => {
      expect(mounted).toHaveBeenCalledTimes(2);
    });

    // A link with no token swaps nothing and remounts nothing.
    await act(async () => {
      onUrl({ url: "andthen://abc12" });
      await Promise.resolve();
    });

    expect(replaceDeviceToken).toHaveBeenCalledTimes(2);
    expect(mounted).toHaveBeenCalledTimes(2);

    unmount();

    expect(remove).toHaveBeenCalledOnce();
  });

  // Pins that an ordinary link changes nothing: the screens show and no token is stored.
  it("shows the screens without storing a token when the link carries none", async () => {
    vi.spyOn(Linking, "getInitialURL").mockResolvedValue("andthen://abc12");

    render(
      <DevDeviceTokenGate>
        <p>screen</p>
      </DevDeviceTokenGate>,
    );

    expect(await screen.findByText("screen")).toBeInTheDocument();

    await act(async () => {
      onUrl({ url: "andthen://abc12" });
      await Promise.resolve();
    });

    expect(replaceDeviceToken).not.toHaveBeenCalled();
  });

  // Pins that a failure never blanks the app: when the opening link cannot be read or applied, the
  // screens still show, and the reason is logged. Without it a dev build would stay white.
  it.each([
    [
      "reading the opening link",
      () => vi.spyOn(Linking, "getInitialURL").mockRejectedValue(new Error("no link")),
    ],
    [
      "storing the token",
      () => {
        vi.spyOn(Linking, "getInitialURL").mockResolvedValue(devAppLink("abc12", TOKEN));
        vi.mocked(replaceDeviceToken).mockRejectedValue(new Error("keychain locked"));
      },
    ],
  ])("shows the screens and logs when %s fails", async (_name, arrange) => {
    arrange();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    render(
      <DevDeviceTokenGate>
        <p>screen</p>
      </DevDeviceTokenGate>,
    );

    expect(await screen.findByText("screen")).toBeInTheDocument();
    expect(warn).toHaveBeenCalledOnce();

    // A later link that fails is logged too, and the screens stay.
    vi.mocked(replaceDeviceToken).mockRejectedValue(new Error("keychain locked"));
    await act(async () => {
      onUrl({ url: devAppLink("abc12", OTHER_TOKEN) });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(warn).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText("screen")).toBeInTheDocument();
  });
});
