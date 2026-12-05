"use client";

import { useState } from "react";
import { Delete } from "lucide-react";

/**
 * Safe arithmetic: numbers, + − × ÷, %, parentheses. No eval. Returns null for anything it can't read.
 * "%" after a number means per cent (50% = 0.5), so "2000 × 15%" works the way people type it.
 */
export function evaluate(expr: string): number | null {
  const src = expr.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/,/g, "").replace(/\s+/g, "");
  if (!src) return null;
  let i = 0;
  const peek = () => src[i];
  function number(): number | null {
    const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    let v = Number(m[0]);
    while (peek() === "%") { i++; v /= 100; }
    return v;
  }
  function factor(): number | null {
    if (peek() === "-") { i++; const v = factor(); return v === null ? null : -v; }
    if (peek() === "+") { i++; return factor(); }
    if (peek() === "(") {
      i++;
      const v = sum();
      if (v === null || peek() !== ")") return null;
      i++;
      let out = v;
      while (peek() === "%") { i++; out /= 100; }
      return out;
    }
    return number();
  }
  function product(): number | null {
    let v = factor();
    while (v !== null && (peek() === "*" || peek() === "/")) {
      const op = src[i++];
      const r = factor();
      if (r === null) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function sum(): number | null {
    let v = product();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = src[i++];
      const r = product();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  const out = sum();
  return out !== null && i === src.length && Number.isFinite(out) ? out : null;
}

function fmt(n: number) {
  return n.toLocaleString("en-IN", { maximumFractionDigits: 6 });
}

const KEYS = ["C", "(", ")", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "%", "0", ".", "="] as const;

/** On-screen calculator, so teams in full screen never need to switch to another app. */
export function Calculator({ onUse }: { onUse?: (value: number) => void }) {
  const [expr, setExpr] = useState("");
  const [shown, setShown] = useState<number | null>(null); // result of the last "="
  const live = evaluate(expr);

  function press(k: string) {
    if (k === "C") { setExpr(""); setShown(null); return; }
    if (k === "=") {
      if (live === null) return;
      setShown(live);
      setExpr(String(Number(live.toPrecision(12))));
      return;
    }
    setShown(null);
    setExpr((e) => e + k);
  }

  return (
    <div className="rounded-3xl border border-line bg-white/90 p-4 shadow-soft">
      <div className="mb-3 rounded-2xl bg-slate-900 px-4 py-3 text-right text-white">
        <input
          value={expr}
          onChange={(e) => { setShown(null); setExpr(e.target.value.replace(/[^0-9+\-*/×÷−().,%\s]/g, "")); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); press("="); } }}
          aria-label="Calculator input"
          placeholder="0"
          className="w-full bg-transparent text-right font-mono text-xl text-white outline-none placeholder:text-white/40"
        />
        <div className="min-h-5 font-mono text-sm text-sky-300">{shown !== null ? `= ${fmt(shown)}` : live !== null && expr ? `= ${fmt(live)}` : ""}</div>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            className={`h-11 rounded-xl text-lg font-semibold transition-colors ${
              k === "=" ? "bg-brand text-white hover:bg-brand-dark" : k === "C" ? "bg-red-50 text-red-700 hover:bg-red-100" : /[0-9.]/.test(k) ? "bg-slate-100 text-ink hover:bg-slate-200" : "bg-sky-50 text-sky-800 hover:bg-sky-100"
            }`}
          >{k}</button>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => { setShown(null); setExpr((e) => e.slice(0, -1)); }} className="grid h-10 flex-1 place-items-center rounded-xl bg-slate-100 text-ink hover:bg-slate-200" aria-label="Delete last character"><Delete className="h-5 w-5" /></button>
        {onUse && (
          <button type="button" disabled={live === null} onClick={() => live !== null && onUse(Math.round(live * 1e6) / 1e6)}
            className="h-10 flex-[2] rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40">Use as our answer</button>
        )}
      </div>
    </div>
  );
}
