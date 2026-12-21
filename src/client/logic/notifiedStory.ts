import { z } from "zod";

import { storyIdSchema } from "../../shared/api";

const notificationDataSchema = z.object({ storyId: storyIdSchema });

/**
 * The page a tapped "your turn" notification opens: the story it carries. Anything else, such as
 * data with no story or an ID that is not one, opens nothing, so a tap can only reach a story.
 */
export function notifiedStoryPath(data: unknown): string | undefined {
  const parsed = notificationDataSchema.safeParse(data);

  return parsed.success ? `/${parsed.data.storyId}` : undefined;
}
