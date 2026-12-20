import { describe, expect, it, vi } from "vitest";

import { deviceTokenSchema } from "../../shared/deviceToken";
import { createDeviceTokenSource, type DeviceTokenStore } from "./deviceTokenSource";

const STORED = "ab".repeat(32);

function fakeStore(initial: string | null) {
  const store: { value: string | null } = { value: initial };

  return {
    state: store,
    get: vi.fn<DeviceTokenStore["get"]>(() => Promise.resolve(store.value)),
    set: vi.fn<DeviceTokenStore["set"]>((token) => {
      store.value = token;

      return Promise.resolve();
    }),
  };
}

const countingBytes = (count: number): Uint8Array =>
  Uint8Array.from({ length: count }, (_, i) => i);

describe("createDeviceTokenSource", () => {
  it("returns the stored token", async () => {
    expect(await createDeviceTokenSource(fakeStore(STORED), countingBytes)()).toBe(STORED);
  });

  it("makes no new token when one is stored", async () => {
    const store = fakeStore(STORED);
    const randomBytes = vi.fn<(count: number) => Uint8Array>(countingBytes);

    await createDeviceTokenSource(store, randomBytes)();

    expect(randomBytes).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it("asks for 32 random bytes when none is stored", async () => {
    const randomBytes = vi.fn<(count: number) => Uint8Array>(countingBytes);

    await createDeviceTokenSource(fakeStore(null), randomBytes)();

    expect(randomBytes).toHaveBeenCalledWith(32);
  });

  it("writes the bytes as 64 lowercase hex characters", async () => {
    const token = await createDeviceTokenSource(fakeStore(null), countingBytes)();

    expect(token).toBe(
      Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join(""),
    );
  });

  it("stores the token it made", async () => {
    const store = fakeStore(null);

    const token = await createDeviceTokenSource(store, countingBytes)();

    expect(store.set).toHaveBeenCalledWith(token);
  });

  it.each([
    ["wrong length", "abc"],
    ["uppercase", "AB".repeat(32)],
    ["empty", ""],
  ])("replaces a stored token with %s", async (_name, bad) => {
    const store = fakeStore(bad);

    const token = await createDeviceTokenSource(store, countingBytes)();

    expect(deviceTokenSchema.safeParse(token).success).toBe(true);
    expect(store.state.value).toBe(token);
  });

  it("makes one token for concurrent first calls", async () => {
    const store = fakeStore(null);
    const randomBytes = vi.fn<(count: number) => Uint8Array>(countingBytes);
    const source = createDeviceTokenSource(store, randomBytes);

    const [first, second] = await Promise.all([source(), source()]);

    expect(first).toBe(second);
    expect(randomBytes).toHaveBeenCalledOnce();
  });

  it("looks the token up once and then answers from memory", async () => {
    const store = fakeStore(STORED);
    const source = createDeviceTokenSource(store, countingBytes);

    await source();
    await source();

    expect(store.get).toHaveBeenCalledOnce();
  });

  it("tries again after storage failed, rather than keeping the failure", async () => {
    const store = fakeStore(STORED);
    store.get.mockRejectedValueOnce(new Error("keychain locked"));
    const source = createDeviceTokenSource(store, countingBytes);

    await expect(source()).rejects.toThrow("keychain locked");
    expect(await source()).toBe(STORED);
  });
});
