/** The end of a drag over text is also a click on it. */
export function textIsSelected(): boolean {
  return (window.getSelection()?.toString().trim() ?? "") !== "";
}
