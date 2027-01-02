import type { Hono } from "hono";
import { expect } from "vitest";

import { storySteps, type StorySteps, type Transport } from "../../../testkit/storySteps.ts";
import { errorBodySchema, type StoryView } from "../../shared/api";
import { API_LEVEL, API_LEVEL_HEADER } from "../../shared/apiLevel";
import { DEVICE_TOKEN_HEADER } from "../../shared/deviceToken";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../../shared/legalDocuments";
import { createApp } from "../app";
import type { ClerkUserDeleter } from "../http/clerkUsers";
import type { ErrorReporter } from "../http/errorReporter";
import type { ContentFilter } from "../contentFilter/contentFilter";
import type { PushSender } from "../push/push";
import { selectSessionVerifier } from "../http/sessionToken";
import { fakeProvider } from "../suggestions/fake";
import type { SuggestionProvider } from "../suggestions/provider";
import { createFakePushSender } from "./fakePushSender";
import type { ReportMailer } from "../moderation/reportMailer";
import { createFakeReportMailer } from "./fakeReportMailer";

export const T0 = 1_700_000_000_000;

/** What a raw create or join sends to accept the copyright terms. */
export const COPYRIGHT_TERMS_VERSION = currentVersion(COPYRIGHT_TERMS_ID).version;

export interface Clock {
  now: number;
}

type TestApp = Hono<{ Bindings: Env }>;

export interface RequestOptions {
  /** The Origin header; the browser's own origin by default. `null` sends none. */
  origin?: string | null;
  /** The Content-Type header; `application/json` by default. `null` sends none. */
  contentType?: string | null;
  /** A body sent as is, instead of `body` as JSON. */
  rawBody?: string;
  /** Bindings to run against, instead of the ones the browser was made with. */
  env?: object;
  /** The X-Api-Level header value; the current API_LEVEL by default. `null` sends none. */
  apiLevel?: string | null;
  /** Extra request headers. */
  headers?: Record<string, string>;
}

export interface GetOptions {
  /** Extra request headers, such as `Upgrade` and `Origin` for a WebSocket handshake. */
  headers?: Record<string, string>;
  /** Bindings to run against, instead of the ones the browser was made with. */
  env?: object;
  /** The X-Api-Level header value; the current API_LEVEL by default. `null` sends none. */
  apiLevel?: string | null;
}

/** A browser with its own cookie jar, talking to the app in-process. */
export interface Browser {
  get: (path: string, options?: GetOptions) => Promise<Response>;
  post: (path: string, body?: unknown, options?: RequestOptions) => Promise<Response>;
  put: (path: string, body?: unknown, options?: RequestOptions) => Promise<Response>;
  delete: (path: string, body?: unknown, options?: RequestOptions) => Promise<Response>;
  /** Sent as `Authorization: Bearer` on every request while set; null sends none. */
  sessionToken: string | null;
  /** Sent as `X-Device-Token` on every request while set; null sends none. */
  deviceToken: string | null;
  /**
   * The display name the helpers (`createStory`, `joinStory`) sent for this browser's user. A user
   * has one name in every story, so the helpers send a name only while this is null.
   */
  displayName: string | null;
  /**
   * The story steps (start, join, write, skip, leave, read) as this browser: its cookies, tokens
   * and headers go with every request. They are the steps the Playwright and Maestro tests use too.
   */
  steps: StorySteps;
  /** Raw cookie values by name. */
  cookies: Map<string, string>;
  /** Promises the app passed to `waitUntil`, in order. A hung one stays pending forever. */
  backgroundWork: Promise<unknown>[];
}

/** A harmless word that the test app's content filter refuses. */
export const REFUSED_WORD = "turnip";

/** Stands in for the content filter, so that a route test needs no listed word. */
export const fakeContentFilter: ContentFilter = ({ text }) =>
  Promise.resolve(text.includes(REFUSED_WORD) ? "refused" : "allowed");

/** Agrees, as this browser's user, to send story text to the AI, which suggestions need. */
export async function giveSuggestionConsent(browser: Browser): Promise<void> {
  const response = await browser.put("/api/users/me/suggestion-consent", {});
  if (response.status !== 204) {
    throw new Error(`Suggestion consent was refused with ${response.status.toString()}`);
  }
}

/** The app with a clock the test moves, story IDs that count up, and stand-ins for the model, the content filter and the push service. */
export function createTestApp(
  clock: Clock,
  newStoryId?: () => string,
  suggestionProvider: SuggestionProvider = fakeProvider,
  minApiLevel?: number,
  pushSender: PushSender = createFakePushSender(),
  contentFilter: ContentFilter = fakeContentFilter,
  reportMailer: ReportMailer | null = createFakeReportMailer(),
  clerkUserDeleter: ClerkUserDeleter | null = () => Promise.resolve(true),
  errorReporter: ErrorReporter | null = null,
): TestApp {
  let counter = 0;

  return createApp({
    now: () => clock.now,
    newStoryId:
      newStoryId ??
      (() => {
        counter += 1;
        return counter.toString(36).padStart(5, "0");
      }),
    suggestionProvider: () => suggestionProvider,
    pushSender: () => pushSender,
    contentFilter: () => contentFilter,
    sessionVerifier: selectSessionVerifier,
    reportMailer: () => reportMailer,
    clerkUserDeleter: () => clerkUserDeleter,
    errorReporter: () => errorReporter,
    minApiLevel,
  });
}

/** A browser with no cookie yet. Give it an `https:` origin to get the `__Host-` cookie. */
export function createBrowser(app: TestApp, env: Env, origin = "http://localhost"): Browser {
  const cookies = new Map<string, string>();
  const background: Promise<unknown>[] = [];
  const executionCtx = fakeExecutionContext((promise) => {
    background.push(promise);
  });

  const send = async (
    path: string,
    init: RequestInit,
    options: { env?: object | undefined; apiLevel?: string | null | undefined },
  ): Promise<Response> => {
    const headers = new Headers(init.headers);
    const apiLevel = options.apiLevel === undefined ? String(API_LEVEL) : options.apiLevel;
    if (apiLevel !== null) {
      headers.set(API_LEVEL_HEADER, apiLevel);
    }
    if (browser.sessionToken !== null && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${browser.sessionToken}`);
    }
    if (browser.deviceToken !== null) {
      headers.set(DEVICE_TOKEN_HEADER, browser.deviceToken);
    }
    if (cookies.size > 0) {
      headers.set("Cookie", Array.from(cookies, ([name, value]) => `${name}=${value}`).join("; "));
    }

    const response = await app.request(
      `${origin}${path}`,
      { ...init, headers },
      options.env ?? env,
      executionCtx,
    );
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair = ""] = setCookie.split(";");
      const [name = "", value = ""] = pair.split("=");
      cookies.set(name, value);
    }

    return response;
  };

  const sendWithBody =
    (method: string): Browser["post"] =>
    (path, body, options = {}) => {
      const headers = new Headers(options.headers);
      const sentOrigin = options.origin === undefined ? origin : options.origin;
      if (sentOrigin !== null) {
        headers.set("Origin", sentOrigin);
      }
      const contentType =
        options.contentType === undefined ? "application/json" : options.contentType;
      if (contentType !== null) {
        headers.set("Content-Type", contentType);
      }

      // A DELETE given neither a body nor a raw body sends none, as a real client does.
      const sendsBody = method !== "DELETE" || body !== undefined || options.rawBody !== undefined;

      const bytes = sendsBody
        ? new TextEncoder().encode(options.rawBody ?? JSON.stringify(body))
        : null;
      // A real client announces its body; the Worker tells a bodyless DELETE by this header.
      if (bytes !== null) {
        headers.set("Content-Length", String(bytes.length));
      }

      return send(path, { method, headers, body: bytes }, options);
    };

  const browser: Browser = {
    steps: storySteps({ origin, send: sendThrough(() => browser, origin) }),
    sessionToken: null,
    deviceToken: null,
    displayName: null,
    cookies,
    backgroundWork: background,
    get: (path, options = {}) => send(path, { headers: options.headers ?? {} }, options),
    post: sendWithBody("POST"),
    put: sendWithBody("PUT"),
    delete: sendWithBody("DELETE"),
  };

  return browser;
}

// A step's request goes out as this browser's own get or post, looked up on each call so that a
// phone's wrappers (`createPhone`) apply to it.
function sendThrough(browser: () => Browser, origin: string): Transport {
  return async (request) => {
    const path = request.url.slice(origin.length);
    const headers = Object.fromEntries(request.headers);
    if (request.method === "GET") {
      return browser().get(path, { headers });
    }

    return browser().post(path, undefined, { rawBody: await request.text(), headers });
  };
}

/**
 * A store app: it sends `X-Device-Token` and no `Origin`, and has no cookie jar, so every
 * `Set-Cookie` is dropped. A test asserts on the response when it wants to know one was sent.
 */
export function createPhone(app: TestApp, env: Env, deviceToken = newDeviceToken()): Browser {
  const phone = createBrowser(app, env);
  phone.deviceToken = deviceToken;

  const withoutCookies =
    <Args extends unknown[]>(call: (...args: Args) => Promise<Response>) =>
    async (...args: Args): Promise<Response> => {
      const response = await call(...args);
      phone.cookies.clear();

      return response;
    };

  const { get, post, put, delete: del } = phone;
  phone.get = withoutCookies(get);
  phone.post = withoutCookies((path, body, options) => post(path, body, noOrigin(options)));
  phone.put = withoutCookies((path, body, options) => put(path, body, noOrigin(options)));
  phone.delete = withoutCookies((path, body, options) => del(path, body, noOrigin(options)));

  return phone;
}

// A write sends no Origin unless the test asks for one.
function noOrigin(options: RequestOptions = {}): RequestOptions {
  return { origin: null, ...options };
}

/** A device token of the shape a client generates: 64 lowercase hex characters. */
export function newDeviceToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

let writerCount = 0;

/**
 * A display name no earlier call returned, starting with `first`. A display name is unique across
 * users, and the tests in one file share a database, so a test must not reuse a name another test
 * gave a user.
 */
export function newDisplayName(first = "Writer"): string {
  writerCount += 1;

  return `${first} ${String(writerCount)}`;
}

const namesInTests = new Map<string, string>();

/**
 * The display name `first` stands for in the running test: `newDisplayName(first)` on the test's
 * first call, and the same name on every later call in that test. A test writes `nameInTest("Ana")`
 * where it means "Ana", so it can assert on the name and still hold one no other test holds.
 */
export function nameInTest(first: string): string {
  const { currentTestName, testPath } = expect.getState();
  if (currentTestName === undefined) {
    throw new Error("nameInTest runs only inside a test");
  }

  const key = JSON.stringify([testPath, currentTestName, first]);
  const known = namesInTests.get(key);
  if (known !== undefined) {
    return known;
  }

  const name = newDisplayName(first);
  namesInTests.set(key, name);

  return name;
}

/** `browser`, once its user has accepted the terms of service: for a test that sends a raw request. */
export async function accepting(browser: Browser): Promise<Browser> {
  await browser.steps.acceptTerms();

  return browser;
}

/**
 * Creates a story as `browser` and returns its ID. A browser that already has a name sends none
 * (see `Browser.displayName`).
 */
export async function createStory(
  browser: Browser,
  displayName = newDisplayName(),
  opening = "Once upon a time.",
): Promise<string> {
  const storyId = await browser.steps.start(opening, nameToSend(browser, displayName));
  browser.displayName ??= displayName;

  return storyId;
}

export function readStory(browser: Browser, storyId: string): Promise<StoryView> {
  return browser.steps.read(storyId);
}

export async function readError(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).error;
}

export async function joinStory(
  browser: Browser,
  storyId: string,
  displayName = newDisplayName(),
): Promise<string> {
  const participantId = await browser.steps.join(storyId, nameToSend(browser, displayName));
  browser.displayName ??= displayName;

  return participantId;
}

// A user who already has a name must send none, so the name goes out only on a browser's first request.
function nameToSend(browser: Browser, displayName: string): string | undefined {
  return browser.displayName === null ? displayName : undefined;
}

// Only `waitUntil` is real. Hono reads nothing else, and building the rest of the Workers
// ExecutionContext (exports, tracing) would mean stubbing the runtime.
function fakeExecutionContext(waitUntil: (promise: Promise<unknown>) => void): ExecutionContext {
  // oxlint-disable-next-line typescript/no-unsafe-return -- the partial context is the point
  return Object.assign(Object.create(null), { waitUntil });
}
