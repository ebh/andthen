export const PIECE_ID_PREFIX = "piece-";

export function pieceId(passageId: string): string {
  return `${PIECE_ID_PREFIX}${passageId}`;
}
