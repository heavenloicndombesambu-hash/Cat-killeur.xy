import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAP_CATALOG } from "../server/maps.js";
import { createGame, botTurn, findBotPath, movePlayer, PLAYER_RADIUS } from "../server/game-engine.js";

const inObstacle = (map, x, y, margin = PLAYER_RADIUS) =>
  map.obstacles.some(o => x > o.x - margin && x < o.x + o.w + margin && y > o.y - margin && y < o.y + o.h + margin);

test("qualité pro : salles fermées par des murs avec portes sur les 9 cartes", () => {
  for (const map of MAP_CATALOG) {
    assert.ok(map.walls.length >= 24, map.name + " murs");
    assert.ok(map.doors.length >= map.rooms.length, map.name + " portes");
    assert.ok(map.walls.every(w => w.kind === "wall"), map.name + " murs marqués");
    // Aucun point de jeu dans un mur.
    for (const point of [...map.spawns, ...map.vents, ...map.tasks, ...Object.values(map.sabotagePoints)])
      assert.equal(inObstacle(map, point.x, point.y), false, map.name + " point libre " + point.x + "," + point.y);
    // Les portes sont franchissables : le centre de chaque porte est libre.
    for (const door of map.doors)
      assert.equal(inObstacle(map, door.x, door.y, 4), false, map.name + " porte libre");
  }
});

test("qualité pro : un mur bloque vraiment, la porte laisse passer", () => {
  const game = createGame({
    code: "PRO123", map: "École abandonnée",
    players: Array.from({ length: 6 }, (_, i) => ({ id: "p" + i, nickname: "Chat" + i, isBot: i > 0, ready: true }))
  });
  const p = game.players[0];
  // Salle de classe (28,28,270x220) : porte à droite centrée en y=138.
  p.x = 250; p.y = 60; p.lastMoveAt = 0;
  movePlayer(game, p.id, 340, 60); // vers le mur plein : arrêt avant le mur
  assert.ok(p.x < 298, "bloqué par le mur, x=" + p.x);
  p.x = 250; p.y = 138; p.lastMoveAt = 0;
  movePlayer(game, p.id, 360, 138); // par la porte : ça passe
  assert.ok(p.x > 320, "passé par la porte, x=" + p.x);
});

test("qualité pro : les bots trouvent un chemin spawn -> chaque tâche sur les 9 cartes", () => {
  for (const map of MAP_CATALOG) {
    for (const spawn of map.spawns) {
      for (const task of map.tasks) {
        const path = findBotPath(spawn, task, map);
        assert.ok(path.length >= 1, map.name + " chemin vers " + task.id);
        const last = path[path.length - 1];
        assert.ok(Math.hypot(last.x - task.x, last.y - task.y) <= 60,
          map.name + " arrivée près de " + task.id + " (" + last.x + "," + last.y + ")");
      }
    }
  }
});

test("qualité pro : simulation tout-bots, parties terminées sur les 9 cartes", () => {
  for (const map of MAP_CATALOG) {
    let finished = 0;
    for (let partie = 0; partie < 2; partie++) {
      const game = createGame({
        code: "PRO234", map: map.name,
        players: Array.from({ length: 10 }, (_, i) => ({ id: "p" + i, nickname: "Chat" + i, isBot: true, ready: true, difficulty: "normal" }))
      });
      for (let turn = 0; turn < 500 && game.status === "playing"; turn++) {
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        if (game.sabotage) game.sabotage.endsAt = Date.now() + 60000;
        const actions = botTurn(game);
        assert.equal(actions.some(a => a.type === "error"), false, map.name + " erreur bot");
        for (const bot of game.players.filter(pl => pl.alive))
          assert.equal(inObstacle(map, bot.x, bot.y), false, map.name + " bot dans un mur " + bot.x + "," + bot.y);
      }
      if (game.status === "finished") finished++;
    }
    assert.ok(finished >= 1, map.name + " parties terminées " + finished + "/2");
  }
});

test("qualité pro : client carte métallique, murs, meubles, zoom et écrans nets", () => {
  const client = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
  assert.match(client, /function buildMapLayer/);
  assert.match(client, /data\?\.walls/);
  assert.match(client, /data\?\.doors/);
  assert.match(client, /function drawFurnitureShape/);
  assert.match(client, /o\.kind!=="wall"/);
  assert.match(client, /viewW=aspect<0\.9\?430/);
  assert.match(client, /strokeText\(label/);
  assert.doesNotMatch(client, /among us/i);
  assert.match(styles, /Qualité pro 2026-12-28/);
  assert.match(styles, /\.vote-card\{background:linear-gradient\(170deg,#f4f6fa/);
  assert.match(styles, /body\.ck-in-game \.dock-btn\{border:3px solid #20242e/);
});
