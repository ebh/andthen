# Brand

How the app's name is written, and where each form goes. Follow it in UI copy, store listings, app and web config, docs and code comments.

## The name

The app has two forms of its name. Each has a fixed job.

| Form        | Where it goes                                                    | Examples                                                                                                            |
| ----------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `And then…` | Where the name stands alone as a display, with nothing around it | the in-app wordmark (`src/ui/Wordmark.tsx`), the page `<title>`, the manifest `name`                                |
| `And then`  | Inside a sentence, and in a label with little room               | "This version of And then is out of date.", the home-screen label (`name` in `app.json`), the manifest `short_name` |

- **The ellipsis belongs to the display form only.** It says the story carries on. Inside a sentence an ellipsis reads as missing words, so the sentence form drops it.
- **The ellipsis is one character, `…` (U+2026)**, never three full stops.
- **Sentence case, always**: `And then`, never `And Then` or `AND THEN`. This holds in the store listings too.
- **The App Store name is `And then: Write together`.** The part after the colon says what the app does, in sentence case.
- **Never shorten or join the name** to `AndThen`, `Andthen` or `AT` in anything a person reads.

## Names that are not the app's name

- **`andthen.page` is the web address and the party in the legal documents** ("andthen.page ("we", "us")"). Use it for a link, an email address such as `support@andthen.page`, or the operator in legal text. Never use it as the app's name on screen.
- **`andthen` is a technical identifier**: the Expo slug, the URL scheme, the package name and the repository. It never appears on screen. The bundle ID is `page.andthen.app`.

## Colours, fonts and the icon

These are set in code, and this doc does not repeat them.

- Colours: the colour tokens in `tamagui.config.ts`. The icon background is `BACKGROUND_COLOUR` in `scripts/icons.ts`.
- Fonts: `story` (the wordmark and the story text) and `body` in `tamagui.config.ts`.
- The icon: `assets/brand/`, made into every size as `docs/assets.md` describes.
