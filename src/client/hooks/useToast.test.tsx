import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useToast } from "./useToast";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  { title: "goes by itself", message: { text: "Link copied." }, stays: false },
  {
    title: "stays while it holds a link to copy",
    message: { text: "Couldn’t copy.", link: "https://andthen.page/abc12" },
    stays: true,
  },
  {
    title: "stays when told to",
    message: { text: "Couldn’t sign out.", stays: true },
    stays: true,
  },
])("$title", ({ message, stays }) => {
  const { result } = renderHook(() => useToast());
  act(() => {
    result.current.show(message);
  });

  act(() => {
    vi.advanceTimersByTime(60_000);
  });

  expect(result.current.message).toEqual(stays ? message : null);
});
