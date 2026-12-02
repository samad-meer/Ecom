"use client";

import { Droplets, Zap, ShieldCheck, Clock } from "lucide-react";
import type { ReactNode } from "react";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  maxWidth?: "md" | "lg";
}

const FEATURES = [
  { icon: Droplets, text: "Pure, fresh water delivered to your door" },
  { icon: Zap,      text: "Same-day delivery available" },
  { icon: ShieldCheck, text: "100% quality guaranteed" },
  { icon: Clock,    text: "Order tracking in real time" },
];

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  return (
    <div className="relative flex min-h-screen flex-col bg-abyss">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-1/2 h-[600px] w-[600px] -translate-y-1/2 rounded-full bg-wave/10 blur-[140px]" />
        <div className="absolute -right-32 top-1/4 h-[400px] w-[400px] rounded-full bg-sky-500/5 blur-[120px]" />
      </div>

      {/* Main area */}
      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-white/15 bg-[#0b1620]/90 shadow-[0_28px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl lg:flex">

          {/* ── Left: Branding panel ── */}
          <div className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0d566b] via-[#073a4c] to-[#061822] p-8 sm:p-10 lg:w-[52%]">
            {/* Decorative circles */}
            <div className="pointer-events-none absolute -bottom-20 -right-20 h-72 w-72 rounded-full bg-wave/15 blur-3xl" />
            <div className="pointer-events-none absolute -top-12 -left-12 h-52 w-52 rounded-full bg-sky-400/10 blur-2xl" />
            <div className="pointer-events-none absolute right-8 top-8 h-24 w-24 rounded-full border border-white/10" />

            {/* Logo */}
            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-wave-gradient shadow-glow ring-1 ring-white/20">
                  <Droplets size={22} className="text-white" />
                </span>
                <div>
                  <p className="text-lg font-bold leading-tight text-white">Century Sip</p>
                  <p className="text-[11px] uppercase tracking-widest text-wave/80">Smart Water Delivery</p>
                </div>
              </div>
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live Dispatch
              </span>
            </div>

            {/* Headline */}
            <div className="relative my-8 sm:my-10">
              <h2 className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">
                Fresh water,<br />
                <span className="text-wave">delivered fast.</span>
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-mist/70">
                Order pure drinking water, manage recurring refills, and track deliveries seamlessly — for customers, riders, and office staff.
              </p>

              {/* Feature cards */}
              <ul className="mt-7 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                {FEATURES.map(({ icon: Icon, text }) => (
                  <li
                    key={text}
                    className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 backdrop-blur-sm"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-wave/20 ring-1 ring-wave/30">
                      <Icon size={14} className="text-wave" />
                    </span>
                    <span className="text-xs font-medium text-mist/85 sm:text-sm">{text}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Bottom tagline */}
            <p className="relative text-xs text-mist/40">
              © {new Date().getFullYear()} Century Sip. All rights reserved.
            </p>
          </div>

          {/* ── Right: Form panel ── */}
          <div className="flex flex-col justify-center bg-[#0d1a24] px-7 py-9 sm:px-10 sm:py-11 lg:w-[48%]">
            {/* Form header */}
            <div className="mb-7">
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-wave/25 bg-wave/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-wave">
                <ShieldCheck size={12} /> Secure Account Access
              </span>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-[26px]">{title}</h1>
              <p className="mt-1.5 text-sm text-mist/60">{subtitle}</p>
            </div>

            {/* Form content */}
            {children}
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="relative border-t border-white/10 bg-abyss/40 backdrop-blur-sm">
        <div className="flex flex-col items-center gap-1 px-4 py-4 text-center">
          <div className="flex items-center gap-2">
            <Droplets size={14} className="text-wave" />
            <span className="text-sm font-semibold text-mist">Century Sip</span>
          </div>
          <p className="text-xs text-mist/40">Fresh deliveries, straight to your door.</p>
        </div>
      </footer>
    </div>
  );
}
