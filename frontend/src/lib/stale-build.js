/* Purpose: a tab opened before a deploy still names the previous build's script files, which the deploy removed, so
   the next page that needs one fails with "Part of ParishLife could not be downloaded" (owner, 30 November 2026: "this
   happens a lot"). Reload once instead, so the tab takes the new build.
   Main member: the vite:preloadError listener (Vite raises it when a lazily loaded file cannot be downloaded).
   At most one reload a minute per tab, so a file that is really missing shows the page's own error instead of looping;
   offline, or where the tab cannot remember the reload, it never reloads. */
const KEY = 'parishlife-stale-build-reload';

export function onPreloadError() {
  if (navigator.onLine === false) return false;
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

if (typeof window !== 'undefined') window.addEventListener('vite:preloadError', onPreloadError);
