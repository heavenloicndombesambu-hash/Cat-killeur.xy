import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MAP_CATALOG, MAP_NAMES, getMap } from "../server/maps.js";
import { createGame, publicGame, movePlayer, botTurn, PLAYER_RADIUS } from "../server/game-engine.js";

const NEW_MAPS = ["Station spatiale chat", "Château hanté", "Plage et port", "Forêt enchantée", "Centre commercial", "Laboratoire secret"];
const inObstacle = (map, x, y, margin = PLAYER_RADIUS) =>
  map.obstacles.some(o => x > o.x - margin && x < o.x + o.w + margin && y > o.y - margin && y < o.y + o.h + margin);
const roomFor = (mapName, count = 10) => ({
  code: "MAP234", map: mapName,
  players: Array.from({ length: count }, (_, i) => ({ id: "p" + i, nickname: "Chat" + i, isBot: true, ready: true, difficulty: "normal" }))
});

test("catalogue : 9 cartes, dont les 6 nouvelles, chacune complète", () => {
  assert.equal(MAP_CATALOG.length, 9);
  for (const name of NEW_MAPS) assert.ok(MAP_NAMES.includes(name), name);
  for (const map of MAP_CATALOG) {
    assert.ok(map.rooms.length >= 4, map.name + " salles");
    assert.equal(map.tasks.length, 8, map.name + " tâches");
    assert.ok(map.obstacles.length >= 12, map.name + " obstacles");
    assert.ok(map.palette.floor && map.palette.accent, map.name + " palette");
    assert.ok(map.center.label, map.name + " centre");
    for (const t of map.tasks) assert.equal(inObstacle(map, t.x, t.y), false, map.name + " tâche " + t.id + " hors obstacle");
    for (const s of [...map.spawns, ...map.vents]) assert.equal(inObstacle(map, s.x, s.y), false, map.name + " point " + s.x + "," + s.y);
    for (const point of Object.values(map.sabotagePoints)) assert.equal(inObstacle(map, point.x, point.y), false, map.name + " sabotage");
    // Salles étiquetées et distinctes.
    assert.equal(new Set(map.rooms.map(r => r.name)).size, map.rooms.length, map.name + " noms de salles");
  }
  // Les 6 nouvelles ont des dispositions différentes les unes des autres.
  const layouts = NEW_MAPS.map(name => JSON.stringify(getMap(name).rooms.map(r => [r.x, r.y, r.w, r.h])));
  assert.equal(new Set(layouts).size, 6);
});

test("chaque nouvelle carte : partie créée, tâches du thème, spawns sûrs, données client", () => {
  for (const name of NEW_MAPS) {
    const map = getMap(name);
    const game = createGame(roomFor(name));
    assert.equal(game.map, name);
    for (const p of game.players) assert.equal(inObstacle(map, p.x, p.y), false, name + " spawn");
    const taskIds = new Set(map.tasks.map(t => t.id));
    for (const tasks of Object.values(game.tasks)) for (const t of tasks) assert.ok(taskIds.has(t.id), name + " tâche du thème " + t.id);
    const view = publicGame(game, game.players[0].id);
    assert.equal(view.mapData.name, name);
    assert.equal(view.mapData.rooms.length, map.rooms.length);
    assert.equal(view.obstacles.length, map.obstacles.length);
  }
});

test("collisions propres à la carte : le noyau de la station bloque, le fantôme traverse", () => {
  const game = createGame(roomFor("Station spatiale chat", 6));
  const p = game.players[0];
  p.x = 400; p.y = 350; p.lastMoveAt = 0;
  movePlayer(game, p.id, 500, 350); // arrêt doux au bord du noyau, jamais dedans
  assert.ok(p.x > 400 && p.x < 500, "arrêt au bord, x=" + p.x);
  p.alive = false; p.lastMoveAt = 0;
  movePlayer(game, p.id, 500, 350);
  assert.equal(p.x, 500);
});

test("simulation tout-bots sur chaque nouvelle carte : aucune erreur, aucun bot coincé", () => {
  for (const name of NEW_MAPS) {
    const map = getMap(name);
    let finished = 0;
    for (let partie = 0; partie < 3; partie++) {
      const game = createGame(roomFor(name));
      for (let turn = 0; turn < 500 && game.status === "playing"; turn++) {
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        if (game.sabotage) game.sabotage.endsAt = Date.now() + 60000;
        const actions = botTurn(game);
        assert.equal(actions.some(a => a.type === "error"), false, name + " erreur bot " + JSON.stringify(actions.find(a => a.type === "error")));
        for (const bot of game.players.filter(pl => pl.alive)) {
          assert.equal(inObstacle(map, bot.x, bot.y), false, name + " bot dans un obstacle " + bot.x + "," + bot.y);
        }
      }
      if (game.status === "finished") finished++;
    }
    assert.ok(finished >= 2, name + " parties terminées " + finished + "/3");
  }
});

test("client : les 9 cartes sont proposées à la création et dans le lobby", () => {
  const client = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  for (const name of MAP_NAMES) assert.ok(client.includes(name), "carte proposée " + name);
  assert.match(client, /data-room-map/);
  assert.match(client, /mapData/);
});
