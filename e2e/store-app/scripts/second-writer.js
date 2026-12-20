// Acts as another writer through the Worker's API, so a flow needs only one device.
// Env: API_ORIGIN, API_LEVEL, ACTION (start | join | write), DEVICE_TOKEN, and per action
// NAME and TEXT (start: sets output.startedStoryId), STORY_ID and NAME (join), or STORY_ID and
// TEXT (write). Throws on any non-2xx answer, which fails the flow.
const headers = {
  "Content-Type": "application/json",
  "X-Device-Token": DEVICE_TOKEN,
  "X-Api-Level": API_LEVEL,
};

function call(method, path, body) {
  const response = http.request(API_ORIGIN + "/api/stories" + path, {
    method: method,
    headers: headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(method + " " + path + " failed: " + response.status + " " + response.body);
  }
  return response.body === "" ? null : JSON.parse(response.body);
}

if (ACTION === "start") {
  output.startedStoryId = call("POST", "", { displayName: NAME, opening: TEXT }).storyId;
} else if (ACTION === "join") {
  call("POST", "/" + STORY_ID + "/participants", { displayName: NAME });
} else if (ACTION === "write") {
  const story = call("GET", "/" + STORY_ID);
  call("POST", "/" + STORY_ID + "/passages", {
    text: TEXT,
    turnVersion: story.turn.version,
    startsParagraph: false,
  });
} else {
  throw new Error("Unknown ACTION " + ACTION);
}
