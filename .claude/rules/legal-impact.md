---
paths:
  - "migrations/**"
  - "src/worker/db/**"
  - "src/worker/http/cookies.ts"
  - "src/worker/http/sessionToken.ts"
  - "src/worker/suggestions/**"
  - "src/worker/push/push.ts"
  - "src/worker/push/turnPush.ts"
  - "src/worker/push/turnNotification.ts"
  - "src/client/services/sessionToken.ts"
  - "src/shared/api.ts"
  - "wrangler.jsonc"
  - "package.json"
  - "app.json"
  - "app.config.ts"
  - "src/worker/routes/**"
  - "src/worker/stories/storyView.ts"
  - "src/worker/stories/storySummaries.ts"
  - "src/worker/http/http.ts"
  - "eas.json"
  - "public/index.html"
---

# Legal impact rules

The legal documents describe what the app does. These files decide what it stores, sends and loads, so a change here can make a document false. `legal-documents.md` says how to change one.

- **A change to what kind of data is stored, how long, who receives it or which third party handles it affects the privacy policy.** Examples: a new kind of data in a column or table, a new cookie or stored token, a deletion or retention change, a new dependency that loads on a page, a new `wrangler.jsonc` binding, a new kind of content sent to the AI or in a push.
  - So does a change to who can see stored data, such as a name shown in every story instead of one.
  - So does a migration that changes or links data people gave under an earlier version, because the older text no longer describes it.
  - A change inside a category the policy already describes does not. Examples: a different length, limit or field, a different payload within the same kind of content, a different storage mechanism. The policy is written at category level (`legal-documents.md`), so it stays true.
  - When unsure, test it: would a reader of the current policy be misled about what is stored, who gets it, why or for how long? If so, it is a new version.
- **A change to posting, reporting or who may use the app affects the terms of service.** Examples: a new way to post, a report or moderation path, the minimum age.
  - So does a change to how andthen.page uses what people write: a new purpose, or a new kind of recipient for display names or passages. Examples: showing passages to people outside the story, using them for advertising or to train a model, or sending them to a kind of recipient the licence does not name. Sending them to a named kind for a new purpose counts too.
  - A new service inside a kind the licence already names does not affect the terms. Examples: another service for hosting, turn notifications, AI suggestions, or delivering and updating the app, or a different payload for the same purpose. The terms are written at category level (`legal-documents.md`), so they stay true. The privacy policy rule above still applies, because a new third party that handles data is a policy change.
  - When unsure, test it: would a reader of the current terms be misled about what we may do with their content, or who may receive it? If so, it is a new version.
- **A change to how passages may be used between writers or by readers affects the copyright terms.** Examples: a new kind of contribution, or a new way passages are shown to people. Sending content out of the app is a terms of service change, covered above.
- **The pull request adds a new version of each affected document, or says in its description why none is needed.** A reviewer cannot see a document gone false in the diff, so the description carries the decision.
