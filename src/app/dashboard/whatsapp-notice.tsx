"use client";

import { useEffect, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { cls } from "@/components/ui";

/**
 * Reminder to join the event WhatsApp group, for anyone who skipped it on the registration success page
 * (and for the second member, who never sees that page). Dismissing hides it on this browser for this user;
 * the link stays in the Team card.
 */
export function WhatsAppNotice({ link, userId }: { link: string; userId: string }) {
  const key = `acumen-wa-dismissed:${userId}`;
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(localStorage.getItem(key) !== "1");
    } catch {
      setShow(true);
    }
  }, [key]);

  if (!show) return null;

  function dismiss() {
    setShow(false);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* private mode: hidden for this visit only */
    }
  }

  return (
    <div role="status" className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
      <MessageCircle className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-emerald-900">Join the Acumen WhatsApp group</p>
        <p className="mt-0.5 text-sm text-emerald-900/80">Round timings, announcements and last-minute changes are posted there. Both team members should join.</p>
        <a href={link} target="_blank" rel="noopener noreferrer" className={`${cls.btn} ${cls.primary} mt-3`}>Join on WhatsApp</a>
      </div>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="rounded-lg p-1 text-emerald-800 transition-colors hover:bg-emerald-100">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
