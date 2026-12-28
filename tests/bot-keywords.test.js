import assert from "node:assert/strict";
import test from "node:test";
import {
  BOT_KEYWORDS, analyzeBotMessage, analyzeBotStyle, composeBotReply, detectBotKeywords
} from "../server/bot-brain.js";
import { callEmergencyMeeting, createGame, sendMeetingMessage, botTurn } from "../server/game-engine.js";

const PLAYERS = [
  { name: "Heaven", alive: true, isBot: false },
  { name: "Biscotte", alive: true, isBot: true },
  { name: "Pistache", alive: true, isBot: true },
  { name: "Nuage", alive: false, isBot: true }
];
function ctx(text, extra = {}) {
  return {
    channel: "meeting", text, authorName: "Heaven", botName: "Biscotte",
    claimRole: "Équipier", alibiRoom: "Bibliothèque", alibiTask: "Classer les livres",
    tasksDone: 3, tasksTotal: 6, suspectName: "Pistache", suspectLevel: 2,
    players: PLAYERS, victimName: "Nuage", bodyRoom: "Cour", reporterName: "Pistache",
    deadNames: ["Nuage"], deadCount: 1,
    mapName: "École abandonnée", mapRooms: ["Bibliothèque", "Cour centrale"],
    taskProgress: 20, totalTasks: 48, aliveCount: 8, totalPlayers: 10,
    memory: { accusations: [], authorAccusations: [], authorMessages: [], usedTexts: [] },
    random: () => 0.42,
    ...extra
  };
}

test("mots-clés bots : lexique complet de déduction et abréviations", () => {
  const ids = new Set(BOT_KEYWORDS.map(entry => entry.id));
  for (const id of [
    "kill", "doubleKill", "tripleKill", "pentaKill", "sus", "hardSus", "softSus",
    "vent", "task", "report", "emergency", "impostor", "crewmate", "skip", "vote",
    "electrical", "sabotage", "admin", "cams", "reactor", "oxygen", "medbay",
    "body", "dead", "alibi", "safe", "selfReport", "stack", "camping", "clutch",
    "gg", "wp", "ez", "noob", "pro", "troll", "afk", "lag", "bug", "lobby",
    "code", "ready", "start", "stp", "svp", "pk", "pcq", "tkt", "jsp", "jpp",
    "mdr", "lol", "pt1", "wsh", "bg", "brb", "pls", "thx", "omg", "idk",
    "imp", "crew", "elec", "med", "secu", "rea", "oxy", "cam", "rep", "dbl", "trp", "penta"
  ]) assert.ok(ids.has(id), "mot-clé manquant : " + id);
  assert.deepEqual(
    detectBotKeywords("hard sus, vent, penta kill, elec, med, secu, rea, oxy, cam, rep, dbl, trp").map(entry => entry.id),
    ["hardSus", "vent", "pentaKill", "elec", "med", "secu", "rea", "oxy", "cam", "rep", "dbl", "trp"]
  );
});

test("mots-clés bots : définitions demandées, sens de Heaven-Loïc respecté", () => {
  const cases = [
    ["c est quoi kill ?", /tuer|éliminer/i],
    ["penta kill ca veut dire quoi ?", /gros enchaînement|triple kill/i],
    ["c est quoi sus ?", /suspect|louche/i],
    ["vent veut dire quoi ?", /passage secret/i],
    ["explique self report", /signale lui-même|paraître innocent/i],
    ["c est quoi stp ?", /s'il te plaît/i],
    ["pk ca veut dire quoi ?", /pourquoi/i],
    ["c est quoi afk ?", /absent/i],
    ["elec veut dire quoi ?", /électricité/i],
    ["c est quoi gg ?", /bien joué/i],
    ["idk ca veut dire quoi ?", /je sais pas/i]
  ];
  for (const [question, pattern] of cases) {
    const reply = composeBotReply(ctx(question));
    assert.equal(reply.intent, "keywordDefinition", question);
    assert.match(reply.text, pattern, question + " -> " + reply.text);
  }
});

test("mots-clés bots : réponses en contexte avec l'état réel", () => {
  const cases = [
    ["kill", "killInfo", /Nuage|dead|alibi/i],
    ["penta kill !!", "killInfo", /Nuage|dead|enchaînement|alibi/i],
    ["Pistache sus", "accuseOther", /Pistache/],
    ["Pistache vent", "accuseOther", /Pistache/],
    ["qui est sus ?", "suspectWho", /Pistache/],
    ["skip ?", "skipVote", /skip|Pistache/i],
    ["gg wp", "compliment", /merci|ronronner|exceptionnel|touche/i],
    ["body ou ?", "bodyInfo", /Nuage|Cour/],
    ["elec ou rea ?", "sabotageInfo", /électricité|réacteur|sabotage/i],
    ["self report ?", "selfReportInfo", /Pistache|self report|alibi/i],
    ["Pistache safe ?", "safeInfo", /Pistache|sus|alibi/i],
    ["on stack", "stackInfo", /stack|ensemble|témoins/i],
    ["afk brb", "absenceInfo", /AFK|brb|reviens/i],
    ["ca lag, bug", "techInfo", /recharge|rame|bloque/i],
    ["wsh bg", "greeting", /salut|coucou|miaou/i],
    ["thx", "thanks", /plaisir|rien|quand tu veux/i],
    ["jpp omg", "reaction", /jpp|respire|souffle|quoi|raconte/i]
  ];
  for (const [question, intent, pattern] of cases) {
    const reply = composeBotReply(ctx(question));
    assert.equal(reply.intent, intent, question + " -> " + reply.intent);
    assert.match(reply.text, pattern, question + " -> " + reply.text);
    assert.doesNotMatch(reply.text, /\bIA\b|intelligence artificielle/i);
  }
  const lobby = composeBotReply(ctx("code du salon ?", {
    channel: "lobby",
    lobby: { code: "ABC234", playerCount: 7, maxPlayers: 10, botCount: 6, readyHumans: 1, totalHumans: 1 }
  }));
  assert.match(lobby.text, /ABC234/);
});

test("bots naturels : adaptation au style de la personne", () => {
  assert.equal(analyzeBotStyle("wsh bg pk il est sus jsp").primary, "sms");
  assert.equal(analyzeBotStyle("Bonjour Biscotte, pourrais-tu me dire où tu étais pendant la partie ?").primary, "formal");
  assert.equal(analyzeBotStyle("mdr lol c'est trop drôle 😹").funny, true);
  assert.equal(analyzeBotStyle("MAIS C'EST INJUSTE !!!").primary, "angry");

  const sms = composeBotReply(ctx("wsh pk Pistache sus jsp stp", { random: () => 0.1 }));
  assert.equal(sms.style.primary, "sms");
  assert.match(sms.text, /sus|jsp|pk|tasks|body/);

  const formal = composeBotReply(ctx("Bonjour Biscotte, pourrais-tu me dire où tu étais pendant la partie ?", { random: () => 0.9 }));
  assert.equal(formal.style.primary, "formal");
  assert.match(formal.text, /^[A-ZÀ-Þ]/);
  assert.match(formal.text, /Bibliothèque/);

  const angry = composeBotReply(ctx("MAIS POURQUOI PERSONNE NE M'ÉCOUTE !!!", { random: () => 0.1 }));
  assert.equal(angry.style.primary, "angry");
  assert.match(angry.text, /calme|ok/i);
  assert.doesNotMatch(angry.text, /mdr|lol/i);

  const funny = composeBotReply(ctx("mdr lol qui est sus ?", { random: () => 0.1 }));
  assert.match(funny.text, /Pistache/);

  // Historique SMS du même joueur : le bot garde le même ton.
  const adapted = composeBotReply(ctx("et lui ?", {
    authorHistory: ["wsh pk il est sus", "jsp stp dis moi"],
    memory: { authorMessages: ["wsh pk il est sus", "jsp stp dis moi"], authorAccusations: [{ from: "Heaven", to: "Pistache" }], usedTexts: [] },
    random: () => 0.42
  }));
  assert.equal(adapted.style.sms, true);
});

test("bots naturels : mémoire des accusations et relance", () => {
  const reply = composeBotReply(ctx("pourquoi ?", {
    memory: {
      authorAccusations: [{ from: "Heaven", to: "Pistache" }],
      authorMessages: ["Pistache sus"], usedTexts: [], lastIntent: "accuseOther", askedCount: 0
    },
    random: () => 0.42
  }));
  assert.match(reply.text, /Pistache/);
  assert.match(reply.text, /sus|preuve|alibi/i);
  const analysis = analyzeBotMessage("Pistache a kill Nuage", { players: PLAYERS, authorName: "Heaven" });
  assert.equal(analysis.accusedName, "Pistache");
  const question = analyzeBotMessage("qui a kill Nuage ?", { players: PLAYERS, authorName: "Heaven" });
  assert.equal(question.accusedName, null);
});

test("réunion : les bots répondent aux mots-clés sans révéler de rôle", () => {
  const names = ["Biscotte", "Pistache", "Nuage", "Moka", "Kiwi", "Plume", "Cookie", "Sushi", "Bulle"];
  const game = createGame({
    code: "ABC234", map: "École abandonnée",
    settings: { discussionSeconds: 60, voteSeconds: 60 },
    players: [
      { id: "h1", nickname: "Heaven", isBot: false, ready: true },
      ...names.map((nickname, i) => ({ id: "b" + i, nickname, isBot: true, ready: true, difficulty: "normal" }))
    ]
  });
  const evil = game.players.find(player => player.isBot);
  game.roles[evil.id] = { role: "Ninja", team: "evil" };
  callEmergencyMeeting(game, "h1");
  const ask = text => {
    sendMeetingMessage(game, "h1", text);
    game.meeting.messages.forEach(message => { message.at -= 2000; });
    return botTurn(game).filter(action => action.type === "chat");
  };
  assert.ok(ask("qui est sus ?").length >= 1);
  assert.ok(ask("c est quoi penta kill ?").some(action => /enchaînement|triple/i.test(action.text)));
  assert.ok(ask("gg wp les bots").length >= 1);
  const roleReply = ask(evil.nickname + " t es impostor ?").find(action => action.botId === evil.id);
  assert.ok(roleReply, "le méchant ne répond pas");
  assert.doesNotMatch(roleReply.text, /Ninja/i);
});
