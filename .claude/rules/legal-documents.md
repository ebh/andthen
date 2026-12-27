---
paths:
  - "legal/**"
  - "src/shared/legalDocuments.ts"
  - "help-docs/**"
---

# Legal document rules

The legal documents live in `legal/`; `src/shared/legalDocuments.ts` registers them. Help docs live in `help-docs/` and are served at `/docs/<name>`. `docs/domain.md` ("Legal documents") defines the words.

## What a good legal document is

Every legal document has these four properties, whether or not people have to accept it. When two clash, the higher one wins.

1. **True and complete.** Everything it says is true, and it leaves out nothing that matters to the reader. A vague sentence that never goes out of date fails this.
2. **Fair and clear.** It is not one-sided, nothing in it surprises the reader later, and an ordinary reader understands it.
3. **Protective of andthen.page,** in the way that document can be:
   - The terms of service set the rules and limit what we are responsible for.
   - The privacy policy is accurate, and promises only what we will do.
   - The copyright terms keep us out of disputes between writers.
4. **Stable.** It changes only when something the reader would care about changes.

## What goes where

Run this test on every claim in every sentence you add or change, whatever a plan or an issue asks for. Split a sentence whose claims get different answers. **If the thing it describes changed, would the person's rights or obligations, or what happens to their information or writing, be different?**

- **Yes:** it goes in the legal document. Examples: a new kind of data, the kind of company that receives it, how long it is kept, the minimum age.
- **No, but the reader would care:** it stays in the legal document. Examples: who we are, how to complain, that a suggestion can be wrong.
- **No, only the steps would differ:** it goes in a help doc. Examples: which page a control is on, what a button says, the order of the steps.
- **No, and the reader would not notice:** leave it out. Examples: a field name, a storage mechanism, an internal ID.

The privacy policy and the terms of service name kinds of recipient, not companies, so that a new company of a named kind needs no new version. In the privacy policy:

- Say what each kind of company does for us and what it gets, such as "Our email providers deliver and hold your messages". "Our partners" says too little.
- **Name the company that runs the AI,** because App Review asks an app to say who text for a third-party AI is sent to. The consent screen names the same company. If that company does anything else for us, say so beside its name, or the reader will think the text is all it gets.
- A company may also be named as an example of something the reader chooses, such as signing in with Google or Apple.

**A legal document says what the person can do and links to the steps. It never describes the steps.**

- Write "You can block another writer at any time by following these steps", with "these steps" linking to the help doc. Never write "press their name above a passage, then choose Block".
- Leave the domain out of the link, as the links between legal documents do.
- The help doc goes live no later than the legal document that links to it. Its address then works for good, by redirect if it moves, because published versions keep their links.
- The version line and the note on what the version changes don't need the test. The note names every change of substance and gives no steps.
- "In the app" is not a step, and may stay.
- The support email address may stay as the way to contact us, but not as the way to do something the app can do.

**A help doc holds steps, and they are accurate.** It may repeat a fact from a legal document, but is never the only place that says it. A right, an obligation, a limit or a promise found only in a help doc could change without the reader being told.

- It follows `docs/brand.md`, and its `title` is the page's heading.
- Its file name is its permanent address, so agree it with the owner. Name what the person wants to do, such as `blocking-a-writer`.

## Changing a legal document

- **Never edit a merged version.** People accept a specific version, and an edit changes what they accepted. CI runs `pnpm legal:check` and fails a pull request that modifies, deletes or renames a file under `legal/`.
- **A change is a new file beside the old one, plus a registry entry.** Add `vN+1.md` and its `{ version, effectiveOn }` in `LEGAL_DOCUMENTS`. `legalDocuments.test.ts` fails when a file and an entry disagree.
- **A new copyright model is a new folder under `legal/copyright-terms/`**, not a new version. A story picks a model, so changing what a model means would change the deal for stories that already picked it.
- **Ask the owner before raising the version of a document people have accepted.** A new version makes everyone accept again (#72), which is a cost the owner decides.
- **Keep the operator (andthen.page), contact (`support@andthen.page`), minimum age (16) and governing law (Victoria, Australia) the same in every document.** A reader treats the three texts as one agreement, and a mismatch reads as a contradiction.
- **Use only words from `docs/domain.md`, plus "passage author" and "copyright model".** The texts are read against the app, so a different word reads as a different thing. Never use a word from its Reserved section.
- **Confirm a claim about a provider in the provider's own documentation,** and link it in the pull request. An issue or a plan is not a source.
- **Write plain Australian English.** The readers are not lawyers.
- **Keep the repo public-safe.** No personal names, personal email addresses or local paths.
- **Every new version and help doc is checked against these rules before a push** (`legal-text-reviewer`). A hook blocks the push and the pull request until that exact text has passed. The check is not approval: the owner reads each text in the pull request and approves it by merging.
