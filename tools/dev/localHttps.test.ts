import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  certificateArgs,
  decryptedHeader,
  httpsOriginOf,
  isUsableCertificate,
} from "./localHttps.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const SERVER_AUTHENTICATION = "1.3.6.1.5.5.7.3.1";

describe("the local certificate", () => {
  let folder = "";
  let pem = "";
  let key = "";
  let otherKey = "";

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "local-https-"));
    ({ pem, key } = makeCertificate(folder, "first"));
    otherKey = makeCertificate(folder, "second").key;
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // iOS refuses a server certificate without a matching subject alternative name or without the
  // server-authentication purpose, whatever the simulator trusts.
  it("names localhost and is meant for a server", () => {
    const certificate = new X509Certificate(pem);

    expect(certificate.checkHost("localhost")).toBe("localhost");
    expect(certificate.checkHost("example.com")).toBeUndefined();
    expect(certificate.keyUsage).toEqual([SERVER_AUTHENTICATION]);
  });

  it("is usable until a day before it runs out", () => {
    const end = new X509Certificate(pem).validToDate.getTime();

    expect(isUsableCertificate(pem, key, Date.now())).toBe(true);
    expect(isUsableCertificate(pem, key, end - DAY_MS - 1)).toBe(true);
    expect(isUsableCertificate(pem, key, end - DAY_MS)).toBe(false);
  });

  // `pnpm dev` makes a new pair when this is false, so a damaged file must not throw.
  it("is not usable when either file is damaged or they are not a pair", () => {
    const now = Date.now();

    expect(isUsableCertificate(pem.slice(0, 200), key, now)).toBe(false);
    expect(isUsableCertificate(pem, "", now)).toBe(false);
    expect(isUsableCertificate(pem, otherKey, now)).toBe(false);
  });
});

function makeCertificate(folder: string, name: string): { pem: string; key: string } {
  const certificateFile = join(folder, `${name}.pem`);
  const keyFile = join(folder, `${name}-key.pem`);
  execFileSync("openssl", certificateArgs(certificateFile, keyFile), { stdio: "ignore" });

  return { pem: readFileSync(certificateFile, "utf8"), key: readFileSync(keyFile, "utf8") };
}

describe("decryptedHeader", () => {
  it("gives the Worker its own origin for a request from the app", () => {
    expect(decryptedHeader("Origin", "https://localhost:8443", 8443)).toBe("http://localhost:8443");
  });

  // Rewriting any origin would let every site past the Worker's own-origin check.
  it.each([
    ["Origin", "https://example.com"],
    ["origin", "https://localhost:9000"],
    ["Referer", "https://localhost:8443"],
  ])("leaves %s: %s alone", (name, value) => {
    expect(decryptedHeader(name, value, 8443)).toBe(value);
  });
});

describe("httpsOriginOf", () => {
  it("names the port on localhost", () => {
    expect(httpsOriginOf(8443)).toBe("https://localhost:8443");
  });
});
