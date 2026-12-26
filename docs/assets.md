# Images, icons and other static files

Where each kind of file lives, how the app icons are made, and where files we have not needed yet go. `.claude/rules/assets.md` holds the short rules.

## The layout

```
assets/
  brand/        hand-made, in git: the only art anyone edits
  generated/    made on `pnpm install`, not in git; app.json points here
public/         served at the web root unchanged
  index.html, manifest.json    hand-written, in git
  support.html    the support page at `/support`: hand-written, in git
  delete-account.html    how to delete an account, at `/delete-account`: hand-written, in git
  icon.svg, favicon.ico, icon-*.png, apple-touch-icon.png    generated, not in git
tools/build/renderIcons.ts, tools/build/icons.ts    make every generated file
dist/legal/     the legal pages: made by `pnpm build`, not in git
dist/docs/      the help docs: made by `pnpm build` from `help-docs/`, not in git
src/ui/         an image that one screen shows sits beside that screen
```

`assets/` is Expo's folder for files the native build reads. `public/` is Expo's web root: everything in it is copied to `dist/` as it is.

## How the icons are made

`assets/brand/icon-foreground.svg` is the glyph on a transparent 1024 px square. `pnpm install` runs `tools/build/renderIcons.ts` (the `postinstall` script), and `pnpm icons` runs it again after an art change. It lays the paper colour behind the glyph where an output needs a background, then draws every size with `@resvg/resvg-wasm`. That renderer is WebAssembly, so it needs no download or approval on install and draws the same pixels everywhere.

The sizes are in `tools/build/icons.ts`. What uses each output:

| Output                                | Used by                                        |
| ------------------------------------- | ---------------------------------------------- |
| `assets/generated/icon.png`           | iOS app icon (`app.json` `icon`)               |
| `assets/generated/adaptive-icon.png`  | Android adaptive icon foreground               |
| `assets/generated/splash-icon.png`    | Splash screen on both phones                   |
| `public/icon-192.png`, `icon-512.png` | Web app manifest                               |
| `public/icon-maskable-512.png`        | Web app manifest, maskable                     |
| `public/apple-touch-icon.png`         | iPhone "Add to Home Screen"                    |
| `public/icon.svg`                     | Browser tab icon; cached by the service worker |
| `public/favicon.ico`                  | Browser tab icon; cached by the service worker |

Keep the glyph inside the centre two thirds of the square, which Android's mask keeps; `tools/build/icons.test.ts` checks it. Keep it also inside a centred circle 80% as wide as the square, which a maskable web icon keeps; no test checks that.

The paper colour behind the glyph, `#f6f1e7`, is `BACKGROUND_COLOUR` in `tools/build/icons.ts`. It is repeated in `app.json`, `public/manifest.json`, `public/index.html`, `public/support.html`, `public/delete-account.html`, `src/shared/legalPages.ts`, `tools/build/helpDocs/page.njk` and `tamagui.config.ts`, and no test compares them. Change them together until [#138](https://github.com/ebh/andthen/issues/138) gives it one home.

## When you add a file

| You are adding                                                                                                                          | It goes in                                                | Notes                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New art for the app icon (#91)                                                                                                          | `assets/brand/`                                           | Keep the file name, or change `tools/build/renderIcons.ts` to read the new one.                                                                                                             |
| Android themed icon (monochrome SVG)                                                                                                    | `assets/brand/`                                           | Add one output row, then name it in `app.json` as `android.adaptiveIcon.monochromeImage`.                                                                                                   |
| iOS 26 icon made in Icon Composer (`.icon` folder)                                                                                      | `assets/brand/`                                           | Name it in `app.json` as `ios.icon`. The tool runs only on macOS, so this is the one icon that is not generated.                                                                            |
| Android notification icon (white on transparent)                                                                                        | `assets/brand/`, with an output row                       | Needed with [#275](https://github.com/ebh/andthen/issues/275).                                                                                                                              |
| A picture one screen shows                                                                                                              | Beside its component in `src/ui/`                         | Import it; Metro hashes it into the bundle on all three platforms.                                                                                                                          |
| A custom font                                                                                                                           | `assets/fonts/`                                           | Fonts today come from `@expo-google-fonts/*`. Record the licence below.                                                                                                                     |
| A file a third party fetches at a fixed address (`robots.txt`, `.well-known/assetlinks.json`, `.well-known/apple-app-site-association`) | `public/`, hand-written                                   | Check the service worker does not cache it. Values that differ by environment need a build step, not a committed copy. `public/_headers` sets the content type of a file with no extension. |
| A link-preview image (Open Graph)                                                                                                       | `assets/brand/` source, with an output row into `public/` | The `og:image` URL must be absolute.                                                                                                                                                        |
| Store listing text and screenshots                                                                                                      | `assets/store/`                                           | Not created yet; decide the layout with #110 and #121.                                                                                                                                      |

An icon the script cannot draw from the foreground glyph (a hand-tuned small size, for example) needs a second source in `assets/brand/` and its own output row. Do not edit a generated file.

## Licences of third-party files

| Files                                        | From                                                            | Licence                                                                                               |
| -------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Inter, Source Serif 4 fonts                  | `@expo-google-fonts/inter`, `@expo-google-fonts/source-serif-4` | SIL Open Font License 1.1                                                                             |
| The glyph in `icon-foreground.svg`           | Outline of "A" in Source Serif 4                                | SIL Open Font License 1.1                                                                             |
| `src/worker/contentFilter/wordList.ts`       | Adapted from profanity-list, wordfilter and obscenity           | MIT, with the notices in the file                                                                     |
| `src/ui/domain-components/google-logo-*.png` | Google's sign-in branding download                              | Used under Google's [branding guidelines](https://developers.google.com/identity/branding-guidelines) |
