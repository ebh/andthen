import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";
import { setViewport } from "../testing/testScreen";
import { renderPage } from "../testing/testRender";
import { NewStory } from "./NewStory";

vi.mock("expo-router", async () => (await import("../testing/routerStub")).routerStub);
vi.mock("@clerk/expo", async () => (await import("../testing/clerkStub")).clerkModule);

// Fake timers would stop the layout loop for every later test in the file, so none are used here.
const layout = await vi.hoisted(async () =>
  (await import("../testing/testScreen")).installLayout(),
);

afterEach(() => {
  setViewport(0, 0);
  vi.unstubAllGlobals();
});

describe("NewStory's start button", () => {
  it("keeps its width while the story starts, so the note beside it stays put", async () => {
    vi.stubGlobal("fetch", (url: string) =>
      url === "/api/stories"
        ? new Promise<Response>(() => undefined)
        : Promise.resolve(jsonResponse(200, { displayName: "Ada" })),
    );
    setViewport(390, 844);
    renderPage(<NewStory />);
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Opening" }), "It began. ");
    const start = await screen.findByRole("button", { name: "Agree and start" });
    const label = screen.getByText("Agree and start");
    layout.place(label.parentElement ?? label, { height: 20, width: 150 });
    await act(() => layout.settle());

    await user.click(start);
    const shorter = screen.getByText("Starting…");
    layout.place(shorter.parentElement ?? shorter, { height: 20, width: 90 });
    await act(() => layout.settle());

    expect(screen.getByText("Starting…").parentElement).toHaveStyle({ minWidth: "150px" });
  });
});
