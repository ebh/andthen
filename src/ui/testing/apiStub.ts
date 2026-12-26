import { vi } from "vitest";

import { jsonResponse } from "../../client/testing/testFixtures";

type Route = "stories" | "create" | "me" | "delete";
type Reply = Response | Promise<Response>;

/**
 * Stubs `fetch` for a user's stories and what is held of them. Each route answers its queued replies
 * in order, and then as for someone with nothing to list and nothing held.
 */
export function stubApi() {
  const queued: { [route in Route]: Reply[] } = { stories: [], create: [], me: [], delete: [] };
  const sent: { route: Route; url: string }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const route = routeOf(url, init?.method);
    sent.push({ route, url });

    return Promise.resolve(queued[route].shift() ?? UNQUEUED[route]());
  });

  return {
    queue: (route: Route, ...replies: Reply[]) => {
      queued[route].push(...replies);
    },
    sent: (route: Route) => sent.filter((request) => request.route === route),
  };
}

const noStories = () => jsonResponse(200, { stories: [], nextCursor: null });

const UNQUEUED: { [route in Route]: () => Response } = {
  stories: noStories,
  create: noStories,
  me: () => jsonResponse(200, { displayName: null, holdsData: false, suggestionConsent: false }),
  delete: () => new Response(null, { status: 204 }),
};

function routeOf(url: string, method: string | undefined): Route {
  if (url === "/api/users/me") {
    return method === "DELETE" ? "delete" : "me";
  }

  return method === "POST" ? "create" : "stories";
}
