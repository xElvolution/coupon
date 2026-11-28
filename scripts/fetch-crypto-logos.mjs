// Stores a 64px webp logo per listed Solana token in public/tokens/crypto (icon from Jupiter's token search, by mint).
// Run: node scripts/fetch-crypto-logos.mjs
import fs from "node:fs";
import sharp from "sharp";
import { CRYPTO } from "../src/lib/crypto-list.ts";
fs.mkdirSync("public/tokens/crypto", { recursive: true });
for (const c of CRYPTO) {
  let hit;
  for (let i = 0; i < 4 && !hit; i++) {
    const r = await (await fetch(`https://lite-api.jup.ag/tokens/v2/search?query=${c.mint}`)).json().catch(() => null);
    hit = Array.isArray(r) ? r.find((t) => t.id === c.mint) : null;
    if (!hit) await new Promise((r) => setTimeout(r, 1200));
  }
  if (!hit?.icon) { console.log("NO ICON", c.symbol); continue; }
  try { const b = Buffer.from(await (await fetch(hit.icon)).arrayBuffer()); await sharp(b).resize(64, 64, { fit: "cover" }).webp({ quality: 80 }).toFile(`public/tokens/crypto/${c.symbol}.webp`); console.log("ok", c.symbol, hit.symbol); }
  catch (e) { console.log("ICON FAIL", c.symbol, e.message); }
}
