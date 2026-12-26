---
paths:
  - "src/app/**"
  - "src/ui/**"
  - "src/client/**"
  - "tools/build/layouts/**"
  - "public/support.html"
---

# UI rules

These are the rules every new page and control follows. The code shows what exists; this file says how to build the next thing. `docs/design.md` is the standard a UI change is judged against: read it before designing a screen or a component. To change a theme, palette or font, read `.claude/rules/design-system.md`.

The app exists to be read. Every visual decision serves the story text first.

## Story first

- On a story page the story text is the largest, highest-contrast thing. Status, buttons and links stay quieter than the prose.
- Authors stay findable and quiet. They are there for accountability and credit, never as part of the reading.
- Anything hover reveals, a tap or keyboard focus reveals too.
- A gesture nobody is told about is never the only way to reach something. People who don't find it, and people on a screen reader or keyboard, would never reach it.
- Colour never carries a meaning alone. It also shows in text or shape.
- Paragraphs sit bare on the page, separated by space alone, so they read as one continuous text.
- Whose turn it is shows in one place on the page.
- What a writer has typed stays on screen and can be edited when the turn passes. A `role="status"` line says why it can't be added.

## Layout

- Build pages from `YStack` and `XStack` and their documented style props.
- Spacing uses the space tokens, and a text column's width uses `narrow` or `passage`. Any other fixed width is a size token. The exceptions are the story page and what opens over a page: their spacing is in pixels. The home page, the story page and `SimplePage` share a column and a rail, whose widths are in `src/client/logic/storyLayout.ts`.
- Design for a 375px-wide phone first, then widen. A layout changes only at `md` (768px). The home page, the story page and `SimplePage` are the exception: `storyLayout` picks a phone, a tablet (`pad`) or a desk.
- Set values that differ by size with media conditions, such as `gap="2 md:1"`, so one tree serves every size. Branch on `useMedia` only where the tree itself differs.
- On a phone, page padding is `5`, sections are `8` apart, and the parts inside a section are `2` to `4` apart.
- Prose is at most `passage` wide, and a short intro or form at most `narrow`.
- A page's root is inside `PageScroll`, and fills a short screen with `grow={1}`, never `flex={1}` (`PageScroll.tsx` says why).
- A page never pads for the status bar, the notch or the home indicator. `SafeAreaFrame`, the native header and `PageScroll` do. The story page and `SimplePage` are the exception: they pass `ownsInsets` to `PageScroll` and leave the room themselves, with `useScreenInsets`.
- `PageScroll` alone leaves a button under a field behind the keyboard. A `SimplePage` docks its `action` above the keyboard, and a field on it tells `PageFieldsContext` when it has focus, so that the page keeps it in view. The story page uses `useStoryScroll`, and the store apps' sign-in form `useKeepAboveKeyboard`.
- What floats above the on-screen keyboard goes inside `AboveKeyboard`, which stays mounted while its content comes and goes.
- Never set `headerStyle.backgroundColor` on the stack: on iOS 26 it hides the large title. `PageBar` makes the header clear on every page but the home and sign-in pages.
- A new route gets a `Stack.Screen` with a `title` in `AppNavigator.native.tsx`: in the store apps the header names the page, and `Wordmark` draws nothing.
- On the web, a page that is not a `SimplePage` puts `Wordmark` at `wordmarkPlace` (`storyLayout.ts`), so it holds still from page to page. Sign-in is the exception.
- Browser-only code stays off the store apps. Wording and behaviour that differ by platform sit in a `platform*.ts` pair in `src/client/platform`. Where the platform's own UI differs, a component in `src/ui/shell` or the sign-in form may have a `.native.tsx`. A domain component has none.
- A page with one thing to say or ask (new story, join, not found) is a `SimplePage`, in the story page's frame. Its `action` holds its main action and what is said about it, such as why it failed. An error at a story's address is an `EmptyStoryPage` (`Story.tsx`).
- The page is flat. A region is set apart by a `border-color` hairline or the `level2` tint, never by a shadow. Only what floats over the page, such as a dialog, a menu or a sheet, is raised: `theme="level2"` with the `background` fill, and a `soft` hairline on a panel, a bar or a menu.
- A notice from the app, not from the page, sits in a bar under the page and takes its own space, so it never covers the text.
- A short message (`Toast`) covers nothing a person has to press. One that stays until it is closed may lie over the foot of a page that scrolls, if the page can be scrolled clear of it.
- What opens over the story is held by `usePageCover`. `StoryPanels` draws a panel, and `Question` a confirmation.
- A dialog never opens from inside a sheet, because the web sheet makes everything outside itself inert. Close the sheet and ask on the page.
- Render a sheet only while it is open: the web sheet never unmounts by itself, and then blocks the page ([#365](https://github.com/ebh/andthen/issues/365)).
- A layout becomes a pattern for other screens only once a second screen needs it.

## Components

The kit is Tamagui. Its components are used as they come, doing what its docs say they can do and nothing more. Only the theme is ours. Stock components (Tamagui, `@expo/ui`, React Native) win over any component we write.

- Allowed, because the docs describe it:
  - theme tokens and the Tamagui config
  - a component's documented props and state props
  - a prop that the [React Native docs](https://reactnative.dev/docs) or [react-native-web docs](https://necolas.github.io/react-native-web/docs/) list for the component underneath, whether or not the Tamagui page links to them, such as `autoComplete` on `Input` or `aria-pressed` on `Button`
  - a component's parts composed in the structure its docs show
  - our own behaviour built with documented methods, such as `focus()` on a `TextInput`
- Not allowed:
  - a prop that none of those docs list for that component, such as a `role` override that changes what a component exposes
  - a handler that works around a bug in a stock component
  - a wrapper that adds behaviour, a patched package, or a hand-built replacement for a component Tamagui has
  - a wrapper that only renames, fixes a default, picks a variant or bundles stock components: it is a UI component we write ourselves, covered below
  - a `role` on a `Paragraph` other than `status` or `alert`
- A bug in a stock component is filed as a GitHub issue, not fixed in our code. A test that has to avoid the bug links the issue.
- A UI component we write ourselves is the exception, and it is allowed only when no stock component can do the job.
  - It lives only in `src/ui/ui-components/custom/`. A hook asks the owner before a file is created there, and every file needs an entry in `allowed.json` with the reason.
  - The proof is the library's source: the stock components tried, the prop or behaviour missing, and the file and line. A comment of ours is not proof.
  - A look we dislike, such as a pale focus ring or low contrast, is a theme matter or a library bug filed as an issue, not a reason.
- `RouteLink`, `RouteRowLink` and `ObscuredPassage` work around a stock component. They are exceptions: use them, and do not copy them.
- Clerk's own `<SignIn/>` is used only in `src/ui/screens/SignIn.tsx`, styled through `appearance`. Its words change only through `localization` (`src/client/logic/clerkText.ts`).
- A text field takes an `aria-label` equal to its visible label, because `Label` cannot reach a native field. Never `accessibilityLabel`, which React Native Web passes to the page as an invalid attribute.
- A `Label` hidden from sight is `aria-hidden` too. On iOS it is otherwise a second element with the field's name, which a screen reader reads and Maestro taps instead of the field.
- On the web, each page has one level-1 heading, the wordmark. Each section that has a title gives it a level-2 heading. A title takes its font props from `src/ui/shell/textStyles.ts`.
- Keep the root layout's import of `@tamagui/core/reset.css` before `tamagui.generated.css`. Without it the browser's default border shows on the `Switch`.

### Type

- The serif (`fontFamily="story"`) is for words in a story, or on their way into one, and for the brand: the wordmark and the home page's opening line.
- Everything the app says uses the interface font (`body`), even inside the story, such as a field's placeholder. The legal and support pages load no font, so all their text, headings included, takes the system's sans-serif. The story has no box around it, so its typeface is what tells it from the app.
- ESLint fails the serif in a file that `eslint.config.ts` does not list. Add a file only when it shows words the first bullet names. The ¶ on the new paragraph button is the one symbol that takes the serif.

### Colour

- Page code names theme keys that say a role: `background`, `color`, `border-color`, `muted`, `highlight`, `primary`, `error`. `design-system.md` lists the rest.
- A placeholder takes `placeholder-color`, not `muted`. `muted` is for words to read, and a placeholder has to look like nothing is written yet.
- It names themes by role too: `level2`, `brand`, `destructive`, `scrim`.
- It never names a palette token such as `brand-600`, or a ramp key such as `color-4`.
- The sign-in provider buttons are the exception, because each provider's branding rules fix their colours (`src/client/logic/providerButtonColours.ts`).

### Choosing a control

- A link changes the route (the URL). A button does not: it submits, toggles or acts, and may move the route once its action finishes.
  - A link to a route is a `RouteLink`, and one that fills its row and holds blocks is a `RouteRowLink`. Never put a bare `Anchor` in a `Link`, and never give a `Button` an `href`. A page's main action that changes the route is a `RouteButtonLink`.
- A `Switch` is a setting that takes effect the moment it changes.
- A `Checkbox` is an option sent with a form. Use the one from `@expo/ui`, inside its `Host` with `seedColor={theme.primary.val}`, because Tamagui's draws a typed glyph and not the platform's mark. Without the seed it takes the platform's tint, not ours.
  - On iOS that one is a switch, and only the switch itself toggles, not its label.
  - `NewParagraph` uses Tamagui's, because it shares a row with the writing tools and must look the same on every platform.
- A `Menu` lists actions on one item, and a visible trigger opens it by press. Never `ContextMenu`: most people never try a right-click or a long-press, and a long-press is how a phone selects text.
  - Its items are direct children of `Menu.Content`.
  - An item that applies at once needs no confirm dialog when one tap undoes it, such as Block and Unblock.
- A `Question` confirms an action that can't be undone in one tap. In the store apps it is the platform's own alert, so its description is one string.
  - Every button closes it, so a failure shows on the page, not in the dialog. A store app's settings list can't be scrolled to it, so there a failed deletion is also a `Question` of its own.
  - A question about a turn closes when that turn passes.

### Buttons

Every button is `size="xl"` and states its rank. Pages and dialogs take each rank's props from `src/ui/shell/buttonStyles.ts`.

- Primary: `theme="brand"` or `primaryButton`, a solid fill. A screen has at most one, for its main action.
- Secondary: `variant="outlined"`. This is the default for any action that is not the main one.
- Quietest: `variant="quiet"`, no border, for an action the user rarely wants, such as leaving.
- Destructive: a solid red fill, only inside a `Question`.

### Switches

- A switch is an `XStack` holding a `Label` with `htmlFor`, then a stock `Switch` at `size="xl"` with `native="mobile"` and `Switch.Thumb`.
- Pass `nativeProps={{ accessibilityLabel: <the label text>, disabled, trackColor: { true: theme.primary.val } }}` as well as the top-level `disabled`. In the store apps the `Label` does not reach the native switch, which ignores `aria-label`, and the top-level `disabled` is dropped.
- The label says what turning it on does, as a statement: "Show authors", not "Authors?"

### States

- **Working:** a control is disabled while its request is in flight.
  - A main action that has just been pressed stays enabled at full strength, with `aria-busy`, and ignores presses. "Adding" then looks different from "not ready".
  - A button that a dialog gives focus back to, or that retries a load, stays enabled with `aria-busy` too, because a disabled one would drop focus to the page.
  - The button's text changes to the action in progress, ending in "…", such as "Leaving…".
- **Failed action:** an `error` `Paragraph` with `role="alert"` next to the control that failed. A refusal about a field goes under that field. In a `SimplePage` any other failure goes above the button, in `action`. On any other page but the story page, hold its space with `minH="6"`, so nothing jumps. When the control has gone, as after a `Question` or a sheet closes, the failure shows in a `Toast`.
- **Failed screen:** the error shows in the screen's main area, with `role="alert"`. It says what failed, then what to do ([voice and tone](../../docs/brand.md#voice-and-tone)), and a button labelled "Try again" retries.
- **Unavailable:** when this browser can't offer a feature at all, its control is absent.
- **Needs a step first:** when the user can make it available, a `muted` line says how in place of the control.
- **Blocked:** when the user has turned it off outside the app, such as in browser settings, the control is disabled and a `muted` line says why.
- **Not ready:** an action that can't run yet looks disabled. The reason sits on what limits it, such as the field. It is disabled too, unless a press takes the user to what is missing (`notYetButton`).
- **Obscured:** content the user chose not to see, such as a passage by a blocked author.
  - A short `muted` label on a `soft` tint stands in for the text, and the page holds no real text until the user presses it.
  - A screen reader gets a label, never the text (`platformHiddenLabels`).
  - No label claims a block that the loaded list does not hold.
  - A page that shows other people's text keeps its spinner until it knows whom the user blocks (`useBlocksAnswered`). An author it learns of later shows as "…", because obscured never means loading.
  - A list of blocks that failed to load obscures everyone but the user, and `BlocksLoadFailure` says so.
- **Loading a screen, dialog, card or block:** a `Spinner` in `primary`, in a `role="status"` region named for what loads. For a screen, mount the region at once with `opacity={0}`, so a screen reader hears of it, and show it after a second (`useHasWaited`), because a shorter wait is only a flash. No skeleton bars: they imitate content we can't predict.
- **Loading a value:** "…" or "Loading…" in `muted` with `role="status"`. "…" alone takes an `aria-label` that says what is loading.
- **Holding the height:** where the height of what is loading is known, the page holds it, so nothing shifts when it arrives.
- **Refreshing:** a list fetched again stays on screen, and stays if the fetch fails, unless the server refused the session. It tries again by itself (`createLoadRetry`), and a `muted` line says so without moving anything.
- **Changing:** text that announces a change without an error uses `role="status"`.

## Touch

- Touch targets follow WCAG 2.2 AA [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html): at least 24×24px, or enough space that a 24px circle centred on the target overlaps no other target and no other target's circle. A link inside a sentence is exempt.
- On the web an `Anchor` link is 20px tall, so it needs the spacing.
- Size comes from Tamagui's documented `size` prop and the size tokens. The exceptions are the same as for spacing, and `buttonStyles.ts`.
- A stock component that meets neither the size nor the spacing is left as it is and filed as an issue.
- Every interactive element shows a focus ring. Tamagui draws it; check it in both themes.

## Accessibility contract

Tests find elements by role, accessible name, label and visible text, so those are a contract. Styling changes freely; these change only on purpose, with the tests updated in the same commit:

- labels and visible strings
- roles, which are whatever the stock component exposes: a test never forces a role onto a component, except `ObscuredPassage`
- `aria-label`s on regions, and `role="status"` and `role="alert"`
- `aria-pressed` on a button that toggles

Every region a test needs to find has an `aria-label` or a heading. Every control has an accessible name from its visible text or its `Label`.

Inside Tamagui's `Dialog` and `AlertDialog`, a close part names itself "Dialog Close" unless it takes an `aria-label` equal to its text.

## Done

A UI change is done when:

- you have looked at every changed page in `light` and `dark` (set `prefers-color-scheme`), at 375px and at desktop width, on the web and on the iOS and Android simulators
- you have used every changed page on the web's production build and on an iOS release build (`docs/verification.md`, "Development builds and release builds"), because a development build runs different code
- the pull request names the principles in `docs/design.md` the change serves and, for a redesign, says how it beats the current design, with before and after screenshots for each platform
- every component use fits the "Components" section
- every control that changes the route is a link, and every other control is a button
- the checks in `CLAUDE.md` pass, and so does `pnpm e2e`
- every help doc that describes a control or screen you changed is right again (search `help-docs/` for its name)
