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
import { QuickActions } from "@/components/v3/QuickActions";
import { AssetList } from "@/components/v3/List";
import { Info, Segment } from "@/components/v3/ui";
import { useI18n } from "@/lib/i18n";

function Payouts() {
  const { t, lang } = useI18n();
  const { assets } = useUniverse();
  const now = useNow(30_000);
  const up = upcoming(assets).slice(0, 8);
  return (
    <section>
      <div className="mb-3 flex items-center justify-center gap-1">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{t("Next payouts")}</h2>
        <Info title={t("Next payouts")}><p>{t("Upcoming dividends for stocks on COUPON. Est. dates follow each stock's usual rhythm.")}</p></Info>
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:justify-center sm:px-0">
        {(up.length ? up : Array.from({ length: 4 }, () => null)).map((u, i) =>
          u ? (
            <motion.div key={u.a.symbol} initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} className="snap-center">
              <Link href={`/app/asset/${u.a.symbol}`} className="glass flex w-[138px] shrink-0 flex-col items-center rounded-[24px] px-3 pb-4 pt-4 text-center transition-transform hover:-translate-y-1">
                <Logo symbol={u.a.symbol} size={34} />
                <div className="mt-2 text-[13.5px] font-semibold text-ink">{u.a.ticker}</div>
                <div className="perf-line my-3 w-full" />
                <div className="display tab-num text-[22px] leading-none text-ink">{untilText(u.next.at, now, lang)}</div>
                <div className="mt-1.5 text-[12px] text-dim">{(u.d.yield * 100).toFixed(2)}% {t("/ yr")}{u.next.kind === "estimated" ? ` · ${t("Est.")}` : ""}</div>
              </Link>
            </motion.div>
          ) : <div key={i} className="glass h-[172px] w-[138px] shrink-0 animate-pulse rounded-[22px]" />,
        )}
      </div>
    </section>
  );
}

type F = "all" | "dividends" | "gainers" | "losers" | "watch";

export default function Home() {
  const { t, lang } = useI18n();
  const { assets } = useUniverse();
  const totals = useTotals();
  const w = useWatchlist();
  const [f, setF] = useState<F>("all");
  const rows = useMemo(() => {
    if (f === "all") return assets.filter((a) => a.price != null).sort((a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0)).slice(0, 10);
    if (f === "watch") return assets.filter((a) => w.has(a.symbol));
    if (f === "gainers") return assets.filter((a) => (a.change24h ?? 0) > 0).sort((a, b) => b.change24h! - a.change24h!).slice(0, 8);
    if (f === "losers") return assets.filter((a) => (a.change24h ?? 0) < 0).sort((a, b) => a.change24h! - b.change24h!).slice(0, 8);
    return assets.filter((a) => a.div?.payer).sort((a, b) => b.div!.yield - a.div!.yield).slice(0, 8);
  }, [assets, f, w]);

  return (
    <div className="space-y-8 md:space-y-12">
      <section className="mx-auto max-w-[760px] space-y-5">
        <HeroTicket total={totals.total} openPnl={totals.openPnl} projected={totals.projected} claimable={totals.claimable} assets={assets} />
        <QuickActions />
      </section>

      <Payouts />

      <section className="mx-auto max-w-[760px]">
        <Segment id="home-f" value={f} onChange={setF} items={[["all", t("All")], ["dividends", t("Dividends")], ["gainers", t("Gainers")], ["losers", t("Losers")], ["watch", t("Watchlist")]] as const} className="mb-4" />
        <AssetList rows={rows} right={f === "dividends" ? "yield" : "change"} empty={f === "watch" ? t("Star an asset to watch it") : t("Nothing yet")} />
        <div className="mt-4 text-center"><Link href="/app/markets" className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-[14px] font-semibold text-bg">{t("All markets")}</Link></div>
      </section>
    </div>
  );
}
