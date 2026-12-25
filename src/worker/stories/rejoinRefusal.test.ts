import { describe, expect, it } from "vitest";

import { MAX_PARTICIPANTS } from "../../shared/validation";
import { rejoinRefusalBeforeWrite } from "./rejoinRefusal";

// Pins the order of the rejoin refusals, and that only a leaver with a place free is handed on.
describe("rejoinRefusalBeforeWrite", () => {
  const LEFT = { leftAt: 0 };
  const ACTIVE = { leftAt: null };
  const ROOM_LEFT = MAX_PARTICIPANTS - 1;

  it.each([
    ["a leaver and one place left", LEFT, ROOM_LEFT, { refusal: null, participant: LEFT }],
    ["a leaver and a full story", LEFT, MAX_PARTICIPANTS, { refusal: "story_full" }],
    ["a leaver and a story over the cap", LEFT, MAX_PARTICIPANTS + 1, { refusal: "story_full" }],
    ["a stranger", undefined, ROOM_LEFT, { refusal: "not_participant" }],
    ["a stranger and a full story", undefined, MAX_PARTICIPANTS, { refusal: "not_participant" }],
    ["someone in the story", ACTIVE, ROOM_LEFT, { refusal: "already_joined" }],
    ["someone in a full story", ACTIVE, MAX_PARTICIPANTS, { refusal: "already_joined" }],
  ])("with %s answers as expected", (_case, participant, activeWriterCount, expected) => {
    expect(rejoinRefusalBeforeWrite({ participant, activeWriterCount })).toEqual(expected);
  });
});
