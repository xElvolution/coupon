"use client";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useWallet } from "@/lib/wallet";
import { avatarSrc, isAvatarId } from "@/lib/avatars";

/**
 * Profile (display name, username, picture), saved on this device and keyed by wallet.
 * There is no profile backend yet, so uniqueness is checked across the profiles on this device.
 * Storage: localStorage "coupon.profile.<wallet>" = JSON. The picture is either "preset:<id>"
 * (one of public/avatars) or a small JPEG data URL from an upload or a camera shot.
 * The older "coupon.nick" and "coupon.avatar" keys still count as a profile for existing users.
 */
const PREFIX = "coupon.profile.";
const NAMES = "coupon.usernames";
const NICK = "coupon.nick", AVATAR = "coupon.avatar";
const EVT = "coupon:profile";

export type ProfileRecord = { name: string; username: string; avatar: string | null; skipped?: boolean };
export type Profile = ProfileRecord & {
  /** ready to render: a /avatars path or a data URL, or null for the initial */
  avatarSrc: string | null;
  /** a saved profile exists for this wallet (or the older device values do) */
  exists: boolean;
  /** same as name, kept for older callers */
  nick: string;
};

const EMPTY: ProfileRecord = { name: "", username: "", avatar: null };
const cache = new Map<string, { raw: string; value: Profile }>();

function build(rec: ProfileRecord, exists: boolean): Profile {
  const a = rec.avatar;
  const src = !a ? null : a.startsWith("preset:") ? (isAvatarId(a.slice(7)) ? avatarSrc(a.slice(7)) : null) : a;
  return { ...rec, avatarSrc: src, exists, nick: rec.name };
}

function read(key: string): Profile {
  let own: string | null = null, nick: string | null = null, av: string | null = null;
  try { own = localStorage.getItem(PREFIX + key); nick = localStorage.getItem(NICK); av = localStorage.getItem(AVATAR); } catch { /* storage blocked */ }
  const raw = `${own}|${nick}|${av}`;
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value;
  let value: Profile;
  if (own) {
    let rec = EMPTY;
    try { rec = { ...EMPTY, ...JSON.parse(own) }; } catch { /* bad json */ }
    value = build(rec, true);
  } else if (nick || av) {
    value = build({ ...EMPTY, name: nick ?? "", avatar: av }, true);
  } else value = build(EMPTY, false);
  cache.set(key, { raw, value });
  return value;
}

const subscribe = (cb: () => void) => {
  addEventListener("storage", cb);
  addEventListener(EVT, cb);
  return () => { removeEventListener("storage", cb); removeEventListener(EVT, cb); };
};
const SERVER = build(EMPTY, false);

/** the profile saved for one wallet key (no wallet context needed) */
export function useProfileOf(key: string | null | undefined): Profile {
  return useSyncExternalStore(subscribe, () => (key ? read(key) : SERVER), () => SERVER);
}

export function saveProfileFor(key: string, patch: Partial<ProfileRecord>) {
  const cur = read(key);
  const next: ProfileRecord = { name: cur.name, username: cur.username, avatar: cur.avatar, skipped: cur.skipped, ...patch };
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(next));
    if (patch.username !== undefined) {
      const map: Record<string, string> = JSON.parse(localStorage.getItem(NAMES) ?? "{}");
      for (const u of Object.keys(map)) if (map[u] === key) delete map[u];
      if (next.username) map[next.username] = key;
      localStorage.setItem(NAMES, JSON.stringify(map));
    }
  } catch { /* storage blocked or full */ }
  dispatchEvent(new Event(EVT));
}

/** the signed-in user's profile and a save function */
export function useProfile() {
  const w = useWallet();
  const key = w.publicKey?.toBase58() ?? "guest";
  const p = useProfileOf(key);
  const save = useCallback((patch: Partial<ProfileRecord>) => saveProfileFor(key, patch), [key]);
  return useMemo(() => ({ ...p, key, signedIn: !!w.publicKey, save }), [p, key, w.publicKey, save]);
}

/* ---------- validation ---------- */
const RESERVED = new Set(["admin", "administrator", "coupon", "support", "help", "official", "staff", "team", "mod", "root", "system", "security", "wallet", "null", "undefined", "cedoli"]);
export const NAME_MAX = 24, USER_MIN = 3, USER_MAX = 20;

export function checkName(v: string): string | null {
  const s = v.trim();
  if (s.length < 2) return "Use at least 2 characters";
  if (s.length > NAME_MAX) return `Keep it under ${NAME_MAX} characters`;
  if (/[<>]/.test(s)) return "Letters, numbers and spaces only";
  return null;
}
export const cleanUsername = (v: string) => v.trim().replace(/^@/, "").toLowerCase();
export type UserStatus = "empty" | "short" | "chars" | "start" | "reserved" | "taken" | "ok";
export function checkUsername(v: string, key: string): UserStatus {
  const u = cleanUsername(v);
  if (!u) return "empty";
  if (u.length < USER_MIN) return "short";
  if (u.length > USER_MAX || !/^[a-z0-9_]+$/.test(u)) return "chars";
  if (!/^[a-z]/.test(u)) return "start";
  if (RESERVED.has(u)) return "reserved";
  try {
    const map: Record<string, string> = JSON.parse(localStorage.getItem(NAMES) ?? "{}");
    if (map[u] && map[u] !== key) return "taken";
  } catch { /* storage blocked */ }
  return "ok";
}
export const USER_MSG: Record<UserStatus, string> = {
  empty: "Pick a username",
  short: `Use at least ${USER_MIN} characters`,
  chars: `Up to ${USER_MAX} letters, numbers or underscores`,
  start: "Start with a letter",
  reserved: "That name is reserved",
  taken: "That username is taken",
  ok: "Available",
};

/** letter shown when there is no picture */
export const initialOf = (p: { name: string; username: string }, fallback = "C") => (p.name || p.username || fallback).trim().slice(0, 1).toUpperCase() || fallback;
