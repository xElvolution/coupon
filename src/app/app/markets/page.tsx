"use client";
import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { useUniverse, type Asset } from "@/components/ui/useUniverse";
import { useNow } from "@/components/ui/kit";
import { AI_NAMES } from "@/components/ui/MarketList";
import { Logo } from "@/components/perps/parts";
import { PERP_SPECS } from "@/lib/perps/markets";
import { untilText } from "@/lib/dividends";
import Icon3D, { type Icon3DName } from "@/components/v3/Icon3D";
import { AssetList, price } from "@/components/v3/List";
import { Info, Segment, Title, pctS } from "@/components/v3/ui";

type Tier = "stocks" | "crypto" | "perps" | "dividends";
type Chip = "hot" | "gainers" | "losers" | "ai";

function applyChip(xs: Asset[], c: Chip) {
  if (c === "hot") return [...xs].sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0));
  if (c === "ai") return xs.filter((a) => AI_NAMES.includes(a.symbol));
  if (c === "gainers") return xs.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!);
  return xs.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!);
}

function PerpList({ assets, perps }: { assets: Asset[]; perps: ReturnType<typeof useUniverse>["perps"] }) {
  return (
    <div className="glass rounded-[26px] p-1.5 sm:p-2">
      {PERP_SPECS.map((s, i) => {
        const live = perps?.markets.find((m) => m.symbol === s.symbol);
        const a = assets.find((x) => x.symbol === s.symbol);
        const px = live?.price ?? a?.price ?? null;
        const ch = live?.change24h != null ? live.change24h / 100 : a?.change24h ?? null;
        return (
          <motion.div key={s.symbol} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.025 }}>
            <Link href={`/app/perps?m=${s.symbol}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-white/[0.035]">
              <Logo symbol={s.symbol} size={38} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-[14.5px] font-semibold text-ink">{s.underlying}</span>
                  <span className="rounded-full bg-white/[0.06] px-1.5 text-[10px] font-semibold text-dim">{s.maxLeverage}x</span>
                </span>
                <span className={`block text-[12px] ${live ? "text-up" : "text-faint"}`}>{live ? "Live" : "Soon"}</span>
              </span>
              <span className="fig w-[100px] text-right">
                <span className="block text-[14px] text-ink">{price(px)}</span>
                <span className={`text-[12px] font-semibold ${ch == null ? "text-faint" : ch >= 0 ? "text-up" : "text-down"}`}>{pctS(ch)}</span>
              </span>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}

function DividendList({ rows }: { rows: Asset[] }) {
  const now = useNow(60_000);
  return (
    <div className="glass rounded-[26px] p-1.5 sm:p-2">
      {rows.map((a, i) => (
        <motion.div key={a.symbol} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.025 }}>
          <Link href={`/app/asset/${a.symbol}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 transition-colors hover:bg-white/[0.035]">
            <Logo symbol={a.symbol} size={38} />
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-semibold text-ink">{a.ticker}</span>
              <span className="block truncate text-[12px] text-faint">{a.div?.next ? `Next ${untilText(a.div.next.at, now)}${a.div.next.kind === "estimated" ? " · Est." : ""}` : a.name}</span>
            </span>
            <span className="fig text-right">
              <span className="block text-[15px] font-semibold text-lime">{((a.div?.yield ?? 0) * 100).toFixed(2)}%</span>
              <span className="text-[11px] text-faint">a year</span>
            </span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}

const IDEAS: [string, string, Icon3DName][] = [["/app/trade", "Buy a coupon", "ticket"], ["/app/split", "Split a stock", "split"], ["/app/predictions", "Predict payouts", "orb"]];

function MarketsInner() {
  const sp = useSearchParams();
  const { assets, perps } = useUniverse();
  const init = sp.get("tab");
  const [tier, setTier] = useState<Tier>(init === "perps" || init === "crypto" || init === "dividends" ? init : "stocks");
  const [chip, setChip] = useState<Chip>((sp.get("chip") as Chip) || "hot");
  const rows = useMemo(() => applyChip(assets.filter((a) => (tier === "crypto" ? a.kind === "crypto" : a.kind === "stock")), chip), [assets, tier, chip]);
  const payers = useMemo(() => assets.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield), [assets]);

  return (
    <div className="mx-auto max-w-[760px]">
      <Title
        title="Markets"
        info={<Info title="Where prices come from"><p>Stock prices: Pyth and Jupiter on Solana mainnet. Charts: GeckoTerminal. Dividends: each stock&apos;s on chain history.</p><p>Stocks trade on US hours. Crypto trades 24/7.</p></Info>}
      />
      <Segment id="mk-tier" value={tier} onChange={setTier} items={[["stocks", "Stocks"], ["crypto", "Crypto"], ["perps", "Perps"], ["dividends", "Dividends"]] as const} className="mb-3" />
      {(tier === "stocks" || tier === "crypto") && (
        <Segment id="mk-chip" size="sm" value={chip} onChange={setChip} items={(tier === "crypto" ? [["hot", "Hot"], ["gainers", "Gainers"], ["losers", "Losers"]] : [["hot", "Hot"], ["ai", "AI"], ["gainers", "Gainers"], ["losers", "Losers"]]) as unknown as readonly (readonly [Chip, string])[]} className="mb-5" />
      )}
      {tier !== "stocks" && tier !== "crypto" && <div className="mb-5" />}
      {(tier === "stocks" || tier === "crypto") && <AssetList rows={rows} empty="Nothing right now" />}
      {tier === "perps" && <PerpList assets={assets} perps={perps} />}
      {tier === "dividends" && <DividendList rows={payers} />}

      <div className="mt-10 grid grid-cols-3 gap-3">
        {IDEAS.map(([h, l, ico]) => (
          <Link key={h} href={h} className="glass group flex flex-col items-center gap-2 rounded-[22px] px-2 py-5 text-center transition-transform hover:-translate-y-1">
            <Icon3D name={ico} size={52} />
            <span className="text-[12.5px] font-semibold text-ink group-hover:text-lime">{l}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function Markets() {
  return <Suspense fallback={<div className="glass mx-auto h-96 max-w-[760px] animate-pulse rounded-[26px]" />}><MarketsInner /></Suspense>;
}
