"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useUniverse } from "@/components/ui/useUniverse";
import { useTotals } from "@/components/ui/useTotals";
import { useNow, useWatchlist } from "@/components/ui/kit";
import { upcoming } from "@/components/dividends/parts";
import { Logo } from "@/components/perps/parts";
import { untilText } from "@/lib/dividends";
import { HeroTicket } from "@/components/v3/Hero";
import { ActionOrb, type Act } from "@/components/v3/Actions";
import { AssetList } from "@/components/v3/List";
import { Info, Segment, Sheet } from "@/components/v3/ui";
import { openDeposit } from "@/components/app/DepositSheet";

const MAIN: Act[] = [
  { label: "Convert", ico: "swap", href: "/app/trade" },
  { label: "Split", ico: "split", href: "/app/split" },
  { label: "Perps", ico: "bolt", href: "/app/perps" },
];
const MORE: Act[] = [
  { label: "Predict", ico: "orb", href: "/app/predictions" },
  { label: "Dividends", ico: "calendar", href: "/app/dividends" },
  { label: "Rewards", ico: "gift", href: "/app/referrals" },
  { label: "Earn", ico: "seed", soon: true },
  { label: "Share", ico: "share", soon: true },
  { label: "Borrow", ico: "shield", soon: true },
];

function Payouts() {
  const { assets } = useUniverse();
  const now = useNow(30_000);
  const up = upcoming(assets).slice(0, 8);
  return (
    <section>
      <div className="mb-4 flex items-center justify-center gap-1">
        <h2 className="text-[17px] font-semibold text-ink">Next payouts</h2>
        <Info title="Next payouts"><p>Upcoming dividends for stocks on COUPON. Est. dates follow each stock&apos;s usual rhythm.</p></Info>
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:justify-center sm:px-0">
        {(up.length ? up : Array.from({ length: 4 }, () => null)).map((u, i) =>
          u ? (
            <motion.div key={u.a.symbol} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} className="snap-center">
              <Link href={`/app/asset/${u.a.symbol}`} className="glass flex w-[138px] shrink-0 flex-col items-center rounded-[22px] px-3 pb-4 pt-4 text-center transition-transform hover:-translate-y-1">
                <Logo symbol={u.a.symbol} size={34} />
                <div className="mt-2 text-[13.5px] font-semibold text-ink">{u.a.ticker}</div>
                <div className="perf-line my-3 w-full" />
                <div className="fig text-[17px] font-semibold text-lime">{untilText(u.next.at, now)}</div>
                <div className="mt-1 text-[10.5px] text-faint">{(u.d.yield * 100).toFixed(2)}% / yr{u.next.kind === "estimated" ? " · Est." : ""}</div>
              </Link>
            </motion.div>
          ) : <div key={i} className="glass h-[172px] w-[138px] shrink-0 animate-pulse rounded-[22px]" />,
        )}
      </div>
    </section>
  );
}

type F = "dividends" | "gainers" | "losers" | "watch";

export default function Home() {
  const { assets } = useUniverse();
  const t = useTotals();
  const w = useWatchlist();
  const [more, setMore] = useState(false);
  const [f, setF] = useState<F>("dividends");
  const rows = useMemo(() => {
    if (f === "watch") return assets.filter((a) => w.has(a.symbol));
    if (f === "gainers") return assets.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!).slice(0, 8);
    if (f === "losers") return assets.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!).slice(0, 8);
    return assets.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield).slice(0, 8);
  }, [assets, f, w]);

  return (
    <div className="space-y-12 md:space-y-16">
      <section>
        <HeroTicket total={t.total} openPnl={t.openPnl} projected={t.projected} claimable={t.claimable} assets={assets} />
        <div className="mx-auto mt-8 flex max-w-[520px] items-start justify-center gap-2.5 sm:gap-6">
          <ActionOrb a={{ label: "Deposit", ico: "deposit" }} i={0} onClick={openDeposit} />
          {MAIN.map((a, i) => <ActionOrb key={a.label} a={a} i={i + 1} />)}
          <ActionOrb a={{ label: "More", ico: "spark" }} i={4} onClick={() => setMore(true)} />
        </div>
      </section>

      <Payouts />

      <section className="mx-auto max-w-[760px]">
        <Segment id="home-f" value={f} onChange={setF} items={[["dividends", "Dividends"], ["gainers", "Gainers"], ["losers", "Losers"], ["watch", "Watchlist"]] as const} className="mb-4" />
        <AssetList rows={rows} right={f === "dividends" ? "yield" : "change"} empty={f === "watch" ? "Star an asset to watch it" : "Nothing yet"} />
        <div className="mt-4 text-center"><Link href="/app/markets" className="glass inline-flex h-10 items-center rounded-full px-5 text-[13px] font-semibold text-ink hover:text-lime">All markets</Link></div>
      </section>

      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <div className="grid grid-cols-3 gap-y-5 pb-2">
          {MORE.map((a, i) => <ActionOrb key={a.label} a={a} i={i} onClick={() => a.href && setMore(false)} />)}
        </div>
      </Sheet>
    </div>
  );
}
