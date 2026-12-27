// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { currentVersion } from "../../shared/legalDocuments";
import { useTermsOfService } from "./useTermsOfService";

vi.mock("expo-router", async () => (await import("../../ui/testing/routerStub")).routerStub);

const RECORDED = { legalDocumentAcceptanceId: "a1" };

/** Takes a step, and lets the answer to any request it sent arrive. */
const run = (step: () => void) =>
  act(async () => {
    step();
    await Promise.resolve();
  });

function setUp(response: () => Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>(response);
  vi.stubGlobal("fetch", fetchMock);
  const resend = vi.fn<() => void>();
  const { result } = renderHook(() => useTermsOfService("button"));
  return { terms: () => result.current, fetchMock, resend };
}

const recorded = () => Promise.resolve(Response.json(RECORDED, { status: 201 }));

describe("useTermsOfService", () => {
  it("records the acceptance of the current terms, closes and sends again", async () => {
    const { terms, fetchMock, resend } = setUp(recorded);
    await run(terms().ask);
    expect(terms().asking).toBe(true);

    await run(() => {
      terms().agree(resend);
    });

    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(
      JSON.stringify({
        legalDocumentId: "terms-of-service",
        version: currentVersion("terms-of-service").version,
      }),
    );
    expect(resend).toHaveBeenCalledOnce();
    expect(terms()).toMatchObject({ asking: false, agreeing: false, error: null });
  });

  it("stays open and says why when the acceptance fails, and works on another try", async () => {
    const responses = [() => Promise.reject(new TypeError("offline")), recorded];
    const { terms, resend } = setUp(() => (responses.shift() ?? recorded)());
    await run(terms().ask);

    await run(() => {
      terms().agree(resend);
    });
    expect(terms()).toMatchObject({ asking: true, agreeing: false });
    expect(terms().error).toContain("Can’t reach the server.");
    expect(resend).not.toHaveBeenCalled();

    await run(() => {
      terms().agree(resend);
    });
    expect(resend).toHaveBeenCalledOnce();
  });

  it("ignores a second press while agreeing", async () => {
    const { terms, fetchMock, resend } = setUp(() => new Promise(() => undefined));
    await run(terms().ask);
    await run(() => {
      terms().agree(resend);
    });
    expect(terms().agreeing).toBe(true);

    await run(() => {
      terms().agree(resend);
    });

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("sends nothing once the reader has turned back, even if the answer then comes", async () => {
    const reply = Promise.withResolvers<Response>();
    const { terms, resend } = setUp(() => reply.promise);
    await run(terms().ask);
    await run(() => {
      terms().agree(resend);
    });

    await run(terms().back);
    await run(() => {
      reply.resolve(Response.json(RECORDED, { status: 201 }));
    });

    expect(terms()).toMatchObject({ asking: false, agreeing: false });
    expect(resend).not.toHaveBeenCalled();
  });
});
