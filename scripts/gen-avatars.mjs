// Generates the original COUPON avatar set into public/avatars. Run: node scripts/gen-avatars.mjs
import fs from "node:fs";
import path from "node:path";

const C = { ink: "#161615", paper: "#F4F1E8", lime: "#C8F560", coral: "#FF6B4A", sky: "#5BB7FF", violet: "#8C6BFF", amber: "#FFB938", teal: "#19C3A5", pink: "#FF8CB4", navy: "#1E2A52", mist: "#D9E4F2" };
const eye = (x, y, r = 5, f = C.ink) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;

const A = [
  ["ticket", C.ink, `<path d="M26 40h76a6 6 0 0 1 6 6v10a9 9 0 0 0 0 18v10a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6V74a9 9 0 0 0 0-18V46a6 6 0 0 1 6-6z" fill="${C.paper}"/><path d="M82 46v36" stroke="${C.ink}" stroke-width="3" stroke-dasharray="3 5" stroke-linecap="round"/><circle cx="52" cy="64" r="11" fill="none" stroke="${C.ink}" stroke-width="6"/><circle cx="95" cy="64" r="4" fill="${C.lime}"/>`],
  ["coin-face", C.sky, `<circle cx="64" cy="66" r="38" fill="${C.amber}"/><circle cx="64" cy="66" r="31" fill="none" stroke="${C.ink}" stroke-opacity=".18" stroke-width="3"/>${eye(52, 60, 4.5)}${eye(76, 60, 4.5)}<path d="M50 76q14 14 28 0" fill="none" stroke="${C.ink}" stroke-width="4.5" stroke-linecap="round"/>`],
  ["arcs", C.coral, [88, 70, 52, 34].map((r, i) => `<path d="M${64 - r} 104a${r} ${r} 0 0 1 ${r * 2} 0z" fill="${i % 2 ? C.coral : C.paper}"/>`).join("") + `<circle cx="64" cy="104" r="10" fill="${C.ink}"/>`],
  ["rosette", C.navy, [44, 36, 28, 20, 12].map((r, i) => `<circle cx="64" cy="64" r="${r}" fill="none" stroke="${i === 2 ? C.paper : C.teal}" stroke-width="${i === 2 ? 3 : 2.2}"/>`).join("") + `<circle cx="64" cy="64" r="5" fill="${C.paper}"/>`],
  ["buddy", C.violet, `<path d="M34 78c-6-28 12-48 32-46 24 2 36 22 28 46-4 12-14 18-30 18S38 90 34 78z" fill="${C.pink}"/>${eye(54, 64, 8, C.paper)}${eye(56, 65, 4)}${eye(82, 66, 5, C.paper)}${eye(83, 67, 2.6)}<path d="M56 82q10 8 20 0" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>`],
  ["halves", C.paper, `<path d="M20 64a44 44 0 0 1 88 0z" fill="${C.ink}"/><path d="M20 70h88a44 44 0 0 1-88 0z" fill="${C.coral}"/><circle cx="64" cy="67" r="6" fill="${C.paper}"/>`],
  ["steps", C.teal, [[24, 74], [46, 58], [68, 42], [90, 26]].map(([x, y], i) => `<rect x="${x}" y="${y}" width="16" height="${104 - y}" rx="5" fill="${i === 3 ? C.lime : C.paper}"/>`).join("")],
  ["pointy", C.amber, `<path d="M30 56L36 22l26 18zM98 56L92 22 66 40z" fill="${C.ink}"/><circle cx="64" cy="72" r="38" fill="${C.ink}"/>${eye(50, 68, 7, C.paper)}${eye(78, 68, 7, C.paper)}${eye(51, 69, 3.2)}${eye(79, 69, 3.2)}<path d="M58 84h12" stroke="${C.paper}" stroke-width="4" stroke-linecap="round"/>`],
  ["dots", C.pink, [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => `<circle cx="${38 + c * 26}" cy="${38 + r * 26}" r="9" fill="${r === 1 && c === 1 ? C.coral : C.ink}"/>`)).join("")],
  ["waves", C.sky, [44, 62, 80, 98].map((y, i) => `<path d="M0 ${y}q16-16 32 0t32 0 32 0 32 0" fill="none" stroke="${i === 1 ? C.navy : C.paper}" stroke-width="7" stroke-linecap="round"/>`).join("")],
  ["robot", C.navy, `<line x1="64" y1="26" x2="64" y2="38" stroke="${C.paper}" stroke-width="4" stroke-linecap="round"/><circle cx="64" cy="24" r="6" fill="${C.lime}"/><rect x="30" y="38" width="68" height="56" rx="18" fill="${C.paper}"/><rect x="42" y="54" width="14" height="14" rx="5" fill="${C.teal}"/><rect x="72" y="54" width="14" height="14" rx="5" fill="${C.teal}"/><path d="M52 82h24" stroke="${C.ink}" stroke-width="4.5" stroke-linecap="round"/>`],
  ["capsule", C.coral, `<g transform="rotate(-38 64 64)"><rect x="22" y="44" width="84" height="40" rx="20" fill="${C.paper}"/><path d="M64 44h22a20 20 0 0 1 0 40H64z" fill="${C.ink}"/></g>`],
  ["peaks", C.violet, `<circle cx="92" cy="40" r="13" fill="${C.amber}"/><path d="M10 100L48 44l28 40 14-18 30 34z" fill="${C.paper}"/><path d="M48 44l28 40-22 16H10z" fill="${C.navy}" opacity=".55"/>`],
  ["candles", C.ink, [[28, 56, 94, C.teal, 36, 80], [50, 40, 78, C.coral, 48, 70], [72, 30, 88, C.teal, 38, 74], [94, 22, 70, C.teal, 30, 62]].map(([x, t, b, c, bt, bb]) => `<line x1="${x}" y1="${t}" x2="${x}" y2="${b}" stroke="${c}" stroke-width="3" stroke-linecap="round"/><rect x="${x - 8}" y="${bt + 10}" width="16" height="${bb - bt - 6}" rx="4" fill="${c}"/>`).join("")],
  ["ghost", C.paper, `<path d="M32 98V62a32 32 0 0 1 64 0v36l-11-8-10 8-11-8-11 8-10-8z" fill="${C.ink}"/>${eye(54, 62, 6, C.paper)}${eye(76, 62, 6, C.paper)}${eye(55.5, 63, 2.6)}${eye(77.5, 63, 2.6)}`],
  ["bloom", C.teal, [0, 60, 120, 180, 240, 300].map((a, i) => `<circle cx="64" cy="38" r="15" transform="rotate(${a} 64 64)" fill="${i % 2 ? C.pink : C.paper}"/>`).join("") + `<circle cx="64" cy="64" r="12" fill="${C.amber}"/>`],
  ["quarters", C.paper, `<path d="M20 20h44v44H20z" fill="${C.ink}"/><path d="M64 20a44 44 0 0 1 44 44H64z" fill="${C.coral}"/><path d="M20 64h44v44a44 44 0 0 1-44-44z" fill="${C.sky}"/><path d="M64 64h44v44H64z" fill="${C.ink}"/><circle cx="42" cy="42" r="12" fill="${C.paper}"/>`],
  ["leaves", C.amber, `<path d="M64 100C34 92 26 58 36 30c30 4 46 24 28 70z" fill="${C.ink}"/><path d="M64 100C94 92 102 58 92 30 62 34 46 54 64 100z" fill="${C.paper}"/><path d="M64 100V52" stroke="${C.amber}" stroke-width="3" stroke-linecap="round"/>`],
  ["stack", C.navy, [86, 68, 50].map((y, i) => `<ellipse cx="64" cy="${y}" rx="34" ry="12" fill="${C.amber}"/><rect x="30" y="${y}" width="68" height="${i === 0 ? 0 : 0}" fill="none"/><path d="M30 ${y}v10a34 12 0 0 0 68 0V${y}a34 12 0 0 1-68 0z" fill="#E59A1C"/>`).reverse().join("") + `<ellipse cx="64" cy="50" rx="34" ry="12" fill="${C.amber}"/><ellipse cx="64" cy="50" rx="20" ry="6" fill="none" stroke="${C.paper}" stroke-opacity=".7" stroke-width="2.5"/>`],
  ["grin", C.pink, `<circle cx="64" cy="64" r="40" fill="${C.ink}"/>${eye(50, 54, 5, C.paper)}${eye(78, 54, 5, C.paper)}<path d="M40 70q24 28 48 0z" fill="${C.paper}"/><path d="M52 71v6M64 72v8M76 71v6" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/>`],
  ["rise", C.lime, `<rect x="26" y="26" width="76" height="76" rx="22" fill="${C.ink}"/><path d="M46 80l18-22 12 12 14-20" fill="none" stroke="${C.lime}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M78 50h12v12" fill="none" stroke="${C.lime}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`],
  ["gaze", C.violet, `<ellipse cx="44" cy="64" rx="20" ry="26" fill="${C.paper}"/><ellipse cx="86" cy="64" rx="20" ry="26" fill="${C.paper}"/>${eye(50, 68, 9)}${eye(92, 68, 9)}${eye(53, 64, 3, C.paper)}${eye(95, 64, 3, C.paper)}`],
  ["diamonds", C.sky, [[64, 36], [36, 64], [92, 64], [64, 92]].map(([x, y], i) => `<path d="M${x} ${y - 18}l18 18-18 18-18-18z" fill="${i === 0 ? C.navy : C.paper}"/>`).join("") + `<circle cx="64" cy="64" r="6" fill="${C.coral}"/>`],
  ["planet", C.ink, `<circle cx="22" cy="28" r="2" fill="${C.paper}"/><circle cx="104" cy="36" r="2.4" fill="${C.paper}"/><circle cx="96" cy="104" r="1.8" fill="${C.paper}"/><circle cx="30" cy="98" r="2.2" fill="${C.paper}"/><circle cx="64" cy="64" r="28" fill="${C.amber}"/><ellipse cx="64" cy="64" rx="48" ry="12" transform="rotate(-22 64 64)" fill="none" stroke="${C.paper}" stroke-width="4"/><path d="M40 52a28 28 0 0 1 24-16" fill="none" stroke="${C.paper}" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/>`],
];

const out = path.resolve("public/avatars");
fs.mkdirSync(out, { recursive: true });
const ids = [];
A.forEach(([name, bg, body], i) => {
  const id = `a${String(i + 1).padStart(2, "0")}`;
  ids.push([id, name]);
  fs.writeFileSync(path.join(out, `${id}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="256" height="256"><rect width="128" height="128" fill="${bg}"/>${body}</svg>\n`);
});
console.log(ids.length, "avatars");
fs.writeFileSync(path.resolve("src/lib/avatar-ids.json"), JSON.stringify(ids.map(([id, label]) => ({ id, label })), null, 1) + "\n");
const art = {};
ids.forEach(([id], i) => {
  art[id] = fs.readFileSync(path.join(out, id + ".svg"), "utf8").trim();
});
fs.writeFileSync(path.resolve("src/lib/avatar-art.ts"), "export const AVATAR_SVG: Record<string, string> = " + JSON.stringify(art, null, 2) + ";\n");
