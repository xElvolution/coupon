"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { Info, Sheet } from "@/components/v3/ui";
import { Logo } from "@/components/perps/parts";
import TradeTabs from "@/components/ui/TradeTabs";
import { useWallet, useWalletModal, useConnection } from "@/lib/wallet";
import { useMarkets } from "@/components/useMarkets";
import { useUniverse } from "@/components/ui/useUniverse";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import { TxModal } from "@/components/app/ui";
import { MARKETS } from "@/lib/markets";
import { CRYPTO } from "@/lib/crypto-list";
import { DEPLOYMENT } from "@/lib/vault/deployment";
import { FEE_BPS, USDC_DECIMALS, X_DECIMALS, fromRaw, swapOut, toRaw, type Side } from "@/lib/vault/sdk";
import { USDC_MINT, SOL_MINT, type JupQuote, type TriggerOrder } from "@/lib/jupiter";
import { units, usd, pct } from "@/lib/format";

type Mode = "market" | "limit";
type Kind = Side;
type TokKind = "stock" | "crypto" | "coupon" | "share" | "usdc";
type Tok = { id: string; kind: TokKind; symbol: string; name: string; mint: string; decimals: number; logo: string; stock?: string };

const DEC: Record<string, number> = {
  USDC: 6, USDT: 6, SOL: 9, BTC: 8, ETH: 8, JUP: 6, BONK: 5, WIF: 6, JTO: 9, PYTH: 6, RAY: 6,
  RENDER: 8, HNT: 8, W: 6, ORCA: 6, POPCAT: 9, MEW: 5, TRUMP: 6, PENGU: 6, FARTCOIN: 6, KMNO: 6, DRIFT: 6, TNSR: 6,
};
const BTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const ETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const SLIPS = [0.005, 0.01, 0.02];
const MAINNET_RPC = "https://api.mainnet-beta.solana.com";
const POPULAR = ["USDC", "SOL", "SPYx", "AAPLx", "BONK", "WIF", "BTC"];

function stockDec(sym: string) { return DEC[sym] ?? (sym.endsWith("x") ? 8 : 6); }

function allTokens(): Tok[] {
  const usdc: Tok = { id: "usdc", kind: "usdc", symbol: "USDC", name: "USD Coin", mint: USDC_MINT, decimals: 6, logo: "USDC" };
  const stocks: Tok[] = MARKETS.map((m) => ({ id: `stock:${m.x}`, kind: "stock" as const, symbol: m.x, name: m.name, mint: m.mint, decimals: 8, logo: m.x, stock: m.x }));
  const crypto: Tok[] = [
    { id: "crypto:SOL", kind: "crypto", symbol: "SOL", name: "Solana", mint: SOL_MINT, decimals: 9, logo: "SOL" },
    { id: "crypto:BTC", kind: "crypto", symbol: "BTC", name: "Bitcoin", mint: BTC_MINT, decimals: 8, logo: "BTC" },
    { id: "crypto:ETH", kind: "crypto", symbol: "ETH", name: "Ethereum", mint: ETH_MINT, decimals: 8, logo: "ETH" },
    ...CRYPTO.filter((c) => c.symbol !== "USDC").map((c) => ({ id: `crypto:${c.symbol}`, kind: "crypto" as const, symbol: c.symbol, name: c.name, mint: c.mint, decimals: stockDec(c.symbol), logo: c.symbol })),
  ];
  const parts: Tok[] = MARKETS.flatMap((m) => {
    const dep = DEPLOYMENT?.markets.find((k) => k.symbol === m.x);
    return [
      { id: `coupon:${m.x}`, kind: "coupon" as const, symbol: `${m.under} coupon`, name: `${m.name} dividend coupon`, mint: dep?.dMint ?? "", decimals: X_DECIMALS, logo: m.x, stock: m.x },
      { id: `share:${m.x}`, kind: "share" as const, symbol: `${m.under} share`, name: `${m.name} price share`, mint: dep?.pMint ?? "", decimals: X_DECIMALS, logo: m.x, stock: m.x },
    ];
  });
  return [usdc, ...stocks, ...parts, ...crypto];
}

function jupable(t: Tok) { return t.kind === "stock" || t.kind === "crypto" || t.kind === "usdc"; }
function vaultable(t: Tok) { return t.kind === "coupon" || t.kind === "share"; }

function useMintBals(mints: string[]) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [bal, setBal] = useState<Record<string, number>>({});
  const key = publicKey?.toBase58();
  const list = useMemo(() => [...new Set(mints.filter(Boolean))].sort().join(","), [mints]);
  useEffect(() => {
    if (!key) { setBal({}); return; }
    let on = true;
    const load = async () => {
      const owner = publicKey!;
      const [a, b, sol] = await Promise.all([
        connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }).catch(() => ({ value: [] })),
        connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] })),
        connection.getBalance(owner).catch(() => 0),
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
    const t = setInterval(load, 30_000);
    return () => { on = false; clearInterval(t); };
  }, [key, list, connection, publicKey]);
  return bal;
}

function Glyph({ d, size = 16 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

function Pill({ t, onClick }: { t: Tok; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex shrink-0 items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.06] py-1 pl-1 pr-2.5 active:scale-95">
      <Logo symbol={t.logo} size={26} />
      <span className="text-[14px] font-semibold text-ink">{t.symbol.replace(/x$/, t.kind === "stock" ? "" : "") || t.symbol}</span>
      <span className="text-faint"><Glyph d="M6 9l6 6 6-6" size={14} /></span>
    </button>
  );
}

function prettyBal(n: number) { return n === 0 ? "0" : units(n, n >= 100 ? 2 : 4); }
function raw(n: number, d: number) { const s = n.toFixed(d); const [a, b = ""] = s.split("."); return (BigInt(a) * (10n ** BigInt(d)) + BigInt((b + "0".repeat(d)).slice(0, d))).toString(); }

export default function ConvertDesk() {
  const toks = useMemo(allTokens, []);
  const byId = useMemo(() => Object.fromEntries(toks.map((t) => [t.id, t])), [toks]);
  const w = useWallet();
  const { setVisible } = useWalletModal();
  const v = useVault();
  const { get } = useMarkets();
  const { assets } = useUniverse();
  const [mode, setMode] = useState<Mode>("market");
  const [kind, setKind] = useState<Kind>("d");
  const [payId, setPayId] = useState("usdc");
  const [getId, setGetId] = useState("coupon:SPYx");
  const [amt, setAmt] = useState("");
  const [limit, setLimit] = useState("");
  const [slip, setSlip] = useState(0.01);
  const [pick, setPick] = useState<"pay" | "get" | null>(null);
  const [q, setQ] = useState("");
  const [quote, setQuote] = useState<JupQuote | null>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [orders, setOrders] = useState<TriggerOrder[]>([]);

  const pay = byId[payId] ?? toks[0];
  const rec = byId[getId] ?? toks[1];
  const n = Number(amt) || 0;

  // default get token follows the coupon/share toggle when paying USDC into a vault token
  useEffect(() => {
    if (rec.kind === "coupon" || rec.kind === "share") {
      const next = kind === "d" ? `coupon:${rec.stock}` : `share:${rec.stock}`;
      if (next !== getId && byId[next]) setGetId(next);
    }
    if (pay.kind === "coupon" || pay.kind === "share") {
      const next = kind === "d" ? `coupon:${pay.stock}` : `share:${pay.stock}`;
      if (next !== payId && byId[next]) setPayId(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const bals = useMintBals(toks.map((t) => t.mint));
  const balOf = (t: Tok) => {
    if (t.kind === "coupon") return fromRaw(posOf(v, t.stock ?? "").d, X_DECIMALS);
    if (t.kind === "share") return fromRaw(posOf(v, t.stock ?? "").p, X_DECIMALS);
    if (t.kind === "usdc") return (bals[t.mint] ?? 0) + fromRaw(v.usdc, USDC_DECIMALS);
    return bals[t.mint] ?? 0;
  };

  const priceOf = (t: Tok) => {
    if (t.kind === "usdc") return 1;
    if (t.kind === "stock" || t.kind === "crypto") {
      const a = assets.find((x) => x.symbol === t.symbol || x.symbol === t.logo);
      return a?.price ?? get(t.symbol)?.xPrice ?? null;
    }
    const m = get(t.stock ?? "");
    const cm = v.markets[t.stock ?? ""];
    if (t.kind === "coupon") return cm?.poolPrice ?? m?.fair ?? null;
    if (t.kind === "share") return cm?.pPoolPrice ?? (m?.xPrice != null && m.fair != null ? m.xPrice * (cm?.mBase ?? m.multiplier ?? 1) - m.fair : null);
    return null;
  };

  // universe prices for crypto live in a different hook path; fall back via get() then 0
  const payPx = priceOf(pay);
  const recPx = priceOf(rec);
  const payVal = n > 0 && payPx != null ? n * payPx : null;
  const max = balOf(pay);

  const vaultRoute = (vaultable(pay) && rec.kind === "usdc") || (vaultable(rec) && pay.kind === "usdc");
  const jupRoute = jupable(pay) && jupable(rec) && pay.mint !== rec.mint;
  const couponLimit = mode === "limit" && (pay.kind === "coupon" || rec.kind === "coupon");
  const couponLimitBlocked = couponLimit; // no program support, mint not on Jupiter

  // market quote for vault
  const sideSell = vaultable(pay);
  const cm = v.markets[(sideSell ? pay.stock : rec.stock) ?? ""];
  const vk: Kind = (sideSell ? pay.kind : rec.kind) === "share" ? "p" : "d";
  const rTok = vk === "d" ? cm?.reserveD ?? 0n : cm?.reserveP ?? 0n;
  const rUsd = vk === "d" ? cm?.reserveUsdc ?? 0n : cm?.reservePUsdc ?? 0n;
  const rawIn = toRaw(n, sideSell ? X_DECIMALS : USDC_DECIMALS);
  const rawOut = vaultRoute ? swapOut(rawIn, sideSell ? rTok : rUsd, sideSell ? rUsd : rTok) : 0n;
  const vaultOut = fromRaw(rawOut, sideSell ? USDC_DECIMALS : X_DECIMALS);
  const minRaw = (rawOut * BigInt(Math.round((1 - slip) * 10_000))) / 10_000n;
  const hasPool = vk === "d" ? !!cm?.hasPool : !!cm?.hasPPool;

  useEffect(() => {
    if (mode !== "market" || !jupRoute || n <= 0) { setQuote(null); setQErr(null); return; }
    const t = setTimeout(() => {
      const amount = raw(n, pay.decimals);
      fetch(`/api/jup?op=quote&inputMint=${pay.mint}&outputMint=${rec.mint}&amount=${amount}&slippageBps=${Math.round(slip * 10_000)}`)
        .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setQuote(j); setQErr(null); })
        .catch((e) => { setQuote(null); setQErr(String(e.message ?? e)); });
    }, 350);
    return () => clearTimeout(t);
  }, [mode, jupRoute, n, pay.mint, rec.mint, pay.decimals, slip]);

  const jupOut = quote ? Number(quote.outAmount) / 10 ** rec.decimals : 0;
  const out = vaultRoute ? vaultOut : jupOut;
  const outVal = out > 0 && recPx != null ? out * recPx : (quote?.swapUsdValue ? Number(quote.swapUsdValue) : null);

  const addr = w.publicKey?.toBase58();
  const loadOrders = () => {
    if (!addr) { setOrders([]); return; }
    fetch(`/api/jup?op=orders&user=${addr}`).then((r) => r.json()).then((j) => setOrders(j.orders ?? [])).catch(() => setOrders([]));
  };
  useEffect(() => { loadOrders(); }, [addr, mode]);

  const flash = (s: string) => { setNote(s); setTimeout(() => setNote(null), 2600); };

  const signB64 = async (txB64: string) => {
    if (!w.signTransaction) throw new Error("Connect a wallet first");
    const tx = VersionedTransaction.deserialize(Buffer.from(txB64, "base64"));
    const signed = await w.signTransaction(tx);
    return Buffer.from(signed.serialize()).toString("base64");
  };

  const sendMainnet = async (txB64: string) => {
    if (!w.signTransaction) throw new Error("Connect a wallet first");
    const tx = VersionedTransaction.deserialize(Buffer.from(txB64, "base64"));
    const signed = await w.signTransaction(tx);
    const conn = new Connection(MAINNET_RPC, "confirmed");
    return conn.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  };

  const flip = () => { setPayId(getId); setGetId(payId); setAmt(""); setQuote(null); };

  const goVault = async () => {
    if (!v.vault || !v.owner || !cm || n <= 0) return;
    const ixs = sideSell ? v.vault.swapSell(v.owner, cm.dep, rawIn, minRaw, vk) : v.vault.swapBuy(v.owner, cm.dep, rawIn, minRaw, vk);
    const noun = vk === "d" ? "Coupon" : "Share";
    const ok = await v.run(sideSell ? `Sell ${units(n, 2)} ${pay.symbol}` : `Buy ${rec.symbol} with ${usd(n)}`, ixs, (sig) => ({
      action: sideSell ? "sell" : "buy", symbol: cm.symbol, badge: vk, sig, at: Date.now(),
      title: sideSell ? `${noun} sold` : `${noun} bought`,
      lines: [["You paid", `${units(n, 4)} ${pay.symbol}`], ["You got", `${units(out, 4)} ${rec.symbol}`]],
    }));
    if (ok) setAmt("");
  };

  const goJup = async () => {
    if (!addr || !quote) return;
    setBusy(true);
    try {
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "swap", quoteResponse: quote, userPublicKey: addr }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const sig = await sendMainnet(j.swapTransaction);
      flash("Swap submitted");
      setAmt("");
      if (sig) console.info("swap", sig);
    } catch (e) { flash(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  };

  const goLimit = async () => {
    if (!addr || n <= 0) return;
    const px = Number(limit);
    if (!(px > 0)) { flash("Enter a limit price"); return; }
    if (couponLimitBlocked) return;
    const making = raw(n, pay.decimals);
    // taking amount from the user's price: sell token for USDC at $px, or buy token with USDC at $px
    let taking: string;
    if (rec.kind === "usdc") taking = raw(n * px, 6);
    else if (pay.kind === "usdc") taking = raw(n / px, rec.decimals);
    else { flash("Limit orders are for a token against USDC"); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create", inputMint: pay.mint, outputMint: rec.mint, maker: addr, payer: addr, makingAmount: making, takingAmount: taking }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const signed = await signB64(j.transaction);
      const ex = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "execute", signedTransaction: signed, requestId: j.requestId }) });
      const ej = await ex.json();
      if (!ex.ok) throw new Error(ej.error);
      flash("Limit order is open on chain");
      setAmt("");
      loadOrders();
    } catch (e) { flash(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  };

  const cancelOrder = async (order: string) => {
    if (!addr) return;
    setBusy(true);
    try {
      const r = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "cancel", maker: addr, order }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (j.requestId) {
        const signed = await signB64(j.transaction);
        const ex = await fetch("/api/jup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "execute", signedTransaction: signed, requestId: j.requestId }) });
        const ej = await ex.json();
        if (!ex.ok) throw new Error(ej.error);
      } else {
        await sendMainnet(j.transaction);
      }
      flash("Order cancelled");
      loadOrders();
    } catch (e) { flash(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  };

  const connected = !!w.publicKey;
  const badAmt = n <= 0 || (connected && n > max + 1e-9);
  const cta = (() => {
    if (!connected) return "Connect wallet";
    if (couponLimitBlocked) return "Listings not available";
    if (n <= 0) return "Enter an amount";
    if (connected && n > max + 1e-9) return `Not enough ${pay.symbol}`;
    if (mode === "limit") return pay.kind === "coupon" ? "Sell at my price" : "Place limit order";
    if (vaultRoute && !hasPool && v.loaded) return `No pool for ${rec.kind === "usdc" ? pay.symbol : rec.symbol}`;
    if (jupRoute && qErr) return "No route right now";
    if (jupRoute && n > 0 && !quote) return "Finding a price…";
    return "Convert";
  })();
  const canGo = connected && !badAmt && !busy && !couponLimitBlocked && ((mode === "market" && (vaultRoute ? hasPool && vaultOut > 0 : !!quote)) || (mode === "limit" && Number(limit) > 0 && jupRoute));

  const openPick = (side: "pay" | "get") => { setPick(side); setQ(""); };
  const choose = (t: Tok) => {
    if (pick === "pay") { if (t.id === getId) setGetId(payId); setPayId(t.id); }
    else { if (t.id === payId) setPayId(getId); setGetId(t.id); }
    setAmt(""); setPick(null);
  };

  const needle = q.trim().toLowerCase();
  const shown = toks.filter((t) => !needle || [t.symbol, t.name, t.kind, t.stock].some((x) => (x ?? "").toLowerCase().includes(needle)));
  const groups: [string, Tok[]][] = [
    ["Stocks", shown.filter((t) => t.kind === "stock")],
    ["Coupons and price shares", shown.filter((t) => t.kind === "coupon" || t.kind === "share")],
    ["Crypto", shown.filter((t) => t.kind === "crypto" || t.kind === "usdc")],
  ];
  const popular = POPULAR.map((s) => toks.find((t) => t.symbol === s || t.id === `stock:${s}` || t.id === `crypto:${s}`)).filter((t): t is Tok => !!t);

  const Box = ({ side }: { side: "pay" | "get" }) => {
    const t = side === "pay" ? pay : rec;
    const showAmt = side === "pay" ? amt : (out > 0 ? units(out, t.decimals > 6 ? 6 : 4) : "0");
    const val = side === "pay" ? payVal : outVal;
    const bal = balOf(t);
    return (
      <div className="rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-4 focus-within:border-lime/40">
        <div className="flex items-center justify-between text-[12.5px] text-dim">
          <span>{side === "pay" ? "You pay" : "You get"}</span>
          <span className="flex items-center gap-2">
            <span className="fig">Balance {prettyBal(bal)}</span>
            {side === "pay" && connected && bal > 0 && <button type="button" onClick={() => setAmt(String(Math.floor(bal * 1e6) / 1e6))} className="font-semibold text-lime">Max</button>}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          {side === "pay" ? (
            <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} className="fig min-w-0 flex-1 bg-transparent text-[34px] font-semibold leading-none text-ink outline-none placeholder:text-faint" />
          ) : (
            <div className={`fig min-w-0 flex-1 truncate text-[34px] font-semibold leading-none ${out > 0 ? "text-ink" : "text-faint"}`}>{showAmt}</div>
          )}
          <Pill t={t} onClick={() => openPick(side)} />
        </div>
        <div className="fig mt-2 text-[12.5px] text-faint">{val != null ? usd(val) : ""}</div>
      </div>
    );
  };

  // I'll fix after write if tsc ok - replace below in a follow-up. Using "$0.00" when null.

  return (
    <div className="pb-8">
      <TradeTabs />
      <div className="mx-auto max-w-[480px]">
        <div className="flex justify-center gap-6">
          {([["market", "Market"], ["limit", "Limit"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={`relative pb-1.5 text-[15px] font-semibold ${mode === k ? "text-ink" : "text-faint"}`}>
              {l}
              {mode === k && <motion.span layoutId="cv-mode" className="absolute inset-x-0 -bottom-0 h-[2.5px] rounded-full bg-lime" />}
            </button>
          ))}
        </div>
        <div className="mt-3 flex justify-center">
          <div className="flex gap-1 rounded-full border border-white/[0.08] p-0.5">
            {([["d", "Dividend coupon"], ["p", "Price share"]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setKind(k)} className={`relative h-8 rounded-full px-3.5 text-[12px] font-semibold ${kind === k ? "text-bg" : "text-dim"}`}>
                {kind === k && <motion.span layoutId="cv-kind" className="absolute inset-0 rounded-full bg-lime" />}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="relative mt-4 space-y-1.5">
          <Box side="pay" />
          <motion.button type="button" whileTap={{ rotate: 180, scale: 0.9 }} onClick={flip} aria-label="Switch direction" className="absolute left-1/2 top-1/2 z-10 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-xl border-4 border-bg bg-surface-3 text-ink hover:text-lime">
            <Glyph d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
          </motion.button>
          <Box side="get" />
        </div>

        {mode === "limit" && (
          <div className="mt-3 rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="text-[12.5px] text-dim">Limit price (USD)</div>
            <input inputMode="decimal" placeholder="0.00" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ""))} className="fig mt-1 w-full bg-transparent text-[28px] font-semibold text-ink outline-none placeholder:text-faint" />
            <div className="mt-1 text-[12.5px] text-faint">Order waits on chain until this price is reached.</div>
          </div>
        )}

        {couponLimitBlocked && (
          <p className="mt-3 text-[12.5px] leading-5 text-dim">Sell at my price is not live for coupons yet. The vault has no limit-order instruction, and these coupon tokens are not tradable on Jupiter.</p>
        )}

        <div className="mt-3 space-y-1 px-1 text-[12.5px]">
          {mode === "market" && <div className="flex justify-between"><span className="text-dim">Rate</span><span className="fig text-ink">{out > 0 && n > 0 ? `1 ${pay.symbol} = ${units(out / n, 6)} ${rec.symbol}` : ""}</span></div>}
          {qErr && mode === "market" && jupRoute && <div className="text-down">{qErr}</div>}
        </div>

        <div className="mt-4">
          {vaultRoute && mode === "market" ? (
            <ActionButton label={cta} connectLabel="Connect wallet" disabled={!canGo} onClick={goVault} />
          ) : !connected ? (
            <button type="button" onClick={() => setVisible(true)} className="btn btn-lime h-[52px] w-full text-[15px]">Connect wallet</button>
          ) : (
            <button type="button" disabled={!canGo} onClick={mode === "limit" ? goLimit : goJup} className="btn btn-lime h-[52px] w-full text-[15px] disabled:opacity-50">{busy ? "Waiting for wallet…" : cta}</button>
          )}
        </div>
        {note && <div className="mt-2 text-center text-[13px] text-lime">{note}</div>}

        <details className="group mt-3 rounded-xl border border-white/[0.08] px-3 py-2 text-[12px]">
          <summary className="cursor-pointer list-none text-dim marker:hidden">Settings <span className="float-right transition-transform group-open:rotate-180">⌄</span></summary>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-dim">Slippage tolerance</span>
            <span className="flex gap-1">{SLIPS.map((s) => <button key={s} onClick={() => setSlip(s)} className={`fig h-7 rounded-full border px-2.5 text-[11px] ${slip === s ? "border-lime text-lime" : "border-white/[0.1] text-dim"}`}>{pct(s, 1)}</button>)}</span>
          </div>
          {vaultRoute && <div className="mt-1.5 flex justify-between text-dim"><span>Trading fee</span><span className="fig">{pct(FEE_BPS / 10_000, 2)}</span></div>}
        </details>

        {mode === "limit" && (
          <div className="mt-5 pb-24">
            <div className="text-[15px] font-semibold text-ink">Open orders</div>
            {orders.length === 0 ? (
              <p className="mt-2 text-[13px] text-dim">No open orders. Spot share and crypto limits appear here after you place one.</p>
            ) : orders.map((o, i) => (
              <div key={o.order ?? i} className="mt-2 flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] px-3 py-3">
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold text-ink">Sell {o.inputMint.slice(0, 4)}… for {o.outputMint.slice(0, 4)}…</div>
                  <div className="fig mt-0.5 text-[12px] text-dim">{o.makingAmount} → {o.takingAmount}</div>
                </div>
                {o.order && <button type="button" disabled={busy} onClick={() => cancelOrder(o.order!)} className="h-8 rounded-full border border-white/15 px-3 text-[12px] font-semibold text-ink">Cancel</button>}
              </div>
            ))}
          </div>
        )}
      </div>

      <Sheet open={!!pick} onClose={() => setPick(null)} title="Select a token">
        <div className="sticky top-0 z-10 -mx-5 bg-[#0d1116] px-5 pb-3 pt-1">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or symbol" className="h-11 w-full rounded-2xl border border-white/[0.08] bg-white/[0.05] px-4 text-[14px] text-ink outline-none placeholder:text-faint focus:border-lime/40" />
          <div className="mt-3 grid grid-cols-4 gap-2">
            {popular.map((t) => (
              <button key={t.id} type="button" onClick={() => choose(t)} className="flex flex-col items-center gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] py-2.5 active:scale-95">
                <Logo symbol={t.logo} size={28} /><span className="text-[11px] font-semibold text-ink">{t.symbol.replace(/x$/, t.kind === "stock" ? "" : "")}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2">
          {groups.map(([title, rows]) => rows.length === 0 ? null : (
            <div key={title} className="mt-4">
              <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{title}</div>
              {rows.map((t) => (
                <button key={t.id} type="button" onClick={() => choose(t)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-white/[0.04]">
                  <Logo symbol={t.logo} size={36} />
                  <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-ink">{t.symbol}</span><span className="block truncate text-[12px] text-faint">{t.name}</span></span>
                  <span className="fig text-[13px] text-ink">{prettyBal(balOf(t))}</span>
                </button>
              ))}
            </div>
          ))}
          {shown.length === 0 && <p className="mt-6 text-center text-[13px] text-dim">No tokens match that search.</p>}
        </div>
      </Sheet>
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
