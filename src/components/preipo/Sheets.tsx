"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import { BottomSheet } from "@/components/perps/parts";
import { useI18n } from "@/lib/i18n";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { MAINNET_RPC_URL, solscanTxUrl } from "@/lib/network";
import { USDC_MINT, type JupQuote } from "@/lib/jupiter";
import { TOKEN_LOGOS } from "@/lib/token-logos";
import type { PreIpoItem } from "@/lib/preipo/types";
import { isConverting } from "@/lib/preipo/catalog";
import { feePct, price } from "./format";
import { giveConsent, hasConsent } from "./usePreIpo";

const mainnetConn = (() => { let c: Connection | null = null; return () => (c ??= new Connection(MAINNET_RPC_URL, "confirmed")); })();
/** A quote older than this is re-fetched before signing. */
export const QUOTE_TTL_MS = 20_000;
export const THIN_IMPACT = 0.02;
const SLIPPAGE_BPS = 100;

/** Brand disc colours used only when the local mark cannot be shown. */
const PRE_MARK: Record<string, { bg: string; fg: string; letter: string }> = {
  OPENAI: { bg: "#111111", fg: "#ece6d6", letter: "O" },
  DATABRICKS: { bg: "#FF3621", fg: "#ffffff", letter: "D" },
  CRUSOE: { bg: "#C8F000", fg: "#111111", letter: "C" },
  FIGUREAI: { bg: "#111111", fg: "#ffffff", letter: "F" },
  HIGGSFIELD: { bg: "#111111", fg: "#F5C542", letter: "H" },
  RAMP: { bg: "#C8F000", fg: "#111111", letter: "R" },
  ANDURIL: { bg: "#111111", fg: "#ffffff", letter: "A" },
  ZIPLINE: { bg: "#5B4BFF", fg: "#ffffff", letter: "Z" },
  NEURALINK: { bg: "#111111", fg: "#ffffff", letter: "N" },
  OURA: { bg: "#2C4A7C", fg: "#ffffff", letter: "O" },
  KALSHI: { bg: "#00B87A", fg: "#ffffff", letter: "K" },
  POLYMARKET: { bg: "#3D5AFE", fg: "#ffffff", letter: "P" },
  SPACEX: { bg: "#111111", fg: "#ece6d6", letter: "S" },
  ANTHROPIC: { bg: "#191919", fg: "#ece6d6", letter: "A" },
  XAI: { bg: "#141413", fg: "#ece6d6", letter: "X" },
  ELEVENLABS: { bg: "#111111", fg: "#ece6d6", letter: "E" },
};

function PreLettermark({ symbol, size }: { symbol: string; size: number }) {
  const m = PRE_MARK[symbol] ?? { bg: "#161615", fg: "#ece6d6", letter: (symbol[0] || "?").toUpperCase() };
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-semibold" style={{ width: size, height: size, background: m.bg, color: m.fg, fontSize: Math.max(11, size * 0.42) }}>{m.letter}</span>
  );
}

export function PreLogo({ item, size = 36 }: { item: Pick<PreIpoItem, "symbol" | "image" | "name">; size?: number }) {
  const src = TOKEN_LOGOS[item.symbol] ?? (item.symbol ? `/tokens/preipo/${item.symbol}.webp` : "");
  const [ok, setOk] = useState(!!src);
  useEffect(() => { setOk(!!src); }, [src]);
  if (!src || !ok) return <PreLettermark symbol={item.symbol} size={size} />;
  return (
    // local mark under public/tokens/preipo; lettermark if the file is missing
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} loading="eager" decoding="async" onError={() => setOk(false)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  );
}

export function WhatSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const items = [
    t("Tokens that follow the price of a private company."),
    t("Issued by PreStocks, not by the company or by COUPON."),
    t("You own the token, not shares."),
    t("Fees can change. COUPON shows the fee read from the token at the time you trade."),
  ];
  return (
    <BottomSheet always open={open} onClose={onClose} title={t("What these are")}>
      <ul className="space-y-2.5 pb-2 text-[14px] leading-snug text-ink">
        {items.map((x) => <li key={x} className="flex gap-2.5"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink" />{x}</li>)}
      </ul>
    </BottomSheet>
  );
}

/** Versioned "Before you start" consent. Shows on first visit and whenever the text version changes. */
export function useConsent() {
  const [ok, setOk] = useState(true);
  const [open, setOpen] = useState(false);
  const after = useRef<(() => void) | null>(null);
  useEffect(() => { const v = hasConsent(); setOk(v); if (!v) setOpen(true); }, []);
  const need = (then?: () => void) => {
    if (ok) { then?.(); return; }
    after.current = then ?? null;
    setOpen(true);
  };
  const accept = () => { giveConsent(); setOk(true); setOpen(false); const f = after.current; after.current = null; f?.(); };
  return { ok, open, need, accept, close: () => setOpen(false) };
}

export function ConsentSheet({ open, onClose, onAccept }: { open: boolean; onClose: () => void; onAccept: () => void }) {
  const { t } = useI18n();
  const items = [
    t("A pre-IPO token is not a share. You get no votes, dividends or company information."),
    t("You can lose everything you put in."),
    t("Markets are thin. You may not be able to sell when you want, or near the last price."),
    t("The issuer can change the transfer fee or freeze the token."),
    t("Transactions cannot be reversed."),
  ];
  return (
    <BottomSheet always open={open} onClose={onClose} title={t("Before you start")}>
      <div className="space-y-4 pb-2">
        <ul className="space-y-2.5 text-[14px] leading-snug text-ink">
          {items.map((x) => <li key={x} className="flex gap-2.5"><span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink" />{x}</li>)}
        </ul>
        <button type="button" onClick={onAccept} className="flex h-[52px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">{t("I understand")}</button>
      </div>
    </BottomSheet>
  );
}

type Side = "buy" | "sell";
type Quoted = { q: JupQuote; at: number; feeBps: number };

function humanErr(e: unknown) {
  const s = String((e as { message?: string })?.message ?? e);
  if (/User rejected|rejected the request/i.test(s)) return "Signature request was rejected in the wallet.";
  if (/0x1771|slippage/i.test(s)) return "The price moved past your limit. Nothing was spent.";
  if (/blockhash|expired/i.test(s)) return "The network was slow. Try again.";
  if (/insufficient/i.test(s)) return "Not enough balance for this trade and its fees.";
  return s.length > 160 ? `${s.slice(0, 160)}…` : s;
}

/**
 * Buy or sell a pre-IPO token through Jupiter on Solana mainnet.
 * Never signs a stale quote: a quote older than QUOTE_TTL_MS is re-fetched and shown first.
 * Re-reads the mint's transfer fee right before signing; when it changed, shows old and new and
 * needs a second tap.
 */
export function TradeSheet({
  open, onClose, item, side, bals, refreshItem,
}: {
  open: boolean; onClose: () => void; item: PreIpoItem; side: Side; bals: Record<string, number>;
  refreshItem: () => Promise<PreIpoItem | null>;
}) {
  const { t } = useI18n();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const [amt, setAmt] = useState("");
  const [quoted, setQuoted] = useState<Quoted | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState<"" | "signing" | "confirming">("");
  const [notice, setNotice] = useState<string | null>(null);
  const [feeAck, setFeeAck] = useState<number | null>(null);
  const [done, setDone] = useState<{ sig: string; paid: string; got: string } | null>(null);
  const [rent, setRent] = useState<number | null>(null);
  const dec = item.decimals ?? 9;
  const mult = item.multiplier ?? 1;
  const feeBps = feeAck ?? item.transferFee?.bps ?? 0;
  const usdc = bals[USDC_MINT] ?? 0;
  const held = bals[item.mint] ?? 0;
  const n = Number(amt);
  const valid = Number.isFinite(n) && n > 0;
  const live = item.marketPrice ?? item.tokenPrice;
  const blocked = isConverting(item) || item.status === "not-trading" || item.paused;
  const needsAccount = side === "buy" && w.connected && !(item.mint in bals);

  useEffect(() => { if (!open) { setAmt(""); setQuoted(null); setDone(null); setNotice(null); setFeeAck(null); } }, [open]);
  useEffect(() => {
    if (!needsAccount) return;
    // Token-2022 account with the transfer fee extension: 182 bytes
    mainnetConn().getMinimumBalanceForRentExemption(182).then((l) => setRent(l / 1e9)).catch(() => setRent(null));
  }, [needsAccount]);

  const fetchQuote = useMemo(() => async (value: number) => {
    const inMint = side === "buy" ? USDC_MINT : item.mint;
    const outMint = side === "buy" ? item.mint : USDC_MINT;
    const raw = side === "buy" ? Math.floor(value * 1e6) : Math.floor((value / mult) * 10 ** dec);
    const r = await fetch(`/api/jup?op=quote&inputMint=${inMint}&outputMint=${outMint}&amount=${raw}&slippageBps=${SLIPPAGE_BPS}`, { cache: "no-store" });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "No route right now");
    return j as JupQuote;
  }, [side, item.mint, mult, dec]);

  useEffect(() => {
    if (!open || !valid || blocked) { setQuoted(null); setQErr(null); return; }
    setQuoting(true);
    const id = setTimeout(() => {
      fetchQuote(n)
        .then((q) => { setQuoted({ q, at: Date.now(), feeBps: item.transferFee?.bps ?? 0 }); setQErr(null); })
        .catch((e) => { setQuoted(null); setQErr(humanErr(e)); })
        .finally(() => setQuoting(false));
    }, 350);
    return () => clearTimeout(id);
  }, [open, n, valid, blocked, fetchQuote, item.transferFee?.bps]);

  const outUi = quoted ? (side === "buy" ? (Number(quoted.q.outAmount) / 10 ** dec) * mult : Number(quoted.q.outAmount) / 1e6) : null;
  const minUi = quoted ? (side === "buy" ? (Number(quoted.q.otherAmountThreshold) / 10 ** dec) * mult : Number(quoted.q.otherAmountThreshold) / 1e6) : null;
  const feeShare = feeBps / 10_000;
  // the token's own fee: on a buy it comes off the tokens you receive, on a sell off the tokens you send
  const afterFee = (x: number | null) => (x == null ? null : x * (1 - feeShare));
  const impact = quoted ? Math.abs(Number(quoted.q.priceImpactPct) || 0) : null;
  const thin = impact != null && impact > THIN_IMPACT;
  const route = quoted ? [...new Set((quoted.q.routePlan as { swapInfo?: { label?: string } }[]).map((r) => r.swapInfo?.label).filter(Boolean))].join(" › ") : null;
  const effPrice = quoted && outUi ? (side === "buy" ? n / outUi : outUi / n) : null;
  const short = side === "buy" ? valid && n > usdc : valid && n > held;

  const pills = side === "buy" ? [0.25, 0.5, 0.75, 1].map((p) => ({ p, label: p === 1 ? t("Max") : `${p * 100}%` })) : [0.25, 0.5, 0.75, 1].map((p) => ({ p, label: p === 1 ? t("All") : `${p * 100}%` }));
  const base = side === "buy" ? usdc : held;
  const pick = (p: number) => setAmt(String(Math.floor(base * p * (side === "buy" ? 100 : 1e6)) / (side === "buy" ? 100 : 1e6)));

  const sign = async () => {
    if (!w.connected || !w.publicKey) { setVisible(true); return; }
    if (!quoted || !valid) return;
    setNotice(null);
    // 1) never sign a stale quote
    let q = quoted;
    if (Date.now() - q.at > QUOTE_TTL_MS) {
      try {
        const fresh = await fetchQuote(n);
        setQuoted({ q: fresh, at: Date.now(), feeBps: q.feeBps });
        setNotice(t("Price updated. Check the new numbers and tap again."));
      } catch (e) { setQErr(humanErr(e)); }
      return;
    }
    // 2) re-read the transfer fee from the mint; a change needs a second tap
    const latest = await refreshItem();
    const nowBps = latest?.transferFee?.bps ?? q.feeBps;
    if (nowBps !== (feeAck ?? q.feeBps)) {
      setNotice(`${t("Fee changed from")} ${feePct(feeAck ?? q.feeBps)} ${t("to")} ${feePct(nowBps)}. ${t("Tap again to accept it.")}`);
      setFeeAck(nowBps);
      q = { ...q, feeBps: nowBps };
      setQuoted(q);
      return;
    }
    try {
      setBusy("signing");
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "swap", quoteResponse: q.q, userPublicKey: w.publicKey.toBase58() }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Swap could not be built");
      if (!w.signTransaction) throw new Error("Connect a wallet first");
      const tx = VersionedTransaction.deserialize(Buffer.from(j.swapTransaction, "base64"));
      const signed = await w.signTransaction(tx, { chain: "solana:mainnet" });
      const conn = mainnetConn();
      const sig = await conn.sendRawTransaction(signed.serialize(), { skipPreflight: false });
      setBusy("confirming");
      const bh = await conn.getLatestBlockhash("confirmed");
      const res = await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
      if (res.value.err) throw new Error(JSON.stringify(res.value.err));
      setDone({
        sig,
        paid: side === "buy" ? price(n) : `${n} ${item.symbol}`,
        got: side === "buy" ? `${(afterFee(outUi) ?? 0).toFixed(6)} ${item.symbol}` : price(outUi),
      });
    } catch (e) {
      setNotice(humanErr(e));
    } finally {
      setBusy("");
    }
  };

  const verb = side === "buy" ? t("Buy") : t("Sell");
  const cta =
    !w.connected ? t("Connect wallet") :
    busy === "signing" ? t("Signing") : busy === "confirming" ? t("Confirming") :
    short ? (side === "buy" ? t("Not enough USDC") : t("Not enough tokens")) :
    thin ? `${verb} ${t("anyway")}` :
    side === "buy" ? `${t("Buy")} ${valid ? price(n) : ""} ${t("of")} ${item.name}` : `${t("Sell")} ${valid ? n : ""} ${item.symbol}`;

  return (
    <BottomSheet always open={open} onClose={onClose} title={`${verb} ${item.name}`}>
      {done ? (
        <div className="space-y-3 pb-2">
          <div className="text-[20px] font-semibold text-ink">{side === "buy" ? t("Bought") : t("Sold")} {item.name}</div>
          <Facts rows={[[t("Paid"), done.paid], [t("Received about"), done.got], [t("Transfer fee"), feePct(feeBps)]]} />
          <a href={solscanTxUrl(done.sig)} target="_blank" rel="noreferrer" className="block text-[14px] font-medium text-ink underline underline-offset-2">{t("View on Solscan")}</a>
          <button type="button" onClick={onClose} className="flex h-[52px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">{t("Done")}</button>
        </div>
      ) : blocked ? (
        <p className="pb-4 text-[14px] text-dim">{item.paused ? t("The issuer has paused transfers of this token.") : t("This token is no longer sold here. Follow the issuer's conversion steps.")}</p>
      ) : (
        <div className="space-y-3 pb-2">
          <div className="rounded-[20px] bg-surface-2 px-4 py-3">
            <div className="flex items-center gap-2">
              {side === "buy" && <span className="fig text-[34px] font-semibold leading-none text-dim">$</span>}
              <input autoFocus inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" aria-label={side === "buy" ? t("Amount in USD") : t("Amount in tokens")}
                className="fig min-w-0 flex-1 bg-transparent text-[34px] font-semibold leading-none text-ink outline-none placeholder:text-faint" />
              {side === "sell" && <span className="text-[14px] font-medium text-dim">{item.symbol}</span>}
            </div>
            <div className="fig mt-2 text-[13px] text-dim">
              {side === "buy" ? `USDC ${usdc.toFixed(2)} ${t("available")}` : `${held.toFixed(6)} ${item.symbol} ${t("available")}`}
            </div>
            <div className="mt-2 flex gap-1.5">
              {pills.map((x) => <button key={x.p} type="button" onClick={() => pick(x.p)} disabled={!(base > 0)} className="h-8 flex-1 rounded-full bg-surface-3 text-[13px] font-medium text-ink disabled:opacity-40">{x.label}</button>)}
            </div>
          </div>
          {valid && (
            <div className="fig text-[13px] text-dim">
              {quoting && !quoted ? t("Getting a price") : outUi != null ? (side === "buy"
                ? <>{t("You get about")} <span className="font-semibold text-ink">{(afterFee(outUi) as number).toFixed(6)} {item.symbol}</span> {t("at")} {price(effPrice)}</>
                : <>{t("You get about")} <span className="font-semibold text-ink">{price(afterFee(outUi))}</span> {t("at")} {price(effPrice)}</>) : null}
            </div>
          )}
          {quoted && (
            <Facts rows={[
              [t("Route"), `Jupiter${route ? ` · ${route}` : ""}`],
              [t("Price impact"), impact != null ? `${(impact * 100).toFixed(2)}%` : "-"],
              [t("Pool fees"), t("In the quoted price")],
              [t("Token transfer fee"), `${feePct(feeBps)} ${t("read from the mint")}`],
              [t("Network fee"), t("Paid in SOL, shown by your wallet")],
              [t("Minimum received"), side === "buy" ? `${(afterFee(minUi) as number).toFixed(6)} ${item.symbol}` : price(afterFee(minUi))],
              [t("Price vs reference"), live != null && item.refPrice ? `${price(live)} / ${price(item.refPrice)}` : "-"],
            ]} />
          )}
          {thin && <p className="text-[13px] font-medium text-warn">{t("Thin market. Price moves a lot at this size.")}</p>}
          {needsAccount && <p className="text-[12px] text-dim">{t("Creates your token account")}{rent != null ? `, ${t("about")} ${rent.toFixed(4)} SOL` : ""}, {t("refundable when closed")}.</p>}
          {side === "sell" && <p className="text-[12px] text-dim">{t("Selling costs the same transfer fee again.")}</p>}
          {item.nextTransferFee && <p className="text-[12px] text-warn">{t("The issuer has scheduled a new transfer fee of")} {feePct(item.nextTransferFee.bps)} {t("from epoch")} {item.nextTransferFee.epoch}.</p>}
          {qErr && <p className="text-[13px] text-down">{qErr}</p>}
          {notice && <p className="text-[13px] font-medium text-ink">{notice}</p>}
          <button type="button" onClick={sign} disabled={w.connected && (!quoted || short || !!busy)}
            className="flex h-[52px] w-full items-center justify-center rounded-full bg-lime px-4 text-[16px] font-semibold text-[#121a02] disabled:opacity-40">
            <span className="truncate">{cta}</span>
          </button>
          <p className="text-[11px] text-dim">{t("Trades run on Solana mainnet through Jupiter. Slippage limit 1%.")}</p>
        </div>
      )}
    </BottomSheet>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <div className="overflow-hidden rounded-[20px] bg-surface-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-3 border-b border-line px-4 py-2.5 text-[13px] last:border-0">
          <span className="shrink-0 text-dim">{k}</span><span className="fig min-w-0 text-right font-medium text-ink">{v}</span>
        </div>
      ))}
    </div>
  );
}
