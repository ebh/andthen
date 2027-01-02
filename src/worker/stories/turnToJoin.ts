import { resolveTurn, withoutReservation, type TurnState } from "../../shared/turnOrder";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import type { LoadedStory } from "../db/typeSchemas";

export interface TurnToJoin {
  /** The turn to join or rejoin. */
  state: TurnState;
  /** The places that writers hold, and the one reserved for somebody else. */
  placesTaken: number;
  /** How many writers the story may have already, for the write to test again. */
  placeLimit: number;
}

/**
 * The turn as it stands for a user about to join or rejoin. Whoever reserved it and then joins
 * without a passage gives it up first, and joins as anyone does. The join makes the new version.
 */
export function turnToJoin(
  loaded: LoadedStory,
  userId: string | undefined,
  now: number,
): TurnToJoin {
  const { state: current } = resolveTurn(loaded.state, now);
  const state = loaded.story.reservedUserId === userId ? withoutReservation(current, now) : current;
  const reservedPlaces = state.reservation === null ? 0 : 1;

  return {
    state,
    placesTaken: loaded.activeParticipants.length + reservedPlaces,
    placeLimit: MAX_PARTICIPANTS - reservedPlaces,
  };
}
