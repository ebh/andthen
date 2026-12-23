import type { BottomSheetProps } from "@expo/ui";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { RaisedPanel, type PanelContent } from "./RaisedPanel";

const modifiersOfSheet = vi.hoisted(() =>
  vi.fn<(modifiers: BottomSheetProps["modifiers"]) => void>(),
);

vi.mock("tamagui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("tamagui")>()),
  isWeb: false,
}));

vi.mock("@expo/ui", () => ({
  BottomSheet: ({ isPresented, modifiers, children }: BottomSheetProps) => {
    modifiersOfSheet(modifiers);

    return (
      <section aria-label={isPresented ? "open sheet" : "sheet sliding away"}>{children}</section>
    );
  },
  RNHostView: ({ children }: { children: ReactNode }) => children,
}));

// The library's own file needs a device to load. It returns the name with what it was given.
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  ignoreSafeArea: (where: object) => ({ $type: "ignoreSafeArea", ...where }),
}));
vi.mock("./sheetReach", () => import("./sheetReach.native"));

const content: PanelContent = {
  title: "The story",
  tall: false,
  showing: "details",
  header: "The story",
  body: "Turn order",
};

// Pins that a sheet slides away with its content still in it, instead of as an empty panel.
it("keeps what a sheet last showed while it slides away", async () => {
  renderPage(<Page />);
  expect(screen.getByRole("region", { name: "open sheet" }).textContent).toContain("Turn order");

  await userEvent.click(screen.getByRole("button", { name: "Close the sheet" }));

  expect(screen.getByRole("region", { name: "sheet sliding away" }).textContent).toContain(
    "Turn order",
  );
});

it("draws no sheet before anything has been opened", () => {
  renderPage(<RaisedPanel shape="sheet" content={null} onClose={() => undefined} />);

  expect(screen.queryByRole("region")).toBeNull();
});

// Pins that a list in the sheet runs to the bottom of the screen. Without it the list ends in a
// hard line above an empty band.
it("lets the sheet reach the bottom of the screen", () => {
  renderPage(<RaisedPanel shape="sheet" content={content} onClose={() => undefined} />);

  expect(modifiersOfSheet).toHaveBeenLastCalledWith([
    { $type: "ignoreSafeArea", regions: "container", edges: "bottom" },
  ]);
});

function Page() {
  const [open, setOpen] = useState(true);
  const close = (): void => {
    setOpen(false);
  };

  return (
    <>
      <button type="button" onClick={close}>
        Close the sheet
      </button>
      <RaisedPanel shape="sheet" content={open ? content : null} onClose={close} />
    </>
  );
}
