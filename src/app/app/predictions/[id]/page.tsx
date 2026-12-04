"use client";
import { PageSkeleton } from "@/components/ui/shell";
import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { usePredictMarkets } from "@/components/predict/usePredictMarkets";
import { MarketView } from "@/components/predict/MarketView";

function Detail() {
  const params = useParams<{ id: string }>();
  const sp = useSearchParams();
  const { markets, reload } = usePredictMarkets(10_000);
  const m = markets?.find((x) => x.spec.market === params?.id) ?? null;
  if (!markets) return <PageSkeleton />;
  if (!m)
    return (
      <div className="card p-6 text-sm text-dim">
        Market not found. <Link href="/app/predictions" className="text-lime underline">Back to markets</Link>
      </div>
    );
  return <MarketView m={m} initialSide={sp.get("side")?.toUpperCase() === "NO" ? "NO" : "YES"} reload={reload} />;
}

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Detail />
    </Suspense>
  );
}
