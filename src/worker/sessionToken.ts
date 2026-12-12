import { verifyToken } from "@clerk/backend";
import { z } from "zod";

export type SessionVerdict =
  | { type: "valid"; clerkUserId: string }
  /** `reason` is for the server log only; it never reaches the client. */
  | { type: "rejected"; reason: string };

export interface SessionRequest {
  /** The origin the request was made to. */
  origin: string;
  /** Whether the request carries the store app's `X-Device-Token` header. */
  fromStoreApp: boolean;
}

/** Checks one session token against the request it came with. Never throws. */
export type SessionVerifier = (token: string, request: SessionRequest) => Promise<SessionVerdict>;

// Clerk's `verifyToken` rejects a token with no `azp` whenever `authorizedParties` is set, but
// Clerk leaves `azp` out of tokens issued to native apps. So the origin check is ours: `azp`, when
// present, must equal the request's origin, and a token without it is for store apps only.
const claimsSchema = z.object({
  sub: z.string().min(1),
  azp: z.string().optional(),
});

/**
 * A verifier for this request's bindings. It checks the signature against `CLERK_JWT_KEY`, so it
 * makes no network call. A token with an `azp` claim must match the request's origin. A token
 * without one is accepted only from a store app.
 */
export function selectSessionVerifier(env: { CLERK_JWT_KEY: string }): SessionVerifier {
  return async (token, { origin, fromStoreApp }) => {
    try {
      const claims = claimsSchema.parse(await verifyToken(token, { jwtKey: env.CLERK_JWT_KEY }));
      if (claims.azp === undefined ? !fromStoreApp : claims.azp !== origin) {
        return { type: "rejected", reason: rejectionOfAuthorizedParty(claims.azp, origin) };
      }

      return { type: "valid", clerkUserId: claims.sub };
    } catch (error) {
      return { type: "rejected", reason: String(error) };
    }
  };
}

function rejectionOfAuthorizedParty(azp: string | undefined, origin: string): string {
  return azp === undefined
    ? "Token has no azp claim and the request is not from a store app"
    : `Token azp ${azp} is not the request origin ${origin}`;
}
