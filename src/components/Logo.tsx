import Link from "next/link";
import { StoqGlyph, StoqWordmark } from "@/components/brand/Stoq";

export function Mark({ size = 26, tick = false }: { size?: number; tick?: boolean }) {
  return <StoqGlyph size={size} className={tick ? "tick" : ""} />;
}

export default function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="group -my-2 flex min-h-11 items-center gap-2.5 py-2 text-ink" aria-label="Stoq Finance home">
      <Mark tick />
      <StoqWordmark height={30} className="tick-word" />
    </Link>
  );
}
