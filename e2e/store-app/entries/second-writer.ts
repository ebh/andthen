// Acts as another writer through the Worker's API, so a flow needs only one device.
// Env: API_ORIGIN, API_LEVEL, ACTION (start | join | write | skip | leave), DEVICE_TOKEN, and per
// action NAME and TEXT (start: sets output.startedStoryId), STORY_ID and NAME (join), STORY_ID and
// TEXT (write), or STORY_ID (skip, leave). The steps are the ones the integration and Playwright
// tests use (testkit/storySteps.ts).
//
// The steps are asynchronous and Maestro's engine runs them after the script returns, so a failure
// cannot throw into the flow. It sets output.secondWriterError ("" on success) and logs it, and
// subflows/second-writer.yaml asserts that it is empty.

import { storySteps } from "../../../testkit/storySteps.ts";
import { installRequestAndResponse, maestroTransport } from "./httpTransport.ts";

declare const API_ORIGIN: string;
declare const API_LEVEL: string;
declare const ACTION: string;
declare const DEVICE_TOKEN: string;
declare const NAME: string;
declare const TEXT: string;
declare const STORY_ID: string;

installRequestAndResponse();
const steps = storySteps({
  origin: API_ORIGIN,
  send: maestroTransport({ "X-Device-Token": DEVICE_TOKEN, "X-Api-Level": API_LEVEL }),
});

async function act(): Promise<void> {
  switch (ACTION) {
    case "start":
      output["startedStoryId"] = await steps.start(TEXT, NAME);
      break;
    case "join":
      await steps.join(STORY_ID, NAME);
      break;
    case "write":
      await steps.write(STORY_ID, TEXT);
      break;
    case "skip":
      await steps.skip(STORY_ID);
      break;
    case "leave":
      await steps.leave(STORY_ID);
      break;
    default:
      throw new Error(`Unknown ACTION ${ACTION}`);
  }
}

output["secondWriterError"] = "";
act().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  output["secondWriterError"] = message;
  console.log(`second writer failed: ${message}`);
});
