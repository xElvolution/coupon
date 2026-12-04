"use client";
import { useEffect, useState } from "react";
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
  const fallback = pick(me.key || "guest");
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
  const current = avatar ?? fallback;

  useEffect(() => {
    if (!show) return;
    const o = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = o; };
  }, [show]);

  const nameErr = checkName(name);
  const status = checkUsername(user, me.key);
  const valid = !nameErr && status === "ok";

  const finish = () => setGone(true);
  const skip = () => { me.save({ skipped: true }); finish(); };
  const save = () => {
    setTouched({ name: true, user: true });
    if (!valid) return;
    me.save({ name: name.trim(), username: cleanUsername(user), avatar: current, skipped: false });
    finish();
  };

  return (
    <AnimatePresence>
      {show && (
        <motion.div key="ps" initial={false} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
          role="dialog" aria-modal="true" aria-label="Set up your profile" className="fixed inset-0 z-[110] flex justify-center overflow-hidden bg-bg md:items-center md:p-6">
          <div className="flex h-full w-full max-w-[560px] flex-col bg-bg md:h-auto md:max-h-[90vh] md:rounded-[32px] md:border md:border-line md:bg-surface md:shadow-[0_40px_80px_-40px_rgba(0,0,0,0.45)]">
            <div className="shrink-0 px-5 pt-[max(14px,env(safe-area-inset-top))] md:px-8 md:pt-7">
              <div className="flex h-10 items-center justify-end">
                <button type="button" onClick={skip} className="h-10 rounded-full px-3 text-[14.5px] font-semibold text-dim hover:text-ink">Skip</button>
              </div>
              <h1 className="text-center text-[28px] font-extrabold leading-[1.05] tracking-[-0.04em] text-ink md:text-[32px]">Set up your profile</h1>
              <p className="mx-auto mt-2 max-w-[340px] text-center text-[14.5px] leading-[1.45] text-dim">Pick a picture and a name. You can change both any time in Settings.</p>
              <div className="mt-5 flex justify-center">
                <AvatarButton src={current} letter={initialOf({ name, username: user })} size={112} onClick={() => setSheet(true)} />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 md:px-8">
              <div className="text-center text-[13px] font-medium text-faint">Pick an avatar</div>
              <div className="mt-3 md:max-h-[208px] md:overflow-y-auto">
                <AvatarGrid value={current} onPick={(id) => setAvatar(`preset:${id}`)} className="grid-cols-5 sm:grid-cols-6" />
              </div>
              <div className="mt-5 space-y-4 pb-5 md:grid md:grid-cols-2 md:items-start md:gap-4 md:space-y-0">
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
                  ) : <span className="mt-1.5 block text-[12.5px] text-faint md:hidden">Letters, numbers and underscores.</span>}
                </label>
              </div>
            </div>

            <div className="shrink-0 border-t border-line bg-bg px-5 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] md:rounded-b-[32px] md:border-line md:bg-surface md:px-8 md:pb-6">
              <button type="button" onClick={save} className="btn btn-lime h-[56px] w-full rounded-full text-[16px]">Continue</button>
            </div>
          </div>
          <AvatarSheet open={sheet} onClose={() => setSheet(false)} avatar={current} onChange={(v) => setAvatar(v ?? fallback)} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
