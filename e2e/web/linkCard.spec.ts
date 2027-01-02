// What a chat app's crawler gets: it reads the HTML the Worker serves and never runs the app. Only
// the real build shows which paths the asset settings send to the Worker.
import { expect } from "@playwright/test";

import { apiWriter, test } from "./writers.ts";

// A preview crawler asks for a page the way any plain HTTP client does.
const CRAWLER = { headers: { "User-Agent": "facebookexternalhit/1.1", Accept: "*/*" } };

test("a story's link gives a crawler a card, with a stranger's words as text", async ({
  names,
  request,
}) => {
  const storyId = await apiWriter().start(`The "lake" <went> & $' missing.`, `${names.ana} "<b>'&`);

  const response = await request.get(`/${storyId}`, CRAWLER);

  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/html");
  expect(response.headers()["etag"]).toBeUndefined();
  const page = await response.text();
  expect(page).toContain(
    'property="og:title" content="The &quot;lake&quot; &lt;went&gt; &amp; $&#39; missing."',
  );
  expect(page).toContain(
    `content="${names.ana} &quot;&lt;b&gt;&#39;&amp; started a story. Help write what happens next."`,
  );
  expect(page).toContain('<div id="root"></div>');

  const image = /property="og:image" content="([^"]+)"/.exec(page)?.[1] ?? "";
  const picture = await request.get(image);
  expect(picture.headers()["content-type"]).toBe("image/png");
  const png = await picture.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);

  // The other spellings of the address, and a browser asking again with the shell's tag.
  const shellTag = (await request.get("/")).headers()["etag"] ?? "";
  const again = await request.get(`/${storyId.toUpperCase()}/?from=chat`, {
    headers: { "If-None-Match": shellTag },
  });
  expect(again.status()).toBe(200);
  expect(await again.text()).toContain("&lt;went&gt;");
});

// `legal` is a story ID as well as the folder of the legal pages.
for (const path of ["/zzzzz", "/legal"]) {
  test(`${path}, which is no story, gets the generic card`, async ({ request }) => {
    const page = await (await request.get(path, CRAWLER)).text();

    expect(page).toContain('property="og:title" content="And then…"');
    expect(page).not.toContain("started a story");
  });
}

for (const { path, status, type } of [
  { path: "/", status: 200, type: "text/html" },
  { path: "/api", status: 200, type: "text/html" },
  { path: "/change-name", status: 200, type: "text/html" },
  { path: "/new-story", status: 200, type: "text/html" },
  { path: "/settings", status: 200, type: "text/html" },
  { path: "/sign-in", status: 200, type: "text/html" },
  { path: "/ab3de/nothing", status: 200, type: "text/html" },
  { path: "/legal/privacy-policy", status: 200, type: "text/html" },
  { path: "/docs/support", status: 200, type: "text/html" },
  { path: "/.well-known/apple-app-site-association", status: 200, type: "application/json" },
  { path: "/sw.js", status: 200, type: "text/javascript" },
  { path: "/manifest.json", status: 200, type: "application/json" },
  { path: "/icon.svg", status: 200, type: "image/svg+xml" },
  { path: "/favicon.ico", status: 200, type: "image/" },
  { path: "/support", status: 301, type: "" },
  { path: "/delete-account", status: 301, type: "" },
]) {
  test(`${path} is served as a file, with no card`, async ({ request }) => {
    const response = await request.get(path, { maxRedirects: 0 });

    expect(response.status()).toBe(status);
    expect(response.headers()["content-type"] ?? "").toContain(type);
    expect(await response.text()).not.toContain("og:title");
  });
}
