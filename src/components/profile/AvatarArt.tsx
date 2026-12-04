"use client";
import { AVATAR_SVG } from "@/lib/avatar-art";

/** inline COUPON avatar art, painted with the bundle so it never flashes empty while a file loads */
export function AvatarArt({ id, size, className = "" }: { id: string; size?: number; className?: string }) {
  const svg = AVATAR_SVG[id];
  if (!svg) return null;
  const html = svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const cleaned = String(attrs).replace(/\s(?:width|height)="[^"]*"/g, "");
    return `<svg width="100%" height="100%" preserveAspectRatio="xMidYMid meet"${cleaned}>`;
  });
  return (
    <span
      aria-hidden
      className={`block overflow-hidden rounded-full ${className}`}
      style={size ? { width: size, height: size, flexShrink: 0 } : { width: "100%", height: "100%" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export const presetId = (value: string | null | undefined) => (value && value.startsWith("preset:") ? value.slice(7) : null);
