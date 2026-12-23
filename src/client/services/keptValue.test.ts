import { expect, it } from "vitest";

import { createKeptValue } from "./keptValue";
import { setSessionSource, type SessionSource } from "./sessionToken";

const signedIn: SessionSource = {
  isLoaded: true,
  isSignedIn: true,
  getToken: () => Promise.resolve("jwt"),
};

it("keeps a value until it is dropped", () => {
  const kept = createKeptValue<string>();
  expect(kept.get()).toBeNull();

  kept.keep("Ana");
  expect(kept.get()).toBe("Ana");

  kept.drop();
  expect(kept.get()).toBeNull();
});

// Pins that one account's stories are never shown to the next, with no page open to hear the change.
it("forgets the value when someone signs in, and when they sign out", () => {
  const kept = createKeptValue<string>();
  kept.keep("this device’s");

  setSessionSource(signedIn);
  expect(kept.get()).toBeNull();

  kept.keep("the account’s");
  setSessionSource({ ...signedIn, isSignedIn: false });
  expect(kept.get()).toBeNull();
});
