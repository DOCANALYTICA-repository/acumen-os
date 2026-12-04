"use client";

import { isStaleDeployError } from "@/lib/stale-deploy";

/**
 * Last resort when the root layout itself fails (e.g. the database is unreachable): replaces the whole document,
 * so it can't use the site's layout or stylesheet and styles itself inline.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f6f7f9", fontFamily: "system-ui, sans-serif", color: "#0a0f1c" }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Acumen is having trouble</h1>
          <p style={{ color: "#4b5563", fontSize: 14, lineHeight: 1.5, margin: "0 0 20px" }}>
            The site couldn&apos;t load right now. Wait a moment and try again.
            {error.digest ? ` (code ${error.digest})` : ""}
          </p>
          <button
            type="button"
            onClick={isStaleDeployError(error) ? () => window.location.reload() : reset}
            style={{ background: "#2563eb", color: "#fff", border: 0, borderRadius: 12, padding: "10px 20px", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
