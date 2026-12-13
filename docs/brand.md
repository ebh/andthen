# Brand

How the app's name is written, and where each form goes. Follow it in UI copy, store listings, app and web config, docs and code comments.

## The name

The app has two forms of its name. Each has a fixed job.

| Form        | Where it goes                                                          | Examples                                                                                                            |
| ----------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `And then…` | Only these places, where the name is shown on its own                  | the in-app wordmark (`src/ui/Wordmark.tsx`), the app's `<title>` (`public/index.html`), the manifest `name`         |
| `And then`  | Everywhere else: inside a sentence, a short label or any other heading | "This version of And then is out of date.", the home-screen label (`name` in `app.json`), the manifest `short_name` |

- **The ellipsis belongs to the display form only.** It says the story carries on. Inside a sentence an ellipsis reads as missing words, so the sentence form drops it. A new place for the display form is added to the table first.
- **Other pages' titles need not carry the name.** The legal pages' titles, such as "Privacy policy, version 2", are fine as they are.
- **`name` in `app.json` also fills text iOS shows**, such as the "Open in “And then”?" prompt for an app link. The Maestro flows in `maestro/` assert that prompt, so change them with `name`.
- **The ellipsis is one character, `…` (U+2026)**, never three full stops.
- **Sentence case, always**: `And then`, never `And Then` or `AND THEN`. This holds in the store listings too.
- **The App Store name is `And then: Write together`.** The part after the colon says what the app does, in sentence case.
- **Never shorten or join the name** to `AndThen`, `Andthen` or `AT` in anything a person reads.

## Names that are not the app's name

- **`andthen.page` is the web address, the service and its operator.** Use it in three places:
  - a link, or an email address such as `support@andthen.page`
  - the legal documents, where it names the service and the party running it throughout: "andthen.page ("we", "us")", "to use andthen.page"
  - the project's name in repository docs for contributors, such as the `README.md` and `CLAUDE.md` titles, and in any text about the legal documents, such as a rule file or a glossary entry
- **On the app's screens, in the store listings and in page titles, the name takes one of its two forms above**, never `andthen.page`.
- **`andthen` is a technical identifier**: the Expo slug, the URL scheme, the package name and the repository. It never appears on screen. The bundle ID is `page.andthen.app`.

## Colours, fonts and the icon

These are set in code, and this doc does not repeat them.

- Colours: the colour tokens in `tamagui.config.ts`. The icon background is `BACKGROUND_COLOUR` in `scripts/icons.ts`.
- Fonts: `story` (the wordmark and the story text) and `body` in `tamagui.config.ts`.
- The icon: `assets/brand/`, made into every size as `docs/assets.md` describes.
