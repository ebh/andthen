import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

import { announce } from "../platform/platformAnnounce";
import { setSessionSource } from "../services/sessionToken";

// Every test starts as an anonymous page load whose Clerk has loaded, so no API call waits for it.
beforeEach(() => {
  setSessionSource(null);
  setSessionSource({ isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) });
  // What an earlier test announced would make the same words count as a repeat.
  announce("");
});

afterEach(() => {
  cleanup();
});
