import { MAX_BROWSER_PUSHES_PER_REQUEST, PUSH_DEVICES_PER_USER } from "../config";
import { deletePushSubscriptionsByEndpoints, loadNewestPushSubscriptions } from "../db/pushRepo";
import type { RecipientPushSubscriptionRow, RecipientStoreAppPushTokenRow } from "../db/rows";
import {
  deleteStoreAppPushTokensByTokens,
  loadNewestStoreAppPushTokens,
} from "../db/storeAppPushTokenRepo";
import type { Db } from "../db/storyRepo";
import type { PushMessage, PushSender } from "./push";

/** One message for one user, on whichever devices are theirs. */
export interface Push {
  userId: string;
  /** How long until the user writes: 0 for the turn holder. The browser budget goes in this order. */
  turnsAway: number;
  /** Whether only a device that asked for all story events gets it. */
  allStoryEventsOnly: boolean;
  message: PushMessage;
}

/** One message for one of its user's devices. */
interface DevicePush<Device> {
  push: Push;
  device: Device;
  /** 0 for the user's newest device of its kind. */
  age: number;
}

/**
 * Sends each push to its user's newest browsers and installed apps, and forgets a device its push
 * service reports gone. One call serves one request, so that the limit on browsers holds for all of
 * it: at most MAX_BROWSER_PUSHES_PER_REQUEST, those of the soonest writers first, and among users
 * who write equally soon, one browser each before anyone's second.
 *
 * `buildSender` is called only once there is someone to send to.
 */
export async function sendPushes(
  db: Db,
  buildSender: () => PushSender,
  pushes: readonly Push[],
): Promise<void> {
  const userIds = [...new Set(pushes.map((push) => push.userId))];
  const [subscriptions, appTokens] = await Promise.all([
    loadNewestPushSubscriptions(db, userIds, PUSH_DEVICES_PER_USER),
    loadNewestStoreAppPushTokens(db, userIds, PUSH_DEVICES_PER_USER),
  ]);
  const browsers = soonestFirst(pushes, subscriptions).slice(0, MAX_BROWSER_PUSHES_PER_REQUEST);
  const apps = soonestFirst(pushes, appTokens);
  if (browsers.length === 0 && apps.length === 0) {
    return;
  }

  const sender = buildSender();
  // Each browser push is encrypted and signed here, so a request can run out of CPU part way
  // through them. The holders' and the apps' go first, so that the others are what is lost.
  const holders = browsers.filter(({ push }) => push.turnsAway === 0);
  const [goneHolderEndpoints, goneTokens] = await Promise.all([
    sendToBrowsers(sender, holders),
    sendToApps(sender, apps),
  ]);
  const others = browsers.filter(({ push }) => push.turnsAway > 0);
  const goneEndpoints = [...goneHolderEndpoints, ...(await sendToBrowsers(sender, others))];
  await Promise.all([
    goneEndpoints.length > 0 && deletePushSubscriptionsByEndpoints(db, goneEndpoints),
    goneTokens.length > 0 && deleteStoreAppPushTokensByTokens(db, goneTokens),
  ]);
}

// `devices` are each user's newest first.
function soonestFirst<Device extends { userId: string; allStoryEvents: boolean }>(
  pushes: readonly Push[],
  devices: readonly Device[],
): DevicePush<Device>[] {
  const ofUser = Map.groupBy(devices, (device) => device.userId);

  return pushes
    .flatMap((push) =>
      (ofUser.get(push.userId) ?? [])
        .map((device, age) => ({ push, device, age }))
        .filter(({ device }) => device.allStoryEvents || !push.allStoryEventsOnly),
    )
    .toSorted((a, b) => a.push.turnsAway - b.push.turnsAway || a.age - b.age);
}

// The endpoints that are gone. One send's failure must not stop the others.
async function sendToBrowsers(
  sender: PushSender,
  browsers: readonly DevicePush<RecipientPushSubscriptionRow>[],
): Promise<string[]> {
  const gone = await Promise.all(
    browsers.map(async ({ push, device: { endpoint, p256dh, auth } }) => {
      try {
        const outcome = await sender.send({ endpoint, p256dh, auth }, push.message);

        return outcome === "gone" ? [endpoint] : [];
      } catch (error) {
        console.error("Push to one subscription failed", error);
        return [];
      }
    }),
  );

  return gone.flat();
}

// The tokens that are gone.
async function sendToApps(
  sender: PushSender,
  apps: readonly DevicePush<RecipientStoreAppPushTokenRow>[],
): Promise<string[]> {
  if (apps.length === 0) {
    return [];
  }

  try {
    const outcomes = await sender.sendToStoreApps(
      apps.map(({ push, device }) => ({
        appToken: { token: device.token },
        message: push.message,
      })),
    );

    return apps.flatMap(({ device }, index) => (outcomes[index] === "gone" ? [device.token] : []));
  } catch (error) {
    console.error("Push to installed apps failed", error);
    return [];
  }
}
