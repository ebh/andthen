import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  fetchMock.mockReset();
  // The library sends nothing for a browser that says it is driven by a program, as jsdom does.
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 Chrome/140.0.0.0");
  vi.stubGlobal("fetch", fetchMock);
  // With it the library compresses a report in the background, which the fake clock can't wait for.
  vi.stubGlobal("CompressionStream", undefined);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function goWrong() {
  window.onerror?.("Broken", "app.js", 1, 1, new Error("Broken"));
}
const HALF_AN_HOUR_MS = 30 * 60_000;

// Pins that "off" covers a report that failed to send and waits for another try, which the library's
// own way to opt out still sends, and that "off" leaves nothing in the browser.
it("sends nothing once stopped, not even a report that waits for another try", async () => {
  fetchMock.mockRejectedValue(new TypeError("offline"));
  // The library looks for the globals above as it loads.
  const { startPlatformErrorReporting } = await import("./platformErrorReporting");
  const reports = startPlatformErrorReporting("phc_test");
  goWrong();
  await vi.advanceTimersByTimeAsync(5000);
  const sent = fetchMock.mock.calls.length;
  expect(sent).toBeGreaterThan(0);

  reports.stop();
  goWrong();
  await vi.advanceTimersByTimeAsync(HALF_AN_HOUR_MS);
  expect(fetchMock).toHaveBeenCalledTimes(sent);
  expect(window.localStorage).toHaveLength(0);
  expect(document.cookie).toBe("");

  reports.resume();
  goWrong();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetchMock.mock.calls.length).toBeGreaterThan(sent);
  // The tests share this window, and its errors.
  reports.stop();
});

// Pins that turning reports on again does not bring back the ones that were waiting, and that an
// error after it is sent once, not once for each client there has been.
it("sends only new reports once resumed", async () => {
  fetchMock.mockImplementation(() => Promise.resolve(new Response("{}")));
  const { startPlatformErrorReporting } = await import("./platformErrorReporting");
  const reports = startPlatformErrorReporting("phc_test");
  goWrong();
  reports.stop();
  reports.resume();
  await vi.advanceTimersByTimeAsync(HALF_AN_HOUR_MS);
  expect(fetchMock).not.toHaveBeenCalled();

  goWrong();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetchMock).toHaveBeenCalledOnce();
  // The tests share this window, and its errors.
  reports.stop();
});
