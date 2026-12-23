import { expect, it, vi } from "vitest";

// Pins that only the iPhone app offers Apple: this file also reaches the Android app and the web.
it.each([
  ["ios", true],
  ["android", false],
  ["web", false],
])("offers Sign in with Apple on %s: %s", async (os, offered) => {
  vi.resetModules();
  vi.doMock("react-native", () => ({ Platform: { OS: os } }));

  const { offersAppleSignIn } = await import("./platformAppleSignIn");

  expect(offersAppleSignIn).toBe(offered);
});
