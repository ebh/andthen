import { act, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { announce } from "../../client/platform/platformAnnounce";
import { inTheme } from "../testing/testRender";
import { AnnouncementRegion } from "./AnnouncementRegion";

// Pins that a page never starts with the last page's line, and still hears that line said again.
it("starts silent, then shows each line announced while it is on the page", () => {
  announce("Link copied.");
  render(inTheme(<AnnouncementRegion />));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();

  act(() => {
    announce("Added.");
  });
  expect(screen.getByRole("status")).toHaveTextContent("Added.");
  act(() => {
    announce("Link copied.");
  });
  expect(screen.getByRole("status")).toHaveTextContent("Link copied.");
});
