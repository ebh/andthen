---
paths:
  - "tamagui.config.ts"
  - "tamagui.build.ts"
  - "src/ui/shell/textStyles.ts"
---

# Design system rules

## Type

- `ui.md`, "Type", says which words take which font. The serif (`story`) is Source Serif 4. The interface font (`body`) is Inter on the web, and the system font in the store apps, so controls and text match the platform. The `body` font in the Tamagui config chooses it with `isWeb`, not a `.native` file pair, because Node loads that file without Metro's platform resolution.
- Source Serif 4 and Inter are loaded with `expo-font` and bundled into the build, so no request leaves the origin. The store apps still bundle Inter although they draw the system font.
- The headings take one of four styles from `src/ui/shell/textStyles.ts`, spread onto the heading and never repeated as `fontFamily`, `fontSize`, `lineHeight` and `fontWeight`: `wordmarkStyle` (20px), `sectionTitleStyle` (24px) `pageTitleStyle` (30px) and `landingHeadlineStyle` (36px, 60px from `md`, the home page's opening line). The wordmark and the landing headline are the brand's and take the serif; the two titles take the interface font. The sign-in page repeats the landing headline at the section title's size, in the serif. The wordmark, section title and page title are at least 4px apart, so the wordmark never ties with a title. Story passages are Source Serif 4 at 20px on a 32px line (1.6) on a phone and 24px on a 36px line (1.5) from `md`, set inline in `StoryText`. A caption style is not defined yet.
- A heading that names what a screen, or one pane of a two-pane screen, is for is a page title. A title for one part inside a screen that already has a page title, and the title of a dialog, is a section title. A screen has no other level-2 heading.
- Font sizes are Tamagui's named sizes (`xl`, `2xl`). The font config has no numeric `size` or `lineHeight`: a numeric key would pass its weight on to every named size and make all text semibold. Body text defaults to weight 400, and 600 is set explicitly where wanted.

## Colour

- Themes are generated from palettes with `createThemes` in `tamagui.config.ts`. A theme is never hand-written for one component: a component that looks wrong gets a palette step or a tree change, so every stock component benefits.
- The roots are `light` (default) and `dark`, and the Appearance setting picks one or follows the OS (`useThemeName`). `createThemes` accepts no other root names.
- A palette is eleven colours, steps 50 (palest) to 950 (deepest), named `<palette>-<step>`. The stock theme scales choose steps by number, so the step a role lands on is fixed. The config's comment above `palettes` says which steps carry which job.
- There are two surface palettes, `surface` for `light` and `surface-dark` for `dark`, because the page and the text sit on the same step numbers in both schemes but are different colours. `brand` and `red` are one ramp each, shared by both schemes.
- Only the palettes, `white` and `black` become colour tokens. The full stock set adds hundreds of unused CSS variables.
- The tree has `light` and `dark` with the stock `levels()` (`level2` is the raised surface and the theme every `Button` wraps itself in), then `brand` and `destructive` (solid fills, each with `levels()`) and `scrim` (the dialog backdrop). Add a child only when a stock component or a page needs it.
- The keys are Tamagui's own (`background`, `color`, `border-color`, `color-1` to `color-11`, with hover, press and focus variants), plus ours where Tamagui has no role: `muted`, `highlight`, `soft` (a hairline or a filled track), `group` (rows inside a sheet), `draft` (text not added yet), `primary`, `error`, and `on-primary` and `on-color` for words on a `primary` or `color` fill. Inside a `Button`, `background` is the button’s own tint, not the page’s, so it never colours words. `placeholder-color` is Tamagui's, with our value. Each is defined for both schemes in `ownKeys`. Use a Tamagui key where one fits.
- A new colour is a palette step or an own key defined for both schemes.
- Muted text is the base text colour at 70% opacity, the faintest value that keeps 4.5:1 on the page, the `level2` surface and `highlight`, in both schemes.
- `placeholder-color` is close to the faintest that keeps 4.5:1 on the page, in each scheme. It falls short on `level2`, so a placeholder there needs a colour of its own.
- Every text and background pair reaches WCAG AA (4.5:1), shown by computing the ratio in both themes, including button text on `brand` and `destructive` fills at rest, hover and press. `border-color` and the unchecked `Switch` track (`color-4`) reach 3:1 against the page. When a pair fails, change the palette step, not the rule.

## Native controls

- Both schemes share the one `brand` ramp. `brandSeed` in `tamagui.config.ts` picks a step of it per scheme for `Host`'s `seedColor`, with a label colour, because one tint is both text on the page and a fill under a label. No `Host` in `src/ui` needs a seed today, so only the contrast test reads `brandSeed`.

| Scheme | Fill                | As text on the page | Label on the fill                 |
| ------ | ------------------- | ------------------- | --------------------------------- |
| light  | brand 600 `#1f5c4d` | 6.9:1 on `#f6f1e7`  | brand 50 `#eaf6f3`, 7.0:1         |
| dark   | brand 300 `#7fc4a8` | 8.7:1 on `#171a18`  | surface-dark 950 `#171a18`, 8.7:1 |

- Android's dynamic colour, which blends the wallpaper into the scheme, is to stay off, so the brand seed decides the colours there (`docs/design.md`, "Native and shared"). Nothing sets it yet: Android is not built (#326).
- A single seed fails: brand 600 is 2.25:1 as text on the dark page, and white on brand 300 is 2.03:1. A dark fill therefore takes a dark label. `@expo/ui` lets the filled button's label colour be set with a `foregroundStyle` modifier (`docs/constraints.md`, "@expo/ui").
- `src/ui/shell/themeContrast.test.ts` computes these ratios and, at rest, the text pair of the light, dark, `level2`, `brand` and `destructive` themes, the `primary` pair of light, dark and `level2`, and the placeholder and `draft` on the light and dark page. Hover and press fills and `muted` are not tested.
