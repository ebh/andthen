// What Maestro's JavaScript engine (GraalJS) gives a script. It has no `fetch`, `Request` or
// `Response`: a script reaches the network through the synchronous `http` object.

declare const http: {
  request: (
    url: string,
    options: { method: string; headers: Record<string, string>; body?: string },
  ) => { ok: boolean; status: number; body: string };
};

/** The values a script leaves for the flow's later steps, as `${output.name}`. */
declare const output: Record<string, string>;
