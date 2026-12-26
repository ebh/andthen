import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { SuggestionsState } from "../logic/suggestions";
import { jsonResponse } from "../testing/testFixtures";
import { SUGGESTIONS_WAIT_LIMIT_MS, useSuggestions } from "./useSuggestions";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// Pins that a screen reader is told only about suggestions that are on the page.
it.each([
  { title: "is still wanted", meanwhile: "nothing", heard: 1 },
  { title: "was closed", meanwhile: "close", heard: 0 },
  { title: "outlived the turn", meanwhile: "turn passes", heard: 0 },
])("hears the answer to a request that $title: $heard times", async ({ meanwhile, heard }) => {
  const reply = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", () => reply.promise);
  const { result, rerender, onAnswer } = setUp();
  act(() => {
    result.current.ask();
  });
  if (meanwhile === "close") {
    act(() => {
      result.current.close();
    });
  } else if (meanwhile === "turn passes") {
    rerender({ myTurn: false });
  }

  await act(() => answer(reply, "It rained."));

  expect(onAnswer).toHaveBeenCalledTimes(heard);
  expect(result.current.state.type).toBe(heard === 1 ? "shown" : "idle");
});

// Pins that quick presses, or closing and asking again, do not each start a request the server pays for.
it("has one request out at a time, and shows its answer to whoever asked again", async () => {
  const reply = Promise.withResolvers<Response>();
  const fetchMock = vi.fn<typeof fetch>().mockReturnValue(reply.promise);
  vi.stubGlobal("fetch", fetchMock);
  const { result, onAnswer } = setUp();
  for (const press of ["ask", "ask", "close", "ask"] as const) {
    act(() => {
      result.current[press]();
    });
  }
  await act(pause);

  await act(() => answer(reply, "It rained."));
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(onAnswer).toHaveBeenCalledOnce();
  expect(result.current.state.type).toBe("shown");

  act(() => {
    result.current.ask();
  });
  await act(pause);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("drops an answer from a turn that ended, even when a new turn has asked", async () => {
  const older = Promise.withResolvers<Response>();
  const newer = Promise.withResolvers<Response>();
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise),
  );
  const { result, rerender, onAnswer } = setUp();
  await act(async () => {
    result.current.ask();
    await pause();
  });
  rerender({ myTurn: false });
  rerender({ myTurn: true });
  await act(async () => {
    result.current.ask();
    await pause();
  });

  await act(() => answer(older, "Overtaken."));
  await act(() => answer(newer, "The newest."));

  expect(onAnswer).toHaveBeenCalledExactlyOnceWith({
    type: "shown",
    suggestions: ["The newest.", "The newest.", "The newest."],
  });
});

// Pins a way on from a request that never settles, which would otherwise be waited for all turn.
it("gives up on a request that stalls, and asks again", async () => {
  vi.useFakeTimers();
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockResolvedValueOnce(jsonResponse(200, { suggestions: ["One.", "Two.", "Three."] }));
  vi.stubGlobal("fetch", fetchMock);
  const { result } = setUp();
  act(() => {
    result.current.ask();
  });
  await act(() => vi.advanceTimersByTimeAsync(SUGGESTIONS_WAIT_LIMIT_MS - 1));
  expect(result.current.state.type).toBe("loading");

  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(result.current.state.type).toBe("failed");
  act(() => {
    result.current.ask();
  });
  await act(() => vi.advanceTimersByTimeAsync(100));

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(result.current.state.type).toBe("shown");
});

// Pins that the page finds out when the server refuses the turn or the session, and only then.
it.each([
  { refusal: "a lost turn", status: 409, error: "not_your_turn", reloads: 1 },
  { refusal: "a refused session", status: 401, error: "invalid_session_token", reloads: 1 },
  { refusal: "the hourly limit", status: 429, error: "rate_limited", reloads: 0 },
])("asks for the story again after $refusal: $reloads times", async (reply) => {
  vi.stubGlobal("fetch", () => Promise.resolve(jsonResponse(reply.status, { error: reply.error })));
  const { result, onTurnLost } = setUp();

  await act(async () => {
    result.current.ask();
    await pause();
  });

  expect(result.current.state.type).toBe("failed");
  expect(onTurnLost).toHaveBeenCalledTimes(reply.reloads);
});

function setUp() {
  const onTurnLost = vi.fn<() => void>();
  const onAnswer = vi.fn<(state: SuggestionsState) => void>();
  const { result, rerender } = renderHook(
    ({ myTurn }) =>
      useSuggestions("abc12", myTurn, {
        onAnswer,
        onTurnLost,
        onConsentNotSaved: () => undefined,
      }),
    { initialProps: { myTurn: true } },
  );

  return { result, rerender, onAnswer, onTurnLost };
}

async function answer(reply: PromiseWithResolvers<Response>, suggestion: string): Promise<void> {
  reply.resolve(jsonResponse(200, { suggestions: [suggestion, suggestion, suggestion] }));
  await pause();
}

function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}
