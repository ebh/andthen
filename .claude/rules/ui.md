---
paths:
  - "src/app/**"
  - "src/ui/**"
  - "src/client/**"
---

# UI rules

These are the rules every new page and control follows. The code shows what exists; this file says how to build the next thing. `docs/design.md` is the standard a UI change is judged against: read it before designing a screen or a component. To change a theme, palette or font, read `.claude/rules/design-system.md`.

The app exists to be read. Every visual decision serves the story text first.

## Story first

- On a story page the story text is the largest, highest-contrast thing. Status, buttons and links stay quieter than the prose.
- Authors exist for accountability: tracing who wrote something offensive, and crediting a good contribution. They are never part of the reading, so they stay findable and quiet.
  - From `md` up, authors sit in a margin beside their paragraph.
  - Below `md` there is no room for a margin, so authors hide behind a switch that is off by default. Show less where there is less space.
  - Pressing an author's name opens a menu: "Highlight passages" (a checkable item), and "Block <name>" or "Unblock <name>". The author button carries no `aria-pressed`; the pin is the menu's checkable item. Hover and keyboard focus still preview the highlight.
- Hover is for wide screens; its phone equivalent is tap. Anything hover reveals, a tap or keyboard focus reveals too.
- A gesture nobody is told about is never the only way to reach something. People who don't find it, and people on a screen reader or keyboard, would never reach it.
- Colour never carries a meaning alone. The current writer, an author and a limit each also show in text or shape.
- Paragraphs sit bare on the page, separated by space alone, so they read as one continuous text.

## Layout

- Build pages from `YStack` and `XStack` and their documented style props.
- Spacing uses the space tokens. Widths use the content-width tokens: `simplePage` 672px, `narrow` 448px, `story` 796px, `passage` 620px. A page needs no other pixel value. Exceptions: the one-pixel hairline (`borderWidth={1}`, as Tamagui's own controls use), the obscured stand-in's `blur(4px)`, because Tamagui has no blur token, and the safe-area insets in `SafeAreaFrame`, which the device gives as pixel values. A fixed width that is not a text column, such as a rail or a bar's width, uses a size token.
- Design for a 375px-wide phone first, then widen. `md` (768px) is the only breakpoint a layout changes at.
- Set values that differ by size with media conditions, such as `gap="2 md:1"`, so one tree serves every size. Branch on `useMedia` only where the tree itself differs.
- Page padding is `5` on a phone. On a phone, sections of a page are `8` apart and the parts inside a section are `2` to `4` apart. On iOS the home page's left column keeps `5` at `md` as well, because the native large title sits at that inset on a wide screen; only the web widens it to `16`.
- Text lines stay readable: prose is at most `passage` wide, and a short intro or form at most `narrow`.
- Every page scrolls itself: its root is inside `PageScroll` (`SimplePage`, `NewStory` and `StoryBoard` use it). The iOS native stack's large title collapses only when the screen's own scroll view is its first child. A page's root fills a short screen with `grow={1}`, never `flex={1}`: its zero basis clamps the page to the screen height while the content overflows.
- The `Composer` and the start-a-story form scroll themselves clear of the on-screen keyboard with `useKeepAboveKeyboard`, which gives the passage field its `onFocus`, `onBlur`, `onType` and `onCaretMove`. On the story page the buttons float in `AddBar`, so the `Composer` passes the height of the room under the story as `clearanceBelow` and the field ends above the bar, not under it. Both also pass the hook their own layout, so the page follows a draft that wraps onto a new line. `scrollPastField` decides how far: a writer at the end of the draft sees everything down to the button, and a writer who has gone back to an earlier line keeps that line in view. A change the writer did not make, such as a bar that grows, moves the page only if the caret's line was in view before it (`caretLineShows`), so a writer who has scrolled up to reread stays there. The start-a-story form leaves its name field out: the hook scrolls the whole form to sit above the keyboard, which would push the name field off the top of a short screen. The hook reads `PageScrollContext`, so it must run in a component that sits under `PageScroll`, not in the component that renders it (`NewStory` renders `NewStoryPage` for this reason). `PageScroll` sets `keyboardDismissMode="interactive"`, so a drag down the page closes the keyboard. `PageScroll` only brings the focused field into view, so a button under the field would stay behind the keyboard. Android is not covered.
- What floats at the bottom of the page above the keyboard goes inside `AboveKeyboard`, which stays mounted while its content comes and goes. In the iOS app it is React Native's `KeyboardAvoidingView`, which learns where the keyboard is only from events that arrive while it is mounted: one that mounts as the keyboard opens stays behind it.
- The root layout wraps the app in `SafeAreaFrame`, which pads the sides and bottom by the device's insets in the store apps. The top is left to the native header and to `PageScroll`. A page never pads for the status bar itself. On the web it fills the part of the window that shows (`createVisibleArea`): a phone's browser lays the page out behind its on-screen keyboard, and Safari behind its toolbar too, so without this whatever a page pins to the bottom is covered. It then brings a focused `Input` back into view; a passage field does that itself with `useKeepAboveKeyboard`, which knows about the bar.
- Navigation is the platform's own (`AppNavigator`): the browser's history and URLs on the web, and the native stack in the iOS app, with a large title on the home page, the system back button and swipe back. The header names the app and each route, so on iOS `Wordmark` and `YourStoriesLink` render nothing. Never set `headerStyle.backgroundColor` on the stack: on iOS 26 it hides the large title. `PlainHeader` sets it for a page shown where the story was, because its header is opaque, and the router paints that white in dark mode too.
- Browser-only code stays off the store apps. `InstallButton.native.tsx` renders nothing. Wording and behaviour that differ by platform sit in a `platform*.ts` pair in `src/client/platform`, so a domain component or screen has no platform twin for them. The UI components that differ because the platform's UI does (`SafeAreaFrame`, `AboveKeyboard`, `RouteLink`, `AppNavigator`, `Wordmark`, the sign-in form) have a `.native.tsx`, and `useKeepAboveKeyboard` has a `.native.ts`. A client hook that a shared component needs stays in both bundles and picks its platform through its `platform*.ts` pair.
- A notice from the app (not from the page) sits in a bar under the page, in the page flow. It takes its space from the bottom, so the story text and controls never move or hide behind it.
- A simple page (loading, error, not found, a lone form) is one centred column, at most `simplePage` wide. The web adds the wordmark at its top-left; on iOS the header names the page.
- The page is flat, like a printed page: a region is set apart by a `border-color` hairline or a tint, never by a shadow or elevation.
- A region on the page may take the `level2` tint, such as the join card, the home page's panel and the update bar. Only what floats over the page, such as a dialog, a menu or a sheet, is raised: `theme="level2"` with the `background` fill and a `border-color` hairline.
- Your stories on the home page is a hairline list in the order the Worker returns, which puts the stories where it is your turn first.
  - Each row is a `RouteLink` holding a status line above the story's opening.
  - The row for your turn takes the `level2` tint and a `primary` rule on its left, and its status line is `primary` and semibold. The words "Your turn" are the sign that does not depend on colour.
  - The link takes `py="0"` and a `YStack` inside it holds the padding and stacks the two lines. The native link adds its own `py="3"` and sets direct text children in one line.
- A layout becomes a pattern for other screens only once a second screen needs it. The home page's two-column wide layout is its own and is not copied.
- The story page puts the story first. The writers' row sits above it, and the story sheet holds what is about the story but is not the story.
  - The writers' row shows each writer's initials in turn order from whoever holds the turn, with a `Progress` bar under the holder's initials that empties as their time runs out. The holder's initials are filled and the row's words say whose turn it is, so colour is not the only sign. Pressing the row opens the sheet.
  - The sheet holds the turn order, the time left, a skip button, notifications, install, contact, the invite link and leaving. While nobody else has joined, the invite link stays on the page with the "Nobody else has joined yet" line.
  - The sheet is the `@expo/ui` `BottomSheet`, rendered only while it is open: the web sheet never unmounts, and its overlay then blocks the page (#365). The web sheet also makes everything outside itself inert, so a dialog never opens from inside it. A button in the sheet closes it and opens the dialog on the page, as "Leave story" does.
  - On a phone, a gear opens a second sheet, "Settings", that holds "Show authors". The gear is the native header's right-hand button on iOS (`Stack.Toolbar`) and a quiet button beside "Your stories" on the web. From `md` up the authors always show, so there is no gear. Settings are the reader's own, as opposed to the story sheet's, which are about the story.
  - On a phone, "Write your passage" is the primary `Button`, pinned to the bottom of the screen. It slides up only while the composer is below the screen and nothing is written, and steps aside once the composer's top is in view (`composerBelowScreen`) or a draft exists. It focuses the passage field. The slide is a Tamagui `transition`, with the animation driver given to that button alone (`docs/constraints.md`, "Tamagui").
  - Writing happens at the end of the story, in the `Composer`: a bare `TextArea` in the story's typeface with no box and no visible label, so it reads as the next words of the story. A stock `Label` inside Tamagui `VisuallyHidden` goes with it, and the field names itself with `aria-label`, because `Label` cannot reach a native field. The `VisuallyHidden` is `aria-hidden`: on iOS it would otherwise be a second, one-pixel "Your passage" element that a screen reader reads and Maestro taps instead of the field. The field's name is "Your passage" followed by its placeholder, so a Maestro flow matches it with the pattern "Your passage.*". Its placeholder is "And then…". The opening passage on the start-a-story form is the same `PassageField`, with a visible label and a box because it is a form field.
  - The length line (`LengthLine`) is a thin stock `Progress` that fills as the passage grows, with a label under it: "268 left", or "12 over" past the limit. The line turns `error` red past the limit, the label's words change with it, and the text is never cut or marked. The field names the label with `aria-describedby` and sets `aria-invalid` past the limit.
  - `AddBar` floats above the on-screen keyboard at the bottom of the story page, outside `PageScroll`, so "Add to the story" is never hidden behind the keyboard. It holds the length line, the "New paragraph" checkbox, "Add to the story" (the primary `Button`) and "Suggest" (secondary). "Suggest" opens `SuggestionsSheet`, a `BottomSheet` built like the story sheet (rendered only while open, a heading first, a `TamaguiProvider` inside). It shows a `status` spinner while the suggestions load, a `role="alert"` message if they fail, or the options as separate outlined `Button`s in the story typeface. Picking one closes the sheet and puts the text in the draft with the cursor in the field; the inline "Undo" line brings back the draft it replaced. Nothing is sent by a pick. The main action comes first in the tree so a screen reader reads it before "Suggest", and the row is reversed to put "Suggest" on the left. When the turn passes while the writer has text in the field, the `Composer` and `AddBar` stay: the text is kept and still editable, "Add to the story" is disabled, "Suggest" is gone, and a `role="status"` line at the top of `AddBar`, which floats above the keyboard, says "Your turn passed. It’s Ada’s turn." (only the first sentence while nobody holds the turn). The composer goes once the field holds no text, and while the passage is being sent. A passage that is empty or too long disables the main action and it looks disabled; while it sends, the button stays enabled and full strength with `aria-busy` and the words "Adding…". On the web, ⌘↵ and Ctrl+Enter add the passage.
  - A portal such as the sheet sits outside the root provider's font and theme classes on the web, so the sheet wraps its content in a `TamaguiProvider`.

## Components

The kit is Tamagui. Its components are used as they come, doing what its docs say they can do and nothing more. Only the theme is ours. Stock components (Tamagui, `@expo/ui`, React Native) win over any component we write. `docs/design.md` names the three layers a screen is built from; a UI component has no story words in it.

- Allowed, because the docs describe it:
  - theme tokens and the Tamagui config
  - a component's documented props and state props
  - a prop that the [React Native docs](https://reactnative.dev/docs) or [react-native-web docs](https://necolas.github.io/react-native-web/docs/) list for the component underneath, whether or not the Tamagui page links to them. Two examples:
    - `autoComplete` on `Input` and `TextArea`, which wrap React Native's `TextInput`.
    - `aria-pressed` on `Button`, from react-native-web's [accessibility props](https://necolas.github.io/react-native-web/docs/accessibility/), which every View accepts.
  - a component's parts composed in the structure its docs show, such as `AlertDialog`'s `Trigger`, `Portal`, `Overlay`, `Content`, `Title`, `Description` and `Cancel`.
- Not allowed:
  - a prop that none of those docs list for that component, such as a `role` override that changes what a component exposes. `aria-label` is documented by React Native and allowed: an `aria-label` equal to the visible label, on a field whose `Label` cannot reach it on native, or on a dialog's Cancel and Destructive parts, whose stock name is fixed. A text box takes `aria-label` too, never `accessibilityLabel`, which React Native Web passes to the page as an invalid attribute
  - a handler that works around a bug in a stock component, such as restoring focus that a `Dialog` drops when it closes. Our own behaviour built with documented methods, such as `focus()` on a `TextInput`, is allowed.
  - a wrapper that adds behaviour, a patched package, or a hand-built replacement for a component Tamagui has
  - a wrapper that only renames, fixes a default, picks a variant or bundles stock components: it is a custom UI component, covered below
- A bug in a stock component is filed as a GitHub issue, not fixed in our code. A test that has to avoid the bug links the issue.
- A UI component we write ourselves is the exception, and it is allowed only when no stock component can do the job.
  - It lives only in `src/ui/ui-components/custom/`. A hook asks the owner before a file is created there or a shell command that can write there runs, and every file needs an entry in `allowed.json` with the reason.
  - The proof is the library's source: the stock components tried, the prop or behaviour missing, and the file and line. A comment of ours is not proof.
  - A look we dislike, such as a pale focus ring or low contrast, is a theme matter or a library bug filed as an issue, not a reason.
  - The folder is a short list of exceptions, not examples to copy. Adding to it is rare.
- One exception: the web sign-in page (`src/ui/screens/SignIn.tsx`) hosts Clerk's own `<SignIn/>` component and passes it `appearance` colour values taken from our theme roles, and our font. Clerk draws its form with its own CSS, so it takes values, not theme keys. Nothing else on the page, and no other page, uses Clerk's components.
- The obscured stand-in (`src/ui/ui-components/custom/ObscuredPassage.tsx`) is a `Text` that sets `role`, `aria-label`, `tabIndex` and `onKeyDown` on the web, and `role` in the store apps. A `Button` is a block and would break the paragraph's line. No other `Text` sets `onKeyDown`, and none sets `aria-label` but the "…" in place of a passage that is loading. A revealed passage takes `tabIndex={-1}` so focus stays at its place in the story. A `Paragraph` takes `role` only as `status` or `alert`.
- Each page has one level-1 heading, the wordmark, and a level-2 heading for each section that has a title. A heading takes its font props from `src/ui/shell/textStyles.ts` (`.claude/rules/design-system.md`).
- Keep the root layout's import of `@tamagui/core/reset.css` before `tamagui.generated.css`. Without it the browser's default 2px outset border shows on the `Switch`'s `<button>` and the thumb sits over it. Its one known side effect: a `TextArea` loses its resize grip.

### Colour

- Page code names theme keys that say a role: `background`, `color`, `border-color`, `muted`, `highlight`, `primary`, `error`.
- It names themes by role too: `level2`, `brand`, `destructive`, `scrim`.
- It never names a palette token such as `brand-600`, or a ramp key such as `color-4`.

### Choosing a control

- A link changes the route (the URL). A button does not: it submits, toggles or acts.
  - A button may move the route once its action finishes, such as a form that creates a story and then opens it. It is still a button.
  - A link to a route is a `RouteLink` (`src/ui/shell/RouteLink.tsx`): a stock `Anchor` inside an Expo Router `Link` with `asChild`. Never put a bare `Anchor` in a `Link`: in the store apps it would also open the route as a URL (`RouteLink.native.tsx` says why). A `Button` never takes an `href`.
  - `RouteLink` and `RouteLink.native.tsx` are an existing wrapper outside `src/ui/ui-components/custom/`, kept until they are removed or listed there. The native file works around a bug in `Anchor`, which the rules above otherwise forbid. Do not copy either.
- A `Switch` is a setting that takes effect the moment it changes.
- A `Checkbox` is an option sent with a form. It is `Checkbox` inside `Host`, both from `@expo/ui`, because Tamagui's `Checkbox` draws a typed glyph and not the platform's mark. `Host` takes `seedColor={theme.primary.val}`.
  - Each platform draws it its own way. On the web it is an 18px box with an SVG tick over a hidden `input`, in the system font, because it takes no style or font props; its row is 20px tall, and that is the accepted web look. On iOS it is a SwiftUI `Toggle`, which is a switch, the platform's own control, so iOS has no check box. Only the switch itself toggles there: pressing the label text does nothing, and no stock prop changes that. On Android it is a Material check box.
- A stock Tamagui `Menu` lists actions on one item. A visible trigger opens it by press, such as an author's name.
  - On iOS and Android it is the platform's own menu: `src/entry.native.ts` imports `@tamagui/native/setup-expo-ui-menu` to register Tamagui's native adapter once; the web keeps Tamagui's popover. Items are direct children of `Menu.Content`, with no wrapper component around one.
  - Never `ContextMenu`: it hides its actions behind right-click or long-press, which reviewers and most people never try, and long-press is how a phone selects text.
  - A menu item that applies at once needs no confirm dialog when one tap undoes it, such as Block and Unblock.
- An `AlertDialog` confirms an action that can't be undone in one tap. It is `native`, so the iOS and Android apps show the platform's own alert. Its overlay is `theme="scrim"`. Its `Content` takes only layout props, with `mx="5"` so it never runs flush to a phone's edges.
  - The alert reads its title, description and buttons from the parts. The description is one string child, and the confirming button is `AlertDialog.Destructive`: a plain `Button` is not read into the alert.
  - Every button closes the dialog. A failure shows as an `error` `Paragraph` under the trigger, outside the dialog. When the trigger is in the story sheet, which closes first, the failure shows in the page's alert region instead, and a `status` line says "Leaving…" while the request runs.

### Buttons

Every button states its rank, and every button is `size="xl"`.

- Primary: `theme="brand"`, a solid fill. A screen has at most one, for its main action.
- Secondary: `variant="outlined"`. This is the default for any action that is not the main one.
- Quietest: `variant="quiet"`, no border, for an action the user rarely wants, such as leaving.
- Destructive confirm: `theme="destructive"`, a solid red fill, only inside a confirm dialog.

### Switches

Every switch is built the same way:

- an `XStack items="center" gap="3"`
- holding a `Label` with `htmlFor`, then a stock `Switch` at `size="xl"` with `native="mobile"` and `Switch.Thumb`
- the switch is named through `nativeProps={{ accessibilityLabel: <the label text> }}`, because on iOS and Android the `Label` does not reach it. React Native passes `nativeProps` straight to the native switch, which reads `accessibilityLabel` and ignores `aria-label`
- a disabled switch also passes `disabled` inside `nativeProps`, because the native branch drops the top-level `disabled`
- the `Label` text says what turning it on does, as a statement: "Show authors", not "Authors?"

### States

- **Working:** while a request is in flight, its control is disabled. A main action that has just been pressed is an exception: it stays enabled at full strength with `aria-busy` and ignores presses, so "adding" looks different from "not ready" ([#292](https://github.com/ebh/andthen/issues/292)). A dialog's trigger is the exception too: it stays enabled with `aria-busy`, because the dialog returns focus to it, and a disabled button would drop focus to the page. A button's text changes to the action in progress, ending in "…", such as "Leaving…".
- **Failed action:** a failed action shows an `error` `Paragraph` with `role="alert"`, next to the control that failed. A passage that fails to send shows it under the field, because its button floats in `AddBar`. It has `minH="6"`, so the space is held before any error shows and nothing jumps.
- **Failed screen:** a screen that can't load shows its error in the screen's main area, with `role="alert"`. The words say what failed, then what to do ([voice and tone](../../docs/brand.md#voice-and-tone)), and a "Try again" button retries. Every button that reloads a screen that failed to load is labelled "Try again".
- **Unavailable:** when this browser can't offer a feature at all, its control is absent.
- **Needs a step first:** when the user can make it available, a `muted` line says how in place of the control, such as installing the app.
- **Blocked:** when the user has turned it off outside the app, such as in browser settings, the control is disabled and a `muted` line says why.
- **Not ready:** an action that can't run yet is disabled, and it looks disabled. The reason sits on what limits it, such as the field.
- **Obscured:** content the user chose not to see, such as a passage by a blocked author.
  - On the web it shows a blurred stand-in the same length as the text. In the store apps it shows a short label in its place, in `muted`: "Hidden: you blocked <name>", underlined because a press shows the text, or "Hidden opening" where it cannot be pressed. iOS draws no blur on text inside a paragraph, so a stand-in there is readable nonsense.
  - The page holds no real text until the user presses it.
  - Screen readers get a label, never the text. On the web it is "Passage by <name>, hidden because you blocked them", or "Opening passage, hidden because you blocked its author" where it cannot be pressed. No label claims a block that the loaded list does not hold. Until then both end in "hidden until your blocked users load", and the store apps say "Hidden passage". An opening sent without its author says "hidden because its author isn’t known". In the store apps it is the short label the page shows (`platformHiddenLabels.native.ts`), because VoiceOver reads the words inside a paragraph and ignores an `aria-label` there.
  - Blur means obscured and nothing else, and obscured never means loading. A page that shows other people's text keeps its spinner until it knows whom the user blocks (`useBlocksAnswered`), and then stays up. An author it learns of later shows as "…" in `muted`, a value that is loading, which cannot be pressed.
  - A list that failed to load, or took over 10 seconds, obscures everyone but the user. `BlocksLoadFailure` then says so above the text it hides, with a "Try again" button. While a retry is out, a `muted` "Loading blocked users…" takes the place of the error.
- **Loading a screen:** Tamagui's `Spinner` in the `primary` colour, in a `role="status"` region named for what loads. No skeleton bars: they imitate content we can't predict.
- **Loading a value:** one value still arriving beside a label that is known. Show "…" or "Loading…" in `muted` with `role="status"`. "…" alone takes an `aria-label` that says what is loading. The spinner is for a whole screen, dialog, card or block, not one value.
- **Holding the height:** where the height of what is loading is known, the page holds it, so nothing shifts when it arrives. Where it is not known, the loading block sits where the content will go.
- **Changing:** text that announces a change without an error uses `role="status"`.

## Touch

- Touch targets follow WCAG 2.2 AA [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) (2.5.8). A target meets it in one of two ways:
  - It is at least 24×24px.
  - Or it has enough spacing: a 24px-diameter circle centred on it overlaps no other target and no other target's circle.
- A link inside a sentence of text is exempt.
- Size comes from Tamagui's documented `size` prop and the size tokens, never from a pixel value on one element.
- Measured on the web: `Switch` at `size="xl"` is 28px tall, `Button` at `size="xl"` is 50px, and `Anchor` links are 20px. A link therefore needs the spacing exception.
  - `Checkbox` has no `size` prop: on the web its box is 18px in a 20px row, and on iOS and Android its size is the platform's.
  - On iOS and Android the native `Switch` ignores `size` once it has `native="mobile"`.
- A stock component that meets neither the size nor the spacing is left as it is and filed as an issue.
- Everything a user needs is visible, or reachable by tap and keyboard.
- Every interactive element shows a focus ring. Tamagui draws it; check it in both themes.

## Accessibility contract

Tests find elements by role, accessible name, label and visible text, so those are a contract. Styling changes freely; these change only on purpose, with the tests updated in the same commit:

- labels and visible strings
- roles, which are whatever the stock component exposes: a test never forces a role onto a component, except the obscured stand-in below
- `aria-label`s on regions, and `role="status"` and `role="alert"`
- `aria-pressed` on a button that toggles
- the obscured stand-in's role and name: a `button` named "Passage by <name>, hidden because you blocked them" that reveals on Enter or Space, or an `img` named "Opening passage, hidden because you blocked its author" where it cannot be pressed (the "Obscured" state above has the variants)

Every region a test needs to find has an `aria-label` or a heading. Every control has an accessible name from its visible text or its `Label`.

Inside Tamagui's `Dialog` and `AlertDialog`, a close part names itself "Dialog Close" unless it takes an `aria-label` equal to its text, as `AlertDialog.Cancel` and `AlertDialog.Destructive` do. Tests find those by role and name, scoped to the dialog.

## Done

A UI change is done when:

- you have looked at every changed page in `light` and `dark` (set `prefers-color-scheme`), at 375px and at desktop width, on the web and on the iOS and Android simulators
- the pull request names the principles in `docs/design.md` the change serves and, for a redesign, says how it beats the current design, with before and after screenshots for each platform
- every component use fits the "Components" section
- every control that changes the route is a link, and every other control is a button
- the checks in `CLAUDE.md` pass, and so does `pnpm e2e`
