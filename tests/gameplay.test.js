import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  createGame, publicGame, movePlayer, startTask, completeTask, useVent,
  eliminatePlayer, startSabotage, repairSabotage, callEmergencyMeeting,
  botTurn, normalizeRoomSettings, TASK_MINI_GAMES, botEmergencyDecision,
  BOT_EMERGENCY_GRACE_TURNS, sabotageRepairPoints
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
  else if (ch.type === "memoire") proof.sequence = ch.sequence;
  else if (ch.type === "scan") proof.heldMs = 2400;
  else if (ch.type === "antenne") proof.value = ch.target;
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

test("9 mini-jeux de tâches : preuve serveur obligatoire et vérifiée", () => {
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
  assert.equal(game.taskProgress, 9);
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
  movePlayer(game, good.id, 370, 350); // arrêt doux devant la porte verrouillée
  assert.ok(good.x > 330 && good.x < 350, "bloqué devant la porte, x=" + good.x);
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
  viewer.x = view.emergencyButton.x; viewer.y = view.emergencyButton.y; // bouton central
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

test("urgences de bots : rares, vraie raison obligatoire, grâce et plafonds", () => {
  const game = createGame(room());
  const bot = game.players.find(p => p.isBot);
  const suspect = game.players.find(p => p.id !== bot.id);
  const victim = game.players.find(p => p.id !== bot.id && p.id !== suspect.id);
  for (const p of game.players) game.roles[p.id] = { role: "Équipier", team: "good" };
  game.roles[suspect.id] = { role: "Tueur classique", team: "evil" };
  bot.suspicion = { [suspect.id]: 6 }; // ex. inspection du Détective : suspect très fort
  // Jamais dès le début de partie, même avec un suspect très fort.
  game.turn = 0;
  assert.equal(botEmergencyDecision(game, bot.id), null);
  // Le joueur humain, lui, garde son urgence normale dès le début.
  const humanGame = createGame(room());
  assert.equal(callEmergencyMeeting(humanGame, humanGame.players[0].id).kind, "emergency");
  // Après la grâce de 40 s, la vraie raison est reconnue, probabilité faible.
  game.turn = BOT_EMERGENCY_GRACE_TURNS;
  game.botEmergencyReadyTurn = BOT_EMERGENCY_GRACE_TURNS;
  game.botEmergencyNextCheckTurn = BOT_EMERGENCY_GRACE_TURNS;
  const decision = botEmergencyDecision(game, bot.id);
  assert.equal(decision.reason, "suspect-tres-fort");
  assert.ok(decision.probability > 0 && decision.probability <= 0.45);
  // Élimination vue directement : raison prioritaire.
  game.events.push({ type: "elimination", playerId: suspect.id, targetId: victim.id, witnessIds: [bot.id], turn: game.turn, at: Date.now() });
  assert.equal(botEmergencyDecision(game, bot.id).reason, "elimination-vue");
  game.events.pop();
  // Un corps proche visible se signale : pas d'urgence.
  victim.alive = false; victim.x = bot.x + 40; victim.y = bot.y;
  game.bodies.push({ id: "body-pres", playerId: victim.id, reported: false, x: victim.x, y: victim.y, createdAt: Date.now() });
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.bodies.pop(); victim.alive = true;
  // Réglage du créateur : urgences désactivées = aucun bot n'appuie.
  game.settings = { ...game.settings, emergencyCount: 0 };
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.settings = { ...game.settings, emergencyCount: 2 };
  // Urgence déjà utilisée par ce bot au-delà du réglage.
  game.emergencyUsed[bot.id] = 2;
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.emergencyUsed[bot.id] = 0;
  // Au maximum une urgence de bot par partie, collectivement.
  game.botEmergencyCount = 1;
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.botEmergencyCount = 0;
  // Les méchants n'appuient jamais sur l'urgence.
  game.roles[bot.id] = { role: "Tueur classique", team: "evil" };
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.roles[bot.id] = { role: "Équipier", team: "good" };
  // Après une réunion, nouvelle grâce de 40 s avant toute urgence de bot.
  callEmergencyMeeting(game, game.players[0].id);
  game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0;
  botTurn(game); // résout la réunion
  assert.equal(game.meeting, null);
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.turn = game.botEmergencyReadyTurn - 1;
  game.botEmergencyNextCheckTurn = game.botEmergencyReadyTurn;
  assert.equal(botEmergencyDecision(game, bot.id), null);
  game.turn = game.botEmergencyReadyTurn;
  assert.ok(botEmergencyDecision(game, bot.id), "après la grâce, la raison redevient valable");
});

test("urgence de bot : sabotage critique ignoré seulement si personne ne répare", () => {
  const game = createGame(room());
  for (const p of game.players) game.roles[p.id] = { role: "Équipier", team: "good" };
  const evil = game.players[0];
  game.roles[evil.id] = { role: "Tueur classique", team: "evil" };
  game.turn = 40;
  game.botEmergencyReadyTurn = 16;
  game.botEmergencyNextCheckTurn = 16;
  game.sabotage = { type: "reacteur", startedAt: Date.now() - 20000, startedTurn: 32, endsAt: Date.now() + 15000, repaired: false, activePoints: {} };
  const points = sabotageRepairPoints(game, "reacteur");
  // Deux bots gentils plus proches des consoles (équipe de réparation, mais
  // trop loin pour réparer), le bot testé loin derrière : sabotage ignoré.
  const goodBots = game.players.filter(p => p.isBot && game.roles[p.id].team === "good");
  const bot = goodBots[goodBots.length - 1];
  for (const p of game.players) { p.x = 500; p.y = 650; }
  goodBots[0].x = points[0].x + 260; goodBots[0].y = points[0].y + 260;
  goodBots[1].x = points[1].x - 260; goodBots[1].y = points[1].y + 260;
  bot.x = 950; bot.y = 660;
  bot.suspicion = {};
  const decision = botEmergencyDecision(game, bot.id);
  assert.equal(decision?.reason, "sabotage-critique-ignore");
  // Si quelqu'un est au point de réparation, plus d'urgence : on répare.
  goodBots[0].x = points[0].x; goodBots[0].y = points[0].y;
  assert.equal(botEmergencyDecision(game, bot.id), null);
});

test("simulation tout-bots avec temps simulé : parties terminées, deux camps possibles", () => {
  const winners = new Set();
  let parties = 0, urgencesBots = 0;
  for (const map of ["École abandonnée", "Station spatiale chat"]) {
    for (let partie = 0; partie < 4; partie++) {
      parties++;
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
        urgencesBots += actions.filter(a => a.type === "emergency").length;
        assert.equal(actions.some(a => a.type === "error"), false, JSON.stringify(actions.find(a => a.type === "error")));
      }
      assert.equal(game.status, "finished", map + " partie " + partie);
      assert.ok((game.botEmergencyCount || 0) <= 1, "au plus une urgence de bot par partie");
      winners.add(game.winner);
    }
  }
  assert.ok(winners.size >= 1);
  // Anti-régression fréquence : les urgences de bots restent rares
  // (au plus ~1 par partie en moyenne, souvent 0).
  assert.ok(urgencesBots / parties <= 1, urgencesBots + " urgences de bots sur " + parties + " parties");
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
