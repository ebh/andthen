import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../testing/testFixtures";
import { tellDataDeleted } from "./dataDeleted";
import { createKeptValue, dropKeptValues } from "./keptValue";
import { STORY_WAIT_LIMIT_MS } from "./requestLimit";
import { setSessionSource } from "./sessionToken";
import {
  agreeToSuggestions,
  fetchMeForSetting,
  suggestionsSetting,
  suggestionsWereRefused,
} from "./suggestionsSetting";

const added = vi.hoisted((): { listener: (() => void) | null } => ({ listener: null }));

vi.mock("./account", () => ({
  onDeviceUserAdded: (listener: () => void) => {
    added.listener = listener;

    return () => {
      added.listener = null;
    };
  },
}));

const LOADING = { type: "loading" };
const LOAD_FAILED = { type: "loadFailed", retrying: false };
const AGREED = { type: "agreed", stopping: false, stopFailed: false };
const STOPPING = { type: "agreed", stopping: true, stopFailed: false };
const STOP_FAILED = { type: "agreed", stopping: false, stopFailed: true };
const STOPPED = { type: "stopped" };
const NOT_AGREED = { type: "notAgreed" };

const fetchMock = vi.fn<typeof fetch>();
const visits: (() => void)[] = [];

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  visits.splice(0).forEach((leave) => {
    leave();
  });
  setSessionSource(null);
  tellDataDeleted();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Opens the page. `comeBack` is its reader coming back from a page that covered it. */
function open() {
  const returned = new Set<() => void>();
  const visit = suggestionsSetting.visit((listener) => {
    returned.add(listener);

    return () => {
      returned.delete(listener);
    };
  });
  const leave = visit.subscribe(() => undefined);
  visits.push(leave);

  return {
    leave,
    comeBack: () => {
      returned.forEach((listener) => {
        listener();
      });
    },
  };
}

const shown = () => suggestionsSetting.getSnapshot();

function signIn(): void {
  setSessionSource({ isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("token") });
}

function signOut(): void {
  setSessionSource({ isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) });
}

const says = (suggestionConsent?: boolean): Response =>
  jsonResponse(200, {
    displayName: null,
    ...(suggestionConsent !== undefined && { suggestionConsent }),
  });
const fails = (): Response => jsonResponse(500, { error: "internal_error" });
const notFound = (): Response => jsonResponse(404, { error: "not_found" });
const refuses = (): Response => jsonResponse(401, { error: "invalid_session_token" });
const done = (): Response => new Response(null, { status: 204 });

function inFlight() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(promise);

  return resolve;
}

/** Lets every reply that has come be read. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function openAgreed() {
  fetchMock.mockResolvedValueOnce(says(true));
  const page = open();
  await expect.poll(shown).toEqual(AGREED);

  return page;
}

describe("loading the setting", () => {
  it("is loading, then says what the server does", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    open();

    expect(shown()).toEqual(LOADING);
    await expect.poll(shown).toEqual(NOT_AGREED);
  });

  it("fails when an older Worker does not say", async () => {
    fetchMock.mockResolvedValueOnce(says());
    open();

    await expect.poll(shown).toEqual(LOAD_FAILED);
  });

  it("says it is trying again, and that it was not when nothing had failed", async () => {
    fetchMock.mockResolvedValueOnce(fails());
    open();
    await expect.poll(shown).toEqual(LOAD_FAILED);

    const answer = inFlight();
    const retried = suggestionsSetting.retry();
    expect(shown()).toEqual({ type: "loadFailed", retrying: true });
    expect(await suggestionsSetting.retry()).toBeNull();
    answer(says(true));

    expect(await retried).toEqual(AGREED);
    expect(shown()).toEqual(AGREED);
    expect(await suggestionsSetting.retry()).toBeNull();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Pins that a screen reader is not told of an answer that is not the retry's.
  it("has nothing to tell of a retry that a newer load has overtaken", async () => {
    fetchMock.mockResolvedValueOnce(fails());
    const page = open();
    await expect.poll(shown).toEqual(LOAD_FAILED);
    const old = inFlight();
    const retried = suggestionsSetting.retry();
    const newer = inFlight();
    page.comeBack();

    old(says(true));
    expect(await retried).toBeNull();
    newer(says(false));

    await expect.poll(shown).toEqual(NOT_AGREED);
  });

  it("has nothing to tell of a retry whose page has gone", async () => {
    fetchMock.mockResolvedValueOnce(fails());
    const page = open();
    await expect.poll(shown).toEqual(LOAD_FAILED);
    const answer = inFlight();
    const retried = suggestionsSetting.retry();
    page.leave();

    answer(says(true));

    expect(await retried).toBeNull();
    expect(shown()).toEqual(LOADING);
  });

  it("tells of a retry that failed again", async () => {
    fetchMock.mockResolvedValueOnce(fails());
    open();
    await expect.poll(shown).toEqual(LOAD_FAILED);
    fetchMock.mockResolvedValueOnce(fails());

    expect(await suggestionsSetting.retry()).toEqual(LOAD_FAILED);
  });

  it("gives up on a server that never answers", async () => {
    vi.useFakeTimers();
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    open();

    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);

    expect(shown()).toEqual(LOAD_FAILED);
  });

  it("opens with the last answer, and keeps it when it can't be asked for again", async () => {
    const page = await openAgreed();
    page.leave();

    fetchMock.mockResolvedValueOnce(fails());
    open();
    expect(shown()).toEqual(AGREED);
    await settle();
    expect(shown()).toEqual(AGREED);
  });

  it("asks again when its reader comes back", async () => {
    const page = await openAgreed();

    fetchMock.mockResolvedValueOnce(says(false));
    page.comeBack();

    await expect.poll(shown).toEqual(NOT_AGREED);
  });

  it("does not listen for a return once the page has gone", async () => {
    const page = await openAgreed();
    page.leave();

    page.comeBack();

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("asks again when the device user is added to an account", async () => {
    await openAgreed();

    fetchMock.mockResolvedValueOnce(says(false));
    added.listener?.();

    await expect.poll(shown).toEqual(NOT_AGREED);
  });
});

describe("stopping", () => {
  it("says so while it waits, then that it has, and on the next visit only that there is no consent", async () => {
    const page = await openAgreed();
    const answer = inFlight();

    const stopped = suggestionsSetting.stop();
    expect(shown()).toEqual(STOPPING);
    expect(await suggestionsSetting.stop()).toBeNull();
    answer(done());

    expect(await stopped).toEqual(STOPPED);
    expect(shown()).toEqual(STOPPED);
    expect(fetchMock.mock.lastCall?.[1]).toMatchObject({ method: "DELETE" });

    page.leave();
    expect(shown()).toEqual(NOT_AGREED);
  });

  it("does nothing without a consent to withdraw", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    open();
    await expect.poll(shown).toEqual(NOT_AGREED);

    expect(await suggestionsSetting.stop()).toBeNull();
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // Pins that the page never claims a withdrawal that did not happen. A Worker without the route
  // answers as one that knows nobody by this device does, so it is asked whether a consent is left.
  it.each<[string, () => Response, object]>([
    ["is done when no consent is held", () => says(false), STOPPED],
    ["has failed when the consent is still there", () => says(true), STOP_FAILED],
    ["has failed when the Worker does not say", () => says(), STOP_FAILED],
    ["has failed when the Worker can't be asked", fails, STOP_FAILED],
  ])("that finds nothing to withdraw from %s", async (_case, answer, outcome) => {
    await openAgreed();
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValueOnce(answer());

    expect(await suggestionsSetting.stop()).toEqual(outcome);
    expect(shown()).toEqual(outcome);
  });

  it("is not finished for the last user while it asks what is left", async () => {
    await openAgreed();
    fetchMock.mockResolvedValueOnce(notFound());
    const left = inFlight();
    const stopped = suggestionsSetting.stop();
    await settle();
    fetchMock.mockResolvedValueOnce(says(true));
    signIn();
    left(says(false));

    expect(await stopped).toBeNull();
    await expect.poll(shown).toEqual(AGREED);
  });

  it("shows and keeps nothing of a session that the server refuses", async () => {
    await openAgreed();
    const name = createKeptValue<string>();
    name.keep("Ada");
    fetchMock.mockResolvedValueOnce(refuses());

    expect(await suggestionsSetting.stop()).toEqual(LOAD_FAILED);

    expect(shown()).toEqual(LOAD_FAILED);
    expect(name.get()).toBeNull();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("opens afresh after a refusal that came once its page had gone", async () => {
    const page = await openAgreed();
    fetchMock.mockResolvedValueOnce(refuses());
    const stopped = suggestionsSetting.stop();
    page.leave();

    expect(await stopped).toEqual(LOAD_FAILED);
    expect(shown()).toEqual(LOADING);
  });

  it("says that it failed, and forgets that once the page has gone", async () => {
    const page = await openAgreed();
    fetchMock.mockResolvedValueOnce(fails());

    expect(await suggestionsSetting.stop()).toEqual(STOP_FAILED);
    expect(shown()).toEqual(STOP_FAILED);

    page.leave();
    expect(shown()).toEqual(AGREED);
  });

  it("gives up on a server that never answers", async () => {
    await openAgreed();
    vi.useFakeTimers();
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));

    const stopped = suggestionsSetting.stop();
    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);

    expect(await stopped).toEqual(STOP_FAILED);
    expect(shown()).toEqual(STOP_FAILED);
  });

  // Pins that someone who left before it failed finds out: they believe they have stopped.
  it("says on the next visit, and only that one, that it failed after its page had gone", async () => {
    const page = await openAgreed();
    const answer = inFlight();
    const stopped = suggestionsSetting.stop();
    page.leave();

    answer(fails());
    expect(await stopped).toEqual(STOP_FAILED);

    fetchMock.mockResolvedValueOnce(says(true));
    const next = open();
    await settle();
    expect(shown()).toEqual(STOP_FAILED);
    next.leave();
    expect(shown()).toEqual(AGREED);
  });

  it("finishes after its page has gone", async () => {
    const page = await openAgreed();
    const answer = inFlight();
    const stopped = suggestionsSetting.stop();
    page.leave();
    expect(shown()).toEqual(STOPPING);

    answer(done());

    expect(await stopped).toEqual(STOPPED);
    expect(shown()).toEqual(NOT_AGREED);
  });

  // Pins that a yes read before the withdrawal landed can't come back over it.
  it("takes no answer asked for before it, and asks again only once it is over", async () => {
    const page = await openAgreed();
    const early = inFlight();
    page.comeBack();
    const answer = inFlight();
    const stopped = suggestionsSetting.stop();
    early(says(true));
    page.comeBack();
    await settle();
    expect(shown()).toEqual(STOPPING);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fetchMock.mockResolvedValueOnce(says(false));
    answer(done());
    await stopped;
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(shown()).toEqual(STOPPED);
  });
});

// Pins that an answer read before a change can't undo the change by coming after it.
describe("an answer that was on its way before", () => {
  it("does not bring back a consent that was withdrawn", async () => {
    const page = await openAgreed();
    const early = inFlight();
    page.comeBack();
    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();

    early(says(true));
    await settle();

    expect(shown()).toEqual(STOPPED);
  });

  it("does not undo a yes given in a story", async () => {
    const early = inFlight();
    open();
    fetchMock.mockResolvedValueOnce(done());
    await agreeToSuggestions();

    early(says(false));
    await settle();

    expect(shown()).toEqual(AGREED);
  });

  it("does not bring back a yes that the server has refused", async () => {
    const page = await openAgreed();
    const early = inFlight();
    page.comeBack();
    suggestionsWereRefused(null);

    early(says(true));
    await settle();

    expect(shown()).toEqual(NOT_AGREED);
  });
});

describe("whose answer it is", () => {
  it.each<[string, () => void]>([
    ["someone signs in", signIn],
    ["the user's data is deleted", tellDataDeleted],
    ["the server has refused the session", dropKeptValues],
  ])("is asked for afresh when %s", async (_case, happen) => {
    await openAgreed();
    fetchMock.mockResolvedValueOnce(says(false));

    happen();

    expect(shown()).toEqual(LOADING);
    await expect.poll(shown).toEqual(NOT_AGREED);
  });

  // Pins that the page holds still for whoever signs out on it, and that nothing of theirs outlasts the
  // reply about whoever is left.
  it("stays on show after a sign-out until the next answer, or the lack of one", async () => {
    signIn();
    await openAgreed();
    const next = inFlight();
    signOut();
    expect(shown()).toEqual(AGREED);
    expect(await suggestionsSetting.stop()).toBeNull();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    next(says(false));
    await expect.poll(shown).toEqual(NOT_AGREED);

    fetchMock.mockResolvedValueOnce(fails());
    signIn();
    await expect.poll(shown).toEqual(LOAD_FAILED);
    fetchMock.mockResolvedValueOnce(says(true));
    await suggestionsSetting.retry();
    fetchMock.mockResolvedValueOnce(fails());
    signOut();
    expect(shown()).toEqual(AGREED);
    await expect.poll(shown).toEqual(LOAD_FAILED);
  });

  it("does not outlast the page after a sign-out", async () => {
    signIn();
    const page = await openAgreed();
    void inFlight();
    signOut();

    page.leave();

    expect(shown()).toEqual(LOADING);
  });

  it("is forgotten with no page open, and not asked for", async () => {
    const page = await openAgreed();
    page.leave();

    signIn();

    expect(shown()).toEqual(LOADING);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // Pins that the next visit does not open with the answer from before, and then change.
  it("is forgotten once the device user is added to an account with no page open", async () => {
    fetchMock.mockResolvedValueOnce(says(false));
    const page = open();
    await expect.poll(shown).toEqual(NOT_AGREED);
    page.leave();

    added.listener?.();

    expect(shown()).toEqual(LOADING);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("is not the last user's when their withdrawal answers late", async () => {
    await openAgreed();
    const answer = inFlight();
    const stopped = suggestionsSetting.stop();
    fetchMock.mockResolvedValueOnce(says(true));
    signIn();

    answer(done());

    expect(await stopped).toBeNull();
    await expect.poll(shown).toEqual(AGREED);
  });

  it("is not the last user's when what was asked for them answers late", async () => {
    const late = inFlight();
    open();
    fetchMock.mockResolvedValueOnce(says(false));
    signIn();
    await expect.poll(shown).toEqual(NOT_AGREED);

    late(says(true));
    await settle();

    expect(shown()).toEqual(NOT_AGREED);
  });

  // Until the device user is added to it, a new account has no consent and the server knows nobody by
  // it, though the device user agreed. What was said in that time must not stand.
  it("is put right once the device user is added to a new account", async () => {
    await openAgreed();
    fetchMock.mockResolvedValueOnce(notFound()).mockResolvedValueOnce(says(false));
    await suggestionsSetting.stop();
    expect(shown()).toEqual(STOPPED);

    fetchMock.mockResolvedValueOnce(says(true));
    added.listener?.();

    expect(shown()).toEqual(STOPPED);
    await expect.poll(shown).toEqual(AGREED);
  });

  it("fails to load, and is not asked for in a loop, when the session is refused", async () => {
    await openAgreed();
    signIn();
    fetchMock.mockImplementation(() => Promise.resolve(refuses()));
    added.listener?.();

    await expect.poll(shown).toEqual(LOAD_FAILED);
    const asked = fetchMock.mock.calls.length;
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(asked);
  });
});

// Pins that Settings opens from the home page with the answer and not with "Loading…", and that what
// home happened to ask can't undo anything newer.
describe("what another page asks about the user", () => {
  it("is known when Settings opens next", async () => {
    fetchMock.mockResolvedValueOnce(says(false));

    expect(await fetchMeForSetting()).toMatchObject({ ok: true });

    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    open();
    expect(shown()).toEqual(NOT_AGREED);
  });

  it.each([
    ["the server fails", fails],
    ["an older Worker does not say", () => says()],
  ])("leaves the setting to be asked for when %s", async (_case, answer) => {
    fetchMock.mockResolvedValueOnce(answer());

    await fetchMeForSetting();

    expect(shown()).toEqual(LOADING);
  });

  it("does not bring back a yes while a withdrawal is on its way, nor once it is over", async () => {
    const page = await openAgreed();
    const stopping = inFlight();
    const stopped = suggestionsSetting.stop();
    page.leave();
    const early = inFlight();
    const late = inFlight();
    const asked = [fetchMeForSetting(), fetchMeForSetting()];

    early(says(true));
    await asked[0];
    expect(shown()).toEqual(STOPPING);
    stopping(done());
    await stopped;
    late(says(true));
    await asked[1];

    expect(shown()).toEqual(NOT_AGREED);
  });

  it("does not undo a yes given since", async () => {
    const early = inFlight();
    const asked = fetchMeForSetting();
    fetchMock.mockResolvedValueOnce(done());
    await agreeToSuggestions();

    early(says(false));
    await asked;

    expect(shown()).toEqual(AGREED);
  });

  it("is not the next user's", async () => {
    const early = inFlight();
    const asked = fetchMeForSetting();
    signIn();

    early(says(true));
    await asked;

    expect(shown()).toEqual(LOADING);
  });
});

describe("what happens in a story", () => {
  it("shows a yes at once when Settings opens next", async () => {
    fetchMock.mockResolvedValueOnce(done());

    expect(await agreeToSuggestions()).toEqual({ ok: true, value: null });

    fetchMock.mockReturnValueOnce(new Promise<Response>(() => undefined));
    open();
    expect(shown()).toEqual(AGREED);
  });

  it("learns nothing from a yes that could not be saved", async () => {
    fetchMock.mockResolvedValueOnce(fails());

    expect(await agreeToSuggestions()).toMatchObject({ ok: false });

    expect(shown()).toEqual(LOADING);
  });

  it("takes a yes over a withdrawal that is still on its way", async () => {
    const page = await openAgreed();
    const answer = inFlight();
    const stopped = suggestionsSetting.stop();
    page.leave();

    fetchMock.mockResolvedValueOnce(done());
    await agreeToSuggestions();
    answer(done());

    expect(await stopped).toBeNull();
    expect(shown()).toEqual(AGREED);
  });

  it("asks once a withdrawal that began after the yes is over, when the yes answers during it", async () => {
    await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    const stopping = inFlight();
    const stopped = suggestionsSetting.stop();

    agreeing(done());
    await agreed;
    expect(shown()).toEqual(STOPPING);
    const asking = inFlight();
    stopping(done());

    expect(await stopped).toEqual(STOPPED);
    expect(shown()).toEqual(STOPPED);
    asking(says(true));
    await expect.poll(shown).toEqual(AGREED);
  });

  it("asks at once when the yes answers after a withdrawal that began later is over", async () => {
    await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();

    const asking = inFlight();
    agreeing(done());
    await agreed;
    expect(shown()).toEqual(STOPPED);

    asking(says(true));
    await expect.poll(shown).toEqual(AGREED);
  });

  // Pins that the page never says a consent is withdrawn while the server may hold a later yes.
  it.each<[string, () => Response]>([
    ["the server fails", fails],
    ["an older Worker does not say", () => says()],
  ])(
    "does not claim a withdrawal that a late yes may have undone when %s",
    async (_case, answer) => {
      const page = await openAgreed();
      const agreeing = inFlight();
      const agreed = agreeToSuggestions();
      fetchMock.mockResolvedValueOnce(done());
      await suggestionsSetting.stop();
      const overtaken = inFlight();
      agreeing(done());
      await agreed;

      fetchMock.mockResolvedValueOnce(answer());
      page.comeBack();
      overtaken(says(false));

      await expect.poll(shown).toEqual(LOAD_FAILED);
    },
  );

  it("does not claim it after a server that never answers either", async () => {
    await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();
    vi.useFakeTimers();
    void inFlight();
    agreeing(done());
    await agreed;

    await vi.advanceTimersByTimeAsync(STORY_WAIT_LIMIT_MS);

    expect(shown()).toEqual(LOAD_FAILED);
  });

  it.each<[string, () => Promise<unknown>, object]>([
    [
      "the server has answered",
      async () => {
        fetchMock.mockResolvedValueOnce(says(true));
        await suggestionsSetting.retry();
      },
      AGREED,
    ],
    [
      "another page has asked",
      async () => {
        fetchMock.mockResolvedValueOnce(says(false));
        await fetchMeForSetting();
      },
      NOT_AGREED,
    ],
    [
      "there is a newer yes",
      async () => {
        fetchMock.mockResolvedValueOnce(done());
        await agreeToSuggestions();
      },
      AGREED,
    ],
  ])("keeps the answer again once %s", async (_case, learn, answer) => {
    const page = await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();
    fetchMock.mockResolvedValueOnce(fails());
    agreeing(done());
    await agreed;
    await expect.poll(shown).toEqual(LOAD_FAILED);

    await learn();
    fetchMock.mockResolvedValueOnce(fails());
    page.comeBack();
    await settle();

    expect(shown()).toEqual(answer);
  });

  it("keeps a withdrawal made after a late yes when it can't be asked for again", async () => {
    const page = await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    fetchMock.mockResolvedValueOnce(fails());
    await suggestionsSetting.stop();
    void inFlight();
    agreeing(done());
    await agreed;

    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();
    fetchMock.mockResolvedValueOnce(fails());
    page.comeBack();
    await settle();

    expect(shown()).toEqual(STOPPED);
  });

  it("opens afresh after a load that failed with no page open", async () => {
    const page = await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    fetchMock.mockResolvedValueOnce(done());
    await suggestionsSetting.stop();
    page.leave();

    fetchMock.mockResolvedValueOnce(fails());
    agreeing(done());
    await agreed;
    await settle();

    expect(shown()).toEqual(LOADING);
  });

  it("still says on the next visit that a withdrawal failed when the yes before it stands", async () => {
    const page = await openAgreed();
    const agreeing = inFlight();
    const agreed = agreeToSuggestions();
    const stopping = inFlight();
    const stopped = suggestionsSetting.stop();
    page.leave();
    agreeing(done());
    await agreed;
    fetchMock.mockResolvedValueOnce(says(true));
    stopping(fails());
    await stopped;
    await settle();

    expect(shown()).toEqual(STOP_FAILED);
  });

  it("does not take one user's yes for the next", async () => {
    const answer = inFlight();
    const agreed = agreeToSuggestions();
    signIn();
    answer(done());
    await agreed;

    expect(shown()).toEqual(LOADING);
  });

  it("drops a yes that the server has refused", async () => {
    const page = await openAgreed();
    page.leave();

    suggestionsWereRefused(null);

    expect(shown()).toEqual(NOT_AGREED);
  });

  it("does not take one user's refusal for the next", async () => {
    signIn();
    fetchMock.mockResolvedValueOnce(says(true));
    open();
    await expect.poll(shown).toEqual(AGREED);

    suggestionsWereRefused(null);

    expect(shown()).toEqual(AGREED);
  });
});
