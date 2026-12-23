# Design

The standard every UI change is judged against: what the app should feel like, what each platform owns, and how screens are put together. `.claude/rules/ui.md` holds the checkable rules for building to it; `docs/brand.md` holds the name and the voice.

This file holds what stays true when a screen is redesigned. How one screen looks is decided in its redesign issue and then lives in the built screen, so it is not described here.

## The experience

The app is a story that a group writes together, with the turn passing between writers. The story fills the screen, writing happens at the end of it, and everything else waits until it is wanted. The surface is flat, like a printed page, and only what floats over it, such as a dialog, a menu or a sheet, is raised: depth tells people that something sits above the page. Two goals share equal weight: this experience, and an app that is native on each platform and still And then (see "Native and shared").

## Principles

A principle is a test a change can fail. Each carries its reason and its test.

- **The story is the interface.** People come to read and write, so anything that competes with the text has to earn its place.
  - Test: could this be reached on demand instead of shown by default?
  - Authors follow it too. Accountability needs them findable, not visible all the time.
- **Writing together feels live.** The group is the point of the app, so a writer should see what another writer did without asking.
  - Test: does a change by someone else reach the screen without a reload, and does a change that lands out of sight leave a sign?
- **Calm, not empty.** A screen with little on it reads as ready, while a bare one reads as broken.
  - Test: when there is nothing to do, does the screen say so in one line, and does it hold back every control the moment does not need?
- **AI helps only when the writer asks, and never steers.** Text that appears before the writer chooses it shapes what they write.
  - Test: can this text reach the writer's draft, or their sight, before they ask for it?
- **A change you didn't make never hides what you wrote.** Typing takes effort, and a change by someone else, such as the turn passing, is not the writer's doing.
  - Test: when the story changes under a writer who has typed something, is their text still on screen, and does a line say what changed?

## How the design changes

- **The current design has no special protection.** A UI change asks what the app would look like if it were designed from scratch with that change in it, and includes the restructuring when the answer differs. Keeping a screen as it is needs the same justification as changing it, and change for its own sake does not count.
- **A redesign has to beat the current one on the principles, and its pull request says how.** The review looks at the whole app, not just the change, with before and after screenshots for each platform, size and theme. It may reject a change that is merely fine.
- **Each milestone ends with a review of the whole screenshot gallery against the principles.** What has drifted becomes a refactor issue in the next milestone.
- **People test a redesign before it replaces the current one.** A review cannot certify a design; people using it can. What they say feeds back into the principles. A clickable prototype at phone width is a cheap way to ask before building.

## Native and shared

Someone on an iPhone should think this is an iOS app, someone on Android an Android app, someone in a browser a web app. Someone comparing two screens should still think it is And then.

- **Each platform owns its controls, navigation, motion and haptics.** People already know how their platform behaves, and a control that behaves differently feels broken.
- **Everything else is shared:** the screens in the same order with the same names, the story's typography, the brand colours, the voice and the key moments. A person finds their way around someone else's phone because of it.
- **The brand colour feeds each platform's own theme.** A native control takes the colour through the theme, so it follows the system's own look without being restyled.
  - Both schemes share the brand ramp, and contrast is checked per scheme to WCAG AA. `.claude/rules/design-system.md` holds the values.
  - The brand colour wins over the wallpaper's colours on Android, so two people comparing phones still see And then.
- **Platform differences come from the stock components, which draw each platform's own control, from the few `.native.tsx` files already in `src/ui`, and from `platform*.ts` pairs in `src/client/platform`.** A domain component or screen has no platform twin, so one tree serves every platform. A story-unaware wrapper in `shell/`, such as `ChoicePicker`, may have one. The sign-in form is the one place a screen differs: Clerk draws it on the web and the apps draw their own.

## Layers

Three layers, each built from the one before:

- **UI component:** a stock control (Tamagui, `@expo/ui` or React Native) used directly, such as a switch, a button or a sheet. It is unaware of the story and has no story words in it, so each platform can draw it its own way.
- **Domain component:** knows about stories, writers, turns or passages, and is built from UI components. It carries no platform branch of its own.
- **Screen:** a page put together from both, with a route.

Each layer has a folder in `src/ui`: `ui-components/custom/` for the few UI components we write (a stock one needs no file), `domain-components/` and `screens/`. `shell/` holds what belongs to no layer: the app frame, navigation, services mounted once, page layout, and story-unaware wrappers that are not custom UI components.

A responsive screen sets values with media conditions and branches on `useMedia` only where the tree itself differs. Conditions keep one tree for every size, which is what keeps platforms and sizes from drifting apart.

The story page has its own design for a phone, a tablet and a desk, because each has a different amount of room to spare. A phone gives the screen to the story and opens the rest over it, a tablet adds the margin of names, and a desk keeps the turn and the actions in a rail. `storyLayout` picks one, and the page is built from the same components in each.

## Component library

The library lists the kinds of UI component the app uses. Each row is a kind of control, drawn by a stock component used with its documented props, such as a `Button`'s `theme` and `variant`, and not a file we own. A stock component follows its platform for free, so a custom one is allowed only where no stock one can do the job. It lives in `src/ui/ui-components/custom/`, needs the owner's approval through a hook, and needs an entry in `allowed.json` with the reason.

An entry holds four things:

- what it is for
- when not to use it
- how each platform shows it
- what tests and screen readers rely on

The table gives the first two for each UI component. The other two are written with the component, because they describe what exists.

| UI component   | For                                                                                                                                                                                                                                                                                                                        | Not for                                                                          |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Main action    | The one thing a screen is for: the stock primary `Button`, the same on every platform, with no placement of its own                                                                                                                                                                                                        | A second action on the same screen                                               |
| Button         | An action that submits or changes something, ranked primary, secondary or quiet                                                                                                                                                                                                                                            | Moving to another route; use a link                                              |
| Link           | Moving to another route                                                                                                                                                                                                                                                                                                    | An action that changes something                                                 |
| Switch         | A setting that takes effect the moment it changes (Tamagui `Switch`, `native="mobile"`)                                                                                                                                                                                                                                    | An option sent later with a form                                                 |
| Checkbox       | An option sent with a form (`@expo/ui` `Checkbox` inside `Host`: a box on the web and Android, the platform switch on iOS, where only the switch toggles and not its label). "New paragraph" is Tamagui's `Checkbox`, because it sits in the writing bar, looks the same on every platform and must not close the keyboard | A setting that applies at once                                                   |
| Menu           | The actions on one item, opened by a visible trigger (Tamagui `Menu`; the platform's own menu in the apps)                                                                                                                                                                                                                 | Actions hidden behind a long-press or a right-click, which most people never try |
| Sheet          | Detail about the current screen that is not the screen's own content: a sheet on a phone, a floating panel on a tablet (`RaisedPanel` draws both), and a column beside the content on a desk                                                                                                                               | Content the screen is for, or a confirmation                                     |
| Picker         | One choice from a list too long to show as buttons (`ChoicePicker`: Tamagui `Select` on the web, `Menu` in the apps)                                                                                                                                                                                                       | A short list, where buttons show every choice at once                            |
| Toast          | How an action went once the control that started it has gone, with "Undo" where one tap undoes it                                                                                                                                                                                                                          | An error to act on beside its control                                            |
| Confirm dialog | An action that cannot be undone in one tap                                                                                                                                                                                                                                                                                 | An action one tap undoes                                                         |
| List           | A run of like items                                                                                                                                                                                                                                                                                                        | One item, or a layout                                                            |
| Text input     | Words a person types (Tamagui `Input` or `TextArea`, named by `aria-label` or `accessibilityLabel`)                                                                                                                                                                                                                        | The story's own writing, which is a domain component                             |

## Motion and haptics

- **A haptic marks only what needs the person.** A haptic on every change becomes noise, so, for example, the moment it is your turn gets one and another writer's turn does not.
- **A change that lands out of sight leaves a sign.** The person is reading elsewhere, so, for example, a passage that arrives off screen gets a marker they can follow.
- **Reduced motion keeps the change and drops the movement.** The information matters and the animation does not.
- **Each platform uses its own motion:** springs on iOS, Material motion on Android.

## Glossary

- **UI component, domain component, screen:** the three layers above.
- **Component library:** the list of UI components and their entries.
