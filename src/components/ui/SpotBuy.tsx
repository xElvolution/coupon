"use client";
import { useEffect, useMemo, useState } from "react";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { Logo } from "@/components/perps/parts";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { useUniverse } from "@/components/ui/useUniverse";
import { useMarkets } from "@/components/useMarkets";
import { MARKETS } from "@/lib/markets";
import { CRYPTO } from "@/lib/crypto-list";
import { USDC_MINT, SOL_MINT, type JupQuote } from "@/lib/jupiter";
import { MAINNET_RPC_URL } from "@/lib/network";
import { units, usd, pct } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { priceStatus, tradingOpen } from "@/lib/studio/band";

type Side = "buy" | "sell";
type Mode = "market" | "limit";
type SpotTok = { symbol: string; name: string; mint: string; decimals: number; logo: string; ticker: string };

const BTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const ETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const DEC: Record<string, number> = {
  USDC: 6, USDT: 6, SOL: 9, BTC: 8, ETH: 8, JUP: 6, BONK: 5, WIF: 6, JTO: 9, PYTH: 6, RAY: 6,
  RENDER: 8, HNT: 8, W: 6, ORCA: 6, POPCAT: 9, MEW: 5, TRUMP: 6, PENGU: 6, FARTCOIN: 6, KMNO: 6, DRIFT: 6, TNSR: 6,
};
const USDC: SpotTok = { symbol: "USDC", name: "USD Coin", mint: USDC_MINT, decimals: 6, logo: "USDC", ticker: "USDC" };
const SLIPS = [0.005, 0.01, 0.02];
const CHIPS = [0.25, 0.5, 0.75, 1];

const mainnetConn = (() => { let c: Connection | null = null; return () => (c ??= new Connection(MAINNET_RPC_URL, "confirmed")); })();

export function resolveSpot(symbol: string): SpotTok | null {
  const m = MARKETS.find((x) => x.x === symbol || x.under === symbol);
  if (m) return { symbol: m.x, name: m.name, mint: m.mint, decimals: 8, logo: m.x, ticker: m.under };
  if (symbol === "SOL") return { symbol: "SOL", name: "Solana", mint: SOL_MINT, decimals: 9, logo: "SOL", ticker: "SOL" };
  if (symbol === "BTC") return { symbol: "BTC", name: "Bitcoin", mint: BTC_MINT, decimals: 8, logo: "BTC", ticker: "BTC" };
  if (symbol === "ETH") return { symbol: "ETH", name: "Ethereum", mint: ETH_MINT, decimals: 8, logo: "ETH", ticker: "ETH" };
  const c = CRYPTO.find((x) => x.symbol === symbol);
  if (c) return { symbol: c.symbol, name: c.name, mint: c.mint, decimals: DEC[c.symbol] ?? 6, logo: c.symbol, ticker: c.symbol };
  return null;
}

export function useMainnetBals(mints: string[]) {
  const { publicKey } = useWallet();
  const [bal, setBal] = useState<Record<string, number>>({});
  const key = publicKey?.toBase58();
  const list = useMemo(() => [...new Set(mints.filter(Boolean))].sort().join(","), [mints]);
  useEffect(() => {
    if (!key) { setBal({}); return; }
    let on = true;
    const load = async () => {
      const owner = publicKey!;
      const conn = mainnetConn();
      const [a, b, sol] = await Promise.all([
        conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }).catch(() => ({ value: [] })),
        conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] })),
        conn.getBalance(owner).catch(() => 0),
      ]);
      if (!on) return;
      const out: Record<string, number> = { [SOL_MINT]: sol / 1e9 };
      for (const row of [...a.value, ...b.value]) {
        const i = row.account.data.parsed?.info;
        if (i?.mint) out[i.mint] = (out[i.mint] ?? 0) + (i.tokenAmount?.uiAmount ?? 0);
      }
      setBal(out);
    };
    load();
    const t = setInterval(load, 20_000);
    return () => { on = false; clearInterval(t); };
  }, [key, list, publicKey]);
  return bal;
}

function raw(n: number, d: number) {
  const s = n.toFixed(d);
  const [a, b = ""] = s.split(".");
  return (BigInt(a) * (10n ** BigInt(d)) + BigInt((b + "0".repeat(d)).slice(0, d))).toString();
}
function prettyAmt(n: number) { return n === 0 ? "0" : units(n, n >= 100 ? 2 : n >= 0.01 ? 4 : 6); }
function impactLabel(s: string | undefined) {
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const pctPts = Math.abs(n) <= 1 ? Math.abs(n) * 100 : Math.abs(n);
  if (pctPts < 0.01) return null;
  return `${pctPts.toFixed(pctPts >= 1 ? 2 : 3)}%`;
}
function humanErr(e: unknown) {
  const s = String((e as Error)?.message ?? e);
  if (/not enough|insufficient/i.test(s)) return "Not enough USDC";
  if (/TOKEN_NOT_TRADABLE|not tradable|NO_ROUTES|no route|Could not find/i.test(s)) return "No route right now";
  if (/User rejected|rejected the request|cancelled|canceled/i.test(s)) return "Cancelled";
  if (/Connect a wallet/i.test(s)) return "Connect a wallet first";
  if (/slippage|0x1771|SlippageTolerance/i.test(s)) return "Price moved past your slippage";
  if (/blockhash|expired|timed out/i.test(s)) return "Network was busy, try again";
  return s.replace(/^Error:\s*/, "").slice(0, 140);
}

export default function SpotBuy({ symbol, side: initialSide, onBack }: { symbol: string; side: Side; onBack?: () => void }) {
  const tok = resolveSpot(symbol);
  const { t } = useI18n();
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const { assets } = useUniverse();
  const { get, data: marketSnap } = useMarkets();
  const [side, setSide] = useState<Side>(initialSide);
  const [mode, setMode] = useState<Mode>("market");
  const [amt, setAmt] = useState("");
  const [limit, setLimit] = useState("");
  const [slip, setSlip] = useState(0.01);
  const [quote, setQuote] = useState<JupQuote | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [unitPay, setUnitPay] = useState(true); // true = enter in the token you pay
  const [quoting, setQuoting] = useState(false);

  useEffect(() => { setSide(initialSide); setAmt(""); setQuote(null); setQErr(null); setNote(null); }, [initialSide, symbol]);
  useEffect(() => { setAmt(""); setQuote(null); setQErr(null); }, [side, mode]);

  const bals = useMainnetBals(tok ? [tok.mint, USDC.mint] : [USDC.mint]);
  const pay = tok && side === "buy" ? USDC : (tok ?? USDC);
  const rec = tok && side === "buy" ? tok : USDC;
  const n = Number(amt) || 0;
  const payBal = bals[pay.mint] ?? 0;
  const px = tok ? (assets.find((x) => x.symbol === tok.symbol || x.ticker === tok.ticker)?.price ?? get(tok.symbol)?.xPrice ?? null) : null;

  const exactIn = unitPay;
  const inDec = exactIn ? pay.decimals : rec.decimals;

  useEffect(() => {
    if (!tok) return;
    if (mode !== "market" || n <= 0) { setQuote(null); setQErr(null); setQuoting(false); return; }
    setQuoting(true);
    setQErr(null);
    const ac = new AbortController();
    const timer = setTimeout(() => {
      const amount = raw(n, inDec);
      const swapMode = exactIn ? "ExactIn" : "ExactOut";
      fetch(`/api/jup?op=quote&inputMint=${exactIn ? pay.mint : rec.mint}&outputMint=${exactIn ? rec.mint : pay.mint}&amount=${amount}&slippageBps=${Math.round(slip * 10_000)}&swapMode=${swapMode}`, { signal: ac.signal })
        .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || "No route right now"); setQuote(j); setQErr(null); })
        .catch((e) => { if ((e as { name?: string }).name === "AbortError") return; setQuote(null); setQErr(humanErr(e)); })
        .finally(() => { if (!ac.signal.aborted) setQuoting(false); });
    }, 350);
    return () => { clearTimeout(timer); ac.abort(); };
  }, [mode, n, pay.mint, rec.mint, inDec, slip, exactIn]);

  const received = quote ? (exactIn ? Number(quote.outAmount) / 10 ** rec.decimals : Number(quote.inAmount) / 10 ** rec.decimals) : 0;

  const flash = (s: string) => { setNote(s); setTimeout(() => setNote(null), 2800); };

  if (!tok) return <p className="py-6 text-center text-[13px] text-dim">{t("This asset is not available to trade.")}</p>;

  const sendMainnet = async (txB64: string) => {
    if (!w.signTransaction) throw new Error("Connect a wallet first");
    const tx = VersionedTransaction.deserialize(Buffer.from(txB64, "base64"));
    const signed = await w.signTransaction(tx, { chain: "solana:mainnet" });
    return mainnetConn().sendRawTransaction(signed.serialize(), { skipPreflight: false });
  };

  const goMarket = async () => {
    if (!w.publicKey || !quote) return;
    setBusy(true);
    try {
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "swap", quoteResponse: quote, userPublicKey: w.publicKey.toBase58() }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      await sendMainnet(j.swapTransaction);
      flash(side === "buy" ? `${tok.symbol} bought` : `${tok.symbol} sold`);
      setAmt("");
      setQuote(null);
    } catch (e) { flash(humanErr(e)); }
    finally { setBusy(false); }
  };

  const goLimit = async () => {
    const addr = w.publicKey?.toBase58();
    const lim = Number(limit);
    if (!addr || n <= 0) return;
    if (!(lim > 0)) { flash("Enter a limit price"); return; }
    const making = raw(n, pay.decimals);
    const taking = pay.symbol === "USDC" ? raw(n / lim, rec.decimals) : raw(n * lim, rec.decimals);
    setBusy(true);
    try {
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create", inputMint: pay.mint, outputMint: rec.mint, maker: addr, payer: addr, makingAmount: making, takingAmount: taking }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const signed = await (async () => {
        if (!w.signTransaction) throw new Error("Connect a wallet first");
        const tx = VersionedTransaction.deserialize(Buffer.from(j.transaction, "base64"));
        const s = await w.signTransaction(tx, { chain: "solana:mainnet" });
        return Buffer.from(s.serialize()).toString("base64");
      })();
      const ex = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "execute", signedTransaction: signed, requestId: j.requestId }) });
      const ej = await ex.json();
      if (!ex.ok) throw new Error(ej.error);
      flash("Limit order placed");
      setAmt("");
    } catch (e) { flash(humanErr(e)); }
    finally { setBusy(false); }
  };

  const setChip = (f: number) => {
    setUnitPay(true);
    const v = payBal * f;
    setAmt(v > 0 ? String(Math.floor(v * 1e6) / 1e6) : "0");
  };

  const mk = get(tok.symbol) ?? marketSnap?.markets.find((x) => x.x === tok.symbol || x.under === tok.symbol);
  const band = mk ? priceStatus(mk.pythX ?? mk.xPrice, mk.pythXConf ?? mk.xConf, mk.pythXPublish ?? mk.xPublish, /x$/.test(tok.symbol) ? "stock" : "crypto") : "live";
  const bandOk = tradingOpen(band);
  const connected = !!w.publicKey;
  const short = n > 0 && connected && n > payBal + 1e-9;
  const cta = (() => {
    if (!connected) return t("Connect wallet");
    if (n <= 0) return t("Enter an amount");
    if (short) return t("Not enough {symbol}", { symbol: pay.symbol });
    if (mode === "limit") return n > 0 && Number(limit) > 0 ? t("Place limit order") : t("Enter a limit price");
    if (qErr) return qErr;
    if (!bandOk) return t("Trading paused");
    if (n > 0 && !quote) return t("Finding a price…");
    return side === "buy" ? t("Buy {symbol}", { symbol: tok.symbol }) : t("Sell {symbol}", { symbol: tok.symbol });
  })();
  const canGo = connected && n > 0 && !short && !busy && bandOk && (mode === "market" ? !!quote : Number(limit) > 0);
  const go = !connected ? () => setVisible(true) : mode === "limit" ? goLimit : goMarket;

  return (
    <div className="pb-1">
      <div className="mb-3 flex items-center gap-2">
        {onBack && <button type="button" onClick={onBack} aria-label="Back" className="grid h-8 w-8 place-items-center rounded-full text-dim hover:text-ink">‹</button>}
        <Logo symbol={tok.logo} size={28} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-ink">{tok.symbol}</div>
          <div className="truncate text-[12px] text-dim">{tok.name}{px != null ? ` · ${usd(px)}` : ""}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-0.5">
        {(["buy", "sell"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSide(s)} className={`h-9 rounded-full text-[14px] font-semibold ${side === s ? (s === "buy" ? "bg-lime text-bg" : "bg-down text-white") : "text-dim"}`}>{t(s === "buy" ? "Buy" : "Sell")}</button>
        ))}
      </div>

      <div className="mt-3 flex justify-center gap-6">
        {([["market", "Market"], ["limit", "Limit"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setMode(k)} className={`relative pb-1.5 text-[15px] font-semibold ${mode === k ? "text-ink" : "text-faint"}`}>
            {t(l)}
            {mode === k && <span className="absolute inset-x-0 -bottom-0 h-[2.5px] rounded-full bg-lime" />}
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between text-[12.5px] text-dim">
        <span>{t("Available")}</span>
        <span className="fig text-ink">{prettyAmt(payBal)} {pay.symbol}</span>
      </div>

      {mode === "limit" && (
        <div className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
          <div className="text-[12px] text-dim">{t("Limit price (USD)")}</div>
          <input inputMode="decimal" placeholder={px != null ? usd(px).replace("$", "") : "0.00"} value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ""))} className="fig mt-1 w-full bg-transparent text-[26px] font-semibold text-ink outline-none placeholder:text-faint" />
        </div>
      )}

      <div className="mt-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
        <div className="flex items-center justify-between text-[12px] text-dim">
          <span>{t("Amount")}</span>
          <button type="button" onClick={() => { setUnitPay(!unitPay); setAmt(""); }} className="rounded-full border border-white/10 px-2 py-0.5 text-[11px] font-semibold text-ink">{unitPay ? pay.symbol : rec.symbol}</button>
        </div>
        <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="fig mt-1 w-full bg-transparent text-[32px] font-semibold leading-none text-ink outline-none placeholder:text-faint" />
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {CHIPS.map((f) => (
            <button key={f} type="button" onClick={() => setChip(f)} className="h-8 rounded-full border border-white/10 text-[12px] font-semibold text-ink hover:border-lime/50 hover:text-lime">{f === 1 ? "Max" : `${f * 100}%`}</button>
          ))}
        </div>
      </div>

      <div className="mt-3 space-y-1 px-0.5 text-[12.5px]">
        {mode === "market" && n > 0 && (
          <div className="flex justify-between gap-3"><span className="text-dim">{t("Est. receive")}</span>
            {quoting && received <= 0 ? (
              <span className="mt-0.5 inline-block h-3 w-[5.5rem] animate-pulse rounded bg-white/[0.1]" />
            ) : received > 0 ? (
              <span className={`fig text-ink ${quoting ? "opacity-70" : ""}`}>≈ {prettyAmt(received)} {rec.symbol}</span>
            ) : null}
          </div>
        )}
        {mode === "market" && quote && impactLabel(quote.priceImpactPct) && (
          <div className="flex justify-between"><span className="text-dim">{t("Price impact")}</span><span className="fig text-ink">{impactLabel(quote.priceImpactPct)}</span></div>
        )}
        {mode === "limit" && n > 0 && Number(limit) > 0 && (
          <div className="flex justify-between"><span className="text-dim">{t("Est. receive")}</span><span className="fig text-ink">{prettyAmt(pay.symbol === "USDC" ? n / Number(limit) : n * Number(limit))} {rec.symbol}</span></div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-dim">{t("Slippage")}</span>
          <span className="flex gap-1">{SLIPS.map((s) => <button key={s} type="button" onClick={() => setSlip(s)} className={`fig h-6 rounded-full border px-2 text-[11px] ${slip === s ? "border-lime text-lime" : "border-white/10 text-dim"}`}>{pct(s, 1)}</button>)}</span>
        </div>
        {qErr && mode === "market" && <div className="text-down">{qErr}</div>}
      </div>

      <button type="button" disabled={connected ? !canGo : false} onClick={go} className={`btn mt-4 h-[52px] w-full text-[15px] disabled:opacity-50 ${side === "sell" && connected && canGo ? "bg-down text-white" : "btn-lime"}`}>{busy ? t("Waiting for wallet…") : cta}</button>
      {note && <div className="mt-2 text-center text-[13px] text-lime">{note}</div>}
    </div>
  );
}
