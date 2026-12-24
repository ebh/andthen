import { useLocalSearchParams } from "expo-router";

import { afterSignIn } from "../logic/signInPath";
import { storyAfterSignIn } from "../services/storyAfterSignIn";

/** Where the sign-in page goes once someone has signed in: the story they came from, or home. */
export function useAfterSignIn(): ReturnType<typeof afterSignIn> {
  return afterSignIn(useLocalSearchParams()["from"], storyAfterSignIn.read());
}
