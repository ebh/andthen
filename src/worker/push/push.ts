import { buildPushPayload } from "@block65/webcrypto-web-push";
import { z } from "zod";

import type { TurnPushPayload } from "../../shared/api";
import { parseVapidConfig, type VapidConfig } from "../config";
import type { StoreAppPushTokenRow, PushSubscriptionRow } from "../db/rows";

/**
 * What a push service did with a message. `gone` means the subscription no longer exists (404 or
 * 410), so the caller deletes it. `failed` is anything else; the subscription is kept, because
 * a push service that is down or rejects one message says nothing about the next.
 */
export type PushOutcome = "delivered" | "gone" | "failed";

/** The declarative Web Push shape; `turnPushPayloadSchema` is the contract with the service worker. */
export type PushData = TurnPushPayload;

export interface PushMessage {
  /** The story the notification is about; an installed app opens it on a tap. */
  storyId: string;
  data: PushData;
  /** A push service keeps only the newest undelivered message with the same topic. */
  topic: string;
  /** How long the push service may hold the message for an offline browser. */
  ttlSeconds: number;
}

export interface PushSender {
  /** Never throws: a failure is logged and answered as `failed`. */
  send: (subscription: PushSubscriptionRow, message: PushMessage) => Promise<PushOutcome>;
  /**
   * Pushes to installed apps through Expo's push service, in as few requests as it takes. The
   * answers are in the order of `pushes`. Never throws, like `send`.
   */
  sendToStoreApps: (pushes: readonly StoreAppPush[]) => Promise<PushOutcome[]>;
}

/** One message for one installed app. */
export interface StoreAppPush {
  appToken: StoreAppPushTokenRow;
  message: PushMessage;
}

export interface WebPushSenderOptions {
  vapid: VapidConfig;
  fetch: typeof fetch;
}

export interface AppPushSenderOptions {
  fetch: typeof fetch;
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/** The most messages Expo's push service takes in one request. */
export const EXPO_MESSAGES_PER_REQUEST = 100;

/**
 * Expo refuses a whole request that holds tokens of more than one Expo project, so a token of
 * another project, which anyone can register, would silence everyone it is sent with. Such a
 * request is sent again project by project, the largest first, this many at most. Each is an
 * external call, of which a Free plan request makes 50, and browsers take
 * MAX_BROWSER_PUSHES_PER_REQUEST of those.
 */
export const EXPO_PROJECTS_PER_REQUEST = 30;

const senders = new WeakMap<object, PushSender>();

// Looked up on each call, so a test's spy on the global `fetch` reaches the senders built earlier.
const globalFetch: typeof fetch = (input, init) => fetch(input, init);

/**
 * The sender for this `env`. The VAPID keys are parsed on the first browser push, not here, so an
 * environment without them still reaches installed apps. A missing or bad key is logged as a
 * failed push to that browser.
 */
export function selectPushSender(env: object): PushSender {
  const known = senders.get(env);
  if (known !== undefined) {
    return known;
  }

  let web: Pick<PushSender, "send"> | undefined;
  const app = createStoreAppPushSender({ fetch: globalFetch });
  const sender: PushSender = {
    send: async (subscription, message) => {
      let browserSender: Pick<PushSender, "send">;
      try {
        browserSender = web ??= createWebPushSender({
          vapid: parseVapidConfig(env),
          fetch: globalFetch,
        });
      } catch (error) {
        console.error("Web Push is not configured", error);
        return "failed";
      }

      return browserSender.send(subscription, message);
    },
    sendToStoreApps: app.sendToStoreApps,
  };
  senders.set(env, sender);

  return sender;
}

/** Encrypts each message for its browser (RFC 8291), signs it with VAPID (RFC 8292) and posts it. */
export function createWebPushSender({
  vapid,
  fetch: post,
}: WebPushSenderOptions): Pick<PushSender, "send"> {
  return {
    send: async (subscription, message) => {
      try {
        const request = await buildPushPayload(
          {
            data: message.data,
            options: { ttl: message.ttlSeconds, topic: message.topic, urgency: "high" },
          },
          {
            endpoint: subscription.endpoint,
            expirationTime: null,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          },
          vapid,
        );
        const response = await post(subscription.endpoint, request);
        // An unread answer holds one of the few connections a Worker has open at once.
        await response.body?.cancel();

        return outcomeOf(response, subscription.endpoint);
      } catch (error) {
        console.error(`Push to ${hostOf(subscription.endpoint)} threw`, error);
        return "failed";
      }
    },
  };
}

// Expo answers one ticket for each message, in order. Each is read by itself, so that one that
// can't be read fails only its own message.
const expoAnswerSchema = z.object({ data: z.array(z.unknown()) });

// A request refused whole. For mixed projects, `details` maps each one to its tokens.
const expoMixedProjectsSchema = z.object({
  errors: z.tuple([
    z.object({
      code: z.literal("PUSH_TOO_MANY_EXPERIENCE_IDS"),
      details: z.record(z.string(), z.array(z.string())),
    }),
  ]),
});

// Accepted, or an error whose `details.error` says why.
const expoTicketSchema = z.object({
  status: z.enum(["ok", "error"]),
  details: z.object({ error: z.string().optional() }).optional(),
});

/**
 * Posts messages to Expo's push service, which hands them to Apple. `delivered` means Expo
 * accepted one, not that the phone has it: Expo reports Apple's answer later, in a receipt that is
 * not read here. `DeviceNotRegistered` means the app was removed, so the token is `gone`.
 */
export function createStoreAppPushSender({
  fetch: post,
}: AppPushSenderOptions): Pick<PushSender, "sendToStoreApps"> {
  const sendOneRequest = async (
    pushes: readonly StoreAppPush[],
    mayBeSplit: boolean,
  ): Promise<PushOutcome[]> => {
    const allFailed = () => pushes.map((): PushOutcome => "failed");
    try {
      const response = await post(EXPO_PUSH_URL, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(pushes.map(expoMessage)),
      });
      if (!response.ok) {
        console.error(`Push to Expo answered ${String(response.status)}`);
        const refusal = expoMixedProjectsSchema.safeParse(await response.json());
        return mayBeSplit && refusal.success
          ? await sendByProject(pushes, Object.values(refusal.data.errors[0].details))
          : allFailed();
      }

      const answer = expoAnswerSchema.safeParse(await response.json());
      // Without one ticket for each message, no ticket can be matched to its app.
      if (!answer.success || answer.data.data.length !== pushes.length) {
        console.error("Push to Expo answered with unreadable tickets");
        return allFailed();
      }

      return answer.data.data.map(outcomeOfTicket);
    } catch (error) {
      console.error("Push to Expo threw", error);
      return allFailed();
    }
  };

  const sendByProject = async (
    pushes: readonly StoreAppPush[],
    projects: readonly string[][],
  ): Promise<PushOutcome[]> => {
    const answered = await Promise.all(
      projects
        .toSorted((a, b) => b.length - a.length)
        .slice(0, EXPO_PROJECTS_PER_REQUEST)
        .map(async (tokens) => {
          const ofProject = pushes.filter(({ appToken }) => tokens.includes(appToken.token));
          const outcomes = await sendOneRequest(ofProject, false);

          return ofProject.map((push, index) => [push, outcomes[index] ?? "failed"] as const);
        }),
    );
    const outcomeOfPush = new Map(answered.flat());

    return pushes.map((push) => outcomeOfPush.get(push) ?? "failed");
  };

  return {
    sendToStoreApps: async (pushes) => {
      const requests = Math.ceil(pushes.length / EXPO_MESSAGES_PER_REQUEST);
      const outcomes = await Promise.all(
        Array.from({ length: requests }, (_, request) => {
          const start = request * EXPO_MESSAGES_PER_REQUEST;

          return sendOneRequest(pushes.slice(start, start + EXPO_MESSAGES_PER_REQUEST), true);
        }),
      );

      return outcomes.flat();
    },
  };
}

function expoMessage({ appToken, message }: StoreAppPush) {
  const { title, body } = message.data.notification;

  return {
    to: appToken.token,
    title,
    body,
    data: { storyId: message.storyId },
    collapseId: message.topic,
    ttl: message.ttlSeconds,
    priority: "high",
    sound: "default",
  };
}

function outcomeOfTicket(value: unknown): PushOutcome {
  const ticket = expoTicketSchema.safeParse(value);
  if (!ticket.success) {
    console.error("Push to Expo answered with an unreadable ticket");
    return "failed";
  }
  if (ticket.data.status === "ok") {
    return "delivered";
  }
  if (ticket.data.details?.error === "DeviceNotRegistered") {
    return "gone";
  }

  console.error(`Push to Expo was refused: ${ticket.data.details?.error ?? "no reason"}`);
  return "failed";
}

function outcomeOf(response: Response, endpoint: string): PushOutcome {
  if (response.ok) {
    return "delivered";
  }
  if (response.status === 404 || response.status === 410) {
    return "gone";
  }

  console.error(`Push to ${hostOf(endpoint)} answered ${String(response.status)}`);
  return "failed";
}

// An endpoint is a capability URL, so the log names only the push service.
function hostOf(endpoint: string): string {
  return new URL(endpoint).host;
}
