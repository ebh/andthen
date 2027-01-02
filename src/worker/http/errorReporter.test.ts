import { gunzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { errorReporter, selectErrorReporter } from "./errorReporter";

const reportSchema = z.object({
  batch: z.tuple([
    z.object({
      event: z.string(),
      distinct_id: z.string(),
      options: z.unknown(),
      properties: z.object({
        source: z.string(),
        $app_version: z.string(),
        $exception_list: z.tuple([
          z.object({
            type: z.string(),
            value: z.string(),
            stacktrace: z.object({
              frames: z.array(z.object({ function: z.string().optional() })),
            }),
          }),
        ]),
      }),
    }),
  ]),
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function reportOf(error: unknown) {
  const sent: { url: string; body: Buffer }[] = [];
  await errorReporter("phc_test", "version-1", async (url, init) => {
    sent.push({ url, body: Buffer.from(await new Response(init.body).arrayBuffer()) });

    return new Response("{}", { status: 200 });
  })(error);

  return sent.map(({ url, body }) => ({
    url,
    event: reportSchema.parse(JSON.parse(gunzipSync(body).toString())).batch[0],
  }));
}

async function parseStoredStory(): Promise<unknown> {
  return Promise.resolve(z.object({ text: z.number() }).parse({}));
}

describe("errorReporter", () => {
  it("sends one report to PostHog's EU address", async () => {
    const reports = await reportOf(new Error("D1 is down"));

    expect(reports.map(({ url }) => new URL(url).origin)).toStrictEqual([
      "https://eu.i.posthog.com",
    ]);
  });

  it("marks the report as the Worker's, about no person", async () => {
    const [report] = await reportOf(new Error("D1 is down"));

    expect(report?.event).toMatchObject({
      event: "$exception",
      distinct_id: "worker",
      options: { process_person_profile: false },
      properties: { source: "worker", $app_version: "version-1" },
    });
  });

  it("cleans the message", async () => {
    const [report] = await reportOf(new Error("Story abc12 has no passages"));

    expect(report?.event.properties.$exception_list[0].value).toBe("Story [story] has no passages");
  });

  it("names the fields a Zod error found wrong, and no value", async () => {
    const { error } = z
      .object({ text: z.number(), turn: z.object({ version: z.number() }) })
      .safeParse({ text: "Once upon a time", turn: {} });
    const [report] = await reportOf(error);

    expect(report?.event.properties.$exception_list[0].value).toBe(
      "invalid_type at text, invalid_type at turn.version",
    );
  });

  it("keeps a Zod error's name and where it was thrown", async () => {
    const [report] = await reportOf(await parseStoredStory().catch((error: unknown) => error));
    const [exception] = report?.event.properties.$exception_list ?? [];

    expect(exception?.type).toBe("ZodError");
    expect(exception?.stacktrace.frames.map((frame) => frame.function)).toContain(
      "parseStoredStory",
    );
  });

  it("asks once when PostHog fails", async () => {
    const send = vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(new Response("{}", { status: 503 })),
    );
    vi.spyOn(console, "error").mockReturnValue();
    await errorReporter("phc_test", "version-1", send)(new Error("x"));

    expect(send).toHaveBeenCalledOnce();
  });

  it("does not throw when PostHog is out of reach", async () => {
    vi.spyOn(console, "error").mockReturnValue();

    await expect(
      errorReporter("phc_test", "version-1", () => Promise.reject(new Error("offline")))(
        new Error("x"),
      ),
    ).resolves.toBeUndefined();
  });
});

describe("selectErrorReporter", () => {
  it.each([{}, { POSTHOG_PROJECT_TOKEN: "" }])("is null for %o", (env) => {
    expect(selectErrorReporter(env)).toBeNull();
  });

  it.each([{}, { CF_VERSION_METADATA: { id: "version-1" } }])(
    "reports when the environment names a project, with %o",
    async (version) => {
      const send = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(() => Promise.resolve(new Response("{}")));
      await selectErrorReporter({ POSTHOG_PROJECT_TOKEN: "phc_test", ...version })?.(
        new Error("x"),
      );

      expect(send).toHaveBeenCalledOnce();
    },
  );
});
