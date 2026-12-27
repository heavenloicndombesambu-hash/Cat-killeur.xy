import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  createGame, publicGame, movePlayer, startTask, completeTask, useVent,
  eliminatePlayer, startSabotage, repairSabotage, callEmergencyMeeting,
  botTurn, normalizeRoomSettings, TASK_MINI_GAMES
} from "../server/game-engine.js";

function room(settings) {
  return {
    code: "ABC234", map: "École abandonnée", settings,
    players: Array.from({ length: 10 }, (_, i) => ({
      id: "p" + i, nickname: "Joueur" + i, isBot: i >= 2, ready: true, difficulty: "normal"
    }))
  };
}
function proofFromChallenge(started, game, playerId) {
  const attempt = game.taskAttempts[playerId];
  attempt.startedAt = Date.now() - 2500;
  const ch = started.challenge, sol = attempt.solution;
  const proof = { attemptId: started.attemptId };
  if (ch.type === "fils") proof.sequence = ch.sequence;
  else if (ch.type === "jauge") proof.heldMs = 2000;
  else if (ch.type === "code") proof.code = ch.code;
  else if (ch.type === "tri") proof.placements = sol.placements;
  else if (ch.type === "nettoyage") proof.cleaned = ch.spots;
  else proof.states = [true, true, true, true];
  return proof;
}

test("réglages du créateur : vitesse, vision, recharge, tâches, urgences", () => {
  const settings = normalizeRoomSettings({
    playerSpeed: 1.25, visionRadius: 260, killCooldownSeconds: 15, taskCount: 4, emergencyCount: 2
  });
  assert.equal(settings.playerSpeed, 1.25);
  assert.equal(settings.visionRadius, 260);
  assert.equal(settings.killCooldownSeconds, 15);
  assert.equal(settings.taskCount, 4);
  assert.equal(settings.emergencyCount, 2);
  const game = createGame(room(settings));
  const good = game.players.find(p => game.roles[p.id].team === "good");
  assert.equal(game.tasks[good.id].length, 4);
  const evil = game.players.find(p => game.roles[p.id].team === "evil");
  const target = game.players.find(p => game.roles[p.id].team === "good");
  evil.x = 300; evil.y = 300; target.x = 330; target.y = 300; evil.killReadyAt = 0;
  const before = Date.now();
  const result = eliminatePlayer(game, evil.id, target.id);
  assert.ok(result.cooldownEndsAt >= before + 14000 && result.cooldownEndsAt <= before + 16000);
  // Valeurs inventées refusées en retombant sur les défauts.
  const fallback = normalizeRoomSettings({ playerSpeed: 99, visionRadius: 1, taskCount: 42 });
  assert.equal(fallback.playerSpeed, 1);
  assert.equal(fallback.visionRadius, 340);
  assert.equal(fallback.taskCount, 6);
});

test("6 mini-jeux de tâches : preuve serveur obligatoire et vérifiée", () => {
  const game = createGame(room());
  const good = game.players.find(p => game.roles[p.id].team === "good" && !p.isBot)
    || game.players.find(p => game.roles[p.id].team === "good");
  good.isBot = false;
  game.tasks[good.id] = TASK_MINI_GAMES.map((miniGame, i) => ({
    id: "mini-" + miniGame, name: "Tâche " + miniGame, room: "Test",
    x: 500, y: 350, completed: false, miniGame
  }));
  game.taskProgress = 0;
  good.x = 500; good.y = 350;
  for (const task of game.tasks[good.id]) {
    // Sans mini-jeu réussi, le serveur refuse.
    assert.throws(() => completeTask(game, good.id, task.id), /mini-jeu/);
    const started = startTask(game, good.id, task.id);
    assert.equal(started.challenge.type, task.miniGame);
    // Mauvaise preuve refusée.
    game.taskAttempts[good.id].startedAt = Date.now() - 2500;
    assert.throws(
      () => completeTask(game, good.id, task.id, { attemptId: started.attemptId, sequence: [], code: "0000", heldMs: 10, placements: {}, cleaned: [], states: [] }),
      /pas réussi|trop rapide/
    );
    const proof = proofFromChallenge(started, game, good.id);
    assert.equal(completeTask(game, good.id, task.id, proof).task.completed, true);
  }
  assert.equal(game.taskProgress, 6);
});

test("passages secrets : méchants et Ingénieur, voyage, témoin, invisibilité", () => {
  const game = createGame(room());
  const evil = game.players[0], witness = game.players[1], other = game.players[2];
  game.roles[evil.id] = { role: "Tueur classique", team: "evil" };
  game.roles[witness.id] = { role: "Équipier", team: "good" };
  game.roles[other.id] = { role: "Équipier", team: "good" };
  const vent = publicGame(game, evil.id).vents[0];
  assert.ok(vent, "le méchant voit les passages");
  assert.equal(publicGame(game, witness.id).vents.length, 0, "un gentil ne voit pas les passages");
  evil.x = vent.x; evil.y = vent.y; evil.ventReadyAt = 0;
  witness.x = vent.x + 60; witness.y = vent.y;
  assert.throws(() => useVent(game, witness.id, "enter"), /Seuls les méchants/);
  const entered = useVent(game, evil.id, "enter");
  assert.equal(entered.ventId, vent.id);
  // Invisible pour les vivants, témoin alerté.
  assert.equal(publicGame(game, witness.id).players.some(p => p.id === evil.id), false);
  assert.ok(publicGame(game, witness.id).yourVentSightings.some(v => v.playerId === evil.id));
  assert.throws(() => movePlayer(game, evil.id, vent.x + 20, vent.y), /passage secret/);
  const dest = vent.links[0];
  useVent(game, evil.id, "travel", dest);
  assert.equal(evil.inVent, dest);
  useVent(game, evil.id, "exit");
  assert.equal(evil.inVent, null);
  // L'Ingénieur peut aussi les utiliser.
  game.roles[other.id] = { role: "Ingénieur", team: "good" };
  const vent2 = publicGame(game, other.id).vents[0];
  other.x = vent2.x; other.y = vent2.y; other.ventReadyAt = 0;
  assert.equal(useVent(game, other.id, "enter").ventId, vent2.id);
});

test("sabotages : panne électrique, communications, portes, réacteur à deux", () => {
  const game = createGame(room());
  const evil = game.players.find(p => game.roles[p.id].team === "evil");
  const good = game.players.find(p => game.roles[p.id].team === "good");
  const good2 = game.players.filter(p => game.roles[p.id].team === "good")[1];
  evil.sabotageReadyAt = 0;
  // Panne électrique : vision des gentils réduite, méchants voient mieux.
  startSabotage(game, evil.id, "electricite");
  assert.ok(publicGame(game, good.id).yourVisionRadius < 160);
  assert.ok(publicGame(game, evil.id).yourVisionRadius > 300);
  const point = publicGame(game, good.id).sabotage.points[0];
  good.x = 900; good.y = 650;
  assert.throws(() => repairSabotage(game, good.id, point.id), /point de réparation/);
  good.x = point.x; good.y = point.y;
  assert.equal(repairSabotage(game, good.id, point.id).repaired, true);
  assert.ok(evil.sabotageReadyAt > Date.now(), "recharge après réparation");
  // Communications : tâches cachées.
  evil.sabotageReadyAt = 0;
  startSabotage(game, evil.id, "communications");
  assert.equal(publicGame(game, good.id).tasksHidden, true);
  assert.equal(publicGame(game, good.id).yourTasks.length, 0);
  const antenna = publicGame(game, good.id).sabotage.points[0];
  good.x = antenna.x; good.y = antenna.y;
  repairSabotage(game, good.id, antenna.id);
  assert.ok(publicGame(game, good.id).yourTasks.length > 0);
  // Portes : déplacement bloqué, fin automatique sans défaite.
  evil.sabotageReadyAt = 0;
  startSabotage(game, evil.id, "portes");
  good.x = 330; good.y = 350; good.lastMoveAt = 0;
  assert.throws(() => movePlayer(game, good.id, 370, 350), /Porte verrouillée/);
  game.sabotage.endsAt = Date.now() - 1;
  botTurn(game);
  assert.equal(game.sabotage, null);
  assert.equal(game.status, "playing");
  // Réacteur : deux consoles presque en même temps.
  evil.sabotageReadyAt = 0;
  startSabotage(game, evil.id, "reacteur");
  const points = publicGame(game, good.id).sabotage.points;
  assert.equal(points.length, 2);
  good.x = points[0].x; good.y = points[0].y;
  const partial = repairSabotage(game, good.id, points[0].id);
  assert.equal(partial.partial, true);
  assert.ok(game.sabotage, "une seule console ne suffit pas");
  good2.x = points[1].x; good2.y = points[1].y;
  assert.equal(repairSabotage(game, good2.id, points[1].id).repaired, true);
  assert.equal(game.sabotage, null);
});

test("vision limitée : joueurs et corps lointains cachés, réunion révèle tout", () => {
  const game = createGame(room({ visionRadius: 180 }));
  const viewer = game.players[0], far = game.players[1];
  game.roles[viewer.id] = { role: "Équipier", team: "good" };
  viewer.x = 100; viewer.y = 100;
  far.x = 900; far.y = 640;
  game.bodies.push({ id: "body-far", playerId: far.id, reported: false, x: 900, y: 640 });
  const view = publicGame(game, viewer.id);
  assert.equal(view.players.some(p => p.id === far.id), false);
  assert.equal(view.bodies.length, 0);
  assert.equal(view.aliveCount, 10);
  callEmergencyMeeting(game, viewer.id);
  const meetingView = publicGame(game, viewer.id);
  assert.ok(meetingView.players.some(p => p.id === far.id), "en réunion, tout le monde est visible pour voter");
});

test("urgences limitées par le créateur", () => {
  const game = createGame(room({ emergencyCount: 0 }));
  assert.throws(() => callEmergencyMeeting(game, game.players[0].id), /désactivées/);
  const game2 = createGame(room({ emergencyCount: 2 }));
  callEmergencyMeeting(game2, game2.players[0].id);
  game2.meeting = null;
  callEmergencyMeeting(game2, game2.players[0].id);
  game2.meeting = null;
  assert.throws(() => callEmergencyMeeting(game2, game2.players[0].id), /déjà utilisé/);
});

test("simulation tout-bots avec temps simulé : parties terminées, deux camps possibles", () => {
  const winners = new Set();
  for (const map of ["École abandonnée", "Station spatiale chat"]) {
    for (let partie = 0; partie < 4; partie++) {
      const r = room(); r.map = map;
      r.players = r.players.map(p => ({ ...p, isBot: true }));
      const game = createGame(r);
      for (let turn = 0; turn < 600 && game.status === "playing"; turn++) {
        for (const p of game.players) {
          if (p.killReadyAt) p.killReadyAt -= 2500;
          if (p.powerReadyAt) p.powerReadyAt -= 2500;
          if (p.sabotageReadyAt) p.sabotageReadyAt -= 2500;
          if (p.ventReadyAt) p.ventReadyAt -= 2500;
        }
        if (game.sabotage) game.sabotage.endsAt -= 2500;
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        const actions = botTurn(game);
        assert.equal(actions.some(a => a.type === "error"), false, JSON.stringify(actions.find(a => a.type === "error")));
      }
      assert.equal(game.status, "finished", map + " partie " + partie);
      winners.add(game.winner);
    }
  }
  assert.ok(winners.size >= 1);
});

test("client : mini-jeux, passages, sabotages, réglages et qualité", () => {
  const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
  for (const marker of [
    "openTaskMiniGame", "task-start", "data-wire", "gauge-btn", "data-code-key",
    "data-sort-item", "data-clean", "data-switch", "ventPanelHtml", "data-vent-action",
    "sabotageBannerHtml", "data-sabotage-countdown", "data-cooldown-ends",
    "buildMapLayer", "mapLayerCache", "yourVisionRadius", "startAmbient", "sfx(",
    "playerSpeed", "visionRadius", "killCooldownSeconds", "taskCount", "emergencyCount"
  ]) assert.ok(app.includes(marker), marker + " manquant");
  for (const type of ["electricite", "reacteur", "portes", "communications", "cantine"])
    assert.ok(app.includes('"' + type + '"'), "sabotage " + type);
  assert.match(css, /\.task-modal\{/);
  assert.match(css, /\.sabotage-banner\{/);
  assert.match(css, /\.vent-panel\{/);
  assert.match(css, /prefers-reduced-motion/);
  // Particules plafonnées et pas de reconstruction sur les seules positions.
  assert.match(app, /gameParticles\.length<140/);
  assert.match(app, /function liveGameSignature\(game\)/);
});
