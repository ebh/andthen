import { createPrivateKey, X509Certificate } from "node:crypto";

import { LOCAL_DIR, originOf } from "./devPorts.ts";

/**
 * The https address `pnpm dev` gives the local Worker, for a release build of the store app: such a
 * build refuses an `http:` Worker (`src/client/api/apiOrigin.ts`), and a simulator can be made to
 * trust one certificate. The certificate and its key are made on this machine and stay in the
 * git-ignored `.local/`. `pnpm dev:ios --release` adds the certificate to its simulator, and
 * nothing adds it to the Mac's keychain.
 */
export const CERTIFICATE_FILE = `${LOCAL_DIR}/https-certificate.pem`;
export const CERTIFICATE_KEY_FILE = `${LOCAL_DIR}/https-key.pem`;

/** Apple refuses a server certificate that lasts longer than this. */
const VALID_DAYS = 825;

const DAY_MS = 24 * 60 * 60 * 1000;

export function httpsOriginOf(port: number): string {
  return `https://localhost:${port.toString()}`;
}

/** The `openssl` arguments that make a self-signed certificate for `localhost` and its key. */
export function certificateArgs(certificateFile: string, keyFile: string): string[] {
  return [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-sha256",
    "-nodes",
    "-days",
    VALID_DAYS.toString(),
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=DNS:localhost",
    "-addext",
    "extendedKeyUsage=serverAuth",
    "-keyout",
    keyFile,
    "-out",
    certificateFile,
  ];
}

/**
 * Whether a server can use this certificate and key: both can be read, they belong together, and the
 * certificate has more than a day to run.
 */
export function isUsableCertificate(certificatePem: string, keyPem: string, now: number): boolean {
  try {
    const certificate = new X509Certificate(certificatePem);

    return (
      certificate.checkPrivateKey(createPrivateKey(keyPem)) &&
      certificate.validToDate.getTime() - now > DAY_MS
    );
  } catch {
    return false;
  }
}

/**
 * A request header as the Worker should see it once the https server on `port` has decrypted the
 * request. The Worker is then on plain http, and it refuses an `Origin` that is not its own, so the
 * scheme follows. Every other header, and an `Origin` that names another site, is left alone.
 */
export function decryptedHeader(name: string, value: string, port: number): string {
  return name.toLowerCase() === "origin" && value === httpsOriginOf(port) ? originOf(port) : value;
}
