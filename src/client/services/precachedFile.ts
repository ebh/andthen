/**
 * Whether a new build may keep this answer as one of its files. The server answers an address it has no
 * file for with the app's page and a 200, which is what a script's address gets when another deploy
 * lands during the install. A build that kept the page as its script would be blank, and stay blank
 * when reloaded.
 */
export function isPrecachedFile(path: string, response: Response): boolean {
  return response.status < 400 && !(path.startsWith("/_expo/") && isWebPage(response));
}

/** Whether the server sent a web page, whatever was asked for. */
export function isWebPage(response: Response): boolean {
  return response.headers.get("content-type")?.startsWith("text/html") === true;
}
