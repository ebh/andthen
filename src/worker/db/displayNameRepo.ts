/**
 * The SQL for names. A participant holds the display name shown in their story, and no other user
 * in that story may have the same one, a leaver included. A user holds the default name, which is
 * only filled in for them next time.
 *
 * A rename leaves the turn version alone, so the version guard can't tell a write that another one
 * gave its name away. Each write that gives a name tests that it is free itself.
 */
import type { NewDisplayName, NewParticipant } from "./typeSchemas";
import type { Db } from "./storyRepo";

// A deleted user has no name. Every query that reads one for a story takes it from here.
export function shownName(participants: string, users: string): string {
  return `CASE WHEN ${users}.deleted_at IS NULL THEN ${participants}.display_name
    ELSE 'Deleted user' END`;
}

/** Whether nobody else in the story `storyId` names has a key. Binds the user's ID, then the key. */
export function nameIsFree(storyId: string): string {
  return `NOT EXISTS (
    SELECT 1 FROM participants other
    WHERE other.story_id = ${storyId} AND other.user_id <> ? AND other.display_name_key = ?)`;
}

const PARTICIPANT_WRITTEN = "EXISTS (SELECT 1 FROM participants WHERE id = ?)";

/**
 * What a name given in one story does to the others, once `participant`, who has it there, is
 * written: nothing, or what `useDisplayNameIn` says. A user with no default name always takes it
 * as theirs.
 */
export function carryNameFromStory(
  db: Db,
  participant: NewParticipant,
  { displayName, displayNameKey, useDisplayNameIn }: NewDisplayName,
): D1PreparedStatement[] {
  const { id, userId } = participant;
  if (useDisplayNameIn === "this_story") {
    return [
      db
        .prepare(
          `UPDATE users SET display_name = ?, display_name_key = ?
           WHERE id = ? AND display_name IS NULL AND ${PARTICIPANT_WRITTEN}`,
        )
        .bind(displayName, displayNameKey, userId, id),
    ];
  }

  return changeDefaultName(
    db,
    userId,
    { displayName, displayNameKey, useDisplayNameIn },
    PARTICIPANT_WRITTEN,
    id,
  );
}

/**
 * Changes a user's default name and, for `all_stories`, their name in each story where nobody else
 * has it. Each statement runs only under `condition`, a test that binds `conditionValue`.
 */
export function changeDefaultName(
  db: Db,
  userId: string,
  { displayName, displayNameKey, useDisplayNameIn }: NewDisplayName,
  condition: string,
  conditionValue: string,
): D1PreparedStatement[] {
  return [
    ...(useDisplayNameIn === "all_stories"
      ? [
          db
            .prepare(
              `UPDATE participants SET display_name = ?, display_name_key = ?
               WHERE user_id = ? AND ${nameIsFree("participants.story_id")} AND ${condition}`,
            )
            .bind(displayName, displayNameKey, userId, userId, displayNameKey, conditionValue),
        ]
      : []),
    db
      .prepare(
        `UPDATE users SET display_name = ?, display_name_key = ? WHERE id = ? AND ${condition}`,
      )
      .bind(displayName, displayNameKey, userId, conditionValue),
  ];
}
