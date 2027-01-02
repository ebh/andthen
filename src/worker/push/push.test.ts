import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { PushSubscriptionRow } from "../db/rows";
import {
  createStoreAppPushSender,
  createWebPushSender,
  selectPushSender,
  type PushMessage,
} from "./push";
import { generateVapidKeys } from "./vapidKeys";

const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" } as const;
const ENDPOINT = "https://push.example.test/send/abc123";

const MESSAGE: PushMessage = {
  storyId: "abc12",
  data: {
    web_push: 8030,
    notification: {
      title: "Your turn",
      body: "Once upon a time…",
      navigate: "https://app.andthen.page/abc12",
      tag: "turn-abc12",
    },
  },
  topic: "turn-abc12",
  ttlSeconds: 3600,
};

afterEach(() => {
  vi.restoreAllMocks();
});

// A browser's side of a subscription: a P-256 key pair and a 16-byte authentication secret.
async function subscriptionOf(endpoint = ENDPOINT): Promise<PushSubscriptionRow> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  if (!("publicKey" in pair)) {
    throw new Error("Expected a key pair");
  }
  const exported = await crypto.subtle.exportKey("raw", pair.publicKey);
  if (!(exported instanceof ArrayBuffer)) {
    throw new Error("Expected raw key bytes");
  }
  const point = Buffer.from(exported);

  return {
    endpoint,
    p256dh: point.toString("base64url"),
    auth: Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url"),
  };
}

async function senderAnswering(status: number) {
  const vapid = { ...(await generateVapidKeys()), subject: "https://andthen.page" };
  const post = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));

  return { sender: createWebPushSender({ vapid, fetch: post }), post, vapid };
}

describe("createWebPushSender", () => {
  it("posts an encrypted, VAPID-signed message to the subscription's endpoint", async () => {
    const { sender, post, vapid } = await senderAnswering(201);

    const outcome = await sender.send(await subscriptionOf(), MESSAGE);

    expect(outcome).toBe("delivered");
    expect(post).toHaveBeenCalledTimes(1);
    const [endpoint, init] = post.mock.calls[0] ?? [];
    expect(endpoint).toBe(ENDPOINT);
    expect(init?.method?.toUpperCase()).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("ttl")).toBe("3600");
    expect(headers.get("topic")).toBe("turn-abc12");
    expect(headers.get("urgency")).toBe("high");
    expect(init?.body).toBeInstanceOf(Uint8Array);
    expect(init?.body instanceof Uint8Array && init.body.byteLength).toBeGreaterThan(0);
    expect(headers.get("authorization")).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    expect(headers.get("authorization")).toContain(`k=${vapid.publicKey}`);
  });

  it("signs the VAPID token for the endpoint's origin and the app's subject", async () => {
    const { sender, post, vapid } = await senderAnswering(201);

    await sender.send(await subscriptionOf(), MESSAGE);

    const authorization = new Headers(post.mock.calls[0]?.[1]?.headers).get("authorization") ?? "";
    const token = /t=([^,]+)/.exec(authorization)?.[1] ?? "";
    const [header = "", claims = "", signature = ""] = token.split(".");
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({
      aud: "https://push.example.test",
      sub: "https://andthen.page",
    });
    const verifier = await crypto.subtle.importKey(
      "raw",
      Buffer.from(vapid.publicKey, "base64url"),
      ECDSA_P256,
      false,
      ["verify"],
    );
    const signed = new TextEncoder().encode(`${header}.${claims}`);
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        verifier,
        Buffer.from(signature, "base64url"),
        signed,
      ),
    ).toBe(true);
  });

  it.each([404, 410])(
    "reports a subscription the push service answers %s for as gone",
    async (status) => {
      const { sender } = await senderAnswering(status);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

      expect(await sender.send(await subscriptionOf(), MESSAGE)).toBe("gone");
      expect(error).not.toHaveBeenCalled();
    },
  );

  it.each([400, 401, 403, 413, 429, 500, 503])(
    "reports %s as failed and logs the push service, not the endpoint",
    async (status) => {
      const { sender } = await senderAnswering(status);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

      expect(await sender.send(await subscriptionOf(), MESSAGE)).toBe("failed");
      expect(error).toHaveBeenCalledWith(`Push to push.example.test answered ${String(status)}`);
    },
  );

  it("reports a network error as failed, logged, and does not throw", async () => {
    const { sender, post } = await senderAnswering(201);
    post.mockRejectedValue(new Error("network down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(await sender.send(await subscriptionOf(), MESSAGE)).toBe("failed");
    expect(error).toHaveBeenCalledWith("Push to push.example.test threw", expect.any(Error));
  });

  it("reports a subscription the library cannot encrypt for as failed", async () => {
    const { sender, post } = await senderAnswering(201);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = { ...(await subscriptionOf()), p256dh: "AAAA" };

    expect(await sender.send(broken, MESSAGE)).toBe("failed");
    expect(post).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("rejects a plain-http endpoint before posting", async () => {
    const { sender, post } = await senderAnswering(201);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const outcome = await sender.send(await subscriptionOf("http://push.example.test/x"), MESSAGE);

    expect(outcome).toBe("failed");
    expect(post).not.toHaveBeenCalled();
  });
});

describe("selectPushSender", () => {
  it("builds the sender from the env's keys once per env", async () => {
    const env = await vapidEnv();

    expect(selectPushSender(env)).toBe(selectPushSender(env));
    expect(selectPushSender(env)).not.toBe(selectPushSender(await vapidEnv()));
  });

  it("answers a browser push as failed, and logs why, when the private key is missing", async () => {
    const { VAPID_PRIVATE_KEY: _unset, ...withoutPrivateKey } = await vapidEnv();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const globalFetch = vi.spyOn(globalThis, "fetch");

    const outcome = await selectPushSender(withoutPrivateKey).send(await subscriptionOf(), MESSAGE);

    expect(outcome).toBe("failed");
    expect(logged).toHaveBeenCalledWith("Web Push is not configured", expect.any(Error));
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it("still reaches an installed app when the VAPID keys are missing", async () => {
    const globalFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ data: [{ status: "ok", id: "ticket" }] }));

    const outcome = await selectPushSender({}).sendToStoreApps([
      { appToken: { token: APP_TOKEN }, message: MESSAGE },
    ]);

    expect(outcome).toEqual(["delivered"]);
    expect(globalFetch).toHaveBeenCalledWith(EXPO_URL, expect.objectContaining({ method: "POST" }));
  });

  it("posts through the global fetch", async () => {
    const env = await vapidEnv();
    const globalFetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 201 }));

    const outcome = await selectPushSender(env).send(await subscriptionOf(), MESSAGE);

    expect(outcome).toBe("delivered");
    expect(globalFetch).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({ method: "post" }));
  });
});

const APP_TOKEN = "ExponentPushToken[abcdefghijklmnopqrstuv]";
const EXPO_URL = "https://exp.host/--/api/v2/push/send";

function appSenderAnswering(answer: Response | Error) {
  const post = vi.fn<typeof fetch>(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );

  return { post, sender: createStoreAppPushSender({ fetch: post }) };
}

describe("createStoreAppPushSender", () => {
  it("posts the title, body, story and lifetime to Expo's push service", async () => {
    const { post, sender } = appSenderAnswering(Response.json({ data: [{ status: "ok" }] }));

    const outcome = await sender.sendToStoreApps([
      { appToken: { token: APP_TOKEN }, message: MESSAGE },
    ]);

    expect(outcome).toEqual(["delivered"]);
    const [url, init] = post.mock.calls[0] ?? [];
    expect(url).toBe(EXPO_URL);
    expect(init?.method).toBe("POST");
    expect(typeof init?.body === "string" ? JSON.parse(init.body) : undefined).toEqual([
      {
        to: APP_TOKEN,
        title: "Your turn",
        body: "Once upon a time…",
        data: { storyId: "abc12" },
        collapseId: "turn-abc12",
        ttl: 3600,
        priority: "high",
        sound: "default",
      },
    ]);
  });

  it("answers gone when Expo says the app is no longer registered", async () => {
    const { sender } = appSenderAnswering(
      Response.json({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }] }),
    );

    expect(
      await sender.sendToStoreApps([{ appToken: { token: APP_TOKEN }, message: MESSAGE }]),
    ).toEqual(["gone"]);
  });

  it.each([
    ["another error ticket", Response.json({ data: [{ status: "error", message: "no" }] })],
    [
      "an error ticket with another reason",
      Response.json({ data: [{ status: "error", details: { error: "MessageRateExceeded" } }] }),
    ],
    ["a server error", new Response(null, { status: 503 })],
    ["an unreadable answer", Response.json({ unexpected: true })],
    ["an unreadable ticket", Response.json({ data: [{ unexpected: true }] })],
    ["no ticket for the message", Response.json({ data: [] })],
    ["a body that is not JSON", new Response("<html>", { status: 200 })],
    ["a network error", new Error("offline")],
  ])("answers failed, and logs, on %s", async (_name, answer) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sender } = appSenderAnswering(answer);

    expect(
      await sender.sendToStoreApps([{ appToken: { token: APP_TOKEN }, message: MESSAGE }]),
    ).toEqual(["failed"]);
    expect(logged).toHaveBeenCalled();
  });

  it("fails only the message whose ticket is bad, and answers in the order sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { sender } = appSenderAnswering(
      Response.json({
        data: [
          { status: "ok" },
          { nonsense: true },
          { status: "error", details: { error: "DeviceNotRegistered" } },
        ],
      }),
    );
    const push = { appToken: { token: APP_TOKEN }, message: MESSAGE };

    expect(await sender.sendToStoreApps([push, push, push])).toEqual([
      "delivered",
      "failed",
      "gone",
    ]);
  });

  // Anyone can register a token of their own Expo project, and Expo refuses a mixed request whole.
  it("sends each project's tokens by themselves when Expo refuses them together", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ours = "ExponentPushToken[ours]";
    const theirs = "ExponentPushToken[theirs]";
    const post = vi.fn<typeof fetch>((_url, init) => {
      const body = typeof init?.body === "string" ? init.body : "[]";
      const messages = z.array(z.object({ to: z.string() })).parse(JSON.parse(body));
      if (messages.length > 1) {
        const details = { "@a/ours": [ours], "@b/theirs": [theirs] };
        const errors = [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", details }];

        return Promise.resolve(Response.json({ errors }, { status: 400 }));
      }
      const status = messages[0]?.to === ours ? "ok" : "error";

      return Promise.resolve(Response.json({ data: [{ status }] }));
    });
    const sender = createStoreAppPushSender({ fetch: post });
    const pushes = [theirs, ours].map((token) => ({ appToken: { token }, message: MESSAGE }));

    expect(await sender.sendToStoreApps(pushes)).toEqual(["failed", "delivered"]);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it("splits more messages than one request takes", async () => {
    const post = vi.fn<typeof fetch>((_url, init) => {
      const body = typeof init?.body === "string" ? init.body : "[]";
      const messages = z.array(z.unknown()).parse(JSON.parse(body));

      return Promise.resolve(Response.json({ data: messages.map(() => ({ status: "ok" })) }));
    });
    const sender = createStoreAppPushSender({ fetch: post });
    const push = { appToken: { token: APP_TOKEN }, message: MESSAGE };

    const outcomes = await sender.sendToStoreApps(Array.from({ length: 101 }, () => push));

    expect(outcomes).toEqual(Array.from({ length: 101 }, () => "delivered"));
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("keeps the token out of its log lines", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sender } = appSenderAnswering(new Response(null, { status: 500 }));

    await sender.sendToStoreApps([{ appToken: { token: APP_TOKEN }, message: MESSAGE }]);

    expect(JSON.stringify(logged.mock.calls)).not.toContain(APP_TOKEN);
  });
});

async function vapidEnv() {
  const { publicKey, privateKey } = await generateVapidKeys();

  return { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey };
}
