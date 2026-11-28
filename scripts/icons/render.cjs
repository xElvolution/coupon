// Renders the COUPON glass icon set to 16 frame turntable sprite sheets in public/icons.
// Run: THREE_DIR=/path/to/node_modules/three NODE_PATH=/path/with/playwright-core node scripts/icons/render.cjs [names]
// Needs three (any node_modules copy, set THREE_DIR) and Pillow for packing.
const http = require("http"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { chromium } = require("playwright-core");
const three = process.env.THREE_DIR || path.resolve(__dirname, "../../node_modules/three");
const OUT = path.join(__dirname, "frames"); fs.mkdirSync(OUT, { recursive: true });
const PUB = path.resolve(__dirname, "../../public/icons"); fs.mkdirSync(PUB, { recursive: true });
const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  const f = u.startsWith("/three/") ? path.join(three, u.slice(7)) : path.join(__dirname, u === "/" ? "icons.html" : u);
  if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "text/html" }); fs.createReadStream(f).pipe(s);
}).listen(4791, async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await b.newPage(); p.on("pageerror", (e) => console.error("PAGE", e.message));
  await p.goto("http://localhost:4791/"); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  const names = process.argv[2] ? process.argv[2].split(",") : await p.evaluate(() => window.ICON_NAMES);
  for (const n of names) {
    const urls = await p.evaluate(([n]) => window.renderIcon(n, 16), [n]);
    urls.forEach((u, i) => fs.writeFileSync(path.join(OUT, `${n}-${String(i).padStart(2, "0")}.png`), Buffer.from(u.split(",")[1], "base64")));
    execFileSync("python3", ["-c", `
from PIL import Image
S=Image.new("RGBA",(160*16,160),(0,0,0,0))
for i in range(16):
  S.paste(Image.open("${OUT}/${n}-%02d.png"%i).convert("RGBA").resize((160,160),Image.LANCZOS),(i*160,0))
S.save("${PUB}/${n}.webp","WEBP",quality=88,method=6)`]);
    console.log("rendered", n);
  }
  await b.close(); srv.close();
});
