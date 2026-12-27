import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../client/app.js", import.meta.url), "utf8");
const css = await readFile(new URL("../client/styles.css", import.meta.url), "utf8");
const server = await readFile(new URL("../server/index.js", import.meta.url), "utf8");

test("réglage contrôles : choix joystick ou flèches dans les paramètres", () => {
  assert.match(app, /🎮 Contrôles de déplacement/);
  assert.match(app, /🕹️ Joystick/);
  assert.match(app, /⬆️ Flèches/);
  assert.match(app, /data-action="control-mode" data-control-mode="joystick"/);
  assert.match(app, /data-action="control-mode" data-control-mode="arrows"/);
  // Choix rapide aussi dans le tiroir ☰ en partie.
  assert.match(app, /<h3>🎮 CONTRÔLES<\/h3>'\+controlChoiceHtml\(\)/);
});

test("réglage contrôles : sauvegardé navigateur + compte, appliqué immédiatement", () => {
  assert.match(app, /controls:savedSettings\.controls==="arrows"\?"arrows":"joystick"/);
  assert.match(app, /controls:state\.settings\.controls/); // envoyé au compte
  assert.match(app, /controls:data\.account\.settings\.controls==="arrows"\?"arrows":"joystick"/);
  assert.match(app, /function setControlMode\(mode\)\{\s*state\.settings\.controls=mode==="arrows"\?"arrows":"joystick";\s*saveSettings\(\);applyControlMode\(\);/);
  // applyControlMode remplace le contrôle en place, sans recharger la partie.
  assert.match(app, /stage\.querySelector\("#joystick"\)\?\.remove\(\);stage\.querySelector\("\.arrow-pad"\)\?\.remove\(\);stage\.insertAdjacentHTML\("beforeend",controlsHtml\(\)\)/);
  // Serveur : valeur par défaut, normalisation et validation du patch.
  assert.match(server, /controls:"joystick"/);
  assert.match(server, /if\(value\.controls==="arrows"\|\|value\.controls==="joystick"\)settings\.controls=value\.controls;/);
  assert.match(server, /else if\(key==="controls"\)\{if\(value!=="arrows"&&value!=="joystick"\)return null;patch\[key\]=value;\}/);
});

test("mode flèches : 4 grosses flèches, pas de joystick ; mode joystick : inverse", () => {
  const fn = app.slice(app.indexOf("function controlsHtml()"), app.indexOf("function controlChoiceHtml()"));
  assert.match(fn, /if\(state\.settings\.controls==="arrows"\)return '<div class="arrow-pad"/);
  for (const dir of ["up", "left", "down", "right"])
    assert.match(fn, new RegExp(`data-game-move="${dir}"`));
  assert.match(fn, /return '<div id="joystick"/);
  assert.match(fn, /if\(state\.spectator\)return "";/);
  assert.match(app, /\+controlsHtml\(\)\+dockHtml\(game,role\)/);
  // Réunion bloquée et panneau passage : flèches masquées comme le joystick.
  assert.match(css, /\.live-game\.meeting-locked \.arrow-pad/);
  assert.match(css, /\.live-stage:has\(\.vent-panel\) \.arrow-pad\{display:none\}/);
  // Croix tactile à gauche, zones sûres iPhone, portrait et paysage.
  assert.match(css, /\.arrow-pad\{position:absolute;left:calc\(env\(safe-area-inset-left/);
  assert.match(css, /\.arrow-up\{grid-column:2;grid-row:1\}/);
  assert.match(css, /\.arrow-btn\{width:54px;height:54px/);
  assert.match(css, /\.arrow-btn\{width:48px;height:48px/);
});

test("flèches multi-touch : diagonales, arrêt net, pas de déplacement fantôme", () => {
  // Un pointeur par flèche : deux doigts = diagonale via le vecteur combiné.
  assert.match(app, /const heldArrowPointers=new Map\(\),heldGameKeys=new Set\(\);/);
  assert.match(app, /heldArrowPointers\.set\(event\.pointerId,button\.dataset\.gameMove\)/);
  assert.match(app, /const dirs=new Set\(\[\.\.\.heldArrowPointers\.values\(\),\.\.\.heldGameKeys\]\)/);
  assert.match(app, /if\(dirs\.has\("left"\)\)dx-=1;if\(dirs\.has\("right"\)\)dx\+=1;/);
  assert.match(app, /gameMoveVector\(dx,dy\)/); // même déplacement validé serveur
  // Relâcher un doigt ne coupe pas l'autre ; tout relâché = arrêt net.
  assert.match(app, /function releaseArrowPointer\(event\)\{if\(!heldArrowPointers\.has\(event\.pointerId\)\)return;heldArrowPointers\.delete\(event\.pointerId\);refreshArrowButtons\(\);updateHeldMove\(\);\}/);
  assert.match(app, /if\(!dx&&!dy\)\{gameMovePending=null;return;\}/);
  assert.match(app, /window\.addEventListener\("blur",releaseGameMove\)/);
  // Clavier conservé dans les deux modes, diagonales comprises.
  assert.match(app, /heldGameKeys\.add\(direction\);updateHeldMove\(\);/);
  assert.match(app, /heldGameKeys\.delete\(direction\);updateHeldMove\(\);/);
});
