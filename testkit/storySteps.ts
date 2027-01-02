import { z } from "zod";

import {
  createLegalDocumentAcceptanceResponseSchema,
  createPassageResponseSchema,
  createStoryResponseSchema,
  joinResponseSchema,
  storyViewSchema,
  type CreateLegalDocumentAcceptanceRequest,
  type CreatePassageRequest,
  type CreateStoryRequest,
  type JoinRequest,
  type SkipRequest,
  type StoryView,
} from "../src/shared/api.ts";
import { COPYRIGHT_TERMS_ID, currentVersion } from "../src/shared/legalDocuments.ts";

// This module runs under Vitest, Playwright and Maestro's JavaScript engine, so it imports none of
// them and uses only what every engine has: `Request`, `Response`, JSON and Promises. Maestro has
// the first two as shims (`e2e/store-app/entries/`).

/** Sends a request to a story server and returns its answer. The transport decides who is asking. */
export type Transport = (request: Request) => Promise<Response>;

export interface StoryStepsOptions {
  /** The server's origin, with no path: `http://localhost:8787`. */
  origin: string;
  send: Transport;
}

export interface StorySteps {
  /** Accepts the current terms of service, which starting, joining and writing need. */
  acceptTerms: () => Promise<void>;
  /**
   * Starts a story and returns its ID, accepting the terms of service and the copyright terms first.
   * `displayName` is the name in this story. A user with a default name may leave it out.
   */
  start: (opening: string, displayName?: string) => Promise<string>;
  /** As `start`, for joining a story: returns the new participant's ID. */
  join: (storyId: string, displayName?: string) => Promise<string>;
  read: (storyId: string) => Promise<StoryView>;
  /** Adds a passage at the turn version the story shows now, and returns the passage's ID. */
  write: (storyId: string, text: string, startsParagraph?: boolean) => Promise<string>;
  /** Skips the turn holder, at the turn version the story shows now. */
  skip: (storyId: string) => Promise<void>;
  leave: (storyId: string) => Promise<void>;
}

/**
 * The story steps as one client: each builds its request, sends it through `send`, checks the
 * status and parses the answer with its schema in `src/shared/api.ts`. A step throws when the
 * server answers with another status than the one the route documents (`docs/api.md`).
 */
export function storySteps({ origin, send }: StoryStepsOptions): StorySteps {
  async function call(request: Request, expectedStatus: number): Promise<unknown> {
    const response = await send(request);
    const text = await response.text();
    if (response.status !== expectedStatus) {
      const { method, url } = request;
      throw new Error(
        `${method} ${url.slice(origin.length)} answered ${String(response.status)}, expected ${String(expectedStatus)}: ${text}`,
      );
    }
    if (text === "") {
      return null;
    }
    const parsed: unknown = JSON.parse(text);

    return parsed;
  }

  const get = (path: string, expectedStatus: number): Promise<unknown> =>
    call(new Request(`${origin}${path}`, { method: "GET" }), expectedStatus);

  const post = (path: string, expectedStatus: number, body: unknown): Promise<unknown> =>
    call(
      new Request(`${origin}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      expectedStatus,
    );

  const read = async (storyId: string): Promise<StoryView> =>
    storyViewSchema.parse(await get(`/api/stories/${storyId}`, 200));

  const acceptTerms = async (): Promise<void> => {
    const body: CreateLegalDocumentAcceptanceRequest = {
      legalDocumentId: "terms-of-service",
      version: currentVersion("terms-of-service").version,
    };
    createLegalDocumentAcceptanceResponseSchema.parse(
      await post("/api/users/me/legal-document-acceptances", 201, body),
    );
  };

  const copyrightTermsVersion = currentVersion(COPYRIGHT_TERMS_ID).version;

  return {
    acceptTerms,
    read,

    start: async (opening, displayName) => {
      await acceptTerms();
      const body: CreateStoryRequest = {
        copyrightTermsVersion,
        ...(displayName !== undefined && { displayName }),
        opening,
      };

      return createStoryResponseSchema.parse(await post("/api/stories", 201, body)).storyId;
    },

    join: async (storyId, displayName) => {
      await acceptTerms();
      const body: JoinRequest = {
        copyrightTermsVersion,
        ...(displayName !== undefined && { displayName }),
      };

      return joinResponseSchema.parse(await post(`/api/stories/${storyId}/participants`, 201, body))
        .participantId;
    },

    write: async (storyId, text, startsParagraph = false) => {
      const { turn } = await read(storyId);
      const body: CreatePassageRequest = { text, turnVersion: turn.version, startsParagraph };

      return createPassageResponseSchema.parse(
        await post(`/api/stories/${storyId}/passages`, 201, body),
      ).passageId;
    },

    skip: async (storyId) => {
      const { turn } = await read(storyId);
      const body: SkipRequest = { turnVersion: turn.version };
      z.null().parse(await post(`/api/stories/${storyId}/skip`, 204, body));
    },

    leave: async (storyId) => {
      z.null().parse(await post(`/api/stories/${storyId}/leave`, 204, {}));
    },
  };
}
