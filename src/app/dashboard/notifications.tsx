"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCircle2, Megaphone, MessageCircle, Radio, Trophy, X } from "lucide-react";
import { cls } from "@/components/ui";

export type Note = {
  /** Stable id: dismissing hides this exact note; a new event gets a new id and shows again. */
  id: string;
  kind: "whatsapp" | "announcement" | "live" | "results" | "qualified" | "payment";
  title: string;
  body?: string;
  href?: string;
  hrefLabel?: string;
  external?: boolean;
};

const ICON = { whatsapp: MessageCircle, announcement: Megaphone, live: Radio, results: Trophy, qualified: Trophy, payment: CheckCircle2 };
const TONE = {
  whatsapp: "bg-emerald-50 text-emerald-700",
  announcement: "bg-sky-50 text-sky-700",
  live: "bg-rose-50 text-rose-600",
  results: "bg-amber-50 text-amber-700",
  qualified: "bg-violet-50 text-violet-700",
  payment: "bg-emerald-50 text-emerald-700",
};

/**
 * Dashboard notifications: built on the server from the team's state (live rounds, results, announcements,
 * the WhatsApp group). Each can be dismissed; dismissals are remembered on this browser for this user.
 */
export function Notifications({ notes, userId }: { notes: Note[]; userId: string }) {
  const key = `acumen-notes-dismissed:${userId}`;
  const [dismissed, setDismissed] = useState<Set<string> | null>(null);

  useEffect(() => {
    let ids: string[] = [];
    try {
      ids = JSON.parse(localStorage.getItem(key) ?? "[]");
    } catch {
      /* unreadable or blocked storage: show everything */
    }
    setDismissed(new Set(Array.isArray(ids) ? ids : []));
  }, [key]);

  function save(next: Set<string>) {
    setDismissed(next);
    try {
      // Only keep ids that still exist, so the list doesn't grow forever.
      localStorage.setItem(key, JSON.stringify([...next].filter((id) => notes.some((n) => n.id === id))));
    } catch {
      /* private mode: hidden for this visit only */
    }
  }

  if (!dismissed) return null; // wait for storage, so dismissed notes never flash in
  const visible = notes.filter((n) => !dismissed.has(n.id));

  return (
    <section aria-labelledby="notes-title" className="mb-6 rounded-3xl border border-line bg-white/80 p-4 shadow-soft backdrop-blur sm:p-5">
      <div className="flex items-center gap-2">
        <Bell className="h-5 w-5 text-ink" aria-hidden />
        <h2 id="notes-title" className="font-semibold text-ink">Notifications</h2>
        {visible.length > 0 && (
          <span className="rounded-full bg-red-500 px-2 py-0.5 text-xs font-semibold text-white">{visible.length}</span>
        )}
        {visible.length > 1 && (
          <button type="button" onClick={() => save(new Set([...dismissed, ...visible.map((n) => n.id)]))} className="ml-auto text-xs font-medium text-muted hover:text-ink">
            Clear all
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <p className="mt-2 text-sm text-muted">You&apos;re all caught up.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {visible.map((n) => {
            const Icon = ICON[n.kind];
            return (
              <li key={n.id} className="flex items-start gap-3 rounded-2xl border border-line/70 bg-white p-3">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${TONE[n.kind]}`}><Icon className="h-4 w-4" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{n.title}</p>
                  {n.body && <p className="mt-0.5 whitespace-pre-line break-words text-sm text-muted">{n.body}</p>}
                  {n.href && (n.external ? (
                    <a href={n.href} target="_blank" rel="noopener noreferrer" className={`${cls.btn} ${cls.primary} mt-2 px-3 py-1.5`}>{n.hrefLabel ?? "Open"}</a>
                  ) : (
                    <Link href={n.href} className={`${cls.btn} ${cls.secondary} mt-2 px-3 py-1.5`}>{n.hrefLabel ?? "Open"}</Link>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => save(new Set([...dismissed, n.id]))}
                  aria-label={`Dismiss: ${n.title}`}
                  className="rounded-lg p-1 text-muted transition-colors hover:bg-surface hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
