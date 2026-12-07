"use client";

import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Award as AwardIcon, BookOpen, CalendarCheck, Eye, FileDown, Gavel, Handshake, LineChart as ChartIcon, Mail, Megaphone, Search, Settings2, Trophy } from "lucide-react";
import { bidOnLot, buyResearch, proposeContract, respondContract, saveDecision, sendSimMessage, setCompanyName } from "@/app/actions/sim";
import type { FormState } from "@/app/actions/auth";
import type { Award } from "@/lib/sim/engine";
import {
  DEAL_KINDS, DEFAULT_LEVER_SHARE, LEVERS, cycleName, dealMisfit, defaultDecision, fittingDeals, leverRef, leverTotal, money, num, pct, reviewEndsAt, roleOf, spotPrice,
  type DealKind, type Decision, type EconomyConfig, type FinalMetrics, type MarketState, type VentureResult, type VentureState,
} from "@/lib/sim/model";
import { Alert, Badge, Card, cls } from "@/components/ui";
import { SoundCheck, playSound, useSoundUnlock } from "@/components/sound";
import { LeverControl, SliderField } from "./sim-controls";
import { DistressAlert, YearInReview } from "./sim-review";
import { parseResearch, type ResearchReport } from "@/lib/sim/research";
import { isNews, isWarning } from "@/lib/sim/feed";

// recharts is large: load it only when the chart is on screen.
const YearChart = dynamic(() => import("./sim-chart"), { ssr: false, loading: () => <div className="h-full animate-pulse rounded-xl bg-line/30" /> });

export type WorkspaceData = {
  roundId: string;
  cfg: EconomyConfig;
  status: string;
  currentCycle: number;
  cycleEndsAt: number | null;
  pausedMs: number | null;
  economy: MarketState;
  me: { id: string; roleKey: string; state: VentureState | null; wallet: number; decision: Decision | null; decisionSavedAt: number | null };
  history: VentureResult[];
  marketHistory: MarketState[];
  ventures: {
    id: string; teamName: string; companyName: string; roleKey: string; assets: string[]; isMe: boolean;
    last: { price: number; endSales: number; marketShare: number; brand: number; customerSat: number } | null;
  }[];
  auction: {
    id: string; order: number; kind: "IDENTITY" | "RESOURCE"; key: string; name: string; description: string; reserve: number; status: string; endsAt: number | null;
    topBid: { amount: number; teamName: string; mine: boolean } | null; winner: { teamName: string; mine: boolean } | null; price: number | null;
  }[];
  events: { id: string; cycle: number; title: string; description: string }[];
  contracts: {
    id: string; kind: string; sellerId: string; buyerId: string; proposerId: string; units: number | null; unitPrice: number | null; ratePct: number | null;
    startCycle: number; cycles: number; status: string; note: string; delivered: number | null; shortfall: number | null;
  }[];
  messages: { id: string; fromId: string | null; toId: string | null; body: string; kind: string; at: number }[];
  final: { awards: Award[]; table: (FinalMetrics & { marks: number })[] | null; mine: FinalMetrics | null } | null;
  finalMarks: number | null;
  maxMarks: number;
  /** Captain: makes the moves. Teammate: sees everything, changes nothing. */
  canAct: boolean;
};

function useNow(tickMs = 1000) {
  const [now, setNow] = useState<number | null>(null); // null until mounted: SSR and client markup match
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function istTime(ms: number) {
  return new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
}

function Msg({ state }: { state: FormState }) {
  if (!state) return null;
  return state.error ? <p className="mt-2 text-sm font-medium text-red-700" role="alert">{state.error}</p> : <p className="mt-2 text-sm text-emerald-700" role="status">{state.ok}</p>;
}

function Submit({ children, pending, variant = "primary", className = "" }: { children: React.ReactNode; pending: boolean; variant?: "primary" | "secondary" | "danger"; className?: string }) {
  return <button type="submit" disabled={pending} className={`${cls.btn} ${cls[variant]} ${className}`}>{pending ? "Working…" : children}</button>;
}

const Index = ({ label, value, hint }: { label: string; value: number; hint?: string }) => (
  <div title={hint}>
    <div className="flex justify-between text-xs"><span className="text-muted">{label}</span><span className="font-semibold tabular-nums text-ink">{Math.round(value)}</span></div>
    <div className="mt-1 h-2 rounded-full bg-line/60"><div className="h-2 rounded-full bg-sky-600" style={{ width: `${Math.max(2, Math.min(100, value))}%` }} /></div>
  </div>
);

const Kpi = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="rounded-2xl bg-white/80 p-4 shadow-soft">
    <div className="text-xs text-muted">{label}</div>
    <div className="mt-1 text-xl font-bold tabular-nums text-ink">{value}</div>
    {sub && <div className="text-xs text-muted">{sub}</div>}
  </div>
);

/**
 * Messages and deal proposals from other teams: plays a chime when a new one arrives and counts unread messages.
 * "Read" means seen on the Deals & messages tab; the time of the newest read message is kept in this browser.
 */
function useInbox(data: WorkspaceData) {
  const me = data.me.id;
  const key = `acumen-sim-seen:${data.roundId}:${me}`;
  // Messages feed: other teams, deal notices and the auction. Research and organiser news live on their own tabs.
  const incoming = data.messages.filter((m) => m.fromId !== me && m.kind !== "INTEL" && !isNews(m));
  const proposals = data.contracts.filter((c) => c.status === "PROPOSED" && c.proposerId !== me && (c.sellerId === me || c.buyerId === me));
  const latest = incoming.reduce((a, m) => Math.max(a, m.at), 0);

  const [seenAt, setSeenAt] = useState<number | null>(null); // null until mounted
  useEffect(() => {
    let stored: number | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null && Number.isFinite(Number(raw))) stored = Number(raw);
    } catch {}
    setSeenAt(stored ?? latest); // first visit on this browser: what is already there counts as read
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per team
  }, [key]);
  const markSeen = useCallback(() => {
    setSeenAt(latest);
    try {
      localStorage.setItem(key, String(latest));
    } catch {}
  }, [key, latest]);

  const ids = [...incoming.map((m) => m.id), ...proposals.map((c) => c.id)].join(",");
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    const list = ids ? ids.split(",") : [];
    if (heard.current === null) {
      heard.current = new Set(list); // nothing plays for what was already there on load
      return;
    }
    const fresh = list.filter((id) => !heard.current!.has(id));
    fresh.forEach((id) => heard.current!.add(id));
    if (fresh.length) playSound("message");
  }, [ids]);

  const unread = seenAt === null ? 0 : incoming.filter((m) => m.at > seenAt).length;
  const news = useNewsInbox(data);
  return { unread, proposals: proposals.length, seenAt, markSeen, news };
}

/** Announcements and economic events the team has not opened yet (ids kept in this browser), with a chime for new ones. */
function useNewsInbox(data: WorkspaceData) {
  const me = data.me.id;
  const key = `acumen-sim-news-seen:${data.roundId}:${me}`;
  const ids = [
    ...data.messages.filter((m) => isNews(m) && (m.toId === null || m.toId === me)).map((m) => m.id),
    ...data.events.map((e) => `ev:${e.id}`),
  ];
  const joined = ids.join(",");
  const [seen, setSeen] = useState<Set<string> | null>(null); // null until mounted
  useEffect(() => {
    let stored: string[] | null = null;
    try {
      const raw = localStorage.getItem(key);
      if (raw) stored = JSON.parse(raw) as string[];
    } catch {}
    setSeen(new Set(stored ?? (joined ? joined.split(",") : []))); // first visit: what is already there counts as read
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per team
  }, [key]);
  const markSeen = useCallback(() => {
    const all = new Set(joined ? joined.split(",") : []);
    setSeen(all);
    try {
      localStorage.setItem(key, JSON.stringify([...all]));
    } catch {}
  }, [key, joined]);
  const heard = useRef<Set<string> | null>(null);
  useEffect(() => {
    const list = joined ? joined.split(",") : [];
    if (heard.current === null) {
      heard.current = new Set(list);
      return;
    }
    const fresh = list.filter((id) => !heard.current!.has(id));
    fresh.forEach((id) => heard.current!.add(id));
    if (fresh.length) playSound("question");
  }, [joined]);
  const unseen = seen === null ? [] : ids.filter((id) => !seen.has(id));
  return { unread: unseen.length, unseen, seen, markSeen };
}

type Inbox = ReturnType<typeof useInbox>;

export function SimWorkspace({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const { cfg, status } = data;
  useSoundUnlock();
  const inbox = useInbox(data);
  // Waiting for the auction and the live auction refresh fast, so every team moves on together; the years every 5 seconds.
  const fast = status === "AUCTION" || status === "SETUP";
  useEffect(() => {
    const t = setInterval(() => router.refresh(), fast ? 2000 : 5000);
    return () => clearInterval(t);
  }, [router, fast]);
  // Between the auction and year 1 the messages are on screen, so they count as read.
  const { unread, markSeen } = inbox;
  useEffect(() => {
    if (status === "READY" && unread > 0) markSeen();
  }, [status, unread, markSeen]);
  const now = useNow();
  const ended = data.cycleEndsAt !== null && now !== null && now > data.cycleEndsAt;
  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(() => router.refresh(), 2500);
    return () => clearTimeout(t);
  }, [ended, router]);

  const name = (id: string | null) => {
    if (!id) return "Organisers";
    const v = data.ventures.find((x) => x.id === id);
    return v ? (v.companyName ? `${v.companyName} (${v.teamName})` : v.teamName) : "Unknown";
  };

  if (status === "SETUP") {
    return (
      <Card title={cfg.industry}>
        <p className="mb-4 text-sm text-ink/80">{cfg.tagline}</p>
        <Alert tone="blue">The organisers are preparing the setup auction. Keep this page open; the auction opens here by itself.</Alert>
        <div className="mt-4"><p className="mb-2 text-sm text-ink/80">Read the rule book while you wait: every company, resource, deal and rule is explained.</p><RulebookLinks /></div>
        <div className="mt-4"><SoundCheck /></div>
      </Card>
    );
  }
  if (status === "AUCTION") return <ViewOnly canAct={data.canAct}><AuctionScreen data={data} now={now} /></ViewOnly>;
  if (status === "READY") return <ViewOnly canAct={data.canAct}><ReadyScreen data={data} name={name} /></ViewOnly>;
  return <Game data={data} now={now} name={name} inbox={inbox} />;
}

/** The rule book: readable on screen, and as a PDF to print. */
function RulebookLinks() {
  return (
    <div className="flex flex-wrap gap-2">
      <a href="/simulation-overview.html" target="_blank" rel="noopener" className={`${cls.btn} ${cls.secondary}`}><BookOpen className="h-4 w-4" /> Round overview</a>
      <a href="/Acumen-Simulation-Rulebook.pdf" target="_blank" rel="noopener" className={`${cls.btn} ${cls.secondary}`} title="Printable PDF"><FileDown className="h-4 w-4" /> PDF</a>
    </div>
  );
}

function ViewOnlyBanner() {
  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-sky-50 px-4 py-3 text-sm text-indigo-950">
      <Eye className="mt-0.5 h-4 w-4 shrink-0" />
      <span><strong>View only.</strong> You see everything your team sees, live. Your captain makes the moves: bids, decisions, deals and messages.</span>
    </div>
  );
}

/** Teammate screens: a banner, and every control inside is disabled (the server refuses their actions too). */
function ViewOnly({ canAct, children }: { canAct: boolean; children: React.ReactNode }) {
  if (canAct) return <>{children}</>;
  return (
    <div>
      <ViewOnlyBanner />
      <fieldset disabled className="contents">{children}</fieldset>
    </div>
  );
}

// ---------------- Setup auction ----------------

function AuctionScreen({ data, now }: { data: WorkspaceData; now: number | null }) {
  const { cfg, me, auction } = data;
  const open = auction.find((l) => l.status === "OPEN");
  const won = auction.filter((l) => l.winner?.mine);
  const hasIdentity = won.some((l) => l.kind === "IDENTITY");
  const [state, action, pending] = useActionState(bidOnLot, undefined);
  const minBid = open ? (open.topBid ? open.topBid.amount + cfg.auction.minIncrement : open.reserve) : 0;
  const maxBid = open ? me.wallet - (open.kind === "RESOURCE" && !hasIdentity ? cfg.auction.identityReserve : 0) : 0;
  const left = open?.endsAt && now !== null ? open.endsAt - now : null;
  const blocked = open && open.kind === "IDENTITY" && hasIdentity;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi label="Your budget left" value={money(me.wallet)} sub={`Started with ${money(cfg.startCash)}`} />
        <Kpi label="Identity" value={won.find((l) => l.kind === "IDENTITY")?.name ?? "Not yet"} sub={hasIdentity ? "Won" : `Reserve ${money(cfg.auction.identityReserve)} each`} />
        <Kpi label="Resources won" value={String(won.filter((l) => l.kind === "RESOURCE").length)} sub={won.filter((l) => l.kind === "RESOURCE").map((l) => l.name).join(", ") || "—"} />
      </div>

      <Card title={<span className="inline-flex items-center gap-2"><Gavel className="h-4 w-4" /> Setup auction</span>}>
        {open ? (
          <div className="rounded-2xl border-2 border-sky-300 bg-sky-50/60 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Badge tone={open.kind === "IDENTITY" ? "blue" : "amber"}>{open.kind === "IDENTITY" ? "Business identity" : "Resource"}</Badge>
                <h2 className="mt-2 text-2xl font-bold text-ink">{open.name}</h2>
                <p className="mt-1 max-w-2xl text-sm text-ink/80">{open.description}</p>
                {open.kind === "IDENTITY" && <RoleFacts cfg={cfg} roleKey={open.key} />}
              </div>
              <div className="text-right">
                <div className="text-xs text-muted">Closes in</div>
                <div className={`font-mono text-3xl font-bold tabular-nums ${left !== null && left < 10_000 ? "text-red-600" : "text-ink"}`}>{left !== null ? clock(left) : "—"}</div>
                <div className="text-xs text-muted">Late bids add {cfg.auction.extendSeconds}s</div>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Kpi label="Reserve" value={money(open.reserve, false)} />
              <Kpi label="Highest bid" value={open.topBid ? money(open.topBid.amount, false) : "No bids yet"} sub={open.topBid ? (open.topBid.mine ? "That's you" : open.topBid.teamName) : undefined} />
              <Kpi label="Next bid at least" value={money(minBid, false)} sub={`You can bid up to ${money(Math.max(0, maxBid), false)}`} />
            </div>
            {blocked ? (
              <p className="mt-4 text-sm text-muted">You already own an identity, so you cannot bid on this one.</p>
            ) : (
              <form action={action} className="mt-4 flex flex-wrap items-end gap-3">
                <input type="hidden" name="roundId" value={data.roundId} />
                <input type="hidden" name="lotId" value={open.id} />
                <label className="block">
                  <span className={cls.label}>Your bid (₹)</span>
                  <input key={`${open.id}-${minBid}`} name="amount" type="number" min={minBid} step={cfg.auction.minIncrement} defaultValue={minBid} className={`${cls.input} w-48 text-lg`} />
                </label>
                <Submit pending={pending}>Place bid</Submit>
                <Msg state={state} />
              </form>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">Waiting for the organisers to open the next lot. Win exactly one business identity; resources are optional extras that last the whole game.</p>
        )}

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className={cls.th}>Lot</th><th className={cls.th}>Type</th><th className={cls.th}>Reserve</th><th className={cls.th}>Result</th></tr></thead>
            <tbody>
              {auction.map((l) => (
                <tr key={l.id} className={`border-t border-line ${l.status === "OPEN" ? "bg-sky-50" : ""}`}>
                  <td className={cls.td}><div className="font-medium text-ink">{l.name}</div><div className="text-xs text-muted">{l.description}</div></td>
                  <td className={cls.td}>{l.kind === "IDENTITY" ? "Identity" : "Resource"}</td>
                  <td className={`${cls.td} tabular-nums`}>{money(l.reserve)}</td>
                  <td className={cls.td}>
                    {l.status === "SOLD" && l.winner ? <span className={l.winner.mine ? "font-semibold text-emerald-700" : ""}>{l.winner.mine ? "You" : l.winner.teamName} · {money(l.price ?? 0)}</span>
                      : l.status === "OPEN" ? <Badge tone="blue">Bidding now</Badge>
                      : l.status === "UNSOLD" ? <span className="text-muted">Unsold</span>
                      : <span className="text-muted">Coming up</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">If the auction ends and you have no identity, you are given a leftover one at the reserve price. Money you don&apos;t spend here is your starting cash.</p>
      </Card>
    </div>
  );
}

function RoleFacts({ cfg, roleKey }: { cfg: EconomyConfig; roleKey: string }) {
  const role = roleOf(cfg, roleKey);
  if (!role) return null;
  const buyers = cfg.roles.filter((r) => r.inputs.some((i) => i.role === role.key));
  return (
    <ul className="mt-2 space-y-0.5 text-xs text-ink/70">
      <li>Sells {role.product} at about {money(role.basePrice, false)} each · capacity {role.startCapacity}/year · fixed costs {money(role.fixedCost)}/year</li>
      <li>Buys: {role.inputs.length ? role.inputs.map((i) => `${roleOf(cfg, i.role)?.name} (${i.perUnit} per unit)`).join(", ") : "nothing from other companies"}</li>
      <li>Sells to: customers{buyers.length ? `, ${buyers.map((b) => b.name).join(", ")}` : ""}</li>
    </ul>
  );
}

// ---------------- Between the auction and year 1 ----------------

function ReadyScreen({ data, name }: { data: WorkspaceData; name: (id: string | null) => string }) {
  const { cfg, me } = data;
  const role = roleOf(cfg, me.roleKey);
  return (
    <div className="space-y-6">
      <Card title="Your company">
        {role && me.state ? (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <div className="text-xs uppercase tracking-wide text-muted">Identity</div>
              <h2 className="text-2xl font-bold text-ink">{role.name}</h2>
              <p className="mt-1 text-sm text-ink/80">{role.blurb}</p>
              <RoleFacts cfg={cfg} roleKey={role.key} />
              <p className="mt-3 text-sm"><strong>Starting cash:</strong> {money(me.state.cash, false)}</p>
              <p className="text-sm"><strong>Resources:</strong> {me.state.assets.join(", ") || "none"}</p>
            </div>
            <CompanyNameForm roundId={data.roundId} current={me.state.companyName} />
          </div>
        ) : <Alert tone="amber">Your identity is being assigned.</Alert>}
      </Card>
      <Alert tone="blue">Identities are set. Year 1 starts when the organisers open it. Use the time to plan and talk to the other companies.</Alert>
      <Messages data={data} name={name} />
    </div>
  );
}

function CompanyNameForm({ roundId, current }: { roundId: string; current: string }) {
  const [state, action, pending] = useActionState(setCompanyName, undefined);
  return (
    <form action={action} className="rounded-2xl bg-white/70 p-4">
      <input type="hidden" name="roundId" value={roundId} />
      <label className={cls.label} htmlFor="companyName">Company name</label>
      <input id="companyName" name="companyName" defaultValue={current} maxLength={40} placeholder="e.g. VoltWay Mobility" className={cls.input} />
      <p className="mt-1 text-xs text-muted">Shown to every other team and on the awards.</p>
      <div className="mt-3"><Submit pending={pending} variant="secondary">{current ? "Rename" : "Save name"}</Submit></div>
      <Msg state={state} />
    </form>
  );
}

// ---------------- The years ----------------

const TABS = [
  { key: "overview", label: "Overview", icon: ChartIcon },
  { key: "news", label: "Announcements", icon: Megaphone },
  { key: "review", label: "Year in review", icon: CalendarCheck },
  { key: "decide", label: "Decisions", icon: Settings2 },
  { key: "deals", label: "Deals & messages", icon: Handshake },
  { key: "market", label: "Market & economy", icon: ChartIcon },
  { key: "fin", label: "Financials", icon: ChartIcon },
] as const;

function Game({ data, now, name, inbox }: { data: WorkspaceData; now: number | null; name: (id: string | null) => string; inbox: Inbox }) {
  const { cfg, status, me } = data;
  const finished = status === "FINISHED";
  const [tab, setTab] = useState<string>(finished ? "results" : "overview");
  // Messages newer than this get a "New" tag. Fixed when the tab opens, so the tags stay while the team reads.
  const [newSince, setNewSince] = useState<number | null>(null);
  const { unread, seenAt, markSeen } = inbox;
  useEffect(() => {
    setNewSince(tab === "deals" ? seenAt : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- capture once per visit to the tab
  }, [tab]);
  useEffect(() => {
    if (tab === "deals" && unread > 0) markSeen();
  }, [tab, unread, markSeen]);
  // Announcements: items unseen when the tab opens keep a "New" tag while the team reads.
  const [newsNew, setNewsNew] = useState<Set<string>>(new Set());
  const news = inbox.news;
  useEffect(() => {
    if (tab === "news") setNewsNew(new Set(news.unseen));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- capture once per visit to the tab
  }, [tab]);
  useEffect(() => {
    if (tab === "news" && news.unread > 0) news.markSeen();
  }, [tab, news]);
  const dealsBadge = inbox.unread + inbox.proposals;
  const state = me.state!;
  const role = roleOf(cfg, me.roleKey)!;
  const waiting = data.contracts.filter((c) => c.status === "PROPOSED" && c.proposerId !== me.id && (c.sellerId === me.id || c.buyerId === me.id)).length;
  const left = data.cycleEndsAt !== null && now !== null ? data.cycleEndsAt - now : null;
  // Year-in-review break: the first part of every year after year 1, before decisions open.
  const opensAt = status === "OPEN" ? reviewEndsAt(cfg, data.currentCycle, data.cycleEndsAt) : null;
  const inReview = opensAt !== null && now !== null && now < opensAt;
  // Each break opens on the review once (teams can still look at other tabs).
  const shownReviewFor = useRef<number | null>(null);
  useEffect(() => {
    if (inReview && shownReviewFor.current !== data.currentCycle) {
      shownReviewFor.current = data.currentCycle;
      setTab("review");
    }
  }, [inReview, data.currentCycle]);
  const hasHistory = data.history.length > 0;
  const base = TABS.filter((t) => t.key !== "review" || hasHistory);
  const tabs = finished ? [{ key: "results", label: "Results & awards", icon: Trophy }, ...base] : base;

  return (
    <div className="space-y-4">
      <div className="glass flex flex-wrap items-center gap-4 rounded-2xl px-5 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold text-ink">{state.companyName || role.name}</div>
          <div className="text-xs text-muted">{state.companyName ? `${role.name} · ` : ""}{finished ? "Simulation finished" : cycleName(cfg, data.currentCycle)}</div>
        </div>
        {!finished && (
          <div className="text-right">
            <div className="text-xs text-muted">{status === "PAUSED" ? "Paused" : status === "PROCESSING" ? "Processing…" : inReview ? "Year in review · decisions open in" : "Decisions close in"}</div>
            <div className={`font-mono text-2xl font-bold tabular-nums ${!inReview && left !== null && left < 60_000 ? "text-red-600" : inReview ? "text-indigo-700" : "text-ink"}`}>
              {status === "PAUSED" ? clock(data.pausedMs ?? 0) : inReview ? clock(opensAt! - now!) : left !== null ? clock(left) : "—"}
            </div>
          </div>
        )}
        {!finished && <Badge tone={me.decision ? "green" : "amber"}>{me.decision ? `Decision saved ${me.decisionSavedAt ? istTime(me.decisionSavedAt) : ""}` : "No decision yet"}</Badge>}
        <RulebookLinks />
        {waiting > 0 && <button type="button" onClick={() => setTab("deals")} className={`${cls.btn} ${cls.secondary}`}><Mail className="h-4 w-4" /> {waiting} proposal{waiting === 1 ? "" : "s"} waiting</button>}
      </div>

      <nav className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`${cls.btn} ${tab === t.key ? cls.primary : cls.secondary} relative`}><t.icon className="h-4 w-4" /> {t.label}
            {t.key === "news" && news.unread > 0 && (
              <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-amber-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
                aria-label={`${news.unread} new announcements`}>{news.unread > 9 ? "9+" : news.unread}</span>
            )}
            {t.key === "deals" && dealsBadge > 0 && (
              <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
                aria-label={`${dealsBadge} new`}>{dealsBadge > 9 ? "9+" : dealsBadge}</span>
            )}</button>
        ))}
      </nav>

      {!data.canAct && <ViewOnlyBanner />}
      <fieldset disabled={!data.canAct} className="contents">
        {tab === "results" && finished && <Results data={data} />}
        {tab === "review" && <YearInReview data={data} opensIn={inReview ? clock(opensAt! - now!) : null} />}
        {tab === "overview" && <Overview data={data} />}
        {tab === "decide" && <Decisions data={data} inReview={inReview} />}
        {tab === "deals" && <Deals data={data} name={name} newSince={newSince} />}
        {tab === "news" && <NewsTab data={data} fresh={newsNew} />}
        {tab === "market" && <MarketTab data={data} />}
        {tab === "fin" && <Financials data={data} />}
      </fieldset>
    </div>
  );
}

function Overview({ data }: { data: WorkspaceData }) {
  const { cfg, me, history } = data;
  const s = me.state!;
  const role = roleOf(cfg, me.roleKey)!;
  const last = history[history.length - 1];
  const chart = history.map((h) => ({ year: `Y${h.cycle}`, Revenue: Math.round(h.revenue), "Net profit": Math.round(h.profit), Cash: Math.round(h.cash) }));
  const distressYears = history.filter((h) => h.emergencyLoan > 0).map((h) => h.cycle);
  return (
    <div className="space-y-6">
      {distressYears.length > 0 && <DistressAlert data={data} years={distressYears} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Cash" value={money(s.cash)} />
        <Kpi label="Bank debt" value={money(s.debt)} />
        <Kpi label="Profit to date" value={money(s.cumProfit)} />
        <Kpi label="Revenue to date" value={money(s.cumRevenue)} />
        <Kpi label="Market share (last year)" value={last ? pct(last.marketShare) : "—"} />
        <Kpi label="Capacity" value={`${num(s.capacity)}`} sub={s.pendingCapacity ? `+${s.pendingCapacity} next year` : role.product} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Company health" className="lg:col-span-1">
          <div className="space-y-3">
            <Index label="Technology" value={s.tech} hint="Better product and lower unit costs" />
            <Index label="Brand" value={s.brand} hint="Customers prefer strong brands" />
            <Index label="Customer satisfaction" value={s.customerSat} hint="Repeat business; hurt by stock-outs and high prices" />
            <Index label="Employee satisfaction" value={s.employeeSat} hint="Below 50 cuts effective capacity and raises unit costs" />
            <Index label="Contract reliability" value={s.reliability * 100} hint="Share of contracted units actually delivered" />
          </div>
          <p className="mt-3 text-xs text-muted">50 is the industry standard (the incumbent competitor in every market plays at 50).</p>
        </Card>
        <Card title="Revenue, profit and cash by year" className="lg:col-span-2">
          {chart.length ? (
            <div className="h-64">
              <YearChart data={chart} />
            </div>
          ) : <p className="text-sm text-muted">Results appear after year 1 is processed.</p>}
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Your identity: ${role.name}`}>
          <p className="text-sm text-ink/80">{role.blurb}</p>
          <RoleFacts cfg={cfg} roleKey={role.key} />
          <p className="mt-3 text-sm"><strong>Resources owned:</strong> {s.assets.join(", ") || "none"}</p>
          {data.status !== "FINISHED" && <div className="mt-4"><CompanyNameForm roundId={data.roundId} current={s.companyName} /></div>}
        </Card>
        <Card title={last ? `What happened in year ${last.cycle}` : "Notes"}>
          {last ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
              {last.notes.length ? last.notes.map((n, i) => <li key={i}>{n}</li>) : <li>A quiet year: no shortages, penalties or surprises.</li>}
            </ul>
          ) : <p className="text-sm text-muted">Nothing processed yet. Set your year-1 decisions on the Decisions tab.</p>}
        </Card>
      </div>
    </div>
  );
}

function Decisions({ data, inReview }: { data: WorkspaceData; inReview: boolean }) {
  const { cfg, me, economy } = data;
  const s = me.state!;
  const role = roleOf(cfg, me.roleKey)!;
  const pl = economy.priceLevel;
  const owed = data.contracts
    .filter((c) => c.kind === "SUPPLY" && c.sellerId === me.id && c.status === "ACTIVE" && c.startCycle <= data.currentCycle && c.startCycle + c.cycles - 1 >= data.currentCycle)
    .reduce((a, c) => a + (c.units ?? 0), 0);
  const sameRole = data.ventures.filter((v) => v.roleKey === role.key).length;
  const base = useMemo(() => {
    const d = defaultDecision(cfg, role, s.capacity, sameRole, pl);
    return { ...d, production: Math.min(s.capacity, d.production + Math.ceil(owed)) };
  }, [cfg, role, s.capacity, sameRole, pl, owed]);
  const [d, setD] = useState<Decision>(() => ({ ...base, ...(me.decision ?? s.lastDecision ?? {}) }));
  const [state, action, pending] = useActionState(saveDecision, undefined);
  // Inputs stay usable during the year-in-review break so teams can plan; saving waits until decisions open.
  const editable = data.status === "OPEN" && data.canAct;
  const ref = leverRef(cfg, role) * pl;
  const setV = (k: keyof Decision) => (v: number) => setD((cur) => ({ ...cur, [k]: v }));
  const marketPrice = role.basePrice * pl;
  const priceStep = Math.max(1, Math.round(marketPrice / 100));
  const effCap = Math.floor(s.capacity * (0.85 + 0.15 * Math.min(1, s.employeeSat / 50)));
  const spend = leverTotal(d) + d.capacityInvest * role.capexPerUnit * pl;

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="roundId" value={data.roundId} />
      {!editable && data.canAct && <Alert tone="amber">{data.status === "PAUSED" ? "The simulation is paused. You can look, but decisions reopen when it resumes." : inReview ? "Year in review: plan now, and save once decisions open." : "The decision window is closed."}</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Price and production">
          <div className="space-y-5">
            <SliderField name="price" label={`Price per ${role.product.replace(/s$/, "")}`} value={d.price} min={Math.round(marketPrice * cfg.minPriceFactor)} max={Math.round(marketPrice * cfg.maxPriceFactor)} step={priceStep}
              disabled={!editable} onChange={setV("price")} format={(v) => money(v, false)}
              help={<>Market ≈ {money(marketPrice, false)} · {d.price > marketPrice * 1.05 ? "premium" : d.price < marketPrice * 0.95 ? "discount" : "at market"}</>} />
            <SliderField name="production" label="Production (units)" value={d.production} min={0} max={s.capacity} disabled={!editable} onChange={setV("production")} format={(v) => num(v)}
              help={<>Capacity {s.capacity}{effCap < s.capacity ? `, staffing allows ${effCap}` : ""}{owed ? ` · you owe ${num(owed, 1)} on contracts` : ""}</>} />
            <SliderField name="capacityInvest" label="New capacity (units)" value={d.capacityInvest} min={0} max={role.startCapacity} disabled={!editable} onChange={setV("capacityInvest")} format={(v) => `+${num(v)}`}
              help={<>{money(role.capexPerUnit * pl, false)} per unit, online next year · costs {money(d.capacityInvest * role.capexPerUnit * pl)}</>} />
          </div>
        </Card>
        <Card title="Bank">
          <div className="space-y-5">
            <SliderField name="borrow" label="Borrow" value={d.borrow} min={0} max={Math.max(0, cfg.creditLimit - s.debt)} step={5000} disabled={!editable} onChange={setV("borrow")} format={(v) => money(v)}
              help={<>Limit {money(cfg.creditLimit - s.debt)} · {economy.interestRate}% a year</>} />
            <SliderField name="repay" label="Repay" value={d.repay} min={0} max={s.debt} step={5000} disabled={!editable || s.debt <= 0} onChange={setV("repay")} format={(v) => money(v)}
              help={<>Debt {money(s.debt)}</>} />
          </div>
          <p className="mt-3 text-sm text-ink/80">Planned spending this year: <strong>{money(spend)}</strong> (levers + new capacity) against {money(s.cash)} cash. If cash runs out, an emergency loan is drawn with a {cfg.emergencyFeePct}% fee.</p>
        </Card>
      </div>
      <Card title="Spending levers">
        <p className="mb-4 text-sm text-muted">Industry-standard spend per lever is about {money(ref * DEFAULT_LEVER_SHARE)} a year. Effects build up over years and have diminishing returns.</p>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {LEVERS.map((l) => (
            <LeverControl key={l.key} name={l.key} label={l.label} hint={l.hint} value={d[l.key]} standard={ref * DEFAULT_LEVER_SHARE} disabled={!editable} onChange={setV(l.key)} />
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Set all levers:</span>
          {[["Lean", 0.5], ["Standard", 1], ["Push", 1.5]].map(([label, x]) => (
            <button key={label} type="button" disabled={!editable} onClick={() => setD((cur) => ({ ...cur, ...Object.fromEntries(LEVERS.map((l) => [l.key, Math.round(ref * DEFAULT_LEVER_SHARE * (x as number))])) }))}
              className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-40">{label}</button>
          ))}
          <span className="ml-auto font-semibold text-ink">Levers total {money(leverTotal(d))}</span>
        </div>
      </Card>
      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          {inReview ? <button type="button" disabled className={`${cls.btn} ${cls.primary}`}>Saving opens after the year in review</button> : <Submit pending={pending}>Save decision for year {data.currentCycle}</Submit>}
          <button type="button" onClick={() => setD(base)} className={`${cls.btn} ${cls.secondary}`}>Reset to standard plan</button>
          <Msg state={state} />
        </div>
      )}
    </form>
  );
}

function Deals({ data, name, newSince }: { data: WorkspaceData; name: (id: string | null) => string; newSince: number | null }) {
  const { cfg, me } = data;
  const [respState, respond, respPending] = useActionState(respondContract, undefined);
  const mine = data.contracts.filter((c) => c.sellerId === me.id || c.buyerId === me.id);
  const incoming = mine.filter((c) => c.status === "PROPOSED" && c.proposerId !== me.id);
  const outgoing = mine.filter((c) => c.status === "PROPOSED" && c.proposerId === me.id);
  const signed = mine.filter((c) => c.status === "ACTIVE" || c.status === "COMPLETED");
  const register = data.contracts.filter((c) => (c.status === "ACTIVE" || c.status === "COMPLETED") && c.sellerId !== me.id && c.buyerId !== me.id);
  const describe = (c: WorkspaceData["contracts"][number]) => {
    const k = DEAL_KINDS[c.kind as DealKind] ?? DEAL_KINDS.SUPPLY;
    const seller = data.ventures.find((v) => v.id === c.sellerId);
    const product = roleOf(cfg, seller?.roleKey ?? "")?.product ?? "units";
    const terms =
      c.unitPrice === null ? "terms private"
      : c.kind === "SUPPLY" ? `${num(c.units ?? 0, 1)} ${product}/year at ${money(c.unitPrice, false)}`
      : c.kind === "LOAN" ? `${money(c.unitPrice, false)} at ${c.ratePct}%/year`
      : c.kind === "LICENSE" ? `${money(c.unitPrice, false)}/year fee`
      : `${money(c.unitPrice, false)}/year each`;
    return `${k.label}: ${name(c.sellerId)} (${k.provider.toLowerCase()}) → ${name(c.buyerId)} (${k.receiver.toLowerCase()}) · ${terms} · years ${c.startCycle}–${c.startCycle + c.cycles - 1}`;
  };
  const respondButton = (id: string, act: string, label: string, variant: "primary" | "secondary") => (
    <form action={respond} className="inline">
      <input type="hidden" name="roundId" value={data.roundId} /><input type="hidden" name="contractId" value={id} /><input type="hidden" name="action" value={act} />
      <button type="submit" disabled={respPending} className={`${cls.btn} ${cls[variant]} px-3 py-1 text-xs`}>{label}</button>
    </form>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={`Waiting for your answer (${incoming.length})`}>
          {incoming.length === 0 ? <p className="text-sm text-muted">No proposals for you right now.</p> : (
            <ul className="space-y-3">
              {incoming.map((c) => (
                <li key={c.id} className="rounded-xl border border-line bg-white/70 p-3 text-sm">
                  <div className="text-ink">{describe(c)}</div>
                  {c.note && <div className="mt-1 text-xs text-muted">“{c.note}”</div>}
                  <div className="mt-2 flex gap-2">{respondButton(c.id, "accept", "Accept", "primary")}{respondButton(c.id, "reject", "Decline", "secondary")}</div>
                </li>
              ))}
            </ul>
          )}
          {outgoing.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-semibold text-ink">Your open proposals</h3>
              <ul className="mt-2 space-y-2">
                {outgoing.map((c) => <li key={c.id} className="flex items-start justify-between gap-2 text-sm"><span>{describe(c)}</span>{respondButton(c.id, "withdraw", "Withdraw", "secondary")}</li>)}
              </ul>
            </>
          )}
          <Msg state={respState} />
        </Card>
        <ProposeDeal data={data} />
      </div>
      <Card title={`Your signed deals (${signed.length})`}>
        {signed.length === 0 ? <p className="text-sm text-muted">No deals yet.</p> : (
          <ul className="space-y-2 text-sm">
            {signed.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                <span>{describe(c)}</span>
                <span className="flex gap-2">
                  {c.kind === "SUPPLY" && c.delivered !== null && <Badge tone={c.shortfall ? "amber" : "green"}>{num(c.delivered, 1)} delivered{c.shortfall ? `, ${num(c.shortfall, 1)} short` : ""}</Badge>}
                  <Badge tone={c.status === "ACTIVE" ? "blue" : "gray"}>{c.status.toLowerCase()}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <Messages data={data} name={name} newSince={newSince} />
        <Card title="Public deal register">
          <p className="mb-2 text-xs text-muted">Everyone can see who has a deal with whom. Terms stay private to the two companies.</p>
          {register.length === 0 ? <p className="text-sm text-muted">No other deals yet.</p> : <ul className="space-y-1 text-sm">{register.map((c) => <li key={c.id}>{describe(c)}</li>)}</ul>}
        </Card>
      </div>
    </div>
  );
}

function ProposeDeal({ data }: { data: WorkspaceData }) {
  const { cfg, me, economy } = data;
  const [state, action, pending] = useActionState(proposeContract, undefined);
  const [pickedKind, setKind] = useState<DealKind>("SUPPLY");
  const [other, setOther] = useState("");
  const [pickedDirection, setDirection] = useState("provide");
  const others = data.ventures.filter((v) => !v.isMe);
  const o = others.find((v) => v.id === other);
  const allKinds = Object.keys(DEAL_KINDS) as DealKind[];
  // Only deal types that make business sense with the chosen company are offered.
  const fits = o ? fittingDeals(cfg, me.roleKey, o.roleKey) : allKinds;
  const kind = fits.includes(pickedKind) ? pickedKind : fits[0];
  const k = DEAL_KINDS[kind];
  const provideOk = !o || kind === "MARKETING" || !dealMisfit(cfg, kind, me.roleKey, o.roleKey);
  const receiveOk = !o || (kind !== "MARKETING" && !dealMisfit(cfg, kind, o.roleKey, me.roleKey));
  const direction = pickedDirection === "receive" ? (receiveOk ? "receive" : "provide") : provideOk ? "provide" : "receive";
  const remaining = cfg.cycles - data.currentCycle + 1;
  const sellerRole = o ? (direction === "provide" ? me.roleKey : o.roleKey) : me.roleKey;
  const running = data.status === "OPEN" || data.status === "PAUSED";
  return (
    <Card title="Propose a deal">
      {!running ? <p className="text-sm text-muted">Deals can be proposed while the simulation is running.</p> : (
        <form action={action} className="space-y-3">
          <input type="hidden" name="roundId" value={data.roundId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className={cls.label}>With</span>
              <select name="counterpartyId" value={other} onChange={(e) => setOther(e.target.value)} className={cls.input} required>
                <option value="">Choose a company…</option>
                {others.map((v) => <option key={v.id} value={v.id}>{v.companyName || v.teamName} · {roleOf(cfg, v.roleKey)?.name}</option>)}
              </select></label>
            <label className="block"><span className={cls.label}>Deal type</span>
              <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as DealKind)} className={cls.input}>
                {fits.map((key) => <option key={key} value={key}>{DEAL_KINDS[key].label}</option>)}
              </select></label>
          </div>
          <p className="text-xs text-muted">{k.blurb}</p>
          {o && fits.length < allKinds.length && (
            <p className="text-xs text-muted">Not offered with {roleOf(cfg, o.roleKey)?.name}: {allKinds.filter((x) => !fits.includes(x)).map((x) => DEAL_KINDS[x].label.toLowerCase()).join(", ")} (no business link between you).</p>
          )}
          {kind !== "MARKETING" && (
            <label className="block"><span className={cls.label}>Who is the {k.provider.toLowerCase()}?</span>
              <select name="direction" value={direction} onChange={(e) => setDirection(e.target.value)} className={cls.input}>
                <option value="provide" disabled={!provideOk}>We are the {k.provider.toLowerCase()}{provideOk ? "" : " (doesn't fit)"}</option>
                <option value="receive" disabled={!receiveOk}>They are the {k.provider.toLowerCase()}{receiveOk ? "" : " (doesn't fit)"}</option>
              </select></label>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            {kind === "SUPPLY" && (
              <label className="block"><span className={cls.label}>Units per year</span><input name="units" type="number" min={0.1} step={0.1} className={cls.input} required /></label>
            )}
            <label className="block"><span className={cls.label}>{kind === "SUPPLY" ? "Price per unit (₹)" : kind === "LOAN" ? "Loan amount (₹)" : kind === "LICENSE" ? "Yearly fee (₹)" : "Each pays per year (₹)"}</span>
              <input name="amount" type="number" min={1} className={cls.input} required />
              {kind === "SUPPLY" && o && <span className="text-xs text-muted">Outside suppliers charge {money(spotPrice(cfg, sellerRole, 1, economy.priceLevel), false)}</span>}</label>
            {kind === "LOAN" && <label className="block"><span className={cls.label}>Interest (% a year)</span><input name="ratePct" type="number" min={0} max={30} step={0.5} defaultValue={economy.interestRate} className={cls.input} /></label>}
            <label className="block"><span className={cls.label}>Years</span><input name="cycles" type="number" min={1} max={remaining} defaultValue={Math.min(3, remaining)} className={cls.input} /></label>
          </div>
          <label className="block"><span className={cls.label}>Note (optional)</span><input name="note" maxLength={300} className={cls.input} /></label>
          <Submit pending={pending}>Send proposal</Submit>
          <Msg state={state} />
        </form>
      )}
    </Card>
  );
}

function Messages({ data, name, newSince = null }: { data: WorkspaceData; name: (id: string | null) => string; newSince?: number | null }) {
  const [thread, setThread] = useState<string>("all");
  const [state, action, pending] = useActionState(sendSimMessage, undefined);
  const me = data.me.id;
  // Research reports are shown as a table on the Market & economy tab, not in the feed.
  const list = data.messages.filter((m) => m.kind !== "INTEL" && !isNews(m)).filter((m) =>
    thread === "all" ? true : thread === "public" ? m.toId === null : (m.fromId === thread && m.toId === me) || (m.fromId === me && m.toId === thread),
  );
  const direct = thread !== "all" && thread !== "public";
  return (
    <Card title="Messages">
      <div className="mb-3 flex flex-wrap gap-2">
        <select value={thread} onChange={(e) => setThread(e.target.value)} className={`${cls.input} w-auto`} aria-label="Conversation">
          <option value="all">Everything</option>
          <option value="public">Public channel</option>
          {data.ventures.filter((v) => !v.isMe).map((v) => <option key={v.id} value={v.id}>{v.companyName || v.teamName}</option>)}
        </select>
      </div>
      <ul className="max-h-80 space-y-2 overflow-y-auto pr-1 text-sm">
        {list.length === 0 && <li className="text-muted">No messages.</li>}
        {[...list].reverse().map((m) => (
          <li key={m.id} className={`rounded-xl px-3 py-2 ${m.kind === "SYSTEM" ? "bg-sky-50" : m.kind === "INTEL" ? "bg-amber-50" : m.fromId === me ? "bg-emerald-50" : "bg-white/80"}`}>
            <div className="text-xs text-muted">{m.kind === "INTEL" ? "Research report" : name(m.fromId)}{m.toId === null ? " → everyone" : m.toId === me ? "" : ` → ${name(m.toId)}`} · {istTime(m.at)}
              {newSince !== null && m.at > newSince && m.fromId !== me && m.kind !== "INTEL" && <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">New</span>}</div>
            <div className="whitespace-pre-line text-ink">{m.body}</div>
          </li>
        ))}
      </ul>
      <form action={action} className="mt-3 flex flex-wrap gap-2">
        <input type="hidden" name="roundId" value={data.roundId} />
        <input type="hidden" name="toId" value={direct ? thread : ""} />
        <input name="body" maxLength={1000} placeholder={direct ? `Message ${name(thread)}` : "Message everyone"} className={`${cls.input} flex-1`} aria-label="Message" />
        <Submit pending={pending} variant="secondary">Send</Submit>
      </form>
      <Msg state={state} />
    </Card>
  );
}

function MarketTab({ data }: { data: WorkspaceData }) {
  const { cfg, economy } = data;
  const [state, action, pending] = useActionState(buyResearch, undefined);
  const latest = data.marketHistory[data.marketHistory.length - 1];
  // Research the team bought, newest first.
  const reports = data.messages.filter((m) => m.kind === "INTEL" && m.toId === data.me.id).slice().reverse().map((m) => ({ id: m.id, at: m.at, r: parseResearch(m.body) }));
  return (
    <div className="space-y-6">
      <Card accent="violet" title={<span className="inline-flex items-center gap-2"><Search className="h-4 w-4" /> Research reports{reports.length > 0 && <Badge tone="blue">{reports.length}</Badge>}</span>}>
        {(data.status === "OPEN" || data.status === "PAUSED") && (
          <form action={action} className="mb-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="roundId" value={data.roundId} />
            <label className="block"><span className={cls.label}>Buy a research report ({money(cfg.researchCost, false)})</span>
              <select name="targetId" className={cls.input} required defaultValue="">
                <option value="" disabled>Choose a company…</option>
                {data.ventures.filter((v) => !v.isMe).map((v) => <option key={v.id} value={v.id}>{v.companyName || v.teamName}</option>)}
              </select></label>
            <Submit pending={pending} variant="secondary">Buy report</Submit>
            <Msg state={state} />
          </form>
        )}
        {reports.length ? <ResearchTable reports={reports} cfg={cfg} /> : <p className="text-sm text-muted">No reports bought yet. Each report estimates another company&apos;s finances, capacity, spending and scores from its latest processed year.</p>}
        <p className="mt-2 text-xs text-muted">Figures marked ≈ are estimates within ±8%; inventory, capacity being built, contract reliability and resources are exact. Newest report first. Only your team sees its reports.</p>
      </Card>
      <Card title="The economy">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Kpi label="GDP growth" value={`${economy.gdpGrowth}%`} sub="Grows market size next year" />
          <Kpi label="Inflation" value={`${economy.inflation}%`} sub={`Prices ${((economy.priceLevel - 1) * 100).toFixed(1)}% above year 1`} />
          <Kpi label="Interest rate" value={`${economy.interestRate}%`} sub="On bank debt, per year" />
          <Kpi label="Corporate tax" value={`${economy.taxRate}%`} sub="On profit; losses carry forward" />
          <Kpi label="Consumer confidence" value={economy.confidence.toFixed(2)} sub="1.00 = normal" />
          <Kpi label="EV adoption" value={economy.adoption.toFixed(2)} sub="Grows when the ecosystem serves customers" />
        </div>
        {data.events.length > 0 && (
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-ink">Headlines</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {[...data.events].reverse().map((e) => <li key={e.id}><Badge tone="amber">Year {e.cycle}</Badge> <strong>{e.title}.</strong> <span className="text-ink/80">{e.description}</span></li>)}
            </ul>
          </div>
        )}
      </Card>
      <Card title="Companies">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className={cls.th}>Company</th><th className={cls.th}>Identity</th><th className={cls.th}>Price</th><th className={cls.th}>Sales</th><th className={cls.th}>Market share</th><th className={cls.th}>Brand</th><th className={cls.th}>Resources</th></tr></thead>
            <tbody>
              {data.ventures.map((v) => (
                <tr key={v.id} className={`border-t border-line ${v.isMe ? "bg-sky-50/60" : ""}`}>
                  <td className={cls.td}><div className="font-medium text-ink">{v.companyName || v.teamName}</div>{v.companyName && <div className="text-xs text-muted">{v.teamName}</div>}</td>
                  <td className={cls.td}>{roleOf(cfg, v.roleKey)?.name}</td>
                  <td className={`${cls.td} tabular-nums`}>{v.last ? money(v.last.price, false) : "—"}</td>
                  <td className={`${cls.td} tabular-nums`}>{v.last ? num(v.last.endSales) : "—"}</td>
                  <td className={`${cls.td} tabular-nums`}>{v.last ? pct(v.last.marketShare) : "—"}</td>
                  <td className={`${cls.td} tabular-nums`}>{v.last ? Math.round(v.last.brand) : "—"}</td>
                  <td className={`${cls.td} text-xs`}>{v.assets.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {latest && (
        <Card title={`Markets in year ${latest.cycle}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={cls.th}>Market</th><th className={cls.th}>Total demand</th><th className={cls.th}>Teams sold</th><th className={cls.th}>Incumbents sold</th><th className={cls.th}>Avg team price</th><th className={cls.th}>Outside supplier price</th></tr></thead>
              <tbody>
                {cfg.roles.filter((r) => latest.roles[r.key]?.ventures).map((r) => {
                  const m = latest.roles[r.key];
                  return (
                    <tr key={r.key} className="border-t border-line">
                      <td className={cls.td}>{r.name}</td><td className={`${cls.td} tabular-nums`}>{num(m.demand)}</td><td className={`${cls.td} tabular-nums`}>{num(m.teamSales)}</td>
                      <td className={`${cls.td} tabular-nums`}>{num(m.incumbentSales)}</td><td className={`${cls.td} tabular-nums`}>{money(m.avgPrice, false)}</td><td className={`${cls.td} tabular-nums`}>{money(m.spotPrice, false)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">Every market also has a simulated incumbent competitor that plays at the industry standard.</p>
        </Card>
      )}
    </div>
  );
}

function Financials({ data }: { data: WorkspaceData }) {
  const h = data.history;
  if (!h.length) return <Card title="Financial statements"><p className="text-sm text-muted">Statements appear after year 1 is processed.</p></Card>;
  const rows: [string, (r: VentureResult) => number, "units" | "pct" | "money"][] = [
    ["Units sold to customers", (r) => r.endSales, "units"],
    ["Units delivered on contracts", (r) => r.contractSales, "units"],
    ["Revenue", (r) => r.revenue, "money"],
    ["Production costs", (r) => -r.costs.production, "money"],
    ["Inputs (contracts)", (r) => -r.costs.contractInputs, "money"],
    ["Inputs (outside suppliers)", (r) => -r.costs.spotInputs, "money"],
    ["Fixed costs", (r) => -r.costs.fixed, "money"],
    ["Spending levers", (r) => -r.costs.levers, "money"],
    ["Deals paid (fees, loan interest)", (r) => -r.costs.deals, "money"],
    ["Deal income", (r) => r.dealIncome, "money"],
    ["Bank interest", (r) => -r.costs.interest, "money"],
    ["Penalties received − paid", (r) => r.penaltyIncome - r.costs.penalties, "money"],
    ["Holding & research", (r) => -(r.costs.holding + r.costs.research), "money"],
    ["Profit before tax", (r) => r.profitBeforeTax, "money"],
    ["Tax", (r) => -r.tax, "money"],
    ["Net profit", (r) => r.profit, "money"],
    ["Capacity investment", (r) => -r.capex, "money"],
    ["Cash at year end", (r) => r.cash, "money"],
    ["Bank debt at year end", (r) => r.debt, "money"],
    ["Market share", (r) => r.marketShare, "pct"],
  ];
  return (
    <Card title="Financial statements">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th className={cls.th}></th>{h.map((r) => <th key={r.cycle} className={`${cls.th} text-right`}>Year {r.cycle}</th>)}</tr></thead>
          <tbody>
            {rows.map(([label, f, kind]) => (
              <tr key={label} className={`border-t border-line ${/^(Net profit|Revenue|Profit before)/.test(label) ? "font-semibold" : ""}`}>
                <td className={cls.td}>{label}</td>
                {h.map((r) => <td key={r.cycle} className={`${cls.td} text-right tabular-nums`}>{kind === "pct" ? pct(f(r)) : kind === "units" ? num(f(r), 1) : money(f(r))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Results({ data }: { data: WorkspaceData }) {
  const f = data.final;
  if (!f) return null;
  const meId = data.me.id;
  return (
    <div className="space-y-6">
      <Card title={<span className="inline-flex items-center gap-2"><Trophy className="h-4 w-4" /> Awards</span>} accent="amber">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {f.awards.map((a) => {
            const won = a.winners.some((w) => w.ventureId === meId);
            return (
              <div key={a.title} className={`rounded-2xl p-4 shadow-soft ${won ? "bg-amber-50 ring-2 ring-amber-400" : "bg-white/80"}`}>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted"><AwardIcon className="h-4 w-4" /> {a.title}</div>
                <div className="mt-1 text-lg font-bold text-ink">{a.winners.map((w) => w.name).join(" & ")}</div>
                <div className="text-sm text-muted">{a.label}</div>
                {won && <div className="mt-1 text-sm font-semibold text-amber-700">That&apos;s you!</div>}
              </div>
            );
          })}
        </div>
      </Card>
      {f.mine && (
        <Card title="Your final numbers">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi label="Net profit" value={money(f.mine.cumProfit)} />
            <Kpi label="Revenue" value={money(f.mine.cumRevenue)} />
            <Kpi label="Average market share" value={pct(f.mine.avgMarketShare)} />
            <Kpi label="Return on equity" value={pct(f.mine.roe)} />
          </div>
          {data.finalMarks !== null && <p className="mt-3 text-sm"><strong>Round marks:</strong> {data.finalMarks} / {data.maxMarks}</p>}
        </Card>
      )}
      <Card title="Final standings">
        {!f.table ? <p className="text-sm text-muted">The full standings and marks appear once the organisers publish results.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr><th className={cls.th}>#</th><th className={cls.th}>Company</th><th className={cls.th}>Net profit</th><th className={cls.th}>Revenue</th><th className={cls.th}>Avg share</th><th className={cls.th}>ROE</th><th className={cls.th}>Cust / Emp sat</th><th className={cls.th}>Marks</th></tr></thead>
              <tbody>
                {f.table.map((m, i) => (
                  <tr key={m.ventureId} className={`border-t border-line ${m.ventureId === meId ? "bg-sky-50/60 font-semibold" : ""}`}>
                    <td className={cls.td}>{i + 1}</td><td className={cls.td}>{m.companyName || m.teamName}</td><td className={`${cls.td} tabular-nums`}>{money(m.cumProfit)}</td>
                    <td className={`${cls.td} tabular-nums`}>{money(m.cumRevenue)}</td><td className={`${cls.td} tabular-nums`}>{pct(m.avgMarketShare)}</td><td className={`${cls.td} tabular-nums`}>{pct(m.roe)}</td>
                    <td className={`${cls.td} tabular-nums`}>{Math.round(m.customerSat)} / {Math.round(m.employeeSat)}</td><td className={`${cls.td} tabular-nums`}>{m.marks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Purchased research, one column per report (newest first), so reports can be compared side by side. */
function ResearchTable({ reports, cfg }: { reports: { id: string; at: number; r: ResearchReport | { text: string } }[]; cfg: EconomyConfig }) {
  const full = reports.filter((x): x is { id: string; at: number; r: ResearchReport } => "v" in x.r);
  const old = reports.filter((x) => !("v" in x.r));
  const est = (n: number | null, f: (n: number) => string) => (n === null ? "—" : `≈ ${f(n)}`);
  const exact = (n: number | null, f: (n: number) => string) => (n === null ? "—" : f(n));
  const m = (n: number) => money(n);
  const rows: [string, (r: ResearchReport) => string][] = [
    ["Revenue", (r) => est(r.revenue, m)],
    ["Net profit", (r) => est(r.profit, m)],
    ["Cash", (r) => est(r.cash, m)],
    ["Bank debt", (r) => est(r.debt, m)],
    ["Capacity (units)", (r) => (r.basedOn === null ? num(r.capacity) : `≈ ${num(r.capacity)}`)],
    ["Capacity being built", (r) => num(r.capacityComing)],
    ["Produced (units)", (r) => est(r.produced, num)],
    ["Inventory (units)", (r) => exact(r.inventory, num)],
    ["Marketing spend", (r) => est(r.marketing, m)],
    ["Technology spend", (r) => est(r.technologySpend, m)],
    ["Employee welfare spend", (r) => est(r.employeeSpend, m)],
    ["Technology", (r) => est(r.technology, String)],
    ["Customer satisfaction", (r) => est(r.customerSat, String)],
    ["Employee satisfaction", (r) => est(r.employeeSat, String)],
    ["Contract reliability", (r) => exact(r.reliabilityPct, (n) => `${n}%`)],
    ["Resources owned", (r) => r.assets.join(", ") || "None"],
  ];
  return (
    <>
      {full.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={`${cls.th} sticky left-0 bg-white/95`}>Company</th>
                {full.map(({ id, at, r }) => (
                  <th key={id} className={`${cls.th} min-w-36 align-bottom`}>
                    <div className="font-semibold text-ink">{r.targetName}</div>
                    <div className="text-xs font-normal text-muted">{roleOf(cfg, r.roleKey)?.name ?? r.roleKey}</div>
                    <div className="text-xs font-normal text-muted">{r.basedOn === null ? "No year processed yet" : `Figures from year ${r.basedOn}`} · bought {istTime(at)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, f]) => (
                <tr key={label} className="border-t border-line">
                  <td className={`${cls.td} sticky left-0 bg-white/95 font-medium text-ink`}>{label}</td>
                  {full.map(({ id, r }) => <td key={id} className={`${cls.td} tabular-nums`}>{f(r)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {old.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {old.map(({ id, at, r }) => <li key={id} className="whitespace-pre-line rounded-xl bg-amber-50 px-3 py-2"><div className="text-xs text-muted">Research report · {istTime(at)}</div>{"text" in r ? r.text : ""}</li>)}
        </ul>
      )}
    </>
  );
}

/** Organiser announcements, economy updates, events and private warnings, newest first. Kept out of the Messages feed. */
function NewsTab({ data, fresh }: { data: WorkspaceData; fresh: Set<string> }) {
  const me = data.me.id;
  const news = data.messages.filter((m) => isNews(m) && (m.toId === null || m.toId === me)).slice().reverse();
  const warnings = news.filter(isWarning);
  const tag = <span className="ml-2 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">New</span>;
  return (
    <div className="space-y-6">
      {warnings.length > 0 && (
        <Card accent="amber" title="Warnings for your company">
          <ul className="space-y-2">
            {warnings.map((m) => (
              <li key={m.id} className="rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900">
                <div className="flex items-start justify-between gap-3"><span>{m.body}{fresh.has(m.id) && tag}</span><span className="shrink-0 text-xs text-red-700/80">{istTime(m.at)}</span></div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card accent="amber" title={<span className="inline-flex items-center gap-2"><Megaphone className="h-4 w-4" /> Announcements</span>}>
        {news.length ? (
          <ul className="space-y-2">
            {news.filter((m) => !isWarning(m)).map((m, i) => (
              <li key={m.id} className={`rounded-2xl border px-4 py-3 text-sm ${i === 0 ? "border-amber-300 bg-gradient-to-r from-amber-50 to-orange-50" : "border-line bg-white/70"}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className={m.body.startsWith("Breaking") || m.body.startsWith("Economy update") ? "font-semibold text-ink" : "text-ink/90"}>
                    {m.toId ? <Badge tone="blue">For you</Badge> : null} {m.body}{fresh.has(m.id) && tag}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{istTime(m.at)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No announcements yet. Organiser notices, economy updates and events appear here as soon as they happen.</p>}
      </Card>
      <Card title="Economic events">
        {data.events.length ? (
          <ul className="space-y-2 text-sm">
            {[...data.events].reverse().map((e) => (
              <li key={e.id} className="rounded-2xl border border-line bg-white/70 px-4 py-3"><Badge tone="amber">Year {e.cycle}</Badge> <strong>{e.title}.</strong> <span className="text-ink/80">{e.description}</span>{fresh.has(`ev:${e.id}`) && tag}</li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No events yet.</p>}
      </Card>
    </div>
  );
}
