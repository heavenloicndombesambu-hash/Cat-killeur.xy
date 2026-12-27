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

test("joystick : arrêt net global, pas de déplacement fantôme (27/12)", () => {
  // Le relâchement est écouté sur tout le document : même si l'écran est reconstruit, ça s'arrête.
  assert.match(app, /document\.addEventListener\("pointerup",event=>\{if\(event\.pointerId===joystickPointer\)stopJoystick\(\);\}\)/);
  assert.match(app, /document\.addEventListener\("pointercancel",event=>\{if\(event\.pointerId===joystickPointer\)stopJoystick\(\);\}\)/);
  assert.match(app, /window\.addEventListener\("blur",stopJoystick\)/);
  // L'arrêt efface la direction en file et recentre le knob.
  const stop = app.slice(app.indexOf("function stopJoystick"), app.indexOf("function updateJoystick"));
  assert.match(stop, /joystickVector=null/);
  assert.match(stop, /gameMovePending=null/);
  assert.match(stop, /translate\(-50%,-50%\)/);
  // Plus d'écoute uniquement sur l'élément joystick détachable.
  assert.doesNotMatch(app, /joy\.onpointerup/);
});

test("pas de flash : les positions seules ne reconstruisent pas l'écran (27/12)", () => {
  assert.match(app, /function liveGameSignature\(game\)/);
  assert.match(app, /if\(signature===state\.liveSignature\)\{refreshLiveHud\(data\.game\);return;\}/);
  // Les positions visuelles ne sont effacées qu'à une nouvelle partie.
  assert.match(app, /if\(state\.renderedGameId!==game\.id\)\{gameVisualPlayers\.clear\(\)/);
  // L'animation d'entrée ne se rejoue plus à chaque mise à jour.
  assert.match(css, /\.live-game\{animation:none\}/);
  // Toast obstacle anti-spam renforcé et messages dédupliqués.
  assert.match(app, /lastObstacleToast\|\|0\)<6000/);
  assert.match(app, /const same=toast\.classList\.contains\("show"\)&&toast\.textContent===message/);
});

test("vue du haut : caméra douce centrée sur le joueur, déplacement libre", () => {
  assert.match(app, /gameCamera\.x\+=\(targetCamX-gameCamera\.x\)\*\.18/);
  assert.match(app, /const focusX=meVisual/);
  // Vitesse proportionnelle à la poussée du joystick.
  assert.match(app, /joystickVector=len>10\?\[dx,dy,Math\.min\(1,len\/max\)\]:null/);
  assert.match(app, /speedScale=1/);
});

test("tous les skins sont adaptables en chat et visibles en partie", () => {
  const ids = ["roi-solaire","gardien-abysses","dragon-jade","astronaute-nebuleuse","samourai-ecarlate","sorcier-lucioles","chevalier-cristal","ninja-nocturne","botaniste-lunaire","dj-neon","explorateur-jungle","prince-marees","cyber-samourai","detective-vintage","champion-etoiles","gardien-recoltes","alchimiste-dore","yeti-neiges","gardien-temple","patissier-nuage","pharaon-solaire","esprit-aurores"];
  for (const id of ids) assert.ok(app.includes('"' + id + '"'), id + " sans style chat");
  assert.match(app, /drawCat\(ctx,visual\.x,visual\.y,palette\[0\],palette\[1\],walkPhase,pl\.id===state\.playerId,pl\.cosmetics\|\|null\)/);
  assert.match(app, /drawCatPet\(ctx,visual\.x,visual\.y,pl\.cosmetics\?\.petId/);
  assert.match(app, /drawCatDecoration\(ctx,visual\.x,visual\.y,pl\.cosmetics\?\.decorationId/);
  // En partie en ligne, tout le monde est un chat (plus de vache alternée).
  const online = app.slice(app.indexOf("function drawOnlineWorld"), app.indexOf("function dockHtml"));
  assert.doesNotMatch(online, /drawCow/);
});

test("boutique : aperçu du chat portant chaque skin", () => {
  assert.match(app, /data-preview-skin=/);
  assert.match(app, /function paintSkinPreviews\(root\)/);
  assert.match(app, /drawCat\(ctx,W\/2,H\/2\+16,palette\[0\],palette\[1\],0\.6,false,cosmetics\)/);
  assert.match(css, /\.skin-preview\{/);
  // Aucune mention d'IA dans les textes du jeu.
  assert.doesNotMatch(app, /chatgpt|intelligence artificielle|généré par/i);
});
