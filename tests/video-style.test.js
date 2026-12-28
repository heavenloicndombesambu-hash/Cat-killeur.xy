import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createGame, publicGame, botTurn } from "../server/game-engine.js";
import { MAP_CATALOG } from "../server/maps.js";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
const server = readFileSync(new URL("../server/index.js", import.meta.url), "utf8");

function room(map = "École abandonnée", count = 10) {
  return {
    code: "VID123", map,
    players: Array.from({ length: count }, (_, i) => ({
      id: "p" + i, nickname: "Chat" + i, isBot: i > 0, ready: true, difficulty: "normal",
      cosmetics: { skinId: i % 2 ? "ninja-dore" : "capitaine-pirate", petId: null, accessoryId: null, decorationId: null }
    }))
  };
}

test("style vidéo : lobby sombre, panneau code, chats skins, compte à rebours", () => {
  for (const marker of [
    "lobbySceneHtml", "lobby-info-panel", "lobby-status-panel", "lobby-seats", "lobby-crates",
    "lobby-bubble", "DÉMARRAGE DANS", "catCanvasHtml", "data-preview-transparent"
  ]) assert.ok(app.includes(marker), marker + " manquant");
  for (const marker of [".lobby-scene{", ".lobby-info-panel{", ".lobby-countdown{", ".lobby-bubble{"])
    assert.ok(css.includes(marker), marker + " manquant");
  // Le lobby reçoit les skins des joueurs (humains et bots).
  assert.match(server, /cosmetics:player\.cosmetics/);
});

test("style vidéo : écran rôle noir, titre équipe, méchants parmi nous, chats alignés", () => {
  const game = createGame(room());
  const view = publicGame(game, "p0");
  assert.ok(view.evilCount >= 1, "nombre de méchants transmis");
  assert.equal(view.roleRevealPlayers.length, 10, "tous les chats alignés");
  assert.ok(view.roleRevealPlayers.every(p => p.cosmetics && !("role" in p) && !("team" in p)),
    "skins visibles, aucun rôle secret divulgué");
  for (const marker of [
    "COÉQUIPIER", "Il y a ", "méchant", "parmi nous", "Ton rôle est : ",
    "role-lineup", "ROLE_PHRASES", "roleRevealPlayers"
  ]) assert.ok(app.includes(marker), marker + " manquant");
  assert.match(css, /\.role-reveal h2\{/);
  assert.match(css, /\.role-lineup\{/);
});

test("style vidéo : carte métallique sombre, damier, murs rivetés, extérieur étoilé", () => {
  for (const marker of [
    "Extérieur noir étoilé", "Sol métallique des couloirs", "damier gris",
    "Seuils de portes métalliques", "bandes jaunes/noires", "Murs épais gris sombre",
    "grande table ronde bleue", "video-metal-1"
  ]) assert.ok(app.includes(marker), marker + " manquant");
  assert.match(app, /viewW=aspect<0\.9\?430/);
  assert.doesNotMatch(app, /among us|skeld|crewmate/i);
});

test("style vidéo : HUD tâches, icônes, salle en bas, boutons grisés", () => {
  for (const marker of [
    "TOTAL DES TÂCHES", "hud-task-list", "hudIconsHtml", "toggle-minimap",
    "currentRoomName", "live-room-label", "TON RÔLE : "
  ]) assert.ok(app.includes(marker), marker + " manquant");
  // SIGNALER et UTILISER existent même grisés quand l'action est impossible.
  assert.match(app, /dock-btn report" type="button" disabled>🚨 SIGNALER/);
  assert.match(app, /dock-btn use" type="button" disabled>✋ UTILISER/);
  for (const marker of [
    ".hud-tasks-box{", ".hud-icons{", ".hud-icon-btn{", "ck-map-open",
    ".dock-btn:disabled{background:linear-gradient(180deg,#6b7688"
  ]) assert.ok(css.includes(marker), marker + " manquant");
});

test("style vidéo : bannière rouge corps signalé avec bandes et chat tombé", () => {
  for (const marker of ["hazard-band", "alert-fallen-cat", "CORPS SIGNALÉ !"])
    assert.ok(app.includes(marker), marker + " manquant");
  assert.match(css, /\.hazard-band\{/);
  assert.match(css, /repeating-linear-gradient\(-45deg,#ffd740/);
  assert.match(css, /\.alert-fallen-cat\{transform:rotate\(-82deg\)/);
});

test("style vidéo : simulation bots sur les 9 cartes, parties terminées", () => {
  for (const map of MAP_CATALOG) {
    const game = createGame({
      code: "VID234", map: map.name,
      players: Array.from({ length: 10 }, (_, i) => ({
        id: "p" + i, nickname: "Chat" + i, isBot: true, ready: true, difficulty: "normal"
      }))
    });
    for (let turn = 0; turn < 1500 && game.status === "playing"; turn++) {
      if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
      if (game.sabotage) game.sabotage.endsAt = Date.now() + 60000;
      const actions = botTurn(game);
      assert.equal(actions.some(a => a.type === "error"), false, map.name + " erreur bot");
    }
    assert.equal(game.status, "finished", map.name + " partie terminée");
  }
});
