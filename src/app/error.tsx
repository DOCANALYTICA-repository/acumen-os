"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Card, Container, cls } from "@/components/ui";
import { isStaleDeployError, reloadForNewDeploy } from "@/lib/stale-deploy";

/** Any page that crashes while rendering lands here instead of a blank screen. */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // A tab left open across a deploy can't recover by re-rendering, only by loading the new version.
  const stale = isStaleDeployError(error);
  useEffect(() => {
    console.error(error);
    if (stale) reloadForNewDeploy();
  }, [error, stale]);

  return (
    <Container className="max-w-md py-16">
      <Card>
        <div className="flex flex-col items-center gap-4 text-center">
          <AlertTriangle className="h-10 w-10 text-amber-500" aria-hidden />
          <div>
            <h1 className="text-2xl font-bold text-ink">Something went wrong</h1>
            <p className="mt-2 text-sm text-muted">
              {stale ? (
                "Acumen was just updated. Reload the page to continue; anything you already submitted is safe."
              ) : (
                <>
                  This page hit a problem. Anything you already submitted is safe. Try again, and if it keeps happening, tell an organiser
                  {error.digest ? <> (code <span className="font-mono">{error.digest}</span>)</> : null}.
                </>
              )}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <button type="button" onClick={stale ? () => window.location.reload() : reset}className={`${cls.btn} ${cls.primary} flex-1`}>Try again</button>
            <Link href="/" className={`${cls.btn} ${cls.secondary} flex-1`}>Home</Link>
          </div>
        </div>
      </Card>
    </Container>
  );
}
