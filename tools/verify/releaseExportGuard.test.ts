import { describe, expect, it } from "vitest";

import { filesContaining } from "./releaseExportGuard.ts";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("filesContaining", () => {
  // Pins that the guard sees a string inside binary data, as a Hermes bundle holds it, and
  // names only the files that have it. A guard that read files as text or reported every file
  // would either miss the route in a release export or fail every export.
  it("names the files whose bytes include the string, binary ones too", () => {
    const hermes = Uint8Array.from([0, 255, ...bytes("x devDeviceToken x"), 0, 1]);

    expect(
      filesContaining(
        [
          { path: "app.hbc", content: hermes },
          { path: "metadata.json", content: bytes("{}") },
          { path: "web.js", content: bytes('get("devDeviceToken")') },
        ],
        "devDeviceToken",
      ),
    ).toEqual(["app.hbc", "web.js"]);
  });

  it("finds nothing in an export that lacks the string", () => {
    expect(
      filesContaining([{ path: "a.js", content: bytes("devDevice") }], "devDeviceToken"),
    ).toEqual([]);
  });
});
