"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { Info } from "@/components/v3/ui";
import { Mark, Wordmark } from "@/components/v3/Brand";

const LIME = "#c8f560";
const INK = "#0b0e12";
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
  // card
  g.save();
  round(x, y, tw, th, r);
  g.clip();
  const bg = g.createLinearGradient(x, y, x + tw, y + th);
  bg.addColorStop(0, "#141c14");
  bg.addColorStop(0.55, "#0c100e");
  bg.addColorStop(1, "#0a0d0b");
  g.fillStyle = bg;
  g.fillRect(x, y, tw, th);

  // soft lime glow
  const glow = g.createRadialGradient(x + tw * 0.5, y + 80, 20, x + tw * 0.5, y + 200, 520);
  glow.addColorStop(0, "rgba(200,245,96,0.28)");
  glow.addColorStop(1, "rgba(200,245,96,0)");
  g.fillStyle = glow;
  g.fillRect(x, y, tw, th);

  // rings
  g.strokeStyle = "rgba(200,245,96,0.16)";
  g.lineWidth = 3;
  for (const rad of [90, 160, 230, 300]) {
    g.beginPath();
    g.arc(x + tw - 40, y + 40, rad, 0, Math.PI * 2);
    g.stroke();
  }

  // wordmark
  g.fillStyle = LIME;
  g.font = "700 28px Inter, ui-sans-serif, system-ui, sans-serif";
  g.letterSpacing = "8px";
  g.fillText("COUPON", x + 72, y + 100);
  g.letterSpacing = "0px";

  g.fillStyle = "#e8ece4";
  g.font = "440 92px Fraunces, ui-serif, Georgia, serif";
  g.fillText("Your invite", x + 72, y + 250);
  g.fillStyle = LIME;
  g.font = "italic 440 92px Fraunces, ui-serif, Georgia, serif";
  g.fillText("is ready.", x + 72, y + 350);

  // perforation
  const py = y + th * 0.58;
  g.fillStyle = "#07090c";
  g.beginPath(); g.arc(x, py, 28, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(x + tw, py, 28, 0, Math.PI * 2); g.fill();
  g.setLineDash([10, 16]);
  g.strokeStyle = "rgba(232,236,228,0.22)";
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(x + 44, py); g.lineTo(x + tw - 44, py); g.stroke();
  g.setLineDash([]);

  // lime stub
  g.fillStyle = LIME;
  g.fillRect(x, py + 28, tw, th - (py - y) - 28);

  g.fillStyle = INK;
  g.font = "600 22px Inter, ui-sans-serif, system-ui, sans-serif";
  g.letterSpacing = "6px";
  g.fillText("INVITE CODE", x + 72, py + 110);
  g.letterSpacing = "0px";
  g.font = "440 118px Fraunces, ui-serif, Georgia, serif";
  g.fillText(code, x + 72, py + 250);
  g.font = "500 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.fillStyle = "rgba(11,14,18,0.65)";
  g.fillText(shortLink, x + 72, py + 320);

  g.restore();

  // outline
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

const STEPS = [
  { t: "Share link", d: "M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v14" },
  { t: "Friend trades", d: "M7 8h12l-3.5-3.5M17 16H5l3.5 3.5" },
  { t: "You earn", d: "M12 3v18M5 8h11a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h11" },
] as const;

function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

export default function InvitePage() {
  const { w, code, link, shortLink, connected } = useInvite();
  const { setVisible } = useWalletModal();
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hide = useRef<number>(0);

  const flash = (t: string) => {
    setToast(t);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setToast(null), 2200);
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      flash("Link copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      flash("Couldn't copy. Long-press the link instead.");
    }
  };

  const share = async () => {
    if (!link || !code) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: "COUPON", text: msgFor(code), url: link });
        flash("Invite shared");
        return;
      } catch (e) {
        if ((e as { name?: string }).name === "AbortError") return;
      }
    }
    await copy();
  };

  const shareCard = async () => {
    if (!code || !shortLink) return;
    setBusy(true);
    try {
      await document.fonts.ready.catch(() => {});
      const file = await ticketPng(code, shortLink);
      const can = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      if (can) {
        try {
          await navigator.share({ title: "COUPON", text: msgFor(code), files: [file] });
          flash("Invite card shared");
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
      flash("Invite card saved");
    } finally {
      setBusy(false);
    }
  };

  const text = useMemo(() => (code ? msgFor(code) : ""), [code]);

  return (
    <div className="mx-auto max-w-[440px] px-1 pt-1">
      <div className="flex items-start justify-between gap-3">
        <h1 className="display text-[34px] leading-[0.95] text-ink sm:text-[40px]">Invite friends</h1>
        <Info title="How invites work" size={18}>
          <p>Share your link or code. When a friend joins COUPON with it, they are tied to your invite.</p>
          <p>You earn when they trade. There is nothing to claim on this screen.</p>
        </Info>
      </div>

      <motion.article
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        className="relative mt-5"
      >
        <div className="relative overflow-hidden rounded-t-[28px] border border-b-0 border-lime/25" style={{ background: "linear-gradient(165deg, rgba(200,245,96,0.16) 0%, #101610 42%, #0b0f0d 100%)" }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full border border-lime/15" />
        <div className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full border border-lime/20" />
        <div className="pointer-events-none absolute -right-2 top-0 h-20 w-20 rounded-full bg-lime/15 blur-2xl" />

        <div className="relative px-5 pb-5 pt-5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2"><Mark size={26} /><Wordmark className="!text-[13px] !text-lime" /></span>
            {connected && (
              <motion.button whileTap={{ scale: 0.92 }} type="button" onClick={shareCard} disabled={busy} aria-label="Save invite card" className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.06] text-dim hover:text-ink disabled:opacity-50">
                <Glyph d="M12 3v12M8 11l4 4 4-4M5 21h14" size={16} />
              </motion.button>
            )}
          </div>
          <div className="display mt-6 text-[28px] leading-[1] text-ink">{connected ? <>Your invite <em className="text-lime">is ready.</em></> : <>Get your <em className="text-lime">invite.</em></>}</div>
        </div>
        </div>

        <div className="relative h-0 border-x border-lime/25">
          <span className="absolute -left-3 top-1/2 z-10 h-6 w-6 -translate-y-1/2 rounded-full bg-bg" />
          <span className="absolute -right-3 top-1/2 z-10 h-6 w-6 -translate-y-1/2 rounded-full bg-bg" />
          <span className="absolute inset-x-6 top-1/2 border-t border-dashed border-white/20" />
        </div>

        <div className="relative overflow-hidden rounded-b-[28px] border border-t-0 border-lime/25 bg-lime px-5 pb-5 pt-4 text-bg">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-bg/60">
            Invite code
            <button type="button" onClick={connected ? copy : () => setVisible(true)} className="tracking-normal text-[11px] font-bold text-bg/80">
              {connected ? (copied ? "Copied" : "Tap to copy") : "Connect"}
            </button>
          </div>
          <button type="button" onClick={connected ? copy : () => setVisible(true)} className="display mt-1 block w-full truncate text-left text-[42px] leading-none tracking-tight text-bg active:scale-[0.99]">
            {code ?? "········"}
          </button>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="fig min-w-0 truncate text-[12.5px] text-bg/70">{connected ? shortLink || "Preparing link…" : "Connect to get your link"}</span>
            {connected && (
              <motion.button whileTap={{ scale: 0.9 }} type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy link"} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-bg text-lime">
                <AnimatePresence mode="wait">
                  {copied ? (
                    <motion.span key="ok" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                      <Glyph d="M5 12.5l4.5 4.5L19 7.5" size={18} />
                    </motion.span>
                  ) : (
                    <motion.span key="cp" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                      <Glyph d="M9 9h10v10H9zM5 15V5h10" size={16} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            )}
          </div>
        </div>
      </motion.article>

      {connected ? (
        <motion.button whileTap={{ scale: 0.97 }} type="button" onClick={share} className="btn btn-lime mt-5 h-12 w-full text-[15px]">
          Share invite
        </motion.button>
      ) : (
        <motion.button whileTap={{ scale: 0.97 }} type="button" onClick={() => setVisible(true)} className="btn btn-lime mt-5 h-12 w-full text-[15px]">
          Connect to get your link
        </motion.button>
      )}

      <div className="mt-4 flex items-center justify-center gap-2.5">
        {SHARES.map((s) => (
          connected && link ? (
            <a key={s.id} href={s.href(text, link)} target="_blank" rel="noreferrer" aria-label={s.label} className="grid h-11 w-11 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-ink transition hover:border-lime/40 hover:text-lime active:scale-95">
              <Glyph d={s.d} size={16} />
            </a>
          ) : (
            <button key={s.id} type="button" onClick={() => setVisible(true)} aria-label={s.label} className="grid h-11 w-11 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-dim">
              <Glyph d={s.d} size={16} />
            </button>
          )
        ))}
        <motion.button whileTap={{ scale: 0.9 }} type="button" onClick={connected ? copy : () => setVisible(true)} aria-label="Copy" className={`grid h-11 w-11 place-items-center rounded-full border text-ink transition active:scale-95 ${copied ? "border-lime/50 bg-lime/15 text-lime" : "border-white/[0.08] bg-white/[0.04] hover:border-lime/40 hover:text-lime"}`}>
          <Glyph d={copied ? "M5 12.5l4.5 4.5L19 7.5" : "M9 9h10v10H9zM5 15V5h10"} size={16} />
        </motion.button>
      </div>

      <div className="mt-8 grid grid-cols-3 gap-2">
        {STEPS.map((s, i) => (
          <div key={s.t} className="flex flex-col items-center px-1 text-center">
            <span className="grid h-10 w-10 place-items-center rounded-full border border-lime/25 bg-lime/10 text-lime">
              <Glyph d={s.d} size={16} />
            </span>
            <span className="mt-2 text-[12px] font-semibold text-ink">{s.t}</span>
            {i < STEPS.length - 1 && <span className="sr-only">then</span>}
          </div>
        ))}
      </div>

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
