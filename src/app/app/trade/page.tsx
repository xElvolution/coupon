"use client";
import { PageSkeleton } from "@/components/ui/shell";
import { Suspense } from "react";
import ConvertDesk from "@/components/ui/ConvertDesk";

export default function TradePage() {
  return <Suspense fallback={<PageSkeleton />}><ConvertDesk /></Suspense>;
}
