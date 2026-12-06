"use client";
import { useEffect, useRef, useState } from "react";

/** live camera inside the sheet (desktop and anything without a capture input) */
export default function CameraView({ onBack, onShot }: { onBack: () => void; onShot: (blob: Blob) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("none");
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 960 } }, audio: false });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
        setReady(true);
      } catch (e) {
        const n = (e as { name?: string }).name;
        setErr(n === "NotAllowedError" ? "Camera access was blocked. Allow it in your browser, or upload a photo instead." : "No camera was found. Upload a photo instead.");
      }
    })();
    return () => { dead = true; stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  }, []);

  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext("2d");
    if (!g) return;
    g.translate(c.width, 0); g.scale(-1, 1); // match the mirrored preview
    g.drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) onShot(b); }, "image/jpeg", 0.92);
  };

  return (
    <div className="flex flex-col items-center">
      <div className="relative grid place-items-center overflow-hidden rounded-full border-2 border-lime/70 bg-surface-3" style={{ width: 240, height: 240 }}>
        {err ? <p className="px-6 text-center text-[13px] leading-5 text-dim">{err}</p> : <video ref={video} playsInline muted autoPlay aria-label="Camera preview" className="h-full w-full -scale-x-100 object-cover" />}
      </div>
      <div className="mt-5 grid w-full grid-cols-2 gap-3">
        <button type="button" onClick={onBack} className="h-[52px] rounded-full bg-surface-3 text-[15px] font-semibold text-ink">Back</button>
        <button type="button" onClick={shoot} disabled={!ready || !!err} className="btn btn-lime h-[52px] rounded-full text-[15px]">Take photo</button>
      </div>
    </div>
  );
}
