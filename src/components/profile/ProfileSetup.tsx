"use client";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useWallet } from "@/lib/wallet";
import { AVATARS } from "@/lib/avatars";
import { NAME_MAX, USER_MAX, USER_MSG, checkName, checkUsername, cleanUsername, initialOf, useProfile } from "@/lib/profile";
import { AvatarButton } from "./Avatar";
import AvatarGrid from "./AvatarGrid";
import AvatarSheet from "./AvatarSheet";

const field = "h-[52px] w-full rounded-2xl border border-line-2 bg-surface-2 px-4 text-[15.5px] text-ink outline-none placeholder:text-faint focus:border-lime/60";
const slug = (v: string) => v.toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, USER_MAX).replace(/^[^a-z]+/, "");
const pick = (key: string) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `preset:${AVATARS[h % AVATARS.length].id}`; };

/**
 * One extra step after sign-in: pick a picture, set a name and a username. Shows once per wallet,
 * Skip closes it for good. Add ?setup=profile to any /app link to open it for testing.
 */
export default function ProfileSetup() {
  const w = useWallet();
  const me = useProfile();
  const [forced, setForced] = useState(false);
  const [gone, setGone] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [user, setUser] = useState("");
  const [touched, setTouched] = useState({ name: false, user: false });
  const [userEdited, setUserEdited] = useState(false);

  useEffect(() => { try { setForced(new URLSearchParams(location.search).get("setup") === "profile"); } catch { /* no location */ } }, []);
  const show = !gone && (forced || (w.authed && !!w.publicKey && !me.exists && !me.skipped));
  useEffect(() => { if (show && avatar === null) setAvatar(pick(me.key)); }, [show, avatar, me.key]);
  useEffect(() => {
    if (!show) return;
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = o; };
  }, [show]);

  const nameErr = checkName(name);
  const status = checkUsername(user, me.key);
  const valid = !nameErr && status === "ok";
  const src = useMemo(() => (avatar ? (avatar.startsWith("preset:") ? `/avatars/${avatar.slice(7)}.svg` : avatar) : null), [avatar]);

  const finish = () => setGone(true);
  const skip = () => { me.save({ skipped: true }); finish(); };
  const save = () => {
    setTouched({ name: true, user: true });
    if (!valid) return;
    me.save({ name: name.trim(), username: cleanUsername(user), avatar, skipped: false });
    finish();
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div key="ps" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}
          role="dialog" aria-modal="true" aria-label="Set up your profile" className="fixed inset-0 z-[110] overflow-y-auto bg-bg">
          <div className="mx-auto flex min-h-full w-full max-w-[560px] flex-col md:justify-center md:px-5 md:py-10">
            <div className="relative flex flex-1 flex-col bg-bg px-5 pt-[max(14px,env(safe-area-inset-top))] md:flex-none md:rounded-[32px] md:border md:border-line md:bg-surface md:px-9 md:pb-8 md:pt-8 md:shadow-[0_40px_80px_-40px_rgba(0,0,0,0.45)]">
              <div className="flex h-10 items-center justify-end">
                <button type="button" onClick={skip} className="h-10 rounded-full px-3 text-[14.5px] font-semibold text-dim hover:text-ink">Skip</button>
              </div>
              <h1 className="mt-2 text-center text-[28px] font-extrabold leading-[1.05] tracking-[-0.04em] text-ink md:text-[32px]">Set up your profile</h1>
              <p className="mx-auto mt-2 max-w-[340px] text-center text-[14.5px] leading-[1.45] text-dim">Pick a picture and a name. You can change both any time in Settings.</p>

              <div className="mt-6 flex justify-center">
                <AvatarButton src={src} letter={initialOf({ name, username: user })} size={112} onClick={() => setSheet(true)} />
              </div>

              <div className="micro mt-8 text-center text-faint">Pick an avatar</div>
              <div className="mt-3">
                <AvatarGrid value={avatar} onPick={(id) => setAvatar(`preset:${id}`)} className="grid-cols-6 gap-2 md:grid-cols-8 md:gap-2.5" />
              </div>

              <div className="mt-6 space-y-4">
                <label className="block">
                  <span className="text-[13px] font-semibold text-dim">Display name</span>
                  <input value={name} maxLength={NAME_MAX} autoComplete="nickname" placeholder="How should we call you?" aria-invalid={touched.name && !!nameErr}
                    onChange={(e) => { setName(e.target.value); if (!userEdited) setUser(slug(e.target.value)); }} onBlur={() => setTouched((t) => ({ ...t, name: true }))} className={`mt-1.5 ${field}`} />
                  {touched.name && nameErr && <span role="alert" className="mt-1.5 block text-[12.5px] text-down">{nameErr}</span>}
                </label>
                <label className="block">
                  <span className="text-[13px] font-semibold text-dim">Username</span>
                  <span className="relative mt-1.5 block">
                    <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[15.5px] text-faint">@</span>
                    <input value={user} maxLength={USER_MAX + 1} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="username" aria-invalid={touched.user && status !== "ok"}
                      onChange={(e) => { setUserEdited(true); setUser(e.target.value.replace(/^@/, "").toLowerCase()); }} onBlur={() => setTouched((t) => ({ ...t, user: true }))} className={`${field} pl-8`} />
                  </span>
                  {user && (touched.user || status === "ok") ? (
                    <span role={status === "ok" ? "status" : "alert"} className={`mt-1.5 block text-[12.5px] ${status === "ok" ? "text-up" : "text-down"}`}>{USER_MSG[status]}</span>
                  ) : <span className="mt-1.5 block text-[12.5px] text-faint">Letters, numbers and underscores. Others see this on leaderboards.</span>}
                </label>
              </div>

              <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-bg from-70% to-transparent px-5 pb-[max(18px,env(safe-area-inset-bottom))] pt-4 md:static md:mx-0 md:bg-none md:p-0 md:pt-2">
                <button type="button" onClick={save} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">Continue</button>
              </div>
            </div>
          </div>
          <AvatarSheet open={sheet} onClose={() => setSheet(false)} avatar={avatar} onChange={(v) => setAvatar(v)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
