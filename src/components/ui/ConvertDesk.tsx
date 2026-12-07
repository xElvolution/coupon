"use client";
import { chgTone, signedPct } from "@/lib/pct";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Connection, VersionedTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { Info, Sheet } from "@/components/v3/ui";
import { Logo } from "@/components/perps/parts";
import { HeroCard } from "@/components/ui/HeroCard";
import { ListCard, ListRow, SectionHeader } from "@/components/ui/shell";
import TradeTabs from "@/components/ui/TradeTabs";
import { useWallet, useWalletModal } from "@/lib/wallet";
import { useMarkets } from "@/components/useMarkets";
import { useUniverse } from "@/components/ui/useUniverse";
import { useVault, posOf } from "@/components/useVault";
import { ActionButton } from "@/components/app/ActionButton";
import { TxModal } from "@/components/app/ui";
import { MARKETS } from "@/lib/markets";
import { CRYPTO, isMeme } from "@/lib/crypto-list";
import { DEPLOYMENT } from "@/lib/vault/deployment";
import { FEE_BPS, USDC_DECIMALS, X_DECIMALS, fromRaw, swapOut, toRaw, type Side } from "@/lib/vault/sdk";
import { USDC_MINT, SOL_MINT, type JupQuote, type TriggerOrder } from "@/lib/jupiter";
import { units, usd, pct } from "@/lib/format";
import { MAINNET_RPC_URL } from "@/lib/network";
import { useI18n } from "@/lib/i18n";
import { CouponDeskRows } from "@/components/term/CouponTerm";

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
const QUICK = ["USDC", "SOL", "BTC", "ETH", "USDT"] as const;
const STOCK_TILES = ["SPYx", "NVDAx", "AAPLx", "TSLAx"] as const;
const COUPON_TILES = ["coupon:SPYx", "coupon:NVDAx", "coupon:AAPLx", "coupon:TSLAx"] as const;
const MEME_TILES = ["BONK", "WIF", "POPCAT", "TRUMP"] as const;
const VOL_LEAD = ["USDC", "SOL", "BTC", "ETH", "USDT", "JUP", "WIF", "BONK", "TRUMP", "RENDER", "JTO", "RAY", "PYTH"];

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
  const { publicKey } = useWallet();
  const connection = useMemo(() => new Connection(MAINNET_RPC_URL, "confirmed"), []);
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

function Ico({ d, size = 16, className = "" }: { d: string | string[]; size?: number; className?: string }) {
  const ds = Array.isArray(d) ? d : [d];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
      {ds.map((p, i) => <path key={i} d={p} fill={p.endsWith("z") && p.includes("a1.25") ? "currentColor" : "none"} />)}
    </svg>
  );
}

const ICO = {
  search: "M11 18.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM20.5 20.5l-4-4",
  brief: ["M4 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z", "M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2", "M2 13h20"],
  ticket: ["M9 4h6a1.5 1.5 0 0 1 0 3H9a1.5 1.5 0 0 1 0-3z", "M6 10.5h12a1.5 1.5 0 0 1 0 3H6a1.5 1.5 0 0 1 0-3z", "M3.5 17h17a1.5 1.5 0 0 1 0 3h-17a1.5 1.5 0 0 1 0-3z"],
  smile: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20", "M8 14s1.5 2 4 2 4-2 4-2", "M8.5 9.5a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5z", "M15.5 9.5a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5z"],
  trend: "M16 7h6v6M22 7l-8.5 8.5-5-5L2 17",
};

function prettyPx(n: number | null) {
  if (n == null || !Number.isFinite(n)) return "";
  if (n >= 1000) return usd(n, 0);
  if (n >= 1) return usd(n, 2);
  if (n >= 0.01) return usd(n, 4);
  return `$${Number(n.toPrecision(3))}`;
}

function tileLabel(t: Tok) {
  if (t.kind === "coupon" || t.kind === "share") return (t.stock ?? "").replace(/x$/, "") || t.symbol;
  return t.symbol;
}

function BadgedLogo({ symbol, size = 28 }: { symbol: string; size?: number }) {
  const b = Math.max(12, Math.round(size * 0.42));
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <Logo symbol={symbol} size={size} />
      <span className="absolute -bottom-0.5 -right-0.5 overflow-hidden rounded-full border-[1.5px] border-[#130925] bg-[#130925]">
        <Logo symbol="SOL" size={b} />
      </span>
    </span>
  );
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

function DRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="list-row flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-[14px]">
      <span className="text-dim">{label}</span>
      <span className="fig truncate text-right font-medium text-ink">{value}</span>
    </div>
  );
}

function prettyBal(n: number) { return n === 0 ? "0" : units(n, n >= 100 ? 2 : 4); }
function raw(n: number, d: number) { const s = n.toFixed(d); const [a, b = ""] = s.split("."); return (BigInt(a) * (10n ** BigInt(d)) + BigInt((b + "0".repeat(d)).slice(0, d))).toString(); }


function Tile({ t, onPick }: { t: Tok; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className="flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl bg-white/[0.06] px-0.5 active:scale-95">
      <BadgedLogo symbol={t.logo} size={28} />
      <span className="w-full truncate text-center text-[11px] font-semibold leading-none text-ink">{tileLabel(t)}</span>
    </button>
  );
}

function TileRow({ tiles, rest, open, onMore, onPick }: { tiles: Tok[]; rest: number; open: boolean; onMore: () => void; onPick: (t: Tok) => void }) {
  return (
    <div className="flex gap-2">
      {tiles.map((t) => <Tile key={t.id} t={t} onPick={() => onPick(t)} />)}
      {rest > 0 && (
        <button type="button" onClick={onMore} aria-label={open ? "Show fewer tokens" : `Show ${rest} more tokens`} className={`flex h-16 min-w-0 flex-1 flex-col items-center justify-center rounded-2xl text-[15px] font-semibold active:scale-95 ${open ? "bg-lime/15 text-lime ring-1 ring-lime/40" : "bg-white/[0.06] text-ink"}`}>
          {rest}+
        </button>
      )}
    </div>
  );
}

function SecHead({ icon, label, fresh }: { icon: string | string[]; label: string; fresh?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="mb-2.5 mt-6 flex items-center gap-1.5 px-0.5">
      <Ico d={icon} size={14} className="text-faint" />
      <span className="text-[14px] font-semibold text-ink">{label}</span>
      {fresh && <span className="rounded-full bg-lime px-1.5 py-px text-[10px] font-semibold leading-4 text-white">{t("New")}</span>}
    </div>
  );
}

function TokRow({ t, bal, px, onPick }: { t: Tok; bal: number; px: number | null; onPick: () => void }) {
  const held = bal > 0;
  return (
    <button type="button" onClick={onPick} className="flex w-full items-center gap-3 rounded-xl px-0.5 py-2.5 text-left hover:bg-white/[0.04]">
      <BadgedLogo symbol={t.logo} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{t.name}</span>
        <span className="block truncate text-[13px] text-faint">{t.symbol}</span>
      </span>
      <span className="shrink-0 text-right">
        {held ? (
          <>
            <span className="fig block text-[14px] font-semibold text-ink">{prettyBal(bal)}</span>
            <span className="fig block text-[12px] text-faint">{px != null ? prettyPx(bal * px) : ""}</span>
          </>
        ) : (
          <span className="fig block text-[14px] text-ink">{prettyPx(px)}</span>
        )}
      </span>
    </button>
  );
}

export default function ConvertDesk() {
  const { t } = useI18n();
  const toks = useMemo(allTokens, []);
  const byId = useMemo(() => Object.fromEntries(toks.map((t) => [t.id, t])), [toks]);
  const sp = useSearchParams();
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
  const [openSec, setOpenSec] = useState<string | null>(null);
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

  useEffect(() => {
    const x = sp.get("x");
    const side = sp.get("side");
    const kindQ = sp.get("kind");
    if (!x) return;
    if (kindQ === "d" || kindQ === "p") {
      const id = `${kindQ === "d" ? "coupon" : "share"}:${x}`;
      if (!byId[id]) return;
      if (side === "sell") { setPayId(id); setGetId("usdc"); }
      else { setPayId("usdc"); setGetId(id); }
      setKind(kindQ === "p" ? "p" : "d");
      return;
    }
    const id = byId[`stock:${x}`] ? `stock:${x}` : byId[`crypto:${x}`] ? `crypto:${x}` : byId[`crypto:${x.replace(/x$/, "")}`] ? `crypto:${x.replace(/x$/, "")}` : null;
    if (!id) return;
    if (side === "sell") { setPayId(id); setGetId("usdc"); }
    else { setPayId("usdc"); setGetId(id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const usesVaultTok = vaultable(pay) || vaultable(rec);
  const showLimit = !usesVaultTok;
  useEffect(() => { if (usesVaultTok && mode === "limit") setMode("market"); }, [usesVaultTok, mode]);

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
    const signed = await w.signTransaction(tx, { chain: "solana:mainnet" });
    const conn = new Connection(MAINNET_RPC_URL, "confirmed");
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
    if (!connected) return t("Connect wallet");
    if (n <= 0) return t("Enter an amount");
    if (connected && n > max + 1e-9) return t("Not enough {symbol}", { symbol: pay.symbol });
    if (mode === "limit") return t("Place limit order");
    if (vaultRoute && !hasPool && v.loaded) return `No pool for ${rec.kind === "usdc" ? pay.symbol : rec.symbol}`;
    if (jupRoute && qErr) return t("No route right now");
    if (jupRoute && n > 0 && !quote) return t("Finding a price…");
    return t("Convert");
  })();
  const canGo = connected && !badAmt && !busy && ((mode === "market" && (vaultRoute ? hasPool && vaultOut > 0 : !!quote)) || (mode === "limit" && showLimit && Number(limit) > 0 && jupRoute));

  const openPick = (side: "pay" | "get") => { setPick(side); setQ(""); setOpenSec(null); };
  useEffect(() => { if (!pick) { setQ(""); setOpenSec(null); } }, [pick]);
  const choose = (t: Tok) => {
    if (pick === "pay") { if (t.id === getId) setGetId(payId); setPayId(t.id); }
    else { if (t.id === payId) setPayId(getId); setGetId(t.id); }
    setAmt(""); setPick(null);
  };

  const needle = q.trim().toLowerCase();
  const shown = toks.filter((t) => !needle || [t.symbol, t.name, t.kind, t.stock].some((x) => (x ?? "").toLowerCase().includes(needle)));
  const findTok = (idOrSym: string) => toks.find((t) => t.id === idOrSym || t.symbol === idOrSym || t.id === `crypto:${idOrSym}` || t.id === `stock:${idOrSym}`);
  const quick = QUICK.map((s) => findTok(s)).filter((t): t is Tok => !!t);
  const stocksAll = toks.filter((t) => t.kind === "stock");
  const couponsAll = toks.filter((t) => t.kind === "coupon" || t.kind === "share");
  const memesAll = toks.filter((t) => t.kind === "crypto" && isMeme(t.symbol));
  const stockTiles = STOCK_TILES.map((s) => findTok(s)).filter((t): t is Tok => !!t);
  const couponTiles = COUPON_TILES.map((s) => findTok(s)).filter((t): t is Tok => !!t);
  const memeTiles = MEME_TILES.map((s) => findTok(s)).filter((t): t is Tok => !!t);
  const volList = shown.filter((t) => t.kind === "crypto" || t.kind === "usdc").slice().sort((a, b) => {
    const ia = VOL_LEAD.indexOf(a.symbol); const ib = VOL_LEAD.indexOf(b.symbol);
    return (ia < 0 ? 1000 : ia) - (ib < 0 ? 1000 : ib);
  });

  const rateLine = out > 0 && n > 0 ? `1 ${pay.symbol} = ${units(out / n, 6)} ${rec.symbol}` : payPx != null && recPx != null && recPx > 0 ? `1 ${pay.symbol} = ${units(payPx / recPx, 6)} ${rec.symbol}` : "Enter an amount";
  const changeOf = (tk: Tok) => {
    if (tk.kind !== "stock" && tk.kind !== "crypto") return null;
    const a = assets.find((x) => x.symbol === tk.symbol || x.symbol === tk.logo);
    return a?.change24h ?? null;
  };
  const popular = [...STOCK_TILES.slice(0, 2), "SOL", "BTC"].map((sym) => findTok(sym)).filter((tk): tk is Tok => !!tk && tk.id !== getId).slice(0, 4);

  const Box = ({ side }: { side: "pay" | "get" }) => {
    const tok = side === "pay" ? pay : rec;
    const showAmt = side === "pay" ? amt : (out > 0 ? units(out, tok.decimals > 6 ? 6 : 4) : "0");
    const val = side === "pay" ? payVal : outVal;
    const bal = balOf(tok);
    return (
      <div className={side === "pay" ? "relative pb-5" : "relative pt-5"}>
        <div className="relative flex items-center justify-between text-[14px] text-dim">
          <span>{side === "pay" ? t("You pay") : t("You get")}</span>
          <span className="fig text-[13px]">{t("Balance")} {prettyBal(bal)}</span>
        </div>
        <div className="relative mt-3 flex items-center gap-3">
          {side === "pay" ? (
            <input inputMode="decimal" placeholder="0" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} aria-label={t("You pay")} className="display tab-num min-w-0 flex-1 bg-transparent text-[44px] leading-none text-ink outline-none placeholder:text-faint" />
          ) : (
            <div className={`display tab-num min-w-0 flex-1 truncate text-[36px] leading-none ${out > 0 ? "text-ink" : "text-faint"}`}>{showAmt}</div>
          )}
          <Pill t={tok} onClick={() => openPick(side)} />
        </div>
        <div className="relative mt-2 flex items-center justify-between gap-2">
          <span className="fig text-[13px] text-faint">{val != null ? usd(val) : ""}</span>
          {side === "pay" && connected && bal > 0 && (
            <span className="flex gap-1.5">
              {([[0.25, "25%"], [0.5, "50%"], [1, t("Max")]] as const).map(([f, l]) => (
                <button key={String(f)} type="button" onClick={() => setAmt(String(Math.floor(bal * f * 1e6) / 1e6))} className="h-8 rounded-full bg-white/10 px-3 text-[12.5px] font-semibold text-ink active:scale-95">{l}</button>
              ))}
            </span>
          )}
        </div>
      </div>
    );
  };

  // I'll fix after write if tsc ok - replace below in a follow-up. Using "$0.00" when null.

  return (
    <div className="pb-8">
      <TradeTabs />
      <div className="mx-auto max-w-[480px]">
        {showLimit ? (
          <div className="flex justify-center gap-1.5">
            {([["market", "Market"], ["limit", "Limit"]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setMode(k)} className={`relative h-9 rounded-full px-4 text-[14px] font-semibold transition-colors ${mode === k ? "text-bg" : "bg-surface-3 text-dim"}`}>
                {mode === k && <motion.span layoutId="cv-mode" className="absolute inset-0 rounded-full bg-ink" />}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="mt-3 flex justify-center">
          <div className="flex gap-1 rounded-full bg-surface-3 p-1">
            {([["d", "Dividend coupon"], ["p", "Price share"]] as const).map(([k, l]) => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className={`relative h-9 rounded-full px-4 text-[13px] font-semibold ${kind === k ? "text-ink" : "text-dim"}`}>
                {kind === k && <motion.span layoutId="cv-kind" className="absolute inset-0 rounded-full bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.08)]" />}
                <span className="relative">{t(l)}</span>
              </button>
            ))}
          </div>
        </div>

        <HeroCard className="mt-4" pad="p-5" net="corner">
          <Box side="pay" />
          <div className="relative flex items-center">
            <span className="h-px flex-1 bg-white/12" />
            <motion.button type="button" whileTap={{ rotate: 180, scale: 0.9 }} onClick={flip} aria-label="Switch direction" className="mx-3 grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-white/10 text-white">
              <Glyph d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
            </motion.button>
            <span className="h-px flex-1 bg-white/12" />
          </div>
          <Box side="get" />
        </HeroCard>

        {mode === "limit" && (
          <div className="mt-3 rounded-[24px] bg-surface p-5">
            <div className="text-[13px] text-dim">{t("Limit price (USD)")}</div>
            <input inputMode="decimal" placeholder="0.00" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^0-9.]/g, ""))} className="display tab-num mt-1 w-full bg-transparent text-[28px] text-ink outline-none placeholder:text-faint" />
            <div className="mt-1 text-[12.5px] text-faint">Order waits on chain until this price is reached.</div>
          </div>
        )}

        {qErr && mode === "market" && jupRoute && <div className="mt-3 px-1 text-[12.5px] text-down">{qErr}</div>}

        <div className="mt-4">
          {vaultRoute && mode === "market" ? (
            <ActionButton label={cta} connectLabel="Connect wallet" disabled={!canGo} onClick={goVault} />
          ) : !connected ? (
            <button type="button" onClick={() => setVisible(true)} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">{t("Connect wallet")}</button>
          ) : (
            <button type="button" disabled={!canGo} onClick={mode === "limit" ? goLimit : goJup} className="btn btn-lime h-[56px] w-full rounded-full text-[16px] disabled:opacity-50">{busy ? "Waiting for wallet…" : cta}</button>
          )}
        </div>
        {note && <div className="mt-2 text-center text-[13px] text-lime">{note}</div>}

        <div className="mt-8">
          <SectionHeader title={t("Details")} />
          <ListCard>
            <DRow label={t("Rate")} value={rateLine} />
            <DRow label={t("Route")} value={vaultRoute ? "Stoq pool on Solana" : jupRoute ? "Jupiter on Solana" : "Pick a pair"} />
            {vaultRoute && <DRow label={t("Trading fee")} value={pct(FEE_BPS / 10_000, 2)} />}
            {vaultRoute && (vaultable(pay) ? pay : rec).kind === "coupon" && (vaultable(pay) ? pay : rec).stock && <CouponDeskRows symbol={(vaultable(pay) ? pay : rec).stock!} />}
            {vaultRoute && (vaultable(pay) ? pay : rec).stock && (
              <Link href={`/app/pools/${(vaultable(pay) ? pay : rec).stock}-${(vaultable(pay) ? pay : rec).kind === "coupon" ? "d" : "p"}`} className="list-row flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-[14px]">
                <span className="text-dim">{t("Provide liquidity")}</span><span className="font-semibold text-lime">{t("Earn 0.30% of swaps")} ›</span>
              </Link>
            )}
            <div className="list-row flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-[14px]">
              <span className="text-dim">{t("Slippage tolerance")}</span>
              <span className="flex gap-1">{SLIPS.map((s) => <button key={s} aria-pressed={slip === s} onClick={() => setSlip(s)} className={`fig h-8 rounded-full px-3 text-[12px] font-semibold ${slip === s ? "bg-ink text-bg" : "bg-surface-3 text-dim"}`}>{pct(s, 1)}</button>)}</span>
            </div>
          </ListCard>
        </div>

        {popular.length > 0 && (
          <div className="mt-8">
            <SectionHeader title={t("Popular pairs")} />
            <ListCard>
              {popular.map((tk) => {
                const px = priceOf(tk);
                const ch = changeOf(tk);
                return (
                  <ListRow
                    key={tk.id}
                    logo={tk.logo}
                    title={`USDC → ${tk.symbol}`}
                    sub={tk.name}
                    value={px != null ? usd(px) : undefined}
                    hint={ch != null ? signedPct(ch) : undefined}
                    tone={ch == null ? undefined : ch >= 0 ? "up" : "down"}
                    onClick={() => { setPayId("usdc"); setGetId(tk.id); setAmt(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  />
                );
              })}
            </ListCard>
          </div>
        )}

        {mode === "limit" && (
          <div className="mt-5 pb-24">
            <div className="text-[15px] font-semibold text-ink">{t("Open orders")}</div>
            {orders.length === 0 ? (
              <p className="mt-2 text-[13px] text-dim">No open orders. Spot share and crypto limits appear here after you place one.</p>
            ) : orders.map((o, i) => (
              <div key={o.order ?? i} className="mt-2 flex items-center justify-between gap-3 rounded-[20px] bg-surface px-4 py-3">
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

      <Sheet open={!!pick} onClose={() => setPick(null)} tall opaque header={
        <div className="flex h-11 items-center gap-2.5 rounded-full bg-white/[0.08] px-3.5">
          <Ico d={ICO.search} size={16} className="shrink-0 text-faint" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setOpenSec(null); }} placeholder={t("Search tokens")} className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint" />
        </div>
      }>
        {needle ? (
          <div className="pt-2">
            {shown.map((t) => (
              <TokRow key={t.id} t={t} bal={balOf(t)} px={priceOf(t)} onPick={() => choose(t)} />
            ))}
            {shown.length === 0 && <p className="mt-6 text-center text-[13px] text-dim">No tokens match that search.</p>}
          </div>
        ) : (
          <div className="pt-3 pb-2">
            <div className="flex gap-2">
              {quick.map((t) => (
                <Tile key={t.id} t={t} onPick={() => choose(t)} />
              ))}
            </div>

            <SecHead icon={ICO.brief} label={t("Stocks")} fresh />
            <TileRow
              tiles={stockTiles}
              rest={stocksAll.length - stockTiles.length}
              open={openSec === "stocks"}
              onMore={() => setOpenSec(openSec === "stocks" ? null : "stocks")}
              onPick={choose}
            />
            {openSec === "stocks" && stocksAll.map((t) => (
              <TokRow key={t.id} t={t} bal={balOf(t)} px={priceOf(t)} onPick={() => choose(t)} />
            ))}

            <SecHead icon={ICO.ticket} label={t("Coupons")} />
            <TileRow
              tiles={couponTiles}
              rest={couponsAll.length - couponTiles.length}
              open={openSec === "coupons"}
              onMore={() => setOpenSec(openSec === "coupons" ? null : "coupons")}
              onPick={choose}
            />
            {openSec === "coupons" && couponsAll.map((t) => (
              <TokRow key={t.id} t={t} bal={balOf(t)} px={priceOf(t)} onPick={() => choose(t)} />
            ))}

            <SecHead icon={ICO.smile} label={t("Memes")} />
            <TileRow
              tiles={memeTiles}
              rest={memesAll.length - memeTiles.length}
              open={openSec === "memes"}
              onMore={() => setOpenSec(openSec === "memes" ? null : "memes")}
              onPick={choose}
            />
            {openSec === "memes" && memesAll.map((t) => (
              <TokRow key={t.id} t={t} bal={balOf(t)} px={priceOf(t)} onPick={() => choose(t)} />
            ))}

            <div className="mb-1 mt-6 flex items-center gap-1.5 px-0.5 text-faint">
              <Ico d={ICO.trend} size={14} />
              <span className="text-[14px] font-semibold text-ink">{t("Tokens by 24H volume")}</span>
            </div>
            {volList.map((t) => (
              <TokRow key={t.id} t={t} bal={balOf(t)} px={priceOf(t)} onPick={() => choose(t)} />
            ))}
          </div>
        )}
      </Sheet>
      <TxModal tx={v.tx} onClose={v.closeTx} />
    </div>
  );
}
