// Files a later click will need, fetched once the page is drawn and has nothing better to
// do (DGS 2026-12-24: "make the app and the course site more lightweight"). The page is
// up as soon as without them, and the click waits for nothing and needs no connection.
// Only for what a click did at once while the page still brought the files along: an
// email's copy, which some browsers allow only during the click itself, and a tab of the
// course rules. What a click has always fetched (a transcript's reader, Print) is not.

/** Runs `fetchFiles` when the page is idle, about three seconds from now at the latest.
 * False, and nothing asked, while the browser is offline: Safari remembers a file that
 * could not load until the page is reloaded, and the click would then fail as well once
 * the connection is back. */
export function whenIdle(fetchFiles: () => Promise<unknown>): boolean {
  if (!navigator.onLine) return false;
  const run = (): void => void fetchFiles().catch(() => undefined); // the click that needs them says why they are missing
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 3000 });
  else window.setTimeout(run, 1500); // Safari has none
  return true;
}
