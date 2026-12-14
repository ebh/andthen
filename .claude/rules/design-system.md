---
paths:
  - "tamagui.config.ts"
  - "tamagui.build.ts"
---

# Design system rules

## Type

- Source Serif 4 carries prose: story passages, the composer, suggestions, and page headings including the wordmark. The interface carries everything else: Inter on the web, and the system font in the store apps, so controls and text match the platform. `src/client/platformInterfaceFont.ts` and its `.native.ts` pair choose it for the `body` font in the Tamagui config.
- Source Serif 4 and Inter are loaded with `expo-font` and bundled into the build, so rendering matches on every device and no request leaves the origin.
- The headings take one of three styles from `src/ui/textStyles.ts`, spread onto the heading and never repeated as `fontFamily`, `fontSize`, `lineHeight` and `fontWeight`: `wordmarkStyle` (20px), `sectionTitleStyle` (24px) and `pageTitleStyle` (30px). Each is at least 4px above the one below, so the wordmark never ties with a title.
- Font sizes are Tamagui's named sizes (`xl`, `2xl`). The font config has no numeric `size` or `lineHeight`: a numeric key would pass its weight on to every named size and make all text semibold. Body text is weight 400, and only headings and buttons are 600.

## Colour

- Themes are generated from palettes with `createThemes` in `tamagui.config.ts`. A theme is never hand-written for one component: a component that looks wrong gets a palette step or a tree change, so every stock component benefits.
- The roots are `light` (default) and `dark` (follows the OS setting). `createThemes` accepts no other root names.
- A palette is eleven colours, steps 50 (palest) to 950 (deepest), named `<palette>-<step>`. The stock theme scales choose steps by number, so the step a role lands on is fixed. The config's comment above `palettes` says which steps carry which job.
- There are two surface palettes, `surface` for `light` and `surface-dark` for `dark`, because the page and the text sit on the same step numbers in both schemes but are different colours. `brand` and `red` are one ramp each, shared by both schemes.
- Only the palettes, `white` and `black` become colour tokens. The full stock set adds hundreds of unused CSS variables.
- The tree has `light` and `dark` with the stock `levels()` (`level2` is the raised surface and the theme every `Button` wraps itself in), then `brand` and `destructive` (solid fills, each with `levels()`) and `scrim` (the dialog backdrop). Add a child only when a stock component or a page needs it.
- The keys are Tamagui's own (`background`, `color`, `border-color`, `color-1` to `color-11`, with hover, press and focus variants), plus four of ours where Tamagui has no role: `muted`, `highlight`, `primary` and `error`. Each is defined for both schemes in `ownKeys`. Use a Tamagui key where one fits.
- A new colour is a palette step or an own key defined for both schemes.
- Muted text is the base text colour at 70% opacity, the faintest value that keeps 4.5:1 on the page, the `level2` surface and `highlight`, in both schemes.
- Every text and background pair reaches WCAG AA (4.5:1), shown by computing the ratio in both themes, including button text on `brand` and `destructive` fills at rest, hover and press. `border-color` and the unchecked `Switch` track (`color-4`) reach 3:1 against the page. When a pair fails, change the palette step, not the rule.

## Native controls

- `brandSeed` in `tamagui.config.ts` holds the fill and label colour that `Host`'s `seedColor` takes, one pair per scheme, because one tint is both text on the page and a fill under a label.

| Scheme | Fill                | As text on the page | Label on the fill                 |
| ------ | ------------------- | ------------------- | --------------------------------- |
| light  | brand 600 `#1f5c4d` | 6.9:1 on `#f6f1e7`  | brand 50 `#eaf6f3`, 7.0:1         |
| dark   | brand 300 `#7fc4a8` | 8.7:1 on `#171a18`  | surface-dark 950 `#171a18`, 8.7:1 |

- A single seed fails: brand 600 is 2.25:1 as text on the dark page, and white on brand 300 is 2.03:1. A dark fill therefore takes a dark label.
- `src/ui/themeContrast.test.ts` computes these ratios and the text, primary and fill pairs of every theme, so a palette change that breaks AA fails a test.
