"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState, type ReactNode } from "react";
import { initialOf, useProfile } from "@/lib/profile";
import { AvatarArt, presetId } from "./AvatarArt";

/** round picture: inline preset art, a photo once it has loaded, or the first letter on lime */
export function Avatar({ src, letter, size = 40, className = "", children }: { src: string | null; letter?: string; size?: number; className?: string; children?: ReactNode }) {
  const preset = presetId(src) ?? (src && /^\/avatars\/(a\d+)\.svg$/.test(src) ? src.match(/a\d+/)![0] : null);
  if (preset) return <AvatarArt id={preset} size={size} className={className} />;
  if (src) return <Photo src={src} letter={letter ?? (typeof children === "string" ? children : "C")} size={size} className={className} />;
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-lime font-bold text-bg ${className}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>{letter ?? children ?? "C"}</span>
  );
}

function Photo({ src, letter, size, className }: { src: string; letter: string; size: number; className: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => { setOk(false); }, [src]);
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-full ${className}`} style={{ width: size, height: size }}>
      {!ok && <span className="absolute inset-0 grid place-items-center bg-lime font-bold text-bg" style={{ fontSize: Math.round(size * 0.4) }}>{letter}</span>}
      <img src={src} alt="" width={size} height={size} draggable={false} onLoad={() => setOk(true)} onError={() => setOk(false)} className={`h-full w-full object-cover ${ok ? "opacity-100" : "opacity-0"}`} />
    </span>
  );
}

/** the signed-in user's picture; `fallback` shows when nothing is set (for example the header glyph) */
export function MyAvatar({ size = 40, className = "", fallback }: { size?: number; className?: string; fallback?: ReactNode }) {
  const p = useProfile();
  if (!p.avatarSrc && fallback) return <>{fallback}</>;
  const src = p.avatar?.startsWith("preset:") ? p.avatar : p.avatarSrc;
  return <Avatar src={src} letter={initialOf(p, p.key === "guest" ? "C" : p.key)} size={size} className={className} />;
}

const CAM = "M4 8.5A2.5 2.5 0 0 1 6.5 6H8l1.2-1.800A1 1 0 0 1 10 3.800h4a1 1 0 0 1 .800.400L16 6h1.500A2.500 2.500 0 0 1 20 8.500v8A2.500 2.500 0 0 1 17.500 19h-11A2.500 2.500 0 0 1 4 16.500zM12 16a3.300 3.300 0 1 0 0-6.600A3.300 3.300 0 0 0 12 16z";
export const CameraGlyph = ({ size = 18 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={CAM} /></svg>;

/** large tappable avatar with a camera badge */
export function AvatarButton({ src, letter, size = 112, onClick, label = "Change profile photo" }: { src: string | null; letter: string; size?: number; onClick: () => void; label?: string }) {
  return (
    <button type="button" data-avatar-preview aria-label={label} onClick={onClick} className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-lime/60" style={{ width: size, height: size }}>
      <Avatar src={src} letter={letter} size={size} className="shadow-[0_18px_40px_-20px_rgba(0,0,0,0.55)] transition-transform group-active:scale-[0.98]" />
      <span className="absolute -bottom-0.5 -right-0.5 grid h-10 w-10 place-items-center rounded-full border-[3px] border-bg bg-lime text-bg"><CameraGlyph size={18} /></span>
    </button>
  );
}
