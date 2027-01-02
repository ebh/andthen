import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { healthResponseSchema } from "../shared/api";
import { app } from "./app";
import { createTestEnv, type TestEnv } from "./testing/testEnv";

describe("GET /api/health", () => {
  let testEnv: TestEnv;

  beforeAll(async () => {
    testEnv = await createTestEnv();
  });

  afterAll(async () => {
    await testEnv.dispose();
  });

  it("answers ok once D1 responds", async () => {
    const response = await app.request("/api/health", {}, testEnv.env);

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ status: "ok" });
  });

  it("runs against a D1 with the migrations applied", async () => {
    const tables = await testEnv.env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY name",
    ).all();

    expect(tables.results).toEqual([
      { name: "blocks" },
      { name: "deleted_clerk_users" },
      { name: "device_tokens" },
      { name: "handovers" },
      { name: "legal_document_acceptances" },
      { name: "participants" },
      { name: "passages" },
      { name: "push_subscriptions" },
      { name: "reports" },
      { name: "store_app_push_tokens" },
      { name: "stories" },
      { name: "suggestion_requests" },
      { name: "users" },
    ]);
  });
});
