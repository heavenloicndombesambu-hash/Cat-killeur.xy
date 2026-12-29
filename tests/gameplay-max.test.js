import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  createGame, publicGame, startTask, completeTask, botTurn,
  tensionLevel, endGameStats, TASK_MINI_GAMES, MAP_NAMES
} from "../server/game-engine.js";

function room(map = "École abandonnée", bots = true) {
  return {
    code: "MAX234", map,
    players: Array.from({ length: 10 }, (_, i) => ({
      id: "p" + i, nickname: "Joueur" + i, isBot: bots || i >= 2, ready: true, difficulty: "normal"
    }))
  };
}
function goodPlayer(game) {
  return game.players.find(p => game.roles[p.id].team === "good");
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

test("9 mini-jeux dont mémoire, scan et antenne, preuves vérifiées serveur", async () => {
  assert.equal(TASK_MINI_GAMES.length, 9);
  for (const type of ["memoire", "scan", "antenne"]) assert.ok(TASK_MINI_GAMES.includes(type), type);
  const game = createGame(room("École abandonnée", false));
  const me = goodPlayer(game);
  me.isBot = false;
  const tasks = game.tasks[me.id];
  // Mémoire de patte
  tasks[0].miniGame = "memoire"; me.x = tasks[0].x; me.y = tasks[0].y;
  let started = startTask(game, me.id, tasks[0].id);
  assert.equal(started.challenge.type, "memoire");
  assert.equal(started.challenge.sequence.length, 5);
  await sleep(500);
  assert.throws(() => completeTask(game, me.id, tasks[0].id,
    { attemptId: started.attemptId, sequence: ["rouge", "rouge", "rouge", "rouge", "rouge"] }), /pas réussi|Termine/);
  started = startTask(game, me.id, tasks[0].id);
  await sleep(500);
  const r1 = completeTask(game, me.id, tasks[0].id,
    { attemptId: started.attemptId, sequence: [...started.challenge.sequence] });
  assert.equal(r1.combo, 1);
  // Antenne
  tasks[1].miniGame = "antenne"; tasks[1].kind = "courte"; tasks[1].stages = 1; me.x = tasks[1].x; me.y = tasks[1].y;
  started = startTask(game, me.id, tasks[1].id);
  assert.equal(started.challenge.type, "antenne");
  await sleep(500);
  assert.throws(() => completeTask(game, me.id, tasks[1].id,
    { attemptId: started.attemptId, value: (started.challenge.target + 50) % 101 }), /pas réussi/);
  started = startTask(game, me.id, tasks[1].id);
  await sleep(500);
  const r2 = completeTask(game, me.id, tasks[1].id,
    { attemptId: started.attemptId, value: started.challenge.target });
  assert.equal(r2.combo, 2, "enchaîner vite fait monter le combo");
  // Scan de patte : preuve trop courte refusée
  tasks[2].miniGame = "scan"; me.x = tasks[2].x; me.y = tasks[2].y;
  started = startTask(game, me.id, tasks[2].id);
  assert.equal(started.challenge.type, "scan");
  await sleep(500);
  assert.throws(() => completeTask(game, me.id, tasks[2].id,
    { attemptId: started.attemptId, heldMs: 300 }), /pas réussi/);
  const view = publicGame(game, me.id);
  assert.equal(view.yourCombo, 2);
  assert.equal(view.yourStats.tasks, 2);
  assert.equal(view.yourStats.comboBest, 2);
});

test("tension : monte en fin de partie et pendant un sabotage critique", () => {
  const game = createGame(room());
  assert.equal(tensionLevel(game).level, 0);
  game.taskProgress = Math.floor(game.totalTasks * 0.82);
  assert.ok(tensionLevel(game).level >= 2);
  game.taskProgress = game.totalTasks - 1;
  assert.equal(tensionLevel(game).level, 3);
  const game2 = createGame(room());
  game2.sabotage = { type: "reacteur", startedAt: Date.now(), endsAt: Date.now() + 45000, activePoints: {} };
  assert.equal(tensionLevel(game2).level, 3);
  const view = publicGame(game2, game2.players[0].id);
  assert.equal(view.tension.level, 3);
  assert.match(view.tension.label, /TENDUE/);
});

test("fin de partie : classement, MVP, rôles révélés, récompenses CATARIS/XP", () => {
  const game = createGame(room());
  assert.equal(endGameStats(game), null, "rien avant la fin");
  const me = goodPlayer(game);
  game.stats = { [me.id]: { tasks: 6, comboBest: 3, kills: 0, repairs: 2, reports: 1, correctVotes: 2, wrongVotes: 0 } };
  game.status = "finished"; game.winner = "good";
  const end = endGameStats(game);
  assert.equal(end.players.length, 10);
  assert.equal(end.mvpId, me.id);
  const mine = end.players.find(r => r.id === me.id);
  assert.equal(mine.role, game.roles[me.id].role);
  assert.ok(mine.cataris >= 20 && mine.xp >= 10);
  assert.ok(mine.score > 300);
  const view = publicGame(game, me.id);
  assert.equal(view.endStats.mvpId, me.id);
});

test("client : sprint endurance, tension, combo, fin détaillée, sons intacts", () => {
  const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
  for (const marker of [
    "sprintStamina", "stamina-bar", "SPRINT", "tensionHtml", "tension-banner",
    "COMBO x", "end-board", "MVP", "CATARIS", "heartbeat", "\"combo\"",
    "data-memo", "scan-pad", "antenna-needle", "memoire", "antenne",
    // Sons et musiques locaux toujours là
    "MUSIC_TRACKS", "setMusicTrack", "task-done", "victory", "defeat", "miaou", "meuh"
  ]) assert.ok(app.includes(marker) || css.includes(marker), marker + " manquant");
  assert.match(css, /\.tension-banner\.level-3\{/);
  assert.match(css, /\.stamina-bar\{/);
  assert.match(css, /\.end-board\{/);
  assert.equal(/intelligence artificielle|ChatGPT|\bClaude\b/i.test(app), false);
});

test("simulation tout-bots 9 cartes : parties terminées, deux camps, stats remplies", () => {
  const winners = { good: 0, evil: 0, neutral: 0 };
  let parties = 0;
  for (const map of MAP_NAMES) {
    for (let n = 0; n < 2; n++) {
      const game = createGame(room(map));
      let turns = 0;
      while (game.status === "playing" && turns < 1000) {
        // Temps compressé : chaque tour vaut 2,5 s de partie.
        for (const p of game.players) {
          if (p.killReadyAt) p.killReadyAt -= 2500;
          if (p.powerReadyAt) p.powerReadyAt -= 2500;
          if (p.sabotageReadyAt) p.sabotageReadyAt -= 2500;
          if (p.ventReadyAt) p.ventReadyAt -= 2500;
        }
        if (game.sabotage) game.sabotage.endsAt -= 2500;
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        const actions = botTurn(game);
        assert.equal(actions.some(a => a.type === "error"), false, "aucune erreur bot sur " + map);
        turns++;
      }
      assert.equal(game.status, "finished", map + " partie " + n + " terminée en " + turns + " tours");
      winners[game.winner]++;
      parties++;
      const end = endGameStats(game);
      assert.ok(end && end.players.length === 10 && end.mvpId, "stats de fin sur " + map);
    }
  }
  assert.equal(parties, 18);
  assert.ok(winners.good > 0, "les gentils gagnent parfois : " + JSON.stringify(winners));
  assert.ok(winners.evil > 0, "les méchants gagnent parfois : " + JSON.stringify(winners));
});
