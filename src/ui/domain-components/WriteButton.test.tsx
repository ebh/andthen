// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderPage } from "../testing/testRender";
import { WriteButton } from "./WriteButton";

describe("WriteButton", () => {
  it("is a button to press while visible", () => {
    renderPage(<WriteButton visible onPress={vi.fn<() => void>()} />);

    expect(screen.getByRole("button", { name: "Write your passage" })).toBeInTheDocument();
  });

  it("leaves the accessibility tree while off screen, so a screen reader finds the composer instead", () => {
    renderPage(<WriteButton visible={false} onPress={vi.fn<() => void>()} />);

    expect(screen.queryByRole("button", { name: "Write your passage" })).not.toBeInTheDocument();
  });

  it("is skipped by the Tab key while off screen, so a keyboard user never lands on an invisible button", () => {
    renderPage(<WriteButton visible={false} onPress={vi.fn<() => void>()} />);

    expect(
      screen.getByRole("button", { name: "Write your passage", hidden: true }),
    ).toHaveAttribute("tabindex", "-1");
  });
});
