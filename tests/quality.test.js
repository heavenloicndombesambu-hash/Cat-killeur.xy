import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
const server = readFileSync(new URL("../server/index.js", import.meta.url), "utf8");
const engine = readFileSync(new URL("../server/game-engine.js", import.meta.url), "utf8");

test("partie en vrai plein écran : chrome masqué, scène 100dvh, tiroir objectifs", () => {
  assert.match(app, /document\.body\.classList\.add\("ck-in-game"\)/);
  assert.match(app, /classList\.remove\("ck-in-game","ck-actions-open"\)/);
  assert.match(app, /data-action="toggle-actions"/);
  assert.match(css, /body\.ck-in-game \.topbar,body\.ck-in-game \.sidebar/);
  assert.match(css, /body\.ck-in-game \.live-stage\{position:absolute;inset:0;height:100dvh/);
  assert.match(css, /body\.ck-in-game\.ck-actions-open \.live-actions\{transform:translateX\(0\)\}/);
  assert.match(css, /body\.ck-in-game \.live-controls\{display:none!important\}/);
  // Gros boutons d'action ronds à droite, joystick à gauche, zones sûres iPhone.
  assert.match(css, /body\.ck-in-game \.dock-btn\{width:96px;height:96px;min-width:96px/);
  assert.match(css, /border-radius:50%/);
  assert.match(css, /env\(safe-area-inset-bottom/);
});

test("version automatique et anti-cache : plus d'ancien jeu gardé par Safari", () => {
  assert.match(html, /__CK_VERSION__/);
  assert.match(html, /Version __CK_VERSION__/);
  assert.match(server, /async function clientVersion\(\)/);
  assert.match(server, /createHash\("sha256"\)\.update\(app\)\.update\(css\)/);
  assert.match(server, /replaceAll\("__CK_VERSION__",version\)/);
  assert.match(server, /"no-store, must-revalidate"/);
  assert.match(server, /immutable/);
  assert.match(server, /"X-CK-Version":version/);
  assert.match(app, /ck-version-badge/);
});

test("animation de mort, corps tombé et éjection au vote", () => {
  assert.match(app, /function spawnDeathAnim\(game,player\)/);
  assert.match(app, /function drawDeathAnims\(ctx,time\)/);
  assert.match(app, /spawnDeathAnim\(next,pl\)/);
  assert.match(app, /drawDeathAnims\(ctx,time\)/);
  // Le corps est le chat tombé au sol, avec l'identité du joueur (envoyée par le serveur).
  assert.match(engine, /playerId:b\.playerId\|\|null/);
  assert.match(app, /ctx\.rotate\(-Math\.PI\/2\.15\)/);
  // Éjection : le chat traverse l'écran en tournoyant.
  assert.match(app, /result-cat'\+.*ejecting/);
  assert.match(css, /@keyframes ck-eject/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{\s*\.meeting-result \.result-cat\.ejecting/);
});

test("preuve de dessin : mort animée et marche dessinent vraiment", () => {
  const drawCatSrc = app.slice(app.indexOf("function drawCat(ctx"), app.indexOf("function drawCow(ctx"));
  const deathSrc = app.slice(app.indexOf("const deathAnims=[];"), app.indexOf("// Effets déclenchés"));
  const calls = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get(_t, prop) {
      if (prop === "createRadialGradient" || prop === "createLinearGradient") return () => gradient;
      if (prop === "measureText") return () => ({ width: 60 });
      return (...args) => { calls.push(String(prop)); };
    },
    set() { return true; },
  });
  const factory = new Function(
    "reducedMotion", "playerPalette", "skinStyle", "drawCatExtra", "drawCatIdentity", "drawCatAccessory",
    drawCatSrc + "\n" + deathSrc + "\nreturn { drawCat, spawnDeathAnim, drawDeathAnims, deathAnims };",
  );
  const api = factory(false, () => ["#00e5ff", "#e0f7fa"], () => null, () => {}, () => {}, () => {});
  // Marche penchée dans la direction.
  api.drawCat(ctx, 100, 100, "#00e5ff", "#e0f7fa", 1.2, true, null, { moving: true, dirX: 1, dirY: 0, time: 500 });
  assert.ok(calls.includes("rotate"), "le chat doit pencher en marchant");
  // Mort : chute puis fantôme qui monte, plusieurs images.
  const game = { players: [] };
  const player = { id: "p1", nickname: "Biscotte", x: 200, y: 200, cosmetics: null };
  api.spawnDeathAnim(game, player);
  assert.equal(api.deathAnims.length, 1);
  const start = api.deathAnims[0].start;
  for (const t of [0, 300, 700, 1200]) api.drawDeathAnims(ctx, start + t);
  assert.ok(calls.filter((c) => c === "fillText").length >= 1, "le fantôme porte le pseudo");
  assert.ok(calls.length > 120, "dessin riche attendu, reçu " + calls.length);
  api.drawDeathAnims(ctx, start + 5000);
  assert.equal(api.deathAnims.length, 0, "l'animation se termine et se nettoie");
});
