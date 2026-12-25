import { screen } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { DataDeleted } from "./DataDeleted";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("../shell/PageBar", () => ({
  PageBar: () => createElement("header"),
  usePageBarRoom: () => 101,
}));
vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
  ScrollView: ({
    contentInsetAdjustmentBehavior,
    children,
  }: {
    contentInsetAdjustmentBehavior: string;
    children: ReactNode;
  }) => createElement("main", { "data-insets": contentInsetAdjustmentBehavior }, children),
}));

// Pins that the page stays clear of the home screen's large title, which iOS draws over a page that
// leaves its own room for a header.
it("keeps the home screen's header in a store app, and lets iOS make room under it", () => {
  renderPage(<DataDeleted account={false} apple={false} />);

  expect(screen.getByRole("main")).toHaveAttribute("data-insets", "automatic");
  expect(screen.queryByRole("banner")).not.toBeInTheDocument();
});
