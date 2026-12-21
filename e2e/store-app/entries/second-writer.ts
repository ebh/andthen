// Acts as another writer through the Worker's API, so a flow needs only one device.
// Env: API_ORIGIN, API_LEVEL, ACTION (start | join | write), DEVICE_TOKEN, and per action
// NAME and TEXT (start: sets output.startedStoryId), STORY_ID and NAME (join), or STORY_ID and
// TEXT (write). Throws on any non-2xx answer, which fails the flow.

import { createStoryResponseSchema, storyViewSchema } from "../../../src/shared/api.ts";

declare const API_ORIGIN: string;
declare const API_LEVEL: string;
declare const ACTION: string;
declare const DEVICE_TOKEN: string;
declare const NAME: string;
declare const TEXT: string;
declare const STORY_ID: string;

const headers = {
  "Content-Type": "application/json",
  "X-Device-Token": DEVICE_TOKEN,
  "X-Api-Level": API_LEVEL,
};

function call(method: string, path: string, body?: unknown): unknown {
  const response = http.request(`${API_ORIGIN}/api/stories${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path} failed: ${String(response.status)} ${response.body}`);
  }
  const parsed: unknown = response.body === "" ? null : JSON.parse(response.body);

  return parsed;
}

if (ACTION === "start") {
  const created = createStoryResponseSchema.parse(
    call("POST", "", { displayName: NAME, opening: TEXT }),
  );
  output["startedStoryId"] = created.storyId;
} else if (ACTION === "join") {
  call("POST", `/${STORY_ID}/participants`, { displayName: NAME });
} else if (ACTION === "write") {
  const story = storyViewSchema.parse(call("GET", `/${STORY_ID}`));
  call("POST", `/${STORY_ID}/passages`, {
    text: TEXT,
    turnVersion: story.turn.version,
    startsParagraph: false,
  });
} else {
  throw new Error(`Unknown ACTION ${ACTION}`);
}
