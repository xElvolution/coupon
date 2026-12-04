"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Sheet } from "@/components/v3/ui";
import AvatarGrid from "./AvatarGrid";
import PhotoEditor, { MAX_PHOTO_BYTES } from "./PhotoEditor";
import CameraView from "./CameraView";

type View = "menu" | "grid" | "crop" | "camera";

const Ico = ({ d }: { d: string }) => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const D = {
  grid: "M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z",
  up: "M12 16V4M7 9l5-5 5 5M4 20h16",
  cam: "M4 8.500A2.500 2.500 0 0 1 6.500 6H8l1.200-1.800A1 1 0 0 1 10 3.800h4a1 1 0 0 1 .800.400L16 6h1.500A2.500 2.500 0 0 1 20 8.500v8A2.500 2.500 0 0 1 17.500 19h-11A2.500 2.500 0 0 1 4 16.500zM12 16a3.300 3.300 0 1 0 0-6.600A3.300 3.300 0 0 0 12 16z",
  bin: "M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3",
};

function Item({ icon, label, onClick, danger, disabled }: { icon: string; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex min-h-[56px] w-full items-center gap-3.5 border-b border-line px-4 text-left last:border-b-0 hover:bg-surface-2 active:bg-surface-3 disabled:pointer-events-none disabled:opacity-45">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${danger ? "bg-down/10 text-down" : "bg-surface-3 text-ink"}`}><Ico d={icon} /></span>
      <span className={`flex-1 text-[15.5px] font-medium ${danger ? "text-down" : "text-ink"}`}>{label}</span>
    </button>
  );
}

/**
 * Profile photo actions: a bottom sheet on phones, a centered window on desktop.
 * Choose avatar, Upload photo, Take photo, Remove photo. `avatar` is the saved value
 * ("preset:<id>", a data URL, or null); onChange gets the new one.
 */
export default function AvatarSheet({ open, onClose, avatar, onChange }: { open: boolean; onClose: () => void; avatar: string | null; onChange: (v: string | null) => void }) {
  const [view, setView] = useState<View>("menu");
  const [src, setSrc] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const capture = useRef<HTMLInputElement>(null);

  const release = () => setSrc((s) => { if (s?.startsWith("blob:")) URL.revokeObjectURL(s); return null; });
  useEffect(() => { if (open) { setView("menu"); setMsg(null); } else release(); }, [open]);

  const take = (f: File | Blob | undefined | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { setMsg("Choose an image file (JPG, PNG, WebP or HEIC)."); setView("menu"); return; }
    if (f.size > MAX_PHOTO_BYTES) { setMsg("That photo is over 10 MB. Pick a smaller one."); setView("menu"); return; }
    release(); setMsg(null);
    setSrc(URL.createObjectURL(f));
    setView("crop");
  };
  const camera = () => {
    setMsg(null);
    // phones open their own camera through the capture input; desktops get a live preview here
    if (matchMedia("(pointer: coarse)").matches) capture.current?.click(); else setView("camera");
  };
  const done = (v: string | null) => { onChange(v); onClose(); };

  const title: ReactNode = view === "grid" ? "Choose avatar" : view === "crop" ? "Move and zoom" : view === "camera" ? "Take photo" : "Profile photo";
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <input ref={upload} type="file" accept="image/*" aria-hidden tabIndex={-1} className="hidden" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={capture} type="file" accept="image/*" capture="user" aria-hidden tabIndex={-1} className="hidden" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      {view === "menu" && (
        <div>
          <div className="overflow-hidden rounded-[22px] border border-line bg-surface">
            <Item icon={D.grid} label="Choose avatar" onClick={() => { setMsg(null); setView("grid"); }} />
            <Item icon={D.up} label="Upload photo" onClick={() => upload.current?.click()} />
            <Item icon={D.cam} label="Take photo" onClick={camera} />
            <Item icon={D.bin} label="Remove photo" danger disabled={!avatar} onClick={() => done(null)} />
          </div>
          {msg && <p role="alert" className="mt-3 text-center text-[13px] text-down">{msg}</p>}
          <button type="button" onClick={onClose} className="mt-3 h-[52px] w-full rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Cancel</button>
        </div>
      )}
      {view === "grid" && (
        <div>
          <AvatarGrid value={avatar} onPick={(id) => done(`preset:${id}`)} className="grid-cols-4 gap-3 min-[420px]:grid-cols-5 md:grid-cols-6" />
          <button type="button" onClick={() => setView("menu")} className="mt-5 h-[52px] w-full rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Back</button>
        </div>
      )}
      {view === "crop" && src && <PhotoEditor src={src} onBack={() => setView("menu")} onDone={(d) => done(d)} />}
      {view === "camera" && <CameraView onBack={() => setView("menu")} onShot={(b) => take(b)} />}
    </Sheet>
  );
}
