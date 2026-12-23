import { expect, it } from "vitest";

import { isPrecachedFile } from "./precachedFile";

const SCRIPT = "/_expo/static/js/web/entry-0123.js";

it.each([
  { title: "a script", path: SCRIPT, status: 200, type: "text/javascript", kept: true },
  { title: "the app's page", path: "/index.html", status: 200, type: "text/html", kept: true },
  { title: "a page as a script", path: SCRIPT, status: 200, type: "text/html", kept: false },
  {
    title: "a page with a charset",
    path: SCRIPT,
    status: 200,
    type: "text/html; a=b",
    kept: false,
  },
  { title: "a missing file", path: "/icon.svg", status: 404, type: "image/svg+xml", kept: false },
  { title: "the first failing status", path: SCRIPT, status: 400, type: "text/plain", kept: false },
  { title: "a server that fails", path: SCRIPT, status: 503, type: "text/plain", kept: false },
])("keeps $title: $kept", ({ path, status, type, kept }) => {
  const response = new Response("", { status, headers: { "content-type": type } });

  expect(isPrecachedFile(path, response)).toBe(kept);
});

it("keeps a file whose type the server left out", () => {
  expect(isPrecachedFile(SCRIPT, new Response(null, { status: 200 }))).toBe(true);
});
