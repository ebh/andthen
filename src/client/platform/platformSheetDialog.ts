const SCRIM_PERCENT = "55%";

/**
 * Names the web sheet's dialog, dims the page as the app's other dialogs do, and gives the sheet's
 * heading the first focus. The sheet has no prop for its name or its dimming, and otherwise focuses
 * its first button, which then opens with a focus ring round it.
 */
export function readySheetDialog(
  content: unknown,
  { title, scrim }: { title: string; scrim: string },
): void {
  if (!(content instanceof HTMLElement)) {
    return;
  }

  const dialog = content.closest("dialog");
  const heading = content.querySelector("h2");
  const overlay = dialog?.querySelector("[data-testid=expo-ui-bottom-sheet-overlay]");
  if (overlay instanceof HTMLElement) {
    overlay.style.backgroundColor = `color-mix(in srgb, ${scrim} ${SCRIM_PERCENT}, transparent)`;
  }
  const showsSomethingElse = dialog?.open === true && dialog.ariaLabel !== title;
  dialog?.setAttribute("aria-label", title);
  heading?.setAttribute("tabindex", "-1");
  heading?.setAttribute("autofocus", "");
  if (showsSomethingElse) {
    heading?.focus({ preventScroll: true });
  }
}
