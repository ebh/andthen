import type { PassageView } from "../../shared/api";
import type { PassagePlace } from "./marginPlaces";

export function lastPassageReached(
  passages: readonly PassageView[],
  places: ReadonlyMap<string, PassagePlace>,
  bottom: number,
): string | null {
  return passages.findLast(({ id }) => (places.get(id)?.bottom ?? Infinity) <= bottom)?.id ?? null;
}

/** Whether `passageId` comes after how far the reader has read. Any passage does when that is unknown. */
export function isFurther(
  passages: readonly PassageView[],
  passageId: string,
  readTo: string | null,
): boolean {
  const index = (id: string | null): number => passages.findIndex((passage) => passage.id === id);

  return index(passageId) > index(readTo);
}
