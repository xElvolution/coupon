"use client";
import { useRef } from "react";
import SiteNav from "@/components/landing/SiteNav";
import WhoBuys from "@/components/landing/WhoBuys";
import Faq from "@/components/landing/Faq";
import { FeatureGrid, LiveMarkets } from "@/components/landing/Features";
import { Benefits, GiantFooter, Grain, ProofRow, Statement, WorldHero, useReveals } from "@/components/landing/World";

export default function Home() {
  const root = useRef<HTMLElement>(null);
  useReveals(root);
  return (
    <main ref={root} className="lp relative overflow-x-clip">
      <SiteNav />
      <WorldHero />
      <Benefits />
      <ProofRow />
      <Statement />
      <div className="lp-kept">
        <FeatureGrid />
        <WhoBuys />
        <LiveMarkets />
        <Faq />
      </div>
      <GiantFooter />
      <Grain />
    </main>
  );
}
