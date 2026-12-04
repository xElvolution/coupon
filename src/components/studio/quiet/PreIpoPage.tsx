"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useMainnetBals } from "@/components/ui/SpotBuy";
import { PREIPO_CATALOG, PREIPO_TABS, PRESTOCKS_SITE, isConverting, CONVERT_MONTHS_AFTER_ACQUISITION, CONVERT_MONTHS_AFTER_IPO } from "@/lib/preipo/catalog";
import type { PreIpoItem } from "@/lib/preipo/types";
import { usePreIpo } from "@/components/preipo/usePreIpo";
import { ConsentSheet, PreLogo, WhatSheet, useConsent } from "@/components/preipo/Sheets";
import { bigUsd, fmtDay, premiumTone, price, signedPct } from "@/components/preipo/format";
import { QChips, QError, QHero, QLoading, QPage, QRisks, QSection, QEmpty } from "./kit";

type Tab = "All" | (typeof PREIPO_TABS)[number] | "Yours" | "Converting";
type Sort = "valuation" | "premium" | "price" | "az";

export function convertLine(it: Pick<PreIpoItem, "status" | "convertBy">, t: (s: string) => string) {
  if (it.convertBy) {
    const past = new Date(`${it.convertBy}T23:59:59Z`).getTime() < Date.now();
    return past ? `${t("Conversion window closed")} ${fmtDay(it.convertBy)}` : `${t("Converts by")} ${fmtDay(it.convertBy)}`;
  }
  const months = it.status === "acquired" ? CONVERT_MONTHS_AFTER_ACQUISITION : CONVERT_MONTHS_AFTER_IPO;
  return `${t("Convert within")} ${months} ${t("months of the event, per the issuer")}`;
}

function Row({ it, bal }: { it: PreIpoItem; bal?: number }) {
  const { t } = useI18n();
  const live = it.marketPrice ?? it.tokenPrice;
  const conv = isConverting(it);
  return (
    <Link href={`/app/preipo/${it.symbol.toLowerCase()}`} className="flex min-h-[56px] items-center gap-3 border-b border-line px-3 py-2 last:border-0 active:bg-surface-2">
      <PreLogo item={it} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-ink">
          {conv && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" aria-hidden />}{it.name}
        </div>
        <div className="truncate text-[11.5px] text-dim">
          {conv ? convertLine(it, t) : `${t(it.tab)} · ${bigUsd(it.tokenValuation ?? it.refValuation)} ${t("implied")}`}
          {bal ? ` · ${t("you hold")} ${bal.toFixed(4)}` : ""}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="fig text-[14px] font-semibold text-ink">{price(live)}</div>
        <div className={`fig text-[11.5px] ${premiumTone(it.premium)}`}>{it.premium != null ? `${signedPct(it.premium)} ${t("to reference")}` : t("No reference")}</div>
      </div>
    </Link>
  );
}

export function PreIpoPage() {
  const { t } = useI18n();
  const { data, error, loading, reload } = usePreIpo();
  const consent = useConsent();
  const [what, setWhat] = useState(false);
  const [tab, setTab] = useState<Tab>("All");
  const [sort, setSort] = useState<Sort>("valuation");
  const [q, setQ] = useState("");
  const items = useMemo(() => data?.items ?? [], [data]);
  const bals = useMainnetBals(PREIPO_CATALOG.map((d) => d.mint).filter(Boolean));
  const held = items.filter((x) => (bals[x.mint] ?? 0) > 0);
  const liveItems = items.filter((x) => x.status === "live");
  const converting = items.filter(isConverting);
  const tabs: Tab[] = ["All", ...PREIPO_TABS, ...(held.length ? (["Yours"] as Tab[]) : []), ...(converting.length ? (["Converting"] as Tab[]) : [])];
  const pool = tab === "Converting" ? converting : tab === "Yours" ? held : liveItems.filter((x) => tab === "All" || x.tab === tab);
  const needle = q.trim().toLowerCase();
  const shown = pool
    .filter((x) => !needle || x.name.toLowerCase().includes(needle) || x.symbol.toLowerCase().includes(needle))
    .sort((a, b) => {
      if (sort === "az") return a.name.localeCompare(b.name);
      if (sort === "price") return ((b.marketPrice ?? b.tokenPrice) ?? -1) - ((a.marketPrice ?? a.tokenPrice) ?? -1);
      if (sort === "premium") return (a.premium ?? Infinity) - (b.premium ?? Infinity);
      return ((b.tokenValuation ?? b.refValuation) ?? -1) - ((a.tokenValuation ?? a.refValuation) ?? -1);
    });
  const staleMin = data && error ? Math.max(1, Math.round((Date.now() - data.at) / 60_000)) : null;
  const updated = data ? new Date(data.at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <QPage
      title="Pre-IPO"
      info={
        <>
          <p>{t("Tokens that follow the price of a private company, issued by PreStocks, not by the company or by COUPON.")}</p>
          <p>{t("You own the token, not shares. Prices come from Jupiter. Reference prices and valuations come from the PreStocks feed. Transfer fees are read from each token when you trade.")}</p>
        </>
      }
    >
      {loading && !data && <QLoading label={t("Loading pre-IPO prices")} />}
      {!data && !loading && error && <QError label={t("Pre-IPO")} title={t("Prices are unavailable")} message={error} />}
      {data && (
        <>
          <QHero
            dense
            label={t("Private companies, live prices")}
            aside={<button type="button" onClick={() => setWhat(true)} className="rounded-full border border-current/30 px-2.5 py-1 text-[12px] font-medium">{t("Token, not a share")}</button>}
            figure={<span className="fig">{liveItems.length}</span>}
            unit={t("tokens")}
            sentence={staleMin ? `${t("Showing prices from")} ${staleMin} ${t("min ago. The feed did not respond.")}` : `${t("Prices from Jupiter. Reference prices from PreStocks, updated")} ${updated}.`}
          />
          {staleMin && <button type="button" onClick={() => reload()} className="-mt-2 text-[13px] font-medium text-ink underline underline-offset-2">{t("Try again")}</button>}
          {held.length > 0 && (
            <QSection title={t("Your pre-IPO")}>
              <div className="q-group overflow-hidden rounded-[24px] bg-surface">
                {held.map((it) => {
                  const b = bals[it.mint] ?? 0, p = it.marketPrice ?? it.tokenPrice;
                  return (
                    <Link key={it.mint} href={`/app/preipo/${it.symbol.toLowerCase()}?sell=1`} className="flex min-h-[56px] items-center gap-3 border-b border-line px-3 py-2 last:border-0">
                      <PreLogo item={it} size={36} />
                      <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-semibold text-ink">{it.name}</div><div className="fig text-[11.5px] text-dim">{b.toFixed(6)} {it.symbol}</div></div>
                      <div className="text-right"><div className="fig text-[14px] font-semibold text-ink">{price(p != null ? p * b : null)}</div><div className="text-[12px] font-medium text-ink underline underline-offset-2">{t("Sell")}</div></div>
                    </Link>
                  );
                })}
              </div>
            </QSection>
          )}
          <div className="space-y-1.5">
            <QChips scroll value={tab} items={tabs.map((x) => ({ id: x, label: t(x) }))} onPick={setTab} />
            <div className="flex items-center gap-2">
              <QChips scroll value={sort} items={[{ id: "valuation" as Sort, label: t("Valuation") }, { id: "premium" as Sort, label: t("Premium") }, { id: "price" as Sort, label: t("Price") }, { id: "az" as Sort, label: t("A to Z") }]} onPick={setSort} />
            </div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search companies")} aria-label={t("Search companies")} className="h-10 w-full rounded-full bg-surface px-4 text-[14px] text-ink outline-none placeholder:text-faint" />
          </div>
          {tab === "Converting" && <p className="-mt-2 rounded-[18px] bg-warn/10 px-4 py-3 text-[13px] font-medium text-warn">{t("No longer pre-IPO. Convert before the deadline or the token expires.")}</p>}
          {shown.length ? (
            <>
              <div className="q-group overflow-hidden rounded-[24px] bg-surface lg:hidden">{shown.map((it) => <Row key={it.symbol} it={it} bal={bals[it.mint]} />)}</div>
              <DesktopTable rows={shown} bals={bals} />
            </>
          ) : (
            <div className="space-y-2">
              <QEmpty title={t("Nothing here")} message={needle ? t("No company matches that search.") : t("No tokens in this group right now.")} />
              <button type="button" onClick={() => { setTab("All"); setQ(""); }} className="text-[13px] font-medium text-ink underline underline-offset-2">{t("Show all")}</button>
            </div>
          )}
          {tab !== "Converting" && converting.length > 0 && (
            <QSection title={t("No longer pre-IPO")}>
              <p className="mb-2 text-[13px] text-dim">{t("Convert before the deadline or the token expires.")}</p>
              <div className="q-group overflow-hidden rounded-[24px] bg-surface">{converting.map((it) => <Row key={it.symbol} it={it} bal={bals[it.mint]} />)}</div>
            </QSection>
          )}
          <QRisks>
            <p>{t("These tokens are not shares. You get price exposure only.")}</p>
            <p>{t("Liquidity is thin. Big orders move the price.")}</p>
            <p>{t("The issuer can change the transfer fee or freeze the token.")} <a href={`${PRESTOCKS_SITE}`} target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-2">{t("Read the issuer terms")}</a></p>
          </QRisks>
        </>
      )}
      <WhatSheet open={what} onClose={() => setWhat(false)} />
      <ConsentSheet open={consent.open} onClose={consent.close} onAccept={consent.accept} />
    </QPage>
  );
}

function DesktopTable({ rows, bals }: { rows: PreIpoItem[]; bals: Record<string, number> }) {
  const { t } = useI18n();
  return (
    <div className="hidden overflow-hidden rounded-[24px] bg-surface lg:block">
      <table className="w-full text-left text-[14px]">
        <thead className="sticky top-0 bg-surface text-[12px] text-dim">
          <tr className="border-b border-line">
            <th className="px-4 py-3 font-medium">{t("Company")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("Price")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("Implied valuation")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("Reference price")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("Premium")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("Your balance")}</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((it) => (
            <tr key={it.symbol} className="border-b border-line last:border-0">
              <td className="px-4 py-2.5">
                <Link href={`/app/preipo/${it.symbol.toLowerCase()}`} className="flex items-center gap-3">
                  <PreLogo item={it} size={32} />
                  <span><span className="block font-semibold text-ink">{it.name}</span><span className="block text-[12px] text-dim">{isConverting(it) ? convertLine(it, t) : t(it.tab)}</span></span>
                </Link>
              </td>
              <td className="fig px-4 py-2.5 text-right font-semibold text-ink">{price(it.marketPrice ?? it.tokenPrice)}</td>
              <td className="fig px-4 py-2.5 text-right text-ink">{bigUsd(it.tokenValuation)}</td>
              <td className="fig px-4 py-2.5 text-right text-ink">{price(it.refPrice)}</td>
              <td className={`fig px-4 py-2.5 text-right ${premiumTone(it.premium)}`}>{signedPct(it.premium)}</td>
              <td className="fig px-4 py-2.5 text-right text-ink">{bals[it.mint] ? bals[it.mint].toFixed(4) : "-"}</td>
              <td className="px-4 py-2.5 text-right"><Link href={`/app/preipo/${it.symbol.toLowerCase()}`} className="font-medium text-ink underline underline-offset-2">{isConverting(it) ? t("Details") : t("Trade")}</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
