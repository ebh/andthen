import { describe, expect, it, vi } from "vitest";

import type { Appearance } from "../logic/appearance";
import { createAppearanceSetting } from "./appearanceSetting";

function device(initial: string | null = null) {
  const stored = new Map(initial === null ? [] : [["appearance", initial]]);
  const listeners = new Map<string, () => void>();

  return {
    show: vi.fn<(appearance: Appearance) => void>(),
    storage: {
      read: (key: string) => stored.get(key) ?? null,
      write: (key: string, value: string) => {
        stored.set(key, value);
      },
      onChangedElsewhere: (key: string, listener: () => void) => {
        listeners.set(key, listener);

        return () => {
          listeners.delete(key);
        };
      },
    },
    chooseInAnotherTab: (value: string) => {
      stored.set("appearance", value);
      listeners.get("appearance")?.();
    },
  };
}

describe("the appearance setting", () => {
  it("follows the system until the person chooses, and then keeps their choice", () => {
    const phone = device();
    const setting = createAppearanceSetting(phone);
    const listener = vi.fn<() => void>();
    setting.subscribe(listener);
    expect(setting.getSnapshot()).toBe("system");

    setting.choose("dark");

    expect(setting.getSnapshot()).toBe("dark");
    expect(listener).toHaveBeenCalledOnce();
    expect(phone.show).toHaveBeenCalledExactlyOnceWith("dark");
    expect(createAppearanceSetting(phone).getSnapshot()).toBe("dark");
  });

  // Pins that the choice reaches what the app's theme doesn't draw as soon as the app opens.
  it("shows the stored choice when it starts", () => {
    const phone = device("light");
    const setting = createAppearanceSetting(phone);
    expect(phone.show).not.toHaveBeenCalled();

    setting.start();

    expect(phone.show).toHaveBeenCalledExactlyOnceWith("light");
  });

  it("follows a choice made in another tab", () => {
    const browser = device();
    const setting = createAppearanceSetting(browser);
    setting.start();

    browser.chooseInAnotherTab("dark");

    expect(setting.getSnapshot()).toBe("dark");
    expect(browser.show).toHaveBeenLastCalledWith("dark");
  });

  // Pins that a browser which refuses storage still changes, for as long as the page is open.
  it("keeps a choice that the device can't store until the app closes", () => {
    const { show } = device();
    const setting = createAppearanceSetting({
      show,
      storage: { read: () => null, write: () => undefined },
    });
    setting.start();

    setting.choose("dark");

    expect(setting.getSnapshot()).toBe("dark");
  });
});
