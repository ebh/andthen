import { ApiError, type AppContext } from "../http/http";
import { resolveMe, type MeDeps } from "../http/me";

/** Refuses with `suggestion_consent_missing` until the user has agreed to send story text to the AI. */
export async function requireSuggestionConsent(c: AppContext, deps: MeDeps): Promise<void> {
  const me = await resolveMe(c, deps);
  if (me === null || me.suggestionConsentAt === null) {
    throw new ApiError("suggestion_consent_missing");
  }
}
