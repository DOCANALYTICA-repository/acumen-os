"use client";

import { Alert, cls } from "@/components/ui";
import { isStaleDeployError } from "@/lib/stale-deploy";

export default function AdminError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-4">
      <Alert tone="red">{error.message || "Something went wrong."}</Alert>
      {/* A tab left open across a deploy only recovers by loading the new version. */}
      <button onClick={isStaleDeployError(error) ? () => window.location.reload() : reset} className={`${cls.btn} ${cls.secondary}`}>Try again</button>
    </div>
  );
}
