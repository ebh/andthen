import type { StoreAppPushTokenRow, PushSubscriptionRow } from "../db/rows";
import type { PushMessage, PushOutcome, PushSender } from "../push/push";

export interface SentPush {
  subscription: PushSubscriptionRow;
  message: PushMessage;
}

export interface SentAppPush {
  appToken: StoreAppPushTokenRow;
  message: PushMessage;
}

export interface FakePushSender extends PushSender {
  /** Every message sent to a browser, in order. */
  sent: SentPush[];
  /** Every message sent to an installed app, in order. */
  sentToStoreApps: SentAppPush[];
  /** What the push service answers for an endpoint or app token; "delivered" when it isn't listed. */
  outcomes: Map<string, PushOutcome>;
  /** Endpoints and app tokens whose send rejects, which a real sender never does. */
  throwing: Set<string>;
}

/** Stands in for the push service: records what would be sent and answers as scripted. */
export function createFakePushSender(): FakePushSender {
  const fake: FakePushSender = {
    sent: [],
    sentToStoreApps: [],
    outcomes: new Map(),
    throwing: new Set(),
    send: (subscription, message) => {
      fake.sent.push({ subscription, message });
      if (fake.throwing.has(subscription.endpoint)) {
        return Promise.reject(new Error("push exploded"));
      }

      return Promise.resolve(fake.outcomes.get(subscription.endpoint) ?? "delivered");
    },
    sendToStoreApps: (pushes) => {
      fake.sentToStoreApps.push(...pushes);
      if (pushes.some(({ appToken }) => fake.throwing.has(appToken.token))) {
        return Promise.reject(new Error("push exploded"));
      }

      return Promise.resolve(
        pushes.map(({ appToken }) => fake.outcomes.get(appToken.token) ?? "delivered"),
      );
    },
  };

  return fake;
}
