#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const pub = path.join(root, "public");
const fail = [];
const read = p => fs.readFileSync(path.join(root, p), "utf8");
const exists = p => fs.existsSync(path.join(pub, p));
const version = JSON.parse(read("public/version.json"));
const html = read("public/index.html");
const sw = read("public/sw.js");
const manifest = JSON.parse(read("public/manifest-1.webmanifest"));
const netlify = read("netlify.toml");
const headers = read("public/_headers");
const rootHtml = read("index.html");
const rootSw = read("sw.js");
const rootVersion = read("version.json");
const rootManifest = read("manifest-1.webmanifest");

const appMatch = html.match(/const\s+APP_VER\s*=\s*(\d+)/);
const swMatch = sw.match(/const\s+V\s*=\s*["']sales-v(\d+)["']/);
const appVersion = appMatch ? Number(appMatch[1]) : NaN;
const swVersion = swMatch ? Number(swMatch[1]) : NaN;
function need(ok, message) { if (!ok) fail.push(message); }
need(Number.isInteger(version.v), "public/version.json: missing numeric v");
need(Number.isInteger(appVersion), "public/index.html: APP_VER not found");
need(Number.isInteger(swVersion), "public/sw.js: cache version not found");
need(version.v === appVersion, "Version mismatch: version.json v" + version.v + " vs APP_VER " + appVersion);
need(version.v === swVersion, "Version mismatch: version.json v" + version.v + " vs service worker sales-v" + swVersion);
const footerVersion = html.split('<span id="app-ver">')[1]?.split("</span>")[0] || "";
const toAsciiDigits = value => value.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
need(!!footerVersion && Number(toAsciiDigits(footerVersion)) === appVersion, "Visible footer version does not match APP_VER");
const coreText = sw.split("const CORE = [")[1]?.split("];")[0] || "";

for (const icon of (manifest.icons || [])) need(coreText.includes(JSON.stringify(icon.src)), "Service worker CORE does not precache manifest icon: " + icon.src);
need((manifest.shortcuts || []).some(x => x.url === "./?a=sale"), "PWA sale shortcut is missing");
need((manifest.shortcuts || []).some(x => x.url === "./?a=scan"), "PWA scan shortcut is missing");
need(html.includes('if (a !== "sale" && a !== "scan") return;') && html.includes('if (a === "scan" && $("scan-btn")) $("scan-btn").click()'), "PWA deep-link handlers for sale/scan are missing");

need(rootHtml === html, "Root index.html is stale; it must match public/index.html");
need(rootSw === sw, "Root sw.js is stale; it must match public/sw.js");
need(rootVersion === read("public/version.json"), "Root version.json is stale; it must match public/version.json");
need(rootManifest === read("public/manifest-1.webmanifest"), "Root PWA manifest is stale; it must match public manifest");

need(html.includes('navigator.serviceWorker.register("sw.js")'), "Main app does not register public/sw.js");
need(manifest.start_url === "./" && manifest.scope === "./", "PWA manifest start_url/scope must remain rooted at public deployment");
need(/publish\s*=\s*["']public["']/.test(netlify), "Netlify publish directory is not public");
need(/\/version\.json\s*\n\s*Cache-Control:\s*no-store/i.test(headers), "PWA version.json must be served with Cache-Control: no-store");
need(/\/sw\.js\s*\n\s*Cache-Control:\s*no-cache/i.test(headers), "Service worker must be served with Cache-Control: no-cache");
const required = ["index.html","sw.js","push-sw.js","version.json","manifest-1.webmanifest","_headers","icon-192.png","icon-512.png","icon-maskable-512.png","supabase.min.js","terms.html","iransansx-400.woff","iransansx-500.woff","iransansx-600.woff","iransansx-700.woff"];
for (const file of required) {
  need(exists(file), "Missing public deployment asset: " + file);
  const rootFile = path.join(root, file);
  const publicFile = path.join(pub, file);
  need(fs.existsSync(rootFile), "Missing root compatibility asset: " + file);
  if (fs.existsSync(rootFile) && fs.existsSync(publicFile)) {
    need(fs.readFileSync(rootFile).equals(fs.readFileSync(publicFile)), "Root/public asset mismatch: " + file);
  }
}
for (const icon of (manifest.icons || [])) need(exists(icon.src.split("?")[0]), "Missing PWA icon: " + icon.src);
if (fail.length) { console.error("RELEASE QA FAILED"); for (const e of fail) console.error(" - " + e); process.exit(1); }
console.log("RELEASE QA OK");
console.log("App version: v" + version.v);
console.log("Service worker cache: sales-v" + swVersion);
console.log("PWA icons and " + required.length + " required public assets: present");
console.log("Compatibility publish directory (netlify.toml): public; production deploy is Cloudflare (config not in repo)");
