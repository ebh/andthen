import { connect } from "node:net";

/** The loopback addresses `localhost` resolves to, which every dev server listens on. */
const LOOPBACK_HOSTS = ["127.0.0.1", "::1"];

const PROBE_TIMEOUT_MS = 500;

/**
 * Connecting finds a listener however it is bound. Trying to listen does not: on macOS a socket
 * on `127.0.0.1` can share a port with one on the wildcard address, so a bind check called a
 * port held by Metro free.
 */
function hasListener(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.setTimeout(PROBE_TIMEOUT_MS);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", (error: NodeJS.ErrnoException) => {
      // A machine without IPv6 refuses `::1` outright, which also means nothing listens there.
      resolve(
        error.code !== "ECONNREFUSED" &&
          error.code !== "EADDRNOTAVAIL" &&
          error.code !== "EAFNOSUPPORT",
      );
    });
  });
}

export async function isPortFree(port: number): Promise<boolean> {
  const results = await Promise.all(LOOPBACK_HOSTS.map((host) => hasListener(port, host)));

  return results.every((listening) => !listening);
}
