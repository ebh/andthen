import { MAX_PARTICIPANTS } from "../../shared/validation";
import type { ParticipantRow } from "../db/rows";

export type RejoinRefusal = "not_participant" | "already_joined" | "story_full";

export interface RejoinFacts<Participant> {
  /** The requesting user's row in the story, or undefined when they were never in it. */
  participant: Participant | undefined;
  activeWriterCount: number;
}

/**
 * Why a rejoin is refused before anything is written. The order is not_participant,
 * already_joined, story_full. A null refusal carries the participant who may rejoin.
 */
export function rejoinRefusalBeforeWrite<Participant extends Pick<ParticipantRow, "leftAt">>({
  participant,
  activeWriterCount,
}: RejoinFacts<Participant>):
  | { refusal: RejoinRefusal }
  | { refusal: null; participant: Participant } {
  if (participant === undefined) {
    return { refusal: "not_participant" };
  }
  if (participant.leftAt === null) {
    return { refusal: "already_joined" };
  }
  if (activeWriterCount >= MAX_PARTICIPANTS) {
    return { refusal: "story_full" };
  }

  return { refusal: null, participant };
}
