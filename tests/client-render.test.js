import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");

test("le rendu en ligne déclare son état (bug canvas gris-vert du 27/12)", () => {
  assert.match(app, /const gameVisualPlayers=new Map\(\)/);
  assert.match(app, /let gameRenderCanvas=null,gameRenderContext=null,gameRenderFrame=0/);
  // La boucle d'animation se reprogramme avant tout dessin : une erreur ne fige plus l'écran.
  const draw = app.slice(app.indexOf("function drawOnlineWorld"));
  assert.ok(draw.indexOf("requestAnimationFrame(drawOnlineWorld)") < draw.indexOf("drawGameMap(ctx,time)"));
  // Les bots vaches reçoivent une vraie couleur, pas la phase d'animation.
  assert.doesNotMatch(app, /drawCow\(ctx,visual\.x,visual\.y,walkPhase/);
});

test("gameplay type Among Us : joystick, dock contextuel, mini-carte, rôle", () => {
  for (const marker of ['id="joystick"', "gameMoveVector", "dockHtml", 'id="game-minimap"', "roleRevealHtml", "task-bar", "meeting-banner"])
    assert.ok(app.includes(marker), marker + " manquant");
  for (const label of ["UTILISER", "SIGNALER", "ÉLIMINER"])
    assert.ok(app.includes(label), label + " manquant");
  assert.match(css, /#joystick\{/);
  assert.match(css, /\.action-dock\{/);
});

test("plein écran et PWA iOS", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /rel="manifest"/);
  assert.match(app, /requestFullscreen/);
  assert.ok(existsSync(new URL("../client/manifest.webmanifest", import.meta.url)));
  const manifest = JSON.parse(readFileSync(new URL("../client/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.display, "fullscreen");
});
