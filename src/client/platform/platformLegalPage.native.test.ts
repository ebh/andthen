import { describe, expect, it, vi } from "vitest";

import { openLegalPage } from "./platformLegalPage.native";

const openBrowserAsync = vi.hoisted(() => vi.fn<(url: string) => Promise<void>>());
vi.mock("expo-web-browser", () => ({ openBrowserAsync }));
const openURL = vi.hoisted(() => vi.fn<(url: string) => Promise<void>>());
vi.mock("react-native", () => ({ Linking: { openURL } }));

const URL_OF_TERMS = "https://andthen.page/legal/terms-of-service";

describe("openLegalPage in a store app", () => {
  // Pins that the reader stays in the app: a system browser would take them away mid-agreement.
  it("opens the in-app browser, and the system browser only if that is refused", async () => {
    openBrowserAsync.mockResolvedValueOnce().mockRejectedValueOnce(new Error("busy"));

    openLegalPage?.(URL_OF_TERMS);
    expect(openBrowserAsync).toHaveBeenCalledExactlyOnceWith(URL_OF_TERMS);
    expect(openURL).not.toHaveBeenCalled();

    openLegalPage?.(URL_OF_TERMS);
    await vi.waitFor(() => {
      expect(openURL).toHaveBeenCalledExactlyOnceWith(URL_OF_TERMS);
    });
  });
});
