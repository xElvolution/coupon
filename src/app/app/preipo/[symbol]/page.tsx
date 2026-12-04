"use client";
import { Suspense, use } from "react";
import { PreIpoDetail } from "@/components/preipo/PreIpoDetail";

export default function Page({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = use(params);
  return <Suspense><PreIpoDetail symbol={symbol} /></Suspense>;
}
