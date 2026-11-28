import Link from "next/link";
import { EmptyArt } from "@/components/ui/EmptyArt";

export default function NotFound() {
  return (
    <main className="grid min-h-[100svh] place-items-center px-5">
      <div className="text-center">
        <EmptyArt title="This page is not here" line="The link may be old or mistyped. Head back and keep going." />
        <div className="mt-2 flex justify-center gap-3">
          <Link href="/" className="btn btn-line h-11 px-6 text-[14px]">Home</Link>
          <Link href="/app" className="btn btn-lime h-11 px-6 text-[14px]">Open app</Link>
        </div>
      </div>
    </main>
  );
}
