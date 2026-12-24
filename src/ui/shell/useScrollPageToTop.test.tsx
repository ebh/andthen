import { renderHook } from "@testing-library/react";
import { HeaderHeightContext } from "expo-router/react-navigation";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { PageScrollContext } from "./PageScrollContext";
import { useScrollPageToTop } from "./useScrollPageToTop";

vi.mock("expo-router/react-navigation", async () => ({
  HeaderHeightContext: (await import("react")).createContext(0),
}));

const scrollTo = vi.fn<(options: { y: number; animated: boolean }) => void>();
const page = { current: { scrollTo } };

describe("useScrollPageToTop", () => {
  // Pins where the top of a store app's page is: a header's height above its content. Without it a
  // new step would open with its heading hidden under the see-through header.
  it("scrolls the page around it to above the header, and does nothing without a page", () => {
    const { result } = renderHook(() => useScrollPageToTop(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <HeaderHeightContext.Provider value={97}>
          <PageScrollContext.Provider value={page}>{children}</PageScrollContext.Provider>
        </HeaderHeightContext.Provider>
      ),
    });

    result.current();

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: -97, animated: false });
    expect(() => {
      renderHook(() => useScrollPageToTop()).result.current();
    }).not.toThrow();
  });
});
