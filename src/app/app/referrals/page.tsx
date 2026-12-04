"use client";
import { CouponGlyph } from "@/components/ui/kit";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { Info, Sheet } from "@/components/v3/ui";
import { Rosette } from "@/components/Guilloche";
import { useI18n } from "@/lib/i18n";

const LIME = "#c8f560";
const msgFor = (code: string) => `Join me on COUPON with my invite ${code}`;

function uidOf(acctId: string | null | undefined, addr: string | null) {
  if (acctId) return acctId.replace("did:privy:", "").slice(0, 10);
  return addr ? addr.slice(0, 8) : null;
}

function useInvite() {
  const w = useWallet();
  const addr = w.publicKey?.toBase58() ?? null;
  const code = uidOf(w.account?.id, addr);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const link = code && origin ? `${origin}/?ref=${code}` : "";
  const shortLink = link.replace(/^https?:\/\//, "");
  return { w, code, link, shortLink, connected: w.connected };
}

/** No invite ledger is wired yet, so counts stay at 0 until real values exist. */
function useInviteStats() {
  return { friends: 0, earned: 0 };
}

function rosettePath(c: number, R: number, r: number, d: number, steps = 900) {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const k = (R - r) / r;
  const turns = r / gcd(Math.round(R), Math.round(r));
  const total = Math.PI * 2 * turns;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * total;
    pts.push([c + (R - r) * Math.cos(t) + d * Math.cos(k * t), c + (R - r) * Math.sin(t) - d * Math.sin(k * t)]);
  }
  return pts;
}

async function ticketPng(code: string, shortLink: string) {
  const W = 1080, H = 1350, r = 64;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#07090c";
  g.fillRect(0, 0, W, H);

  const x = 80, y = 90, tw = W - 160, th = H - 180;
  const round = (xx: number, yy: number, ww: number, hh: number, rr: number) => {
    g.beginPath();
    g.moveTo(xx + rr, yy);
    g.arcTo(xx + ww, yy, xx + ww, yy + hh, rr);
    g.arcTo(xx + ww, yy + hh, xx, yy + hh, rr);
    g.arcTo(xx, yy + hh, xx, yy, rr);
    g.arcTo(xx, yy, xx + ww, yy, rr);
    g.closePath();
  };
  g.save();
  round(x, y, tw, th, r);
  g.clip();
  const bg = g.createLinearGradient(x, y, x + tw, y + th);
  bg.addColorStop(0, "#141c14");
  bg.addColorStop(0.55, "#0c100e");
  bg.addColorStop(1, "#0a0d0b");
  g.fillStyle = bg;
  g.fillRect(x, y, tw, th);

  const glow = g.createRadialGradient(x + tw * 0.82, y + 80, 20, x + tw * 0.82, y + 80, 480);
  glow.addColorStop(0, "rgba(200,245,96,0.18)");
  glow.addColorStop(1, "rgba(200,245,96,0)");
  g.fillStyle = glow;
  g.fillRect(x, y, tw, th);

  // Curved mesh around a dark circle, same construction as the in-app Rosette.
  const cx = x + tw - 80, cy = y + 120, cc = 200;
  g.save();
  g.translate(cx - cc, cy - cc);
  g.fillStyle = "rgba(0,0,0,0.40)";
  g.beginPath(); g.arc(cc, cc, 72, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(200,245,96,0.16)";
  g.lineWidth = 0.45;
  for (let i = 0; i < 4; i++) {
    const R = 190 - i * 34;
    const pts = rosettePath(cc, R, Math.round(R / (6 + i * 2)), R * (0.24 + i * 0.03));
    g.beginPath();
    pts.forEach(([px, py], n) => n ? g.lineTo(px, py) : g.moveTo(px, py));
    g.stroke();
  }
  g.restore();

  g.fillStyle = LIME;
  g.font = "700 28px Figtree, ui-sans-serif, system-ui, sans-serif";
  g.letterSpacing = "8px";
  g.fillText("COUPON", x + 72, y + 110);
  g.letterSpacing = "0px";

  g.fillStyle = "#e8ece4";
  g.font = "800 64px 'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif";
  g.fontStretch = "semi-condensed";
  g.letterSpacing = "-2.9px";
  g.fillText("Invite friends.", x + 72, y + 250);
  g.fillStyle = LIME;
  g.font = "800 56px 'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif";
  g.fontStretch = "semi-condensed";
  g.letterSpacing = "-2.5px";
  g.fillText("Earn on every trade.", x + 72, y + 330);
  g.letterSpacing = "0px";
  g.fontStretch = "normal";

  // lime ticket
  const tx = x + 72, ty = y + 400;
  g.fillStyle = LIME;
  round(tx, ty, 360, 200, 28);
  g.fill();
  g.fillStyle = "#0b0e12";
  g.beginPath(); g.arc(tx, ty + 100, 16, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(tx + 360, ty + 100, 16, 0, Math.PI * 2); g.fill();
  g.setLineDash([8, 10]);
  g.strokeStyle = "rgba(11,14,18,0.28)";
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(tx + 28, ty + 100); g.lineTo(tx + 332, ty + 100); g.stroke();
  g.setLineDash([]);
  g.fillStyle = "#0b0e12";
  g.font = "700 22px Figtree, ui-sans-serif, system-ui, sans-serif";
  g.letterSpacing = "6px";
  g.fillText("COUPON", tx + 40, ty + 64);
  g.letterSpacing = "0px";
  g.font = "600 36px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.fillText(code, tx + 40, ty + 160);

  g.fillStyle = "rgba(232,236,228,0.7)";
  g.font = "500 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.fillText(shortLink, x + 72, ty + 280);

  g.restore();
  g.strokeStyle = "rgba(200,245,96,0.35)";
  g.lineWidth = 2;
  round(x, y, tw, th, r);
  g.stroke();

  const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
  return new File([blob], `coupon-invite-${code}.png`, { type: "image/png" });
}

const SHARES = [
  { id: "x", label: "X", href: (t: string, u: string) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(t)}&url=${encodeURIComponent(u)}`, d: "M4 4l16 16M20 4L4 20" },
  { id: "tg", label: "Telegram", href: (t: string, u: string) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(t)}`, d: "M21 4L3 11l6 2 2 6 3-4 5 4z" },
  { id: "wa", label: "WhatsApp", href: (t: string, u: string) => `https://wa.me/?text=${encodeURIComponent(`${t} ${u}`)}`, d: "M4 20l1.4-4A8 8 0 1 1 8 18.6zM9 9c0 3 3 6 6 6" },
] as const;

function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

function TicketVisual() {
  return (
    <div className="relative mx-auto mt-7 h-[168px] w-[200px]" style={{ perspective: 900 }}>
      <motion.div
        className="absolute left-1/2 top-6 h-24 w-24 -translate-x-1/2 rounded-full border border-lime/30 bg-[radial-gradient(circle_at_32%_28%,#d4ff7a,#8fb83a_58%,#3d4a18)] shadow-[0_20px_40px_-16px_rgba(200,245,96,0.55)]"
        style={{ transform: "translateZ(-24px)" }}
        animate={{ y: [6, 0, 6], rotate: [8, 14, 8] }}
        transition={{ duration: 6.4, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute left-1/2 top-4 -translate-x-1/2"
        style={{ transformStyle: "preserve-3d" }}
        animate={{ y: [0, -10, 0], rotateY: [-16, -24, -16], rotateZ: [-3, 3, -3] }}
        transition={{ duration: 5.2, repeat: Infinity, ease: "easeInOut" }}
      >
        <div
          className="relative h-[118px] w-[168px] overflow-hidden rounded-[18px] bg-lime shadow-[0_22px_40px_-18px_rgba(200,245,96,0.7)]"
          style={{ transform: "rotateX(14deg)" }}
        >
          <span className="absolute -left-3 top-[52px] h-6 w-6 rounded-full bg-[#181817]" />
          <span className="absolute -right-3 top-[52px] h-6 w-6 rounded-full bg-[#181817]" />
          <span className="absolute inset-x-5 top-[64px] border-t border-dashed border-bg/30" />
          <div className="px-5 pt-4">
            <div className="text-[10px] font-bold tracking-[0.22em] text-bg">COUPON</div>
            <div className="mt-1 text-[15px] font-semibold leading-tight tracking-tight text-bg">Invite ticket</div>
          </div>
          <div className="absolute inset-x-5 bottom-3 flex items-end justify-between">
            <span className="fig text-[11px] font-semibold text-bg/70">REF</span>
            <span className="grid h-7 w-7 place-items-center rounded-full bg-bg text-lime" aria-hidden><CouponGlyph size={14} /></span>
          </div>
        </div>
      </motion.div>
      <div className="absolute inset-x-10 bottom-1 h-3 rounded-full bg-black/50 blur-md" />
    </div>
  );
}

const STEPS = [
  { t: "Share your link", d: "Send your code. Friends join COUPON with it.", ico: "M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v14" },
  { t: "Friend trades", d: "They trade on COUPON.", ico: "M7 8h12l-3.5-3.5M17 16H5l3.5 3.5" },
  { t: "You earn", d: "You earn when they trade.", ico: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11" },
] as const;

export default function InvitePage() {
  const { t } = useI18n();
  const { code, link, shortLink, connected } = useInvite();
  const { friends, earned } = useInviteStats();
  const { setVisible } = useWalletModal();
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const hide = useRef<number>(0);

  const flash = (msg: string) => {
    setToast(msg);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setToast(null), 2200);
  };

  const copyText = async (value: string, kind: "code" | "link") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      flash(kind === "code" ? t("Code copied") : t("Link copied"));
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      flash(t("Couldn't copy. Long-press the link instead."));
    }
  };
  const copyCode = () => { if (code) void copyText(code, "code"); };
  const copyLink = () => { if (link) void copyText(link, "link"); };

  const share = async () => {
    if (!connected) { setVisible(true); return; }
    if (!link || !code) return;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "COUPON", text: msgFor(code), url: link });
        flash(t("Invite shared"));
        return;
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return;
      }
    }
    setShareOpen(true);
  };

  const shareCard = async () => {
    if (!code || !shortLink) return;
    setBusy(true);
    try {
      await document.fonts.load("800 64px 'Bricolage Grotesque'").catch(() => {});
      await document.fonts.ready.catch(() => {});
      const file = await ticketPng(code, shortLink);
      const can = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      if (can) {
        try {
          await navigator.share({ title: "COUPON", text: msgFor(code), files: [file] });
          flash(t("Invite card shared"));
          return;
        } catch (e) {
          if ((e as { name?: string }).name === "AbortError") return;
        }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      flash(t("Invite card saved"));
    } finally {
      setBusy(false);
    }
  };

  const text = useMemo(() => (code ? msgFor(code) : ""), [code]);
  const earnedLabel = earned.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rawHeadline = t("Invite friends. Earn on every trade.");
  const [headline, subline] = rawHeadline.split(/(?<=[。.])\s*/);

  return (
    <div className="mx-auto max-w-[440px] px-1 pb-28 pt-1 md:max-w-[880px]">
      <motion.section
        initial={{ y: 18, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        className={`coupon-hero on-dark relative flex flex-col overflow-hidden rounded-[28px] ${!connected ? "max-md:min-h-[calc(100svh-452px)]" : ""}`}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <span className="absolute right-6 top-10 h-32 w-32 rounded-full bg-black/55" />
          <Rosette size={520} className="absolute -right-36 -top-32 text-lime" opacity={0.15} rings={4} strokeWidth={0.4} spin />
          <div className="absolute inset-x-0 top-0 h-36 bg-[radial-gradient(ellipse_at_80%_0%,rgba(200,245,96,0.08),transparent_70%)]" />
        </div>

        <div className="relative mt-auto px-5 pb-2 pt-4">
          <div className="flex items-center justify-end gap-1">
            {connected && (
              <motion.button whileTap={{ scale: 0.92 }} type="button" onClick={shareCard} disabled={busy} aria-label={t("Save invite card")} className="grid h-9 w-9 place-items-center rounded-full text-dim hover:text-ink disabled:opacity-50">
                <Glyph d="M12 3v12M8 11l4 4 4-4M5 21h14" size={16} />
              </motion.button>
            )}
            <Info title={t("How invites work")} size={18}>
              <p className="font-semibold text-ink">{t("How do invites work?")}</p>
              <p>{t("Share your link or code. When a friend joins COUPON with it, they are tied to your invite.")}</p>
              <p className="font-semibold text-ink">{t("When is a friend counted?")}</p>
              <p>{t("A friend is counted when they join COUPON with your link or code.")}</p>
              <p className="font-semibold text-ink">{t("What do I earn?")}</p>
              <p>{t("You earn when they trade. There is nothing to claim on this screen.")}</p>
            </Info>
          </div>

          <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-tight text-ink">
            {headline || t("Invite friends.")}
            <span className="mt-1 block text-lime">{subline || t("Earn on every trade.")}</span>
          </h1>

          <TicketVisual />
        </div>
      </motion.section>

      {!connected ? (
        <motion.button
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.12 }}
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={() => setVisible(true)}
          className="btn btn-lime mt-5 h-[52px] w-full rounded-full text-[15.5px]"
        >
          {t("Connect to get your link")}
        </motion.button>
      ) : null}
      {!connected && (
        <section className="mt-8">
          <div className="mb-3 text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("How it works")}</div>
          <div className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
            {STEPS.map((s, i) => (
              <motion.div
                key={s.t}
                initial={{ y: 14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.16 + i * 0.06 }}
                className="ref-tile w-[148px] shrink-0 md:w-auto snap-start rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-4"
              >
                <span className="ref-chip grid h-11 w-11 place-items-center rounded-[14px] border border-lime/25 bg-lime/10 text-lime">
                  <Glyph d={s.ico} size={18} />
                </span>
                <div className="mt-3 text-[13px] font-semibold text-ink">{t(s.t)}</div>
                <p className="mt-1 text-[12px] leading-5 text-dim">{t(s.d)}</p>
              </motion.div>
            ))}
          </div>
        </section>
      )}
      {!connected ? null : (
        <>
          <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.1 }} className="mt-5">
            <div className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-3.5 py-3">
              <div className="min-w-0 flex-1">
                <div className="fig truncate text-[20px] font-semibold tracking-tight text-ink">{code}</div>
                <div className="fig mt-0.5 truncate text-[12px] text-dim">{shortLink || t("Preparing link…")}</div>
              </div>
              <motion.button
                whileTap={{ scale: 0.9 }}
                type="button"
                onClick={copyCode}
                aria-label={copied === "code" ? t("Copied") : t("Copy")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-lime"
              >
                <AnimatePresence mode="wait">
                  {copied === "code" ? (
                    <motion.span key="ok" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                      <Glyph d="M5 12.5l4.5 4.5L19 7.5" size={16} />
                    </motion.span>
                  ) : (
                    <motion.span key="cp" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                      <Glyph d="M9 9h10v10H9zM5 15V5h10" size={15} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            </div>
            <motion.button whileTap={{ scale: 0.97 }} type="button" onClick={share} className="btn btn-lime mt-3 h-[52px] w-full rounded-full text-[15.5px]">
              {t("Share")}
            </motion.button>
          </motion.div>

          <section className="mt-8">
            <div className="mb-3 text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("How it works")}</div>
            <div className="no-scrollbar -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
              {STEPS.map((s, i) => (
                <motion.div
                  key={s.t}
                  initial={{ y: 14, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.16 + i * 0.06 }}
                  className="ref-tile w-[148px] shrink-0 md:w-auto snap-start rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-4"
                >
                  <span className="ref-chip grid h-11 w-11 place-items-center rounded-[14px] border border-lime/25 bg-lime/10 text-lime">
                    <Glyph d={s.ico} size={18} />
                  </span>
                  <div className="mt-3 text-[13px] font-semibold text-ink">{t(s.t)}</div>
                  <p className="mt-1 text-[12px] leading-5 text-dim">{t(s.d)}</p>
                </motion.div>
              ))}
            </div>
          </section>

          <section className="mt-8">
            <div className="mb-3 text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("Your referrals")}</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="ref-tile rounded-[24px] border border-white/[0.07] bg-white/[0.03] px-4 py-4">
                <div className="fig text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">{friends}</div>
                <div className="mt-1.5 text-[12px] text-dim">{t("Friends joined")}</div>
              </div>
              <div className="ref-tile rounded-[24px] border border-white/[0.07] bg-white/[0.03] px-4 py-4">
                <div className="fig text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">{earnedLabel}</div>
                <div className="mt-1.5 text-[12px] text-dim">{t("Earned")}</div>
              </div>
            </div>
            <div className="ref-tile mt-3 flex flex-col items-center rounded-[24px] border border-dashed border-white/[0.1] bg-white/[0.02] px-5 py-8 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full border border-lime/20 bg-lime/10 text-lime">
                <Glyph d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6" size={20} />
              </span>
              <div className="mt-3 text-[14px] font-semibold text-ink">{t("No friends have joined yet")}</div>
              <p className="mt-1 text-[12.5px] text-dim">{t("Share your link to invite someone.")}</p>
            </div>
          </section>
        </>
      )}

      <Sheet open={shareOpen} onClose={() => setShareOpen(false)} title={t("Share via")}>
        <div className="space-y-1 pb-2">
          {SHARES.map((s) => (
            <a
              key={s.id}
              href={link ? s.href(text, link) : undefined}
              target="_blank"
              rel="noreferrer"
              onClick={() => setShareOpen(false)}
              className="flex min-h-[52px] items-center gap-3 rounded-xl px-1 text-ink hover:bg-white/[0.04]"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-lime">
                <Glyph d={s.d} size={16} />
              </span>
              <span className="text-[15px] font-medium">{s.label}</span>
            </a>
          ))}
          <button type="button" onClick={() => { copyLink(); setShareOpen(false); }} className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-1 text-left text-ink hover:bg-white/[0.04]">
            <span className="grid h-10 w-10 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-lime">
              <Glyph d={copied === "link" ? "M5 12.5l4.5 4.5L19 7.5" : "M9 9h10v10H9zM5 15V5h10"} size={16} />
            </span>
            <span className="text-[15px] font-medium">{copied === "link" ? t("Copied") : t("Copy")}</span>
          </button>
        </div>
      </Sheet>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 16, opacity: 0 }}
            className="fixed inset-x-0 z-[80] mx-auto flex w-max max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-lime/30 bg-[#101410]/95 px-4 py-2.5 text-[13.5px] font-semibold text-ink shadow-[0_12px_40px_-12px_rgba(0,0,0,0.8)] backdrop-blur-md"
            style={{ bottom: "calc(148px + env(safe-area-inset-bottom))" }}
          >
            <span className="grid h-5 w-5 place-items-center rounded-full bg-lime text-bg"><Glyph d="M5 12.5l4.5 4.5L19 7.5" size={12} /></span>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
