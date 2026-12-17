import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTurnAlerts, type AppTurnAlertsEnvironment } from "./appTurnAlerts";
import type { NotificationPermissionState } from "./turnAlerts";

const api = vi.hoisted(() => ({
  saveStoreAppPushToken: vi.fn<(token: string) => Promise<{ ok: boolean }>>(),
  removeStoreAppPushToken: vi.fn<(token: string) => Promise<{ ok: boolean }>>(),
}));
vi.mock("./api", () => api);

const TOKEN = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const NEW_TOKEN = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]";

interface Phone {
  environment: AppTurnAlertsEnvironment;
  saved: { token: string | undefined };
  permission: { current: NotificationPermissionState; asked: NotificationPermissionState };
  pushToken: ReturnType<typeof vi.fn<() => Promise<string>>>;
}

function phone(
  options: { saved?: string; permission?: NotificationPermissionState; available?: boolean } = {},
): Phone {
  const saved = { token: options.saved };
  const permission: Phone["permission"] = {
    current: options.permission ?? "default",
    asked: "granted",
  };
  const pushToken = vi.fn<() => Promise<string>>(() => Promise.resolve(TOKEN));
  const environment: AppTurnAlertsEnvironment = {
    available: options.available ?? true,
    permission: () => Promise.resolve(permission.current),
    requestPermission: () => Promise.resolve(permission.asked),
    pushToken,
    savedToken: () => Promise.resolve(saved.token),
    saveToken: (token) => {
      saved.token = token;
      return Promise.resolve();
    },
    forgetToken: () => {
      saved.token = undefined;
      return Promise.resolve();
    },
  };

  return { environment, saved, permission, pushToken };
}

const READY_OFF = { type: "ready", on: false, busy: false, failed: false };
const READY_ON = { type: "ready", on: true, busy: false, failed: false };

afterEach(() => {
  vi.clearAllMocks();
});

function worker(saves = true, removes = true) {
  api.saveStoreAppPushToken.mockResolvedValue({ ok: saves });
  api.removeStoreAppPushToken.mockResolvedValue({ ok: removes });
}

describe("createAppTurnAlerts", () => {
  it("starts off, and is unavailable where the app can't be pushed to", () => {
    expect(createAppTurnAlerts(phone().environment).getSnapshot()).toEqual(READY_OFF);
    expect(createAppTurnAlerts(phone({ available: false }).environment).getSnapshot()).toEqual({
      type: "unavailable",
    });
  });

  describe("turning on", () => {
    it("asks permission, keeps the token on the phone and gives it to the Worker", async () => {
      worker();
      const { environment, saved } = phone();
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual(READY_ON);
      expect(saved.token).toBe(TOKEN);
      expect(api.saveStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
    });

    it("shows busy while it works and tells listeners of each change", async () => {
      worker();
      const alerts = createAppTurnAlerts(phone().environment);
      const seen: unknown[] = [];
      const unsubscribe = alerts.subscribe(() => seen.push(alerts.getSnapshot()));

      await alerts.turnOn();
      unsubscribe();
      await alerts.turnOff();

      expect(seen).toEqual([{ ...READY_OFF, busy: true }, READY_ON]);
    });

    it("is blocked when the phone refuses, and stays off when the prompt is dismissed", async () => {
      worker();
      const refused = phone();
      refused.permission.asked = "denied";
      const refusedAlerts = createAppTurnAlerts(refused.environment);
      await refusedAlerts.turnOn();
      expect(refusedAlerts.getSnapshot()).toEqual({ type: "blocked" });

      const dismissed = phone();
      dismissed.permission.asked = "default";
      const dismissedAlerts = createAppTurnAlerts(dismissed.environment);
      await dismissedAlerts.turnOn();
      expect(dismissedAlerts.getSnapshot()).toEqual(READY_OFF);
      expect(api.saveStoreAppPushToken).not.toHaveBeenCalled();
    });

    it("fails when the permission prompt throws", async () => {
      const { environment } = phone();
      const alerts = createAppTurnAlerts({
        ...environment,
        requestPermission: () => Promise.reject(new Error("no prompt")),
      });

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
    });

    it("fails, asks the Worker to forget the token and keeps nothing, when the Worker refuses it", async () => {
      worker(false);
      const { environment, saved } = phone();
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
      expect(api.removeStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
      expect(saved.token).toBeUndefined();
    });

    // Pins that a save whose answer was lost does not strand a token the Worker stored: the phone
    // keeps it until the Worker confirms it forgot it, so turning off can still name it.
    it("keeps the token on the phone when the Worker can't be asked to forget it", async () => {
      api.saveStoreAppPushToken.mockResolvedValue({ ok: false });
      api.removeStoreAppPushToken.mockResolvedValue({ ok: false });
      const { environment, saved } = phone();
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
      expect(saved.token).toBe(TOKEN);
    });

    it("fails when saving the token to the Worker throws", async () => {
      api.saveStoreAppPushToken.mockRejectedValue(new Error("no digest"));
      api.removeStoreAppPushToken.mockResolvedValue({ ok: true });
      const { environment } = phone();
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
    });

    it("fails, and keeps the token, when saving and then forgetting both throw", async () => {
      api.saveStoreAppPushToken.mockRejectedValue(new Error("no digest"));
      api.removeStoreAppPushToken.mockRejectedValue(new Error("no digest"));
      const { environment, saved } = phone();
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
      expect(saved.token).toBe(TOKEN);
    });

    it("fails when Expo can't give a token, such as offline or on a device with no push", async () => {
      worker();
      const { environment, pushToken } = phone();
      pushToken.mockRejectedValue(new Error("offline"));
      const alerts = createAppTurnAlerts(environment);

      await alerts.turnOn();

      expect(alerts.getSnapshot()).toEqual({ ...READY_OFF, failed: true });
      expect(api.saveStoreAppPushToken).not.toHaveBeenCalled();
    });

    it("ignores a second tap while one is in flight, and any tap where it is unavailable", async () => {
      worker();
      const alerts = createAppTurnAlerts(phone().environment);

      await Promise.all([alerts.turnOn(), alerts.turnOn()]);
      expect(api.saveStoreAppPushToken).toHaveBeenCalledTimes(1);

      const unavailable = createAppTurnAlerts(phone({ available: false }).environment);
      await unavailable.turnOn();
      await unavailable.turnOff();
      await unavailable.start();
      expect(unavailable.getSnapshot()).toEqual({ type: "unavailable" });
    });
  });

  describe("turning off", () => {
    it("tells the Worker which token to forget, then forgets it on the phone", async () => {
      worker();
      const { environment, saved } = phone({ saved: TOKEN, permission: "granted" });
      const alerts = createAppTurnAlerts(environment);
      await alerts.start();

      const off = await alerts.turnOff();

      expect(off).toBe(true);
      expect(api.removeStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
      expect(saved.token).toBeUndefined();
      expect(alerts.getSnapshot()).toEqual(READY_OFF);
    });

    it("reports false while a request is in flight, so a sign-out waits", async () => {
      worker();
      const alerts = createAppTurnAlerts(phone().environment);

      const [, off] = await Promise.all([alerts.turnOn(), alerts.turnOff()]);

      expect(off).toBe(false);
    });

    it("reports true where there is nothing to turn off", async () => {
      const unavailable = createAppTurnAlerts(phone({ available: false }).environment);

      expect(await unavailable.turnOff()).toBe(true);
    });

    // Pins that a phone which blocked notifications after turning them on still tells the Worker,
    // because the Worker would otherwise keep pushing to its token.
    it("unregisters the token even when notifications have since been blocked", async () => {
      worker();
      const { environment, saved, permission } = phone({ saved: TOKEN, permission: "granted" });
      const alerts = createAppTurnAlerts(environment);
      await alerts.start();
      permission.current = "denied";
      await alerts.start();
      expect(alerts.getSnapshot()).toEqual({ type: "blocked" });

      const off = await alerts.turnOff();

      expect(off).toBe(true);
      expect(api.removeStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
      expect(saved.token).toBeUndefined();
    });

    it("stays on, and keeps the token, when the Worker can't be told", async () => {
      worker(true, false);
      const { environment, saved } = phone({ saved: TOKEN, permission: "granted" });
      const alerts = createAppTurnAlerts(environment);
      await alerts.start();

      const off = await alerts.turnOff();

      expect(off).toBe(false);
      expect(saved.token).toBe(TOKEN);
      expect(alerts.getSnapshot()).toEqual({ ...READY_ON, failed: true });
    });

    it("stays on when the phone can't read its token", async () => {
      worker();
      const { environment } = phone({ saved: TOKEN, permission: "granted" });
      const alerts = createAppTurnAlerts({
        ...environment,
        savedToken: vi
          .fn<() => Promise<string | undefined>>()
          .mockResolvedValueOnce(TOKEN)
          .mockRejectedValue(new Error("locked")),
      });
      await alerts.start();

      await alerts.turnOff();

      expect(alerts.getSnapshot()).toEqual({ ...READY_ON, failed: true });
      expect(api.removeStoreAppPushToken).not.toHaveBeenCalled();
    });

    it("is simply off when there was no token", async () => {
      worker();
      const alerts = createAppTurnAlerts(phone().environment);

      await alerts.turnOff();

      expect(alerts.getSnapshot()).toEqual(READY_OFF);
      expect(api.removeStoreAppPushToken).not.toHaveBeenCalled();
    });
  });

  describe("starting", () => {
    it("is on, and tells the Worker again, when permission and a token are held", async () => {
      worker();
      const alerts = createAppTurnAlerts(
        phone({ saved: TOKEN, permission: "granted" }).environment,
      );

      await alerts.start();

      expect(alerts.getSnapshot()).toEqual(READY_ON);
      expect(api.saveStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
      expect(api.removeStoreAppPushToken).not.toHaveBeenCalled();
    });

    // Pins that a switch-off during the refresh waits: the refresh's PUT would otherwise land after
    // the DELETE and leave the Worker pushing to a phone that shows off.
    it("is busy until the refresh settles", async () => {
      worker();
      const { environment, pushToken } = phone({ saved: TOKEN, permission: "granted" });
      const token = Promise.withResolvers<string>();
      pushToken.mockReturnValue(token.promise);
      const alerts = createAppTurnAlerts(environment);

      const started = alerts.start();
      await vi.waitFor(() => {
        expect(pushToken).toHaveBeenCalled();
      });
      expect(alerts.getSnapshot()).toEqual({ ...READY_ON, busy: true });
      expect(await alerts.turnOff()).toBe(false);

      token.resolve(TOKEN);
      await started;
      expect(alerts.getSnapshot()).toEqual(READY_ON);
    });

    it("swaps in the token Expo issues now, and has the Worker forget the old one", async () => {
      worker();
      const { environment, saved, pushToken } = phone({ saved: TOKEN, permission: "granted" });
      pushToken.mockResolvedValue(NEW_TOKEN);
      const alerts = createAppTurnAlerts(environment);

      await alerts.start();

      expect(saved.token).toBe(NEW_TOKEN);
      expect(api.saveStoreAppPushToken).toHaveBeenCalledWith(NEW_TOKEN);
      expect(api.removeStoreAppPushToken).toHaveBeenCalledWith(TOKEN);
    });

    it("keeps the old token on the phone when the Worker refuses the new one", async () => {
      worker(false);
      const { environment, saved, pushToken } = phone({ saved: TOKEN, permission: "granted" });
      pushToken.mockResolvedValue(NEW_TOKEN);
      const alerts = createAppTurnAlerts(environment);

      await alerts.start();

      expect(saved.token).toBe(TOKEN);
      expect(api.removeStoreAppPushToken).not.toHaveBeenCalled();
      expect(alerts.getSnapshot()).toEqual(READY_ON);
    });

    it("stays on, quietly, when Expo can't be reached", async () => {
      worker();
      const { environment, pushToken } = phone({ saved: TOKEN, permission: "granted" });
      pushToken.mockRejectedValue(new Error("offline"));
      const alerts = createAppTurnAlerts(environment);

      await alerts.start();

      expect(alerts.getSnapshot()).toEqual(READY_ON);
    });

    it("is off when permission was never asked, or granted without a token", async () => {
      worker();
      const asked = createAppTurnAlerts(phone({ permission: "default" }).environment);
      await asked.start();
      const granted = createAppTurnAlerts(phone({ permission: "granted" }).environment);
      await granted.start();

      expect(asked.getSnapshot()).toEqual(READY_OFF);
      expect(granted.getSnapshot()).toEqual(READY_OFF);
      expect(api.saveStoreAppPushToken).not.toHaveBeenCalled();
    });

    it("is off when the token is held but the phone has since revoked permission", async () => {
      worker();
      const alerts = createAppTurnAlerts(
        phone({ saved: TOKEN, permission: "default" }).environment,
      );

      await alerts.start();

      expect(alerts.getSnapshot()).toEqual(READY_OFF);
    });

    it("is blocked when the phone's settings deny notifications", async () => {
      worker();
      const alerts = createAppTurnAlerts(phone({ saved: TOKEN, permission: "denied" }).environment);

      await alerts.start();

      expect(alerts.getSnapshot()).toEqual({ type: "blocked" });
    });

    it("reads an unreadable permission or token as off", async () => {
      const { environment } = phone({ saved: TOKEN, permission: "granted" });
      const unreadablePermission = createAppTurnAlerts({
        ...environment,
        permission: () => Promise.reject(new Error("no")),
      });
      await unreadablePermission.start();
      const unreadableToken = createAppTurnAlerts({
        ...environment,
        savedToken: () => Promise.reject(new Error("no")),
      });
      await unreadableToken.start();

      expect(unreadablePermission.getSnapshot()).toEqual(READY_OFF);
      expect(unreadableToken.getSnapshot()).toEqual(READY_OFF);
    });
  });
});
