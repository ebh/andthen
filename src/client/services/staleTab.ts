import { isWebPage } from "./precachedFile";

// The script below keeps the address it reloaded under this.
const RELOADED_FOR = "reloadedFor";

/** Drops the address a tab last reloaded at, which can name a story. */
export function forgetReloadedPage(tabStorage: {
  write: (key: string, value: string) => void;
}): void {
  tabStorage.write(RELOADED_FOR, "");
}

/**
 * Answers a page that asks for one of the app's scripts that this build does not have. The new build
 * keeps none of the old one's files, so a tab still running the old build would stop there, blank. It
 * gets a script that reloads it instead, at the address it is going to. The reload gives it the new
 * build.
 *
 * Drafts and openings are kept on the device, so they survive.
 */
export async function scriptOrReload(
  path: string,
  fetchScript: () => Promise<Response>,
): Promise<Response> {
  const response = await fetchScript();

  return isGone(response)
    ? new Response(reloadOnce(path), { headers: { "content-type": "text/javascript" } })
    : response;
}

// The server answers an address it has no file for with the app's page and a 200.
function isGone(response: Response): boolean {
  return response.status === 404 || isWebPage(response);
}

/** The new build's own files are all cached, so a second reload for one file could only be a loop. */
function reloadOnce(path: string): string {
  return `if (sessionStorage.getItem("${RELOADED_FOR}") !== ${JSON.stringify(path)}) {
  sessionStorage.setItem("${RELOADED_FOR}", ${JSON.stringify(path)});
  location.reload();
}`;
}
