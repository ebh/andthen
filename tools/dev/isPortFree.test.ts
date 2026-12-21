import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { isPortFree } from "./isPortFree.ts";

const open: Server[] = [];

afterEach(() => {
  for (const server of open.splice(0)) {
    server.close();
  }
});

function listenOn(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    open.push(server);
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("no port"));
        return;
      }
      resolve(address.port);
    });
  });
}

describe("isPortFree", () => {
  it("is false for a port held on 127.0.0.1", async () => {
    expect(await isPortFree(await listenOn("127.0.0.1"))).toBe(false);
  });

  it("is false for a port held on every address, as Metro holds its port", async () => {
    expect(await isPortFree(await listenOn("::"))).toBe(false);
  });

  it("is true once the holder closes", async () => {
    const port = await listenOn("127.0.0.1");
    for (const server of open.splice(0)) {
      await new Promise((resolve) => server.close(resolve));
    }

    expect(await isPortFree(port)).toBe(true);
  });
});
