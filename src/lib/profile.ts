"use client";
import { useEffect, useState } from "react";

/** Nickname and profile picture, saved on this device (Settings > My info) */
const NICK = "coupon.nick", AVATAR = "coupon.avatar";
export function useProfile() {
  const [p, setP] = useState<{ nick: string; avatar: string | null }>({ nick: "", avatar: null });
  useEffect(() => {
    const read = () => setP({ nick: localStorage.getItem(NICK) ?? "", avatar: localStorage.getItem(AVATAR) });
    read();
    addEventListener("storage", read);
    addEventListener("coupon:profile", read);
    return () => { removeEventListener("storage", read); removeEventListener("coupon:profile", read); };
  }, []);
  return p;
}
export function saveProfile(patch: { nick?: string; avatar?: string | null }) {
  if (patch.nick !== undefined) localStorage.setItem(NICK, patch.nick);
  if (patch.avatar !== undefined) patch.avatar ? localStorage.setItem(AVATAR, patch.avatar) : localStorage.removeItem(AVATAR);
  dispatchEvent(new Event("coupon:profile"));
}
