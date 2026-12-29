import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  createGame, publicGame, startTask, completeTask, botTurn, startSabotage,
  repairSabotage, callEmergencyMeeting, vote, resolveMeeting, useConsole,
  consolePoints, cameraPoints, adminPlanCounts, emergencyButtonPoint,
  normalizeRoomSettings, MAP_NAMES
} from "../server/game-engine.js";

function room(map = "Station spatiale chat", settings) {
  return {
    code: "MEC234", map, settings,
    players: Array.from({ length: 10 }, (_, i) => ({
      id: "p" + i, nickname: "Joueur" + i, isBot: true, ready: true, difficulty: "normal"
    }))
  };
}
function finishTask(game, player, task) {
  let result;
  do {
    player.x = task.x; player.y = task.y;
    const started = startTask(game, player.id, task.id);
    const attempt = game.taskAttempts[player.id];
    attempt.startedAt = Date.now() - 2500;
    const sol = attempt.solution, type = attempt.challenge.type;
    const proof = { attemptId: started.attemptId };
    if (type === "fils" || type === "memoire") proof.sequence = sol.sequence;
    else if (type === "jauge") proof.heldMs = 2000;
    else if (type === "scan") proof.heldMs = 2400;
    else if (type === "code") proof.code = sol.code;
    else if (type === "tri") proof.placements = sol.placements;
    else if (type === "nettoyage") proof.cleaned = sol.cleaned;
    else if (type === "antenne") proof.value = sol.target;
    else proof.states = sol.states;
    result = completeTask(game, player.id, task.id, proof);
  } while (!task.completed);
  return result;
}

test("tâches courtes, longues en 2 étapes et visuelles ; fausses tâches méchants", () => {
  const game = createGame(room());
  const good = game.players.find(p => game.roles[p.id].team === "good");
  const evil = game.players.find(p => game.roles[p.id].team === "evil");
  const kinds = game.tasks[good.id].map(t => t.kind);
  assert.ok(kinds.includes("courte") && kinds.includes("longue") && kinds.includes("visuelle"), kinds.join(","));
  const long = game.tasks[good.id].find(t => t.kind === "longue");
  assert.equal(long.stages, 2);
  const before = game.taskProgress;
  good.x = long.x; good.y = long.y;
  let started = startTask(game, good.id, long.id);
  game.taskAttempts[good.id].startedAt = Date.now() - 2500;
  const sol = game.taskAttempts[good.id].solution;
  const proof = { attemptId: started.attemptId, sequence: sol.sequence, heldMs: 2000, code: sol.code, placements: sol.placements, cleaned: sol.cleaned, value: sol.target, states: sol.states };
  const partial = completeTask(game, good.id, long.id, proof);
  assert.equal(partial.partial, true);
  assert.equal(game.taskProgress, before, "étape 1 d'une longue : pas encore de progrès");
  finishTask(game, good, long);
  assert.equal(game.taskProgress, before + 1);
  // Visuelle : les autres voient l'anneau pendant le scan
  const visual = game.tasks[good.id].find(t => t.kind === "visuelle" && !t.completed);
  good.x = visual.x; good.y = visual.y;
  startTask(game, good.id, visual.id);
  const witness = game.players.find(p => p.id !== good.id && p.alive);
  witness.x = good.x + 40; witness.y = good.y;
  assert.equal(publicGame(game, witness.id).players.find(p => p.id === good.id)?.visualTask, true);
  // Fausse tâche du méchant : aucun progrès
  assert.ok(game.tasks[evil.id].length > 0, "le méchant a une liste de tâches apparente");
  const fake = game.tasks[evil.id][0];
  const progressBeforeFake = game.taskProgress;
  const fakeResult = finishTask(game, evil, fake);
  assert.equal(fakeResult.fake, true);
  assert.equal(game.taskProgress, progressBeforeFake);
});

test("oxygène coupé : critique, 2 valves en même temps", () => {
  const game = createGame(room());
  const evil = game.players.find(p => game.roles[p.id].team === "evil");
  const goods = game.players.filter(p => game.roles[p.id].team === "good");
  evil.sabotageReadyAt = 0;
  const sab = startSabotage(game, evil.id, "oxygene");
  assert.equal(sab.critical, true);
  assert.equal(sab.points.length, 2);
  assert.throws(() => startSabotage(game, evil.id, "electricite"), /indisponible|recharge/);
  goods[0].x = sab.points[0].x; goods[0].y = sab.points[0].y;
  const partial = repairSabotage(game, goods[0].id, sab.points[0].id);
  assert.equal(partial.partial, true);
  assert.ok(game.sabotage, "une seule valve ne suffit pas");
  goods[1].x = sab.points[1].x; goods[1].y = sab.points[1].y;
  const done = repairSabotage(game, goods[1].id, sab.points[1].id);
  assert.equal(done.repaired, true);
  assert.equal(game.sabotage, null);
});

test("urgence seulement au bouton central, limite du créateur", () => {
  const game = createGame(room());
  const me = game.players[0];
  const btn = emergencyButtonPoint(game);
  me.x = 40; me.y = 40;
  assert.throws(() => callEmergencyMeeting(game, me.id), /bouton d'urgence central/);
  me.x = btn.x; me.y = btn.y;
  callEmergencyMeeting(game, me.id);
  assert.ok(game.meeting);
});

test("caméras en direct avec voyant rouge, plan admin sans pseudos, sur les 9 cartes", () => {
  for (const map of MAP_NAMES) {
    const game = createGame(room(map));
    const me = game.players[0];
    const consoles = consolePoints(game);
    assert.equal(consoles.length, 2, map);
    assert.ok(cameraPoints(game).length >= 5, map);
    const camConsole = consoles.find(c => c.kind === "cameras");
    me.x = camConsole.x; me.y = camConsole.y;
    const other = game.players[1];
    const cam = cameraPoints(game)[0];
    other.x = cam.x; other.y = cam.y;
    const result = useConsole(game, me.id, "cameras");
    assert.ok(result.feed.some(f => f.players.some(p => p.id === other.id)), map + " : joueur vu aux caméras");
    const view = publicGame(game, other.id);
    assert.ok(view.cameras.every(c => c.active), map + " : voyant rouge allumé");
    assert.equal(view.yourConsole, null, "seul celui qui regarde voit le flux");
    const adminConsole = consoles.find(c => c.kind === "admin");
    me.x = adminConsole.x; me.y = adminConsole.y;
    const admin = useConsole(game, me.id, "admin");
    const total = admin.counts.reduce((sum, r) => sum + r.alive, 0);
    assert.equal(total, game.players.filter(p => p.alive && !p.inVent).length, map);
    assert.ok(!JSON.stringify(admin.counts).includes(me.nickname), "aucun pseudo dans le plan admin");
    assert.throws(() => { me.x = 500; me.y = 350; useConsole(game, me.id, "cameras"); }, /Va à la console/);
  }
});

test("confirmer l'éjection : réglage du créateur, mystère si désactivé", () => {
  assert.equal(normalizeRoomSettings({}).confirmEject, true);
  assert.equal(normalizeRoomSettings({ confirmEject: 0 }).confirmEject, false);
  for (const confirmEject of [true, false]) {
    const game = createGame(room("École abandonnée", { confirmEject, discussionSeconds: 0 }));
    const btn = emergencyButtonPoint(game);
    const caller = game.players[0];
    caller.x = btn.x; caller.y = btn.y;
    callEmergencyMeeting(game, caller.id);
    const evil = game.players.find(p => game.roles[p.id].team === "evil");
    for (const p of game.players.filter(p => p.alive && p.id !== evil.id)) vote(game, p.id, evil.id);
    if (game.meeting) { vote(game, evil.id, "skip"); }
    if (game.meeting) resolveMeeting(game);
    assert.equal(game.lastMeetingResult.eliminatedId, evil.id);
    assert.equal(game.lastMeetingResult.wasEvil, confirmEject ? true : null);
  }
});

test("simulation tout-bots 9 cartes : parties terminées, consoles utilisées sans erreur", () => {
  let finished = 0, goodWins = 0, evilWins = 0, consoleUses = 0, errors = 0;
  for (const map of MAP_NAMES) {
    for (let i = 0; i < 4; i++) {
      const game = createGame(room(map));
      for (let turn = 0; turn < 1800 && game.status === "playing"; turn++) {
        game.turn = turn;
        // Rythme réel : un tour de bots = 2,5 s, les recharges avancent.
        for (const pl of game.players) {
          for (const k of ["killReadyAt", "sabotageReadyAt", "powerReadyAt", "ventReadyAt"])
            if (pl[k]) pl[k] -= 2500;
        }
        if (game.sabotage) game.sabotage.endsAt -= 2500;
        const actions = botTurn(game);
        consoleUses += actions.filter(a => a.type === "console").length;
        errors += actions.filter(a => a.type === "error").length;
        if (game.meeting) game.meeting.endsAt = Date.now() - 1;
      }
      if (game.status === "finished") {
        finished++;
        if (game.winner === "good") goodWins++;
        if (game.winner === "evil") evilWins++;
      }
    }
  }
  assert.equal(finished, 36, "toutes les parties se terminent");
  assert.ok(goodWins > 0 && evilWins > 0, `victoires des deux camps (${goodWins}/${evilWins})`);
  assert.equal(errors, 0);
  console.log(`simulation mécaniques : ${finished}/36 terminées, gentils ${goodWins}, méchants ${evilWins}, consoles bots ${consoleUses}`);
});

test("client : consoles, caméras, plan admin, bouton central, éjection, graphismes", () => {
  const client = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");
  for (const marker of ["CAMÉRAS DE SÉCURITÉ", "PLAN ADMIN", "data-game-console", "Bouton central",
    "CONFIRMER L'ÉJECTION", "Couper l'oxygène", "visuelle 👀", "On ne saura pas", "visualTask"])
    assert.ok(client.includes(marker), marker);
  for (const marker of [".console-panel", ".cam-grid", ".admin-grid", ".cam-dot"])
    assert.ok(css.includes(marker), marker);
  assert.ok(!/among us/i.test(client), "aucune mention copiée");
});
