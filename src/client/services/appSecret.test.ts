import { createHash } from "node:crypto";

import { expect, it } from "vitest";

import { webSha256 } from "../../shared/pushSubscriptionId";
import { createAppSecret } from "./appSecret";

function setUp(stored: string | null = null) {
  const phone = { stored };
  let byte = 0;
  const secret = createAppSecret(
    {
      get: () => Promise.resolve(phone.stored),
      set: (next) => {
        phone.stored = next;

        return Promise.resolve();
      },
      remove: () => {
        phone.stored = null;

        return Promise.resolve();
      },
    },
    (count) => {
      byte += 1;

      return new Uint8Array(count).fill(byte);
    },
    webSha256,
  );

  return { phone, secret };
}

// The Worker hashes what the app shows it, so the two must hash the same characters.
it("gives out only the hash, and keeps the secret on the phone until it is forgotten", async () => {
  const { phone, secret } = setUp();
  expect(await secret.read()).toBeNull();

  const challenge = await secret.renew();

  expect(phone.stored).toBe("01".repeat(32));
  expect(challenge).toBe(createHash("sha256").update("01".repeat(32)).digest("hex"));
  expect(await secret.read()).toBe("01".repeat(32));

  await secret.renew();
  expect(await secret.read()).toBe("02".repeat(32));
  await secret.forget();
  expect(await secret.read()).toBeNull();
});

it("reads a damaged value as none", async () => {
  expect(await setUp("not a secret").secret.read()).toBeNull();
});
