"use client";

import { useActionState } from "react";
import { adminRenameTeam } from "@/app/actions/admin";
import { cls } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

/** Admin rename with the reason shown inline (a taken name, too short), instead of the generic error page. */
export function AdminRenameForm({ teamId, current }: { teamId: string; current: string }) {
  const [state, action] = useActionState(adminRenameTeam, undefined);
  return (
    <form action={action} className="mt-2 space-y-1">
      <div className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="teamId" value={teamId} />
        <input name="name" required minLength={3} maxLength={30} defaultValue={current} aria-label={`New name for ${current}`} className={`${cls.input} w-56`} />
        <SubmitButton variant="secondary" className="px-2 py-1 text-xs">Save name</SubmitButton>
      </div>
      {state?.error && <p role="alert" className="text-xs font-medium text-red-600">{state.error}</p>}
      {state?.ok && <p className="text-xs font-medium text-emerald-700">{state.ok}</p>}
    </form>
  );
}
