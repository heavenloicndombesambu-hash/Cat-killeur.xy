import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { detectInsult, moderationSanction, moderationWarningMessage } from "../server/moderation.js";
import { addModerationMeetingMessage, callEmergencyMeeting, createGame } from "../server/game-engine.js";

async function getFreePort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function startServer(t) {
  const port = await getFreePort();
  const child = spawn(process.execPath, ["server/index.js"], {
    env: { ...process.env, PORT: String(port), DATABASE_URL: "" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => output += chunk);
  child.stderr.on("data", chunk => output += chunk);
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) assert.fail("Serveur arrêté : " + output);
    try {
      const health = await fetch("http://127.0.0.1:" + port + "/health");
      if (health.ok) return "http://127.0.0.1:" + port;
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.fail("Serveur sans réponse : " + output);
}
const HEADERS = { "Content-Type": "application/json", "X-CK-Client": "1" };
async function postJson(base, path, body) {
  const response = await fetch(base + path, { method: "POST", headers: HEADERS, body: JSON.stringify(body ?? {}) });
  return { status: response.status, data: await response.json() };
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test("modération : détection FR/EN, contournements, aucun faux positif jeu", () => {
  for (const text of [
    "tu es un connard", "c0nn4rd", "s a l o p e", "fuck you", "ta gueule",
    "t es nul", "idi0t", "debille", "ferme ta gueule", "sale pute"
  ]) assert.equal(detectInsult(text).isInsult, true, text);
  for (const text of [
    "kill sus impostor vent report body dead troll noob gg wp",
    "ce kill etait nul", "content de jouer", "dispute entre chats",
    "je suis en retard", "c est quoi connard ?", "il m a dit idiot, je report",
    "merde j ai rate ma task", "pt1 jpp, penta kill de fou"
  ]) assert.equal(detectInsult(text).isInsult, false, text);
});

test("modération : échelle de sanctions joueur et admin", () => {
  assert.equal(moderationSanction(1).kind, "warning");
  assert.equal(moderationSanction(2).kind, "warning-strong");
  assert.deepEqual(
    [moderationSanction(3).kind, moderationSanction(3).cellMinutes],
    ["cell", 10]
  );
  assert.equal(moderationSanction(4).cellMinutes, 30);
  assert.equal(moderationSanction(5).cellMinutes, 60);
  for (let strike = 1; strike <= 5; strike++) {
    const sanction = moderationSanction(strike, { isAdmin: true });
    assert.equal(sanction.cellMinutes, 0, "un admin ne part jamais en cellule automatique");
    assert.match(sanction.label, /admin/i);
    assert.match(moderationWarningMessage(sanction, "Chef"), /admin/i);
  }
});

test("modération salon : report du bot, avertissements, cellule à la récidive", async t => {
  const base = await startServer(t);
  const created = await postJson(base, "/api/rooms", {
    nickname: "JoueurCalme", maxPlayers: 6, botCount: 3, map: "École abandonnée", visibility: "private"
  });
  assert.equal(created.status, 201);
  const code = created.data.room.code;
  const host = { playerId: created.data.playerId, playerToken: created.data.playerToken };

  // Les mots du jeu ne déclenchent rien.
  const gameWords = await postJson(base, "/api/rooms/" + code + "/chat", {
    ...host, text: "kill sus impostor vent report body dead gg"
  });
  assert.equal(gameWords.status, 201);
  assert.equal(gameWords.data.moderation, null);
  await wait(750);

  const first = await postJson(base, "/api/rooms/" + code + "/chat", {
    ...host, text: "tu es un idiot"
  });
  assert.equal(first.status, 201);
  assert.equal(first.data.moderation.strike, 1);
  assert.equal(first.data.moderation.sanctionKind, "warning");
  assert.ok(first.data.room.chatMessages.some(message =>
    message.isBot && /Report envoyé à la modération/.test(message.text) && /avertissement 1\/3/i.test(message.text)
  ), "le bot n'a pas signalé calmement dans le chat");
  await wait(750);

  const second = await postJson(base, "/api/rooms/" + code + "/chat", {
    ...host, text: "ta gueule"
  });
  assert.equal(second.data.moderation.strike, 2);
  assert.equal(second.data.moderation.sanctionKind, "warning-strong");
  await wait(750);

  const third = await postJson(base, "/api/rooms/" + code + "/chat", {
    ...host, text: "tu es un connard"
  });
  assert.equal(third.data.moderation.strike, 3);
  assert.equal(third.data.moderation.sanctionKind, "cell");
  assert.equal(third.data.moderation.cellMinutes, 10);
  assert.ok(!third.data.room.players.some(player => player.id === host.playerId),
    "le joueur en cellule doit quitter le salon");

  const rejoin = await postJson(base, "/api/rooms/" + code + "/join", { nickname: "JoueurCalme" });
  assert.equal(rejoin.status, 403);
  assert.match(rejoin.data.error, /cellule/i);
});

test("modération réunion et fantômes : report dans le bon canal", async t => {
  const base = await startServer(t);
  const created = await postJson(base, "/api/rooms", {
    nickname: "HoteReunion", maxPlayers: 6, botCount: 5, map: "École abandonnée", visibility: "private"
  });
  assert.equal(created.status, 201);
  const code = created.data.room.code;
  const host = { playerId: created.data.playerId, playerToken: created.data.playerToken };
  await postJson(base, "/api/rooms/" + code + "/ready", { ...host, ready: true });
  const started = await postJson(base, "/api/rooms/" + code + "/start", host);
  assert.equal(started.status, 201);
  const emergency = await postJson(base, "/api/rooms/" + code + "/game/emergency", host);
  assert.equal(emergency.status, 200);
  const insult = await postJson(base, "/api/rooms/" + code + "/game/chat", {
    ...host, text: "vous etes des idiots"
  });
  assert.equal(insult.status, 200);
  assert.equal(insult.data.result.moderation.strike, 1);
  assert.ok(insult.data.game.meeting.messages.some(message =>
    message.isBot && /Report envoyé à la modération/.test(message.text)
  ), "aucun report de bot en réunion");

  // Canal fantôme : le report reste chez les fantômes, dit par un bot mort.
  const names = ["Biscotte", "Pistache", "Nuage", "Moka", "Kiwi"];
  const game = createGame({
    code: "ABC234", map: "École abandonnée",
    players: [
      { id: "h1", nickname: "Heaven", isBot: false, ready: true },
      ...names.map((nickname, i) => ({ id: "b" + i, nickname, isBot: true, ready: true }))
    ]
  });
  game.players.find(player => player.id === "h1").alive = false;
  game.players.find(player => player.id === "b0").alive = false;
  callEmergencyMeeting(game, "b1");
  const ghostReport = addModerationMeetingMessage(game, "h1", "⚠️ Report envoyé à la modération pour insulte.");
  assert.equal(ghostReport.ghost, true);
  assert.equal(ghostReport.isBot, true);
  assert.equal(ghostReport.nickname, "Biscotte");
});

test("modération : journal base, panneau admin et alertes autres admins", async () => {
  const [server, client, schema] = await Promise.all([
    readFile("server/index.js", "utf8"),
    readFile("client/app.js", "utf8"),
    readFile("database/schema.sql", "utf8")
  ]);
  for (const marker of [
    "handleChatModeration", "chat_report", "auto_warn", "auto_cell",
    "account_warnings", "listModerationReports", "moderationAlerts",
    "playerIsAdminForModeration", "Report envoyé à la modération"
  ]) assert.ok(server.includes(marker), "marqueur modération serveur manquant : " + marker);
  for (const action of ["chat_report", "auto_warn", "auto_cell"]) {
    assert.ok(schema.includes("'" + action + "'"), "action base manquante : " + action);
  }
  assert.match(client, /Signalements de modération/);
  assert.match(client, /Signalement modération/);
  assert.match(client, /showModerationAlerts/);
});
