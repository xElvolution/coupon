"use client";
import { Suspense } from "react";
import ConvertDesk from "@/components/ui/ConvertDesk";

export default function TradePage() {
  return <Suspense fallback={<div className="h-96 animate-pulse rounded-2xl bg-surface" />}><ConvertDesk /></Suspense>;
}
