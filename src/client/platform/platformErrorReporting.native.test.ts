import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { startPlatformErrorReporting } from "./platformErrorReporting.native";

interface Options {
  customStorage: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
  };
}

const held = vi.hoisted(() => new Map<string, string>());
const sent = vi.hoisted(() => vi.fn<(url: string) => void>());
/** The native half: its calls run one at a time, later than the JavaScript that makes them. */
const native = vi.hoisted(() => {
  let isOpen = false;
  let lastCall = Promise.resolve();

  return {
    isOpen: () => isOpen,
    run(opens: boolean | null) {
      lastCall = lastCall.then(
        () =>
          new Promise((resolve) => {
            setTimeout(() => {
              isOpen = opens ?? isOpen;
              resolve();
            }, 5);
          }),
      );

      return lastCall;
    },
  };
});
const optedOut = vi.hoisted(() => vi.fn<() => void>());
const clients = vi.hoisted((): { save: () => void; send: () => Promise<Response> }[] => []);

vi.mock("./platformDeviceStorage", () => ({
  deviceStorage: {
    read: (key: string) => held.get(key) ?? null,
    write: (key: string, value: string) => held.set(key, value),
  },
}));
// The real library needs React Native's own runtime. This has the parts that send and keep things.
vi.mock("posthog-react-native", () => ({
  PostHog: class {
    readonly options: Options;
    /** Like the library's, each client waits for its own last native call before the next. */
    nativeCalls: Promise<void>;
    constructor(_projectToken: string, options: Options) {
      this.options = options;
      clients.push(this);
      this.nativeCalls = native.run(true);
    }
    save() {
      this.options.customStorage.setItem("posthog", "waiting reports");
    }
    send() {
      return this.fetch("https://eu.i.posthog.com/batch");
    }
    fetch(url: string) {
      sent(url);

      return Promise.resolve(new Response("{}"));
    }
    ready() {
      return Promise.resolve();
    }
    optOut() {
      optedOut();
      this.save();
      this.nativeCalls = this.nativeCalls.then(() => native.run(null));
      this.nativeCalls = this.nativeCalls.then(() => native.run(false));

      return Promise.resolve();
    }
    unregisterPushNotificationToken() {
      this.nativeCalls = this.nativeCalls.then(() => native.run(null));

      return this.nativeCalls;
    }
  },
}));

beforeAll(() => {
  vi.useFakeTimers();
});

beforeEach(() => {
  held.clear();
  clients.length = 0;
  vi.clearAllMocks();
});

// The tests share the native half, so each leaves it with no call still to run.
afterEach(async () => {
  await vi.runAllTimersAsync();
});

afterAll(() => {
  vi.useRealTimers();
});

function start() {
  const reports = startPlatformErrorReporting("phc_test");
  const [client] = clients;
  if (client === undefined) {
    throw new Error("No client was started.");
  }

  return { reports, client };
}

// Pins that "off" reaches the native half, drops what was waiting instead of sending it, and leaves
// nothing on the phone that the next client would take up.
it("sends and keeps nothing once stopped", async () => {
  const { reports, client } = start();
  client.save();
  await client.send();
  expect(held.get("posthog")).toBe("waiting reports");
  expect(sent).toHaveBeenCalledOnce();

  reports.stop();
  reports.stop();
  client.save();
  const answer = await client.send();
  expect(optedOut).toHaveBeenCalledOnce();
  expect(answer.status).toBe(200);
  expect(sent).toHaveBeenCalledOnce();
  expect(held.get("posthog")).toBe("");
});

// Pins that reports come back through a new client, because the native half of the old one is closed,
// and that the old one's late close doesn't close the new one too.
it("starts one new client when it resumes", async () => {
  const { reports } = start();
  reports.stop();
  reports.resume();
  reports.resume();
  await vi.runAllTimersAsync();
  expect(clients).toHaveLength(2);
  expect(native.isOpen()).toBe(true);

  await clients[1]?.send();
  expect(sent).toHaveBeenCalledOnce();
  clients[1]?.save();
  expect(held.get("posthog")).toBe("waiting reports");
});

it("stays stopped when it is stopped again before it has resumed", async () => {
  const { reports } = start();
  reports.stop();
  reports.resume();
  reports.stop();
  await vi.runAllTimersAsync();

  expect(native.isOpen()).toBe(false);
  expect(clients).toHaveLength(1);
});
