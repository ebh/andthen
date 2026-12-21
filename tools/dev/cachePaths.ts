import { join } from "node:path";

/**
 * What the dev tools keep outside the repository, in the user's cache folder, so that every
 * worktree of the repository shares it: the simulator registry, Maestro and built apps.
 */

/** `~/Library/Caches/andthen`. */
export function cacheDir(home: string): string {
  return join(home, "Library", "Caches", "andthen");
}

/** Where Maestro `version` is unpacked. The CLI is `maestro/bin/maestro` inside it. */
export function maestroDir(home: string, version: string): string {
  return join(cacheDir(home), "maestro", version);
}

/** The Maestro executable inside `maestroDir`. */
export function maestroBinary(home: string, version: string): string {
  return join(maestroDir(home, version), "maestro", "bin", "maestro");
}

/** Where the development client built for the native fingerprint `fingerprint` is kept. */
export function builtAppDir(home: string, fingerprint: string): string {
  return join(cacheDir(home), "builds", fingerprint);
}
