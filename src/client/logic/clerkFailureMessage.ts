import { z } from "zod";

// Clerk reports one failure as a code, or several as `errors` that each carry one. Its API errors
// and its own runtime errors both fit this shape. `meta.paramName` names the field at fault.
const clerkFailureSchema = z.object({
  code: z.string().optional(),
  errors: z
    .array(
      z.object({
        code: z.string().optional(),
        meta: z.object({ paramName: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

const MESSAGES = new Map([
  ["form_code_incorrect", "That code isn’t right. Check it and try again."],
  ["form_password_incorrect", "That password isn’t right. Check it and try again."],
  ["form_password_pwned", "That password has appeared in a data breach. Choose a different one."],
  [
    "form_password_not_strong_enough",
    "That password is too easy to guess. Choose a different one.",
  ],
  ["form_password_validation_failed", "That password isn’t accepted. Choose a different one."],
  ["form_password_size_in_bytes_exceeded", "That password is too long. Choose a shorter one."],
  ["form_identifier_exists", "That email address already has an account. Sign in with it instead."],
  ["too_many_requests", "Too many attempts. Wait a moment, then try again."],
  // The Clerk instance locks an account for an hour.
  ["user_locked", "This account is locked after too many wrong tries. Try again in an hour."],
  ["network_error", "Couldn’t reach the sign-in service. Try again."],
]);

// Clerk raises this one code for any field, so the field decides what to say.
const FORMAT_INVALID = "form_param_format_invalid";
const FORMAT_INVALID_MESSAGES = new Map([
  ["email_address", "That email address doesn’t look right. Check it and try again."],
  ["identifier", "That email address doesn’t look right. Check it and try again."],
  ["code", "That code doesn’t look right. Check it and try again."],
]);

/**
 * Our own sentence for a failure Clerk reported, chosen by its code. Clerk's text is not in our
 * voice, so a code with no sentence here gets `fallback`.
 */
export function clerkFailureMessage(failure: unknown, fallback: string): string {
  const parsed = clerkFailureSchema.safeParse(failure);
  if (!parsed.success) {
    return fallback;
  }

  const entries = [{ code: parsed.data.code }, ...(parsed.data.errors ?? [])];
  for (const entry of entries) {
    const message = messageFor(entry);
    if (message !== undefined) {
      return message;
    }
  }

  return fallback;
}

/** Every code a Clerk failure carries, at its top level or in its `errors`. */
export function clerkFailureCodes(failure: unknown): string[] {
  const parsed = clerkFailureSchema.safeParse(failure);
  if (!parsed.success) {
    return [];
  }

  const codes = [parsed.data.code, ...(parsed.data.errors ?? []).map((entry) => entry.code)];

  return codes.filter((code) => code !== undefined);
}

/** Whether a failure is about what was typed: Clerk starts those codes with `form_`. */
export function blamesInput(failure: unknown): boolean {
  return clerkFailureCodes(failure).some((code) => code.startsWith("form_"));
}

function messageFor(entry: {
  code?: string | undefined;
  meta?: { paramName?: string | undefined } | undefined;
}) {
  if (entry.code === undefined) {
    return undefined;
  }
  if (entry.code === FORMAT_INVALID) {
    return FORMAT_INVALID_MESSAGES.get(entry.meta?.paramName ?? "");
  }

  return MESSAGES.get(entry.code);
}
