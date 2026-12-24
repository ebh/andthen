import { describe, expect, it } from "vitest";

import { createDrafts } from "./drafts";
import { createOpeningDraft } from "./openingDraft";

function openingOnDevice() {
  let stored: string | null = null;
  const drafts = createDrafts({
    read: () => stored,
    write: (_key, value) => {
      stored = value;
    },
  });

  return { drafts, opening: createOpeningDraft(drafts) };
}

describe("openingDraft", () => {
  it("keeps what someone wrote until they come back", () => {
    const { opening } = openingOnDevice();

    opening.save(null, "The tide went out.", "");

    expect(opening.read(null)).toBe("The tide went out.");
  });

  it("takes an opening written before a sign-in into the account", () => {
    const { opening } = openingOnDevice();
    opening.save(null, "The tide went out.", "");

    expect(opening.read("ana")).toBe("The tide went out.");
    opening.save("ana", "The tide went out and stayed out.", "The tide went out.");

    expect(opening.read("ana")).toBe("The tide went out and stayed out.");
    expect(opening.read(null)).toBe("");
  });

  it("shows one account's opening to nobody else", () => {
    const { opening } = openingOnDevice();

    opening.save("ana", "The tide went out.", "");

    expect(opening.read("ben")).toBe("");
    expect(opening.read(null)).toBe("");
  });

  // Pins that neither of two openings is lost: the account's shows first, and the other after it.
  it("keeps an opening written before a sign-in while the account has its own", () => {
    const { opening } = openingOnDevice();
    opening.save("ana", "Hers.", "");
    opening.save(null, "Written signed out.", "");

    expect(opening.read("ana")).toBe("Hers.");
    opening.save("ana", "Hers, longer.", "Hers.");
    expect(opening.read("ana")).toBe("Hers, longer.");

    opening.clearIfStill("ana", "Hers, longer.");
    expect(opening.read("ana")).toBe("Written signed out.");
  });

  it("forgets an opening that is in a story, wherever it was kept", () => {
    const { opening } = openingOnDevice();
    opening.save(null, "The tide went out.", "");

    opening.clearIfStill("ana", "The tide went out.");

    expect(opening.read("ana")).toBe("");
    expect(opening.read(null)).toBe("");
  });

  it("keeps an opening that has changed since it was sent", () => {
    const { opening } = openingOnDevice();
    opening.save("ana", "Another one.", "");

    opening.clearIfStill("ana", "The tide went out.");

    expect(opening.read("ana")).toBe("Another one.");
  });

  it("goes with every other draft when someone signs out", () => {
    const { drafts, opening } = openingOnDevice();
    opening.save("ana", "The tide went out.", "");

    drafts.clearAll();

    expect(opening.read("ana")).toBe("");
  });
});
