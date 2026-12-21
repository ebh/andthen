---
paths:
  - "src/ui/**"
  - "src/client/**"
  - "src/app/**"
---

# No effects

React effects are banned: `useEffect`, `useLayoutEffect`, `useInsertionEffect` and Expo Router's `useFocusEffect`. Lint fails on the import, in tests too, and `tools/verify/effectBan.repo.test.ts` fails on a comment that switches the rule off. There are no exceptions. A case that seems to need one goes to the owner before any code is written.

An effect hides when work runs behind a dependency list. The code that causes the work starts it instead.

## What to write instead

| The effect would                                          | Write                                                                                                               | Example                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Load data, or follow a socket, a timer or a browser event | A store in `src/client/services/` that starts with its first subscriber, read by a hook with `useSyncExternalStore` | `myStories.ts` with `useMyStories.ts`                 |
| Follow something for the whole app                        | The same, read once by a provider in the root layout                                                                | `accountSession.ts` with `AccountSessionProvider.tsx` |
| React to a press or a change                              | The event handler                                                                                                   | `StoryBoard.tsx`                                      |
| Move focus once the page has changed                      | `updateThen` in the event handler                                                                                   | `platformCommit.ts`, called from `StoryText.tsx`      |
| Derive state from props or other state                    | Work it out while rendering                                                                                         | `storyRules.ts`                                       |
| Reset state when a prop changes                           | A `key`, or set the state while rendering                                                                           | `useSuggestions` in `Suggestions.tsx`                 |
| Reload when the reader comes back to a screen             | `onScreenReturn`                                                                                                    | `screenReturn.ts`, called from `NewStory.tsx`         |
| Animate a change                                          | A Tamagui `transition`                                                                                              | `WriteButton.tsx`                                     |
| React to a change in layout                               | `onLayout`                                                                                                          | The room under the story in `StoryBoard.tsx`          |
| Run once when the app starts                              | A call in the entry file, or in the module that owns the work                                                       | `src/entry.ts`                                        |

## An effect under another name

These run work on render or mount as an effect does, so they are not replacements:

- `useImperativeHandle`, and the lifecycle methods of a class component. Lint fails on these imports too.
- `useSyncExternalStore` whose value the component does not use.
- A `subscribe` function or a ref callback that is made anew so that React runs it again.
- A side effect in the body of a component, in `useMemo` or in a `useState` initialiser.
