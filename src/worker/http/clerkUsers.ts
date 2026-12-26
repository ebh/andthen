import { createClerkClient } from "@clerk/backend";
import { z } from "zod";

/** Deletes a Clerk user. True once it is gone, so also when it already was. Never throws. */
export type ClerkUserDeleter = (clerkUserId: string) => Promise<boolean>;

// The key is a Worker secret, so the generated `Env` type does not list it.
const deleterConfigSchema = z.object({ CLERK_SECRET_KEY: z.string().min(1) });

// A request that never reached Clerk fails with no status.
const failureSchema = z.object({ status: z.number().optional().catch(undefined) });

/** The deleter for this `env`, or null when `CLERK_SECRET_KEY` is missing. */
export function selectClerkUserDeleter(env: object): ClerkUserDeleter | null {
  const config = deleterConfigSchema.safeParse(env);
  if (!config.success) {
    return null;
  }

  const { users } = createClerkClient({ secretKey: config.data.CLERK_SECRET_KEY });

  return clerkUserDeleter((clerkUserId) => users.deleteUser(clerkUserId));
}

export function clerkUserDeleter(
  deleteUser: (clerkUserId: string) => Promise<unknown>,
): ClerkUserDeleter {
  return async (clerkUserId) => {
    try {
      await deleteUser(clerkUserId);

      return true;
    } catch (error) {
      const failure = failureSchema.safeParse(error);
      const status = failure.success ? failure.data.status : undefined;
      if (status === 404) {
        return true;
      }
      console.error("Clerk user not deleted", { status: status ?? "none" });

      return false;
    }
  };
}
