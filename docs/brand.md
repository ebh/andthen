# Brand

How the app's name is written, where each form goes, and how the app's words sound. Follow the name rules in UI copy, store listings, app and web config, docs and code comments. The voice and tone rules cover every word a person sees in the app, its notifications and its store listings.

## The name

The app has two forms of its name. Each has a fixed job.

| Form        | Where it goes                                                          | Examples                                                                                                                                                                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `And then…` | Only these places, where the name is shown on its own                  | the in-app wordmark (`src/ui/shell/Wordmark.tsx`), the app's `<title>` (`public/index.html`), the manifest `name`, the iOS home page's title (`src/ui/shell/AppNavigator.native.tsx`), the link card's picture (`assets/brand/link-card.svg`) and the title of a link card that names no story |
| `And then`  | Everywhere else: inside a sentence, a short label or any other heading | "Add And then to your home screen.", the home-screen label (`name` in `app.json`), the manifest `short_name`                                                                                                                                                                                   |

- **The ellipsis belongs to the display form only.** It says the story carries on. Inside a sentence an ellipsis reads as missing words, so the sentence form drops it. A new place for the display form is added to the table first.
- **Other pages' titles need not carry the name.** The legal pages' titles, such as "Privacy policy, version 2", are fine as they are.
- **`name` in `app.json` also fills text iOS shows**, such as the "Open in “And then”?" prompt for an app link. `e2e/store-app/subflows/open-dev-client.yaml` looks for that prompt, so change it with `name`.
- **The ellipsis is one character, `…` (U+2026)**, never three full stops.
- **Sentence case, always**: `And then`, never `And Then` or `AND THEN`. This holds in the store listings too.
- **The App Store name is `And then: Write together`.** The part after the colon says what the app does, in sentence case.
- **Never shorten or join the name** to `AndThen`, `Andthen` or `AT` in anything a person reads.

## Names that are not the app's name

- **`andthen.page` is the web address, the service and its operator.** Use it in three places:
  - a link, or an email address such as `support@andthen.page`
  - the legal documents, where it names the service and the party running it throughout: "andthen.page ("we", "us")", "to use andthen.page". The terms of service and the privacy policy also give the app's name once, at the start, so that a reader who came from a store knows it is the right text
  - the project's name in repository docs for contributors, such as the `README.md` and `CLAUDE.md` titles, and in any text about the legal documents, such as a rule file or a glossary entry
- **On the app's screens, in the store listings and in page titles, the name takes one of its two forms above**, never `andthen.page`.
- **`andthen` is a technical identifier**: the Expo slug, the URL scheme, the package name and the repository. It never appears on screen. The bundle ID is `page.andthen.app`.

## Voice and tone

The app sounds like a quiet host: warm, plain and brief. It says what is happening, then gets out of the way, so the group's story does the talking. These rules cover every word the app shows: screens, notifications and the store listings. They never apply to what writers write.

### How it sounds

- **Use the words in `docs/domain.md`**: story, passage, turn, writer. No book metaphors such as "the pen passes", "a new chapter" or "turn the page". The layout and motion carry the feel of a book; a metaphor would be a second name for a thing that already has one.
- **Speak to "you", never as "I" or "we".** Leave the subject out where you can: "Couldn’t sign out. Try again." "We" belongs only to the legal documents and the support email, where andthen.page is a party.
- **Name people.** Use a writer's display name whenever the app knows it ("It’s Ada’s turn"), and "you" for the person reading. Never "a writer" or "someone" when the name is known.
- **One even voice everywhere.** A key moment, such as your turn or a passage arriving, gets the fewest words, not warmer ones. Motion and haptics carry the feeling.
- **No exclamation marks, emoji or jokes.** A joke wears thin by the tenth read; the moments are the delight.
- **Errors say what failed, then what to do.** No blame, no "Oops", no "please", and never the word "error".
- **A button starts with a verb and says what will happen**: "Agree and start", "Copy link", "Leave story". Never "OK", "Submit" or "Yes".
- **Name what a feature does, not how it is built, and never make a tool sound like a person.** Say "AI" where honesty needs it: the store listing, the privacy policy and the request for suggestion consent.

### Mechanics

- **Use contractions**: "can’t", "it’s", "you’re".
- **Use the curly apostrophe `’` (U+2019) in shown text**, never `'`.
- **End a label for work in progress with `…`**: "Adding…", "Leaving…".
- **Spell in Australian English**: "colour", "organisation".
- **Write at a Year 6 reading level**: short words, one idea per sentence.

### Do and don't

| Do                                             | Don't                                            | Why                                          |
| ---------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| Couldn’t sign out. Try again.                  | Something went wrong. Please try again.          | Say what failed; no "please".                |
| Couldn’t reach the sign-in service. Try again. | We couldn’t reach the sign-in service.           | The app doesn’t speak as "we".               |
| It’s Ada’s turn                                | Ada holds the pen                                | "Turn" is the domain word; no metaphors.     |
| Rejoin as Ada                                  | Rejoin with your previous name                   | Name people.                                 |
| Link copied.                                   | Link copied! 🎉                                  | No exclamation marks or emoji.               |
| Agree and start                                | Submit                                           | Buttons say what will happen.                |
| Suggesting…                                    | Thinking…                                        | Suggestions aren’t a person.                 |
| Others see it next to your passages.           | Your display name will be visible to other users | Plain words, short sentences, talk to "you". |

### Notifications

The title names the moment in two or three words. The body quotes the story, so the person knows which one. It is empty only when the person has blocked the author it would quote. Leave out the app's name, which the system already shows, and any call to act.

- **Do**, as sent today: title "Your turn", body the start of the story's opening, cut at a word when it runs past 60 characters, such as "The lighthouse keeper had not seen a ship in forty years, so…".
- **Don't**: "It’s your turn to write! Tap to add your passage to And then."

### Store listings

The listing uses the same voice and the same promise as the home page. Its first line is the home page's line, word for word:

> Write it together, one turn at a time.

No superlatives such as "the best way to…", and no exclamation marks.

## Colours, fonts and the icon

These are set in code, and this doc does not repeat them.

- Colours: the colour tokens in `tamagui.config.ts`. The icon background is `BACKGROUND_COLOUR` in `tools/build/icons.ts`.
- Fonts: `story` (the wordmark, the home page's opening line and the story text) and `body` in `tamagui.config.ts`.
- The icon: `assets/brand/`, made into every size as `docs/assets.md` describes.
