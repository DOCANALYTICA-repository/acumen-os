import { unstable_isUnrecognizedActionError } from "next/navigation";

/**
 * True when the error means this tab is still running the site from before the latest deploy: its form actions
 * or code chunks no longer exist on the server. Retrying can't fix that; only reloading the page can.
 */
export function isStaleDeployError(e: unknown): boolean {
  if (unstable_isUnrecognizedActionError(e)) return true;
  if (!(e instanceof Error)) return false;
  return e.name === "ChunkLoadError" || /Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(e.message);
}

const RELOAD_KEY = "acumen-stale-reload";

/** Reloads to pick up the new deploy, at most once a minute so a real fault can't loop the page. Returns false if skipped. */
export function reloadForNewDeploy(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* storage blocked: reload anyway */
  }
  window.location.reload();
  return true;
}
