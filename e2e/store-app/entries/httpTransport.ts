import type { Transport } from "../../../testkit/storySteps.ts";

// Maestro's engine has no `Request` or `Response`, which the story steps use. These stand-ins
// carry only what the steps and the transport below read, and are installed only where the engine
// has none, so a real `Request` is never replaced.

class MaestroRequest {
  readonly headers: Map<string, string>;
  readonly method: string;
  readonly url: string;
  private readonly body: string;

  constructor(
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) {
    this.url = url;
    this.method = init.method ?? "GET";
    this.headers = new Map(Object.entries(init.headers ?? {}));
    this.body = init.body ?? "";
  }

  text(): Promise<string> {
    return Promise.resolve(this.body);
  }
}

class MaestroResponse {
  readonly status: number;
  private readonly body: string;

  constructor(body: string | null, init: { status: number }) {
    this.status = init.status;
    this.body = body ?? "";
  }

  text(): Promise<string> {
    return Promise.resolve(this.body);
  }
}

export function installRequestAndResponse(): void {
  if (typeof Request === "undefined") {
    Reflect.set(globalThis, "Request", MaestroRequest);
  }
  if (typeof Response === "undefined") {
    Reflect.set(globalThis, "Response", MaestroResponse);
  }
}

/** Sends each request through Maestro's `http`, with `identity` added as headers. */
export function maestroTransport(identity: Record<string, string>): Transport {
  return async (request) => {
    const body = await request.text();
    const answer = http.request(request.url, {
      method: request.method,
      headers: { ...Object.fromEntries(request.headers), ...identity },
      ...(body === "" ? {} : { body }),
    });

    // A real `Response` refuses a body with a 204, so an empty answer is no body.
    return new Response(answer.body === "" ? null : answer.body, { status: answer.status });
  };
}
