import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Moves the finished folder `staging` to `final`, which every worktree shares. When another run
 * has already published a complete `final`, that one stays and `staging` is deleted: replacing it
 * could pull a folder out from under a run that is reading it. A `final` that is not complete is
 * replaced. `staging` is gone afterwards either way.
 */
export function publishFolder(
  staging: string,
  final: string,
  isComplete: () => boolean,
): "published" | "kept" {
  try {
    if (isComplete()) {
      return "kept";
    }
    mkdirSync(dirname(final), { recursive: true });
    rmSync(final, { recursive: true, force: true });
    renameSync(staging, final);

    return "published";
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
