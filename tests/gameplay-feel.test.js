import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createGame, movePlayer, botTurn, MAP_OBSTACLES } from "../server/game-engine.js";

function room(map = "École abandonnée", bots = false) {
  return {
    code: "ABC234", map,
    players: Array.from({ length: 10 }, (_, i) => ({
      id: "p" + i, nickname: "Joueur" + i, isBot: bots || i >= 2, ready: true, difficulty: "normal"
    }))
  };
}
const inObstacle = (x, y) => MAP_OBSTACLES.some(o => x > o.x - 14 && x < o.x + o.w + 14 && y > o.y - 14 && y < o.y + o.h + 14);

test("collisions douces : on glisse le long des obstacles au lieu de bloquer net", () => {
  const game = createGame(room()), p = game.players[0];
  // Diagonale vers la fontaine centrale : la composante libre fait glisser.
  p.x = 400; p.y = 300; p.lastMoveAt = 0;
  movePlayer(game, p.id, 460, 360);
  assert.ok(p.x > 400 || p.y > 300, "le joueur a avancé en glissant");
  assert.equal(inObstacle(p.x, p.y), false, "jamais dans l'obstacle");
  // Droit vers la fontaine : arrêt doux au bord, sans erreur.
  p.x = 400; p.y = 350; p.lastMoveAt = 0;
  movePlayer(game, p.id, 500, 350);
  assert.ok(p.x > 400 && p.x < 500, "arrêt au bord, x=" + p.x);
  assert.equal(inObstacle(p.x, p.y), false);
  // Complètement coincé contre le bord : erreur claire, position inchangée.
  const bx = p.x; p.lastMoveAt = 0;
  assert.throws(() => movePlayer(game, p.id, 500, 350), /obstacle/);
  assert.equal(p.x, bx);
});

test("client : objectif clair, flèche de guidage, recharge lisible, sensations", () => {
  const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
  for (const marker of [
    "objectiveTarget", "objectiveHtml", "objective-pill", "drawObjectiveArrow",
    "spawnFloatingText", "drawFloatingTexts", "data-cooldown-total", "--cd",
    "Tâche terminée", "Réparé !"
  ]) assert.ok(app.includes(marker), marker + " manquant");
  // Déplacement réactif : pas de 16px, joystick 100ms, flèches 110ms.
  assert.match(app, /Math\.round\(16\*/);
  assert.match(app, /\},100\);/);
  assert.match(app, /\},110\);/);
  // Caméra qui anticipe la direction de marche.
  assert.match(app, /lookX/);
  assert.match(css, /\.objective-pill\{/);
  assert.match(css, /\.objective-pill\.urgent\{/);
  assert.match(css, /ck-dock-ready/);
  assert.match(css, /conic-gradient\(rgba\(255,255,255,\.4\) var\(--cd/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  // Aucune mention d'IA dans les textes du jeu.
  assert.equal(/intelligence artificielle|ChatGPT|\bClaude\b/i.test(app), false);
});

test("simulation tout-bots multi-cartes : équilibrage et urgences rares", () => {
  const winners = { good: 0, evil: 0, neutral: 0 };
  let parties = 0, urgencesBots = 0;
  for (const map of ["École abandonnée", "Station spatiale chat", "Forêt enchantée", "Château hanté"]) {
    for (let partie = 0; partie < 3; partie++) {
      parties++;
      const game = createGame(room(map, true));
      for (let turn = 0; turn < 1000 && game.status === "playing"; turn++) {
        for (const p of game.players) {
          if (p.killReadyAt) p.killReadyAt -= 2500;
          if (p.powerReadyAt) p.powerReadyAt -= 2500;
          if (p.sabotageReadyAt) p.sabotageReadyAt -= 2500;
          if (p.ventReadyAt) p.ventReadyAt -= 2500;
        }
        if (game.sabotage) game.sabotage.endsAt -= 2500;
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        const actions = botTurn(game);
        urgencesBots += actions.filter(a => a.type === "emergency").length;
        assert.equal(actions.some(a => a.type === "error"), false);
        for (const p of game.players)
          if (p.alive) assert.ok(p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 700, "position dans la carte");
      }
      assert.equal(game.status, "finished", map + " partie " + partie);
      winners[game.winner] = (winners[game.winner] || 0) + 1;
    }
  }
  console.log("simulation", parties, "parties, victoires", JSON.stringify(winners), "urgences bots", urgencesBots);
  assert.ok(winners.good > 0 && winners.evil > 0, "victoires des deux camps : " + JSON.stringify(winners));
  assert.ok(urgencesBots / parties <= 1, urgencesBots + " urgences sur " + parties + " parties");
});
