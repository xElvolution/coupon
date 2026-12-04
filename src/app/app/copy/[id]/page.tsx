"use client";
import { use } from "react";
import { CopyProfilePage } from "@/components/studio/quiet/CopyPage";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CopyProfilePage id={id} />;
}
