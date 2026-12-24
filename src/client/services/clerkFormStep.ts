export type ClerkFormStep = "start" | "password" | "code" | "other";

/** Clerk's web form keeps its step in the address after `#`, because it is set to hash routing. */
export function clerkFormStep(hash: string): ClerkFormStep {
  const path = hash.replace(/^#\/?/, "").replace(/\?.*$/, "");
  if (path === "") {
    return "start";
  }
  if (path === "create") {
    return "password";
  }

  return path === "factor-one" || path === "create/verify-email-address" ? "code" : "other";
}

export function followClerkFormStep(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  window.addEventListener("popstate", listener);

  return () => {
    window.removeEventListener("hashchange", listener);
    window.removeEventListener("popstate", listener);
  };
}

export function currentClerkFormStep(): ClerkFormStep {
  return clerkFormStep(window.location.hash);
}
