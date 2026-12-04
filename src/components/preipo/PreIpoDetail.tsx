"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { useMainnetBals } from "@/components/ui/SpotBuy";
import { explorerAddrUrl } from "@/lib/network";
import { PRESTOCKS_SITE, isConverting, preIpoBySymbol, CONVERT_MONTHS_AFTER_ACQUISITION, CONVERT_MONTHS_AFTER_IPO } from "@/lib/preipo/catalog";
import { USDC_MINT } from "@/lib/jupiter";
import { QError, QFact, QGroup, QHero, QLoading, QPage, QRisks, QSection, QEmpty } from "@/components/studio/quiet/kit";
import { convertLine } from "@/components/studio/quiet/PreIpoPage";
import { usePreIpo } from "./usePreIpo";
import { ConsentSheet, PreLogo, TradeSheet, WhatSheet, useConsent } from "./Sheets";
import { bigUsd, feePct, premiumTone, price, signedPct } from "./format";

function Steps() {
  const { t } = useI18n();
  const steps: [string, string][] = [
    [t("Private company"), t("The company itself. It does not issue or back this token.")],
    [t("Holding entity"), t("A vehicle that holds exposure to the company's shares, as stated by the issuer.")],
    [t("Issuer token"), t("PreStocks mints a token on Solana that tracks that exposure.")],
    [t("Your wallet"), t("You hold the token. You can trade it any time there is a buyer.")],
  ];
  return (
    <ol className="space-y-3">
      {steps.map(([h, p], i) => (
        <li key={h} className="flex gap-3 text-[13px]">
          <span className="fig grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[12px] font-semibold text-ink">{i + 1}</span>
          <div><div className="font-semibold text-ink">{h}</div><div className="text-dim">{p}</div></div>
        </li>
      ))}
    </ol>
  );
}

export function PreIpoDetail({ symbol }: { symbol: string }) {
  const { t } = useI18n();
  const def = preIpoBySymbol(symbol);
  const { data, error, loading, reload } = usePreIpo();
  const it = data?.items.find((x) => x.symbol.toLowerCase() === symbol.toLowerCase()) ?? null;
  const bals = useMainnetBals(def?.mint ? [def.mint, USDC_MINT] : [USDC_MINT]);
  const consent = useConsent();
  const [what, setWhat] = useState(false);
  const [side, setSide] = useState<"buy" | "sell" | null>(null);
  const [copied, setCopied] = useState(false);
  const params = useSearchParams();
  useEffect(() => { if (params.get("sell") === "1" && it && (bals[it.mint] ?? 0) > 0) setSide("sell"); }, [params, it, bals]);

  if (!def) return <QPage title="Pre-IPO" info={<p>{t("Pre-IPO tokens")}</p>}><QEmpty title={t("Not listed")} message={t("COUPON does not list this token.")} /></QPage>;
  const held = it ? bals[it.mint] ?? 0 : 0;
  const live = it ? it.marketPrice ?? it.tokenPrice : null;
  const conv = it ? isConverting(it) : isConverting(def);
  const tradable = !!it && it.status === "live" && !it.paused && !!it.mint;
  const updated = data ? new Date(data.at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "";
  const fee = it?.transferFee?.bps ?? null;
  const ex = live ? { tokens: (100 / live) * (1 - (fee ?? 0) / 10_000) } : null;
  const refreshItem = async () => (await reload(true))?.items.find((x) => x.symbol === it?.symbol) ?? null;
  const open = (s: "buy" | "sell") => consent.need(() => setSide(s));

  return (
    <QPage
      title={def.name}
      info={<><p>{t("A token from PreStocks that follows the price of")} {def.name}. {t("It is not a share.")}</p><p>{t("Prices from Jupiter. Reference price and valuation from the PreStocks feed.")}</p></>}
      cta={tradable ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => open("buy")} className="flex h-[56px] items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">{t("Buy")}</button>
          <button type="button" onClick={() => open("sell")} disabled={!(held > 0)} className="flex h-[56px] items-center justify-center rounded-full bg-surface text-[16px] font-semibold text-ink disabled:opacity-40">{t("Sell")}</button>
        </div>
      ) : conv && held > 0 ? (
        <a href={`${PRESTOCKS_SITE}/${def.slug}`} target="_blank" rel="noreferrer" className="flex h-[56px] w-full items-center justify-center rounded-full bg-lime text-[16px] font-semibold text-[#121a02]">{t("Convert with the issuer")}</a>
      ) : undefined}
    >
      {loading && !data && <QLoading label={t("Loading")} />}
      {!data && !loading && error && <QError label={def.name} title={t("Prices are unavailable")} message={error} />}
      {data && it && (
        <>
          <div className="-mt-2 flex flex-wrap items-center gap-2">
            <PreLogo item={it} size={28} />
            <span className="rounded-full bg-surface px-2.5 py-1 text-[12px] font-medium text-ink">{t(it.tab)}</span>
            <button type="button" onClick={() => setWhat(true)} className="rounded-full border border-line-2 px-2.5 py-1 text-[12px] font-medium text-ink">{t("Token, not a share")}</button>
            <Link href="/app/preipo" className="ms-auto text-[13px] font-medium text-ink underline underline-offset-2">{t("All pre-IPO")}</Link>
          </div>
          {conv && (
            <div className="rounded-[20px] bg-warn/10 px-4 py-3 text-[13px] text-warn">
              <div className="font-semibold">{it.event ?? t("No longer pre-IPO")}. {convertLine(it, t)}.</div>
              <div className="mt-1">{t("Convert before the deadline or the token expires. Buying is closed here.")}</div>
            </div>
          )}
          <QHero
            label={t("Token price")}
            aside={<span className={`fig rounded-full px-2.5 py-1 text-[12px] font-semibold ${premiumTone(it.premium)}`}>{signedPct(it.premium)}</span>}
            figure={<span className="fig">{price(live)}</span>}
            sentence={`${t("Implied value")} ${bigUsd(it.tokenValuation)}. ${t("Reference")} ${price(it.refPrice)}, ${t("updated")} ${updated}.`}
          />
          {held > 0 && (
            <QSection title={t("Your position")}>
              <QGroup>
                <QFact k={t("Amount")} v={`${held.toFixed(6)} ${it.symbol}`} />
                <QFact k={t("Value")} v={price(live != null ? live * held : null)} />
              </QGroup>
            </QSection>
          )}
          <QSection title={t("Key facts")}>
            <QGroup>
              <QFact k={t("Token price")} v={price(live)} sub={t("Last Solana market price, Jupiter")} />
              <QFact k={t("Reference price")} v={price(it.refPrice)} sub={t("Issuer's price from the company's latest valuation")} />
              <QFact k={t("Premium to reference")} v={signedPct(it.premium)} sub={t("How far the token trades above or below the reference")} />
              <QFact k={t("Implied valuation")} v={bigUsd(it.tokenValuation)} sub={t("Company value at the token price")} />
              <QFact k={t("Reference valuation")} v={bigUsd(it.refValuation)} sub={t("Company value at the reference price")} />
              <QFact k={t("Transfer fee")} v={feePct(fee)} sub={it.nextTransferFee ? `${t("Changes to")} ${feePct(it.nextTransferFee.bps)} ${t("from epoch")} ${it.nextTransferFee.epoch}` : t("Read from the token now. Charged on every transfer.")} />
              <QFact k={t("Transfers")} v={it.paused ? t("Paused by issuer") : t("Open")} />
            </QGroup>
          </QSection>
          <QSection title={t("How the exposure works")}>
            <div className="rounded-[24px] bg-surface p-4">
              <Steps />
              <p className="mt-3 text-[12px] text-dim">{t("Issuer: PreStocks. COUPON does not issue this token.")}</p>
            </div>
          </QSection>
          <div className="grid gap-2 lg:grid-cols-2">
            <div className="rounded-[24px] bg-surface p-4 text-[13px]">
              <div className="font-semibold text-ink">{t("You get")}</div>
              <ul className="mt-1.5 space-y-1 text-dim"><li>{t("Price exposure to the company")}</li><li>{t("Trading any time there is a buyer")}</li><li>{t("Settlement in USDC")}</li></ul>
            </div>
            <div className="rounded-[24px] bg-surface p-4 text-[13px]">
              <div className="font-semibold text-ink">{t("You do not get")}</div>
              <ul className="mt-1.5 space-y-1 text-dim"><li>{t("Shares or votes")}</li><li>{t("Dividends or company information")}</li><li>{t("A guarantee that you can sell")}</li></ul>
            </div>
          </div>
          <QSection title={t("Costs")}>
            <div className="rounded-[24px] bg-surface p-4 text-[13px] leading-relaxed text-dim">
              {ex ? <>{t("Buy $100: pool fees are in the quoted price, the token's own transfer fee is")} <span className="fig font-medium text-ink">{feePct(fee)}</span>, {t("and a small network fee in SOL. You receive about")} <span className="fig font-medium text-ink">{ex.tokens.toFixed(6)} {it.symbol}</span> {t("before price impact. Selling later costs the transfer fee again.")}</> : t("No live price right now.")}
            </div>
          </QSection>
          <QSection title={t("Exit and after an IPO")}>
            <div className="rounded-[24px] bg-surface p-4 text-[13px] leading-relaxed text-dim">
              {t("After an IPO the issuer gives holders up to")} {CONVERT_MONTHS_AFTER_IPO} {t("months to convert, and")} {CONVERT_MONTHS_AFTER_ACQUISITION} {t("months after an acquisition. Redemption for cash is the issuer's choice, not a right.")}
              {conv && <div className="mt-2 font-medium text-ink">{convertLine(it, t)}.</div>}
            </div>
          </QSection>
          {it.description && (
            <QSection title={t("Company")}>
              <div className="rounded-[24px] bg-surface p-4 text-[13px] leading-relaxed text-dim">
                {it.description}
                <a href={`${PRESTOCKS_SITE}/${it.slug}`} target="_blank" rel="noreferrer" className="mt-2 block font-medium text-ink underline underline-offset-2">{t("Issuer page")}</a>
              </div>
            </QSection>
          )}
          {it.mint && (
            <QSection title={t("Backing and proof")}>
              <QGroup>
                <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5 text-[14px]">
                  <span className="text-dim">{t("Mint")}</span>
                  <span className="flex min-w-0 items-center gap-3">
                    <a href={explorerAddrUrl(it.mint, "https://api.mainnet-beta.solana.com")} target="_blank" rel="noreferrer" className="fig truncate font-medium text-ink underline underline-offset-2">{it.mint.slice(0, 4)}…{it.mint.slice(-4)}</a>
                    <button type="button" onClick={() => { navigator.clipboard?.writeText(it.mint).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }} className="text-[13px] font-medium text-ink">{copied ? t("Copied") : t("Copy")}</button>
                  </span>
                </div>
                <QFact k={t("Issuer FAQ")} v={<a href={PRESTOCKS_SITE} target="_blank" rel="noreferrer" className="underline underline-offset-2">prestocks.com</a>} />
              </QGroup>
              <p className="mt-2 text-[12px] text-dim">{t("Backing is stated by the issuer and is not audited by COUPON.")}</p>
            </QSection>
          )}
          <QRisks>
            <p>{t("The token is not a share. You can lose everything you put in.")}</p>
            <p>{t("Markets are thin. Large orders move the price.")}</p>
            <p>{t("The issuer can change the transfer fee or freeze the token. Today the fee is")} <span className="fig font-medium text-ink">{feePct(fee)}</span>.</p>
          </QRisks>
          {side && <TradeSheet open={!!side} onClose={() => setSide(null)} item={it} side={side} bals={bals} refreshItem={refreshItem} />}
        </>
      )}
      <WhatSheet open={what} onClose={() => setWhat(false)} />
      <ConsentSheet open={consent.open} onClose={consent.close} onAccept={consent.accept} />
    </QPage>
  );
}
