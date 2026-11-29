"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { Info, Sheet } from "@/components/v3/ui";
import { Mark, Wordmark } from "@/components/v3/Brand";
import { NetGrid } from "@/components/ui/NetGrid";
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

  const glow = g.createRadialGradient(x + tw * 0.85, y + 40, 20, x + tw * 0.85, y + 80, 520);
  glow.addColorStop(0, "rgba(200,245,96,0.16)");
  glow.addColorStop(1, "rgba(200,245,96,0)");
  g.fillStyle = glow;
  g.fillRect(x, y, tw, th);

  g.strokeStyle = "rgba(200,245,96,0.10)";
  g.lineWidth = 1;
  const step = 36;
  for (let gx = x; gx <= x + tw; gx += step) {
    g.beginPath(); g.moveTo(gx, y); g.lineTo(gx, y + th); g.stroke();
  }
  for (let gy = y; gy <= y + th; gy += step) {
    g.beginPath(); g.moveTo(x, gy); g.lineTo(x + tw, gy); g.stroke();
  }
  // fade the left of the grid so it sits on the right, like the in-app texture
  const fade = g.createLinearGradient(x, y, x + tw, y);
  fade.addColorStop(0, "rgba(12,16,14,0.88)");
  fade.addColorStop(0.45, "rgba(12,16,14,0.35)");
  fade.addColorStop(1, "rgba(12,16,14,0)");
  g.fillStyle = fade;
  g.fillRect(x, y, tw, th);

  g.fillStyle = LIME;
  g.font = "700 28px Inter Tight, Inter, ui-sans-serif, system-ui, sans-serif";
  g.letterSpacing = "8px";
  g.fillText("COUPON", x + 72, y + 110);
  g.letterSpacing = "0px";

  g.fillStyle = "#e8ece4";
  g.font = "600 64px Inter Tight, Inter, ui-sans-serif, system-ui, sans-serif";
  g.fillText("Invite friends", x + 72, y + 240);

  g.fillStyle = "rgba(232,236,228,0.55)";
  g.font = "500 28px Inter Tight, Inter, ui-sans-serif, system-ui, sans-serif";
  g.fillText("Your invite code", x + 72, y + 430);

  // tabular code chip
  const chipY = y + 460, chipH = 120, chipR = 28;
  g.fillStyle = "rgba(0,0,0,0.35)";
  round(x + 72, chipY, tw - 144, chipH, chipR);
  g.fill();
  g.strokeStyle = "rgba(200,245,96,0.28)";
  g.lineWidth = 2;
  round(x + 72, chipY, tw - 144, chipH, chipR);
  g.stroke();
  g.fillStyle = "#e8ece4";
  g.font = "600 56px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.fillText(code, x + 104, chipY + 76);

  g.fillStyle = "rgba(232,236,228,0.55)";
  g.font = "500 28px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.fillText(shortLink, x + 72, chipY + 200);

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

const STEPS = [
  { t: "Share link" },
  { t: "Friend trades" },
  { t: "You earn" },
] as const;

function Glyph({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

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

  return (
    <div className="mx-auto max-w-[440px] px-1 pt-1 pb-4">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-[28px] font-semibold tracking-tight text-ink sm:text-[32px]">{t("Invite friends")}</h1>
        <Info title={t("How invites work")} size={18}>
          <p>{t("Share your link or code. When a friend joins COUPON with it, they are tied to your invite.")}</p>
          <p>{t("You earn when they trade. There is nothing to claim on this screen.")}</p>
        </Info>
      </div>

      <motion.article
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        className="relative mt-5 overflow-hidden rounded-[24px] border border-lime/25 bg-white/[0.035] shadow-[0_20px_50px_-28px_rgba(200,245,96,0.25)]"
      >
        <NetGrid />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(ellipse_at_80%_0%,rgba(200,245,96,0.14),transparent_70%)]" />

        <div className="relative px-5 pb-5 pt-5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2"><Mark size={26} /><Wordmark className="!text-[13px] !text-lime" /></span>
            {connected && (
              <motion.button whileTap={{ scale: 0.92 }} type="button" onClick={shareCard} disabled={busy} aria-label={t("Save invite card")} className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.06] text-dim hover:text-ink disabled:opacity-50">
                <Glyph d="M12 3v12M8 11l4 4 4-4M5 21h14" size={16} />
              </motion.button>
            )}
          </div>

          <div className="mt-6 flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-black/25 px-3.5 py-3">
            <span className="fig min-w-0 flex-1 truncate text-[22px] font-semibold tracking-tight text-ink">
              {code ?? "········"}
            </span>
            <motion.button
              whileTap={{ scale: 0.9 }}
              type="button"
              onClick={connected ? copyCode : () => setVisible(true)}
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
          <p className="fig mt-2.5 truncate text-[12.5px] text-dim">
            {connected ? (shortLink || t("Preparing link…")) : t("Connect to get your link")}
          </p>
        </div>
      </motion.article>

      <motion.button
        whileTap={{ scale: 0.97 }}
        type="button"
        onClick={share}
        className="btn btn-lime mt-5 h-12 w-full text-[15px]"
      >
        {connected ? t("Share") : t("Connect to get your link")}
      </motion.button>

      <div className="mt-8">
        <div className="mb-3 text-[12px] font-semibold uppercase tracking-wider text-faint">{t("How it works")}</div>
        <div className="grid grid-cols-3 gap-2">
          {STEPS.map((s, i) => (
            <div key={s.t} className="flex items-start gap-2">
              <span className="fig grid h-5 w-5 shrink-0 place-items-center rounded-full bg-lime text-[11px] font-bold text-bg">{i + 1}</span>
              <span className="text-[12.5px] font-medium leading-5 text-ink">{t(s.t)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5">
          <div className="fig text-[22px] font-semibold leading-none text-ink">{friends}</div>
          <div className="mt-1.5 text-[12px] text-dim">{t("Friends joined")}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] px-4 py-3.5">
          <div className="fig text-[22px] font-semibold leading-none text-ink">{earnedLabel}</div>
          <div className="mt-1.5 text-[12px] text-dim">{t("Earned")}</div>
        </div>
      </div>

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
          <button
            type="button"
            onClick={() => { copyLink(); setShareOpen(false); }}
            className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-1 text-left text-ink hover:bg-white/[0.04]"
          >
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
