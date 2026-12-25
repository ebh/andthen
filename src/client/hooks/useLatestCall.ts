import { startTransition, useActionState } from "react";

/**
 * A function that runs `run` as the latest committed render has it, however long ago the caller got
 * hold of the function. Call it from an event or after a wait, never while rendering.
 */
export function useLatestCall(run: () => void): () => void {
  // React hands a dispatched action to the newest one it has been given.
  const [, dispatch] = useActionState<null>(() => {
    run();

    return null;
  }, null);

  return () => {
    startTransition(dispatch);
  };
}
