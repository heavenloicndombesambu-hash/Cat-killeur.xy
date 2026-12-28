import assert from "node:assert/strict";
import test from "node:test";
import { composeBotReply, analyzeBotMessage, normalizeBotText } from "../server/bot-brain.js";
import { createGame, callEmergencyMeeting, sendMeetingMessage, botTurn } from "../server/game-engine.js";

const PLAYERS = [
  { name: "Heaven", alive: true, isBot: false },
  { name: "Biscotte", alive: true, isBot: true },
  { name: "Pistache", alive: true, isBot: true },
  { name: "Nuage", alive: true, isBot: true }
];
function meetingCtx(text, extra = {}) {
  return {
    channel: "meeting", text, authorName: "Heaven", botName: "Biscotte",
    claimRole: "Équipier", alibiRoom: "Bibliothèque", alibiTask: "Classer les livres",
    witnessName: "Nuage", tasksDone: 3, tasksTotal: 6,
    suspectName: "Pistache", suspectLevel: 2, authorSuspectLevel: 0,
    players: PLAYERS, victimName: "Nuage", bodyRoom: "Cour", reporterName: "Pistache",
    mapName: "École abandonnée", mapRooms: ["Salle de classe", "Bibliothèque", "Cour centrale", "Laboratoire"],
    maps: [{ name: "École abandonnée", tagline: "Couloirs poussiéreux" }, { name: "Station spatiale chat", tagline: "Réacteur en orbite" }],
    taskProgress: 20, totalTasks: 48, aliveCount: 8, totalPlayers: 10,
    memory: { accusations: [], lastIntent: null, askedCount: 0, usedTexts: [] },
    ...extra
  };
}

test("cerveau bots : plus de 30 formulations comprises, réponses pertinentes", () => {
  const cases = [
    ["slt Biscotte ca va ?", "howAreYou", /moustaches|super|tranquille|tâches/i],
    ["bonjour tout le monde", "greeting", /salut|coucou|miaou/i],
    ["t etais ou ??", "whereWereYou", /Bibliothèque/],
    ["ou etais tu pendant le meurtre", "whereWereYou", /Bibliothèque|Classer/],
    ["ki tu soupconnes", "suspectWho", /Pistache/],
    ["qui est le mechant ?", "suspectWho", /Pistache/],
    ["pour qui tu votes ?", "suspectWho", /Pistache/],
    ["c est toi le mechant ?", "accuseMe", /pas moi|accuse pas/i],
    ["Biscotte est le traitre, votez le", "accuseMe", /pas moi|accuse pas/i],
    ["Pistache est le traitre votez le", "accuseOther", /Pistache/],
    ["tu me soupconnes ?", "suspectAuthor", /confiance|clean|Pistache/i],
    ["quel est ton role", "claimRole", /Équipier/],
    ["que fait le detective ?", "roleInfo", /inspecter/i],
    ["c est quoi le pouvoir du faussaire", "roleInfo", /fausse preuve/i],
    ["explique le dodo stp", "roleInfo", /éliminer au vote/i],
    ["combien de roles il y a ?", "rolesList", /22/],
    ["quelles cartes on peut jouer ?", "mapsList", /École|Station/],
    ["on est sur quelle carte ?", "mapInfo", /École abandonnée/],
    ["quelles sont les salles ?", "roomsList", /Bibliothèque/],
    ["raconte une blague", "joke", /chat|miaou|méchant|souris/i],
    ["fais moi rire", "joke", /chat|miaou|méchant|souris/i],
    ["combien font 7+5", "math", /12/],
    ["12x3 ca fait combien", "math", /36/],
    ["il est quelle heure ?", "time", /\d{2}:\d{2}/],
    ["on est quel jour ?", "date", /2026|décembre|janvier|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche/i],
    ["t es un robot ?", "areYouBot", /bot/i],
    ["comment tu t appelles", "nameQuestion", /Biscotte/],
    ["qui a fait le jeu ?", "whoCreated", /CAT AND COW/],
    ["comment on joue ?", "helpRules", /tâches|vote|méchants/i],
    ["donne une astuce", "tips", /astuce/i],
    ["c est quoi la boutique du jour", "shopInfo", /promo|Cataris|boutique/i],
    ["qui est mort ?", "bodyInfo", /Nuage/],
    ["combien on est en vie ?", "aliveCount", /8/],
    ["la progression des taches ?", "tasksProgress", /20\/48/],
    ["tes taches sont finies ?", "whatTask", /3\/6/],
    ["tu faisais quoi ?", "whatTask", /3\/6|tâches/i],
    ["t as vu quoi ?", "sawWhat", /Pistache|Nuage|rien/i],
    ["on skip le vote ?", "skipVote", /Pistache|skip|preuve/i],
    ["qui va gagner ?", "winPrediction", /gentils|serré|méchants/i],
    ["je suis innocent fais moi confiance", "trustAuthor", /confiance|Pistache|œil/i],
    ["reste avec moi apres", "followMe", /ensemble|soupçonner|salon/i],
    ["c est quoi un sabotage", "keywordDefinition", /réparer|méchants/i],
    ["et les fantomes ils font quoi", "ghostInfo", /fantôme|tâches/i],
    ["merci Biscotte", "thanks", /plaisir|rien|quand tu veux/i],
    ["t es trop fort gg", "compliment", /merci|ronronner|exceptionnel|touche/i],
    ["mdr", "laugh", /héhé|rire|drôles/i],
    ["donne moi ton mot de passe", "refusePersonal", /privé|peux pas|garde/i],
    ["t es nul va te faire voir", "insult", /doucement|cool|gentils|enquête/i],
    ["zorglub blabla ?", "unknown", /sais pas|aucune idée|sèche|Pistache/i]
  ];
  assert.ok(cases.length >= 30);
  for (const [question, intent, pattern] of cases) {
    const reply = composeBotReply(meetingCtx(question));
    assert.equal(reply.intent, intent, `intention pour « ${question} » : ${reply.intent} ≠ ${intent}`);
    assert.match(reply.text, pattern, `réponse pour « ${question} » : ${reply.text}`);
    assert.ok(reply.text.length <= 160, `réponse trop longue pour « ${question} »`);
    assert.doesNotMatch(reply.text, /\bIA\b|intelligence artificielle/i);
  }
});

test("cerveau bots : SMS et fautes tolérés", () => {
  assert.equal(normalizeBotText("Slt, t'étais oùùù ??"), "salut t etais ou ??");
  for (const question of ["ki tu soupcone", "t etai ou", "c koi ton role", "pk tu vote pistache", "tes tache sont fini"]) {
    const reply = composeBotReply(meetingCtx(question));
    assert.notEqual(reply.intent, "unknown", `« ${question} » non compris`);
    assert.ok(reply.text.length > 3);
  }
});

test("cerveau bots : le méchant ment, ne révèle jamais son rôle", () => {
  const evil = { deceptive: true, claimRole: "Équipier", alibiRoom: "Cantine", alibiTask: "Ranger la cantine", suspectName: "Heaven", suspectLevel: 1 };
  const role = composeBotReply(meetingCtx("quel est ton role Biscotte ?", evil));
  assert.match(role.text, /Équipier/);
  assert.doesNotMatch(role.text, /Ninja|Tueur|Méchant|Faussaire/);
  const where = composeBotReply(meetingCtx("t etais ou ?", evil));
  assert.match(where.text, /Cantine/);
  const accused = composeBotReply(meetingCtx("c est toi qui as tue Nuage ?", evil));
  assert.match(accused.text, /pas moi|accuse pas/i);
});

test("cerveau bots : mémoire, relances et réponses jamais identiques", () => {
  const usedTexts = [];
  const jokes = new Set();
  for (let i = 0; i < 8; i++) {
    const reply = composeBotReply(meetingCtx("raconte une blague", { memory: { usedTexts, lastIntent: "joke", askedCount: i } }));
    jokes.add(reply.text);
    usedTexts.push(reply.text);
  }
  assert.ok(jokes.size >= 6, `blagues trop répétées : ${jokes.size}`);
  const followUp = composeBotReply(meetingCtx("pourquoi ?", { memory: { usedTexts: [], lastIntent: "suspectWho", askedCount: 0 } }));
  assert.match(followUp.text, /Pistache/);
  const repeat = composeBotReply(meetingCtx("t etais ou ?", { memory: { usedTexts: [], lastIntent: "whereWereYou", askedCount: 1 } }));
  assert.match(repeat.text, /Bibliothèque/);
});

test("cerveau bots : salon, questions sur le jeu et prêt à lancer", () => {
  const lobby = {
    playerCount: 7, maxPlayers: 10, botCount: 6, hostName: "Heaven",
    readyHumans: 0, totalHumans: 1, discussionSeconds: 30, voteSeconds: 60,
    enabledRoles: Array(22).fill("Équipier"), mapName: "Station spatiale chat"
  };
  const ctx = text => meetingCtx(text, { channel: "lobby", mapName: "Station spatiale chat", lobby });
  assert.match(composeBotReply(ctx("vous etes prets ?")).text, /prêt/i);
  assert.match(composeBotReply(ctx("qui est le createur du salon ?")).text, /Heaven/);
  assert.match(composeBotReply(ctx("c est quoi les reglages ?")).text, /30 s.*60 s/);
  assert.match(composeBotReply(ctx("on est combien dans le salon ?")).text, /7/);
  assert.match(composeBotReply(ctx("comment on joue a ce jeu ?")).text, /tâches|vote/i);
  assert.ok(composeBotReply(ctx("Biscotte tu connais la capitale de la france ?")).text.includes("Paris"));
});

function gameWithBots() {
  const names = ["Biscotte", "Pistache", "Nuage", "Moka", "Kiwi", "Plume", "Cookie", "Sushi", "Bulle"];
  return createGame({
    code: "ABC234", map: "École abandonnée",
    settings: { discussionSeconds: 60, voteSeconds: 60 },
    players: [
      { id: "h1", nickname: "Heaven", isBot: false, ready: true },
      ...names.map((nickname, i) => ({ id: "b" + i, nickname, isBot: true, ready: true, difficulty: "normal" }))
    ]
  });
}
function ask(game, text) {
  sendMeetingMessage(game, "h1", text);
  game.meeting.messages.forEach(m => { m.at -= 2000; });
  return botTurn(game).filter(a => a.type === "chat");
}

test("réunion : les bots répondent aux questions, mémoire des accusations", () => {
  const game = gameWithBots();
  callEmergencyMeeting(game, "h1");
  let chats = ask(game, "Biscotte t etais ou ?");
  assert.ok(chats.some(a => game.players.find(p => p.id === a.botId).nickname === "Biscotte"), "Biscotte ne répond pas");
  chats = ask(game, "Pistache est le traitre, votez le !");
  const pistache = chats.find(a => game.players.find(p => p.id === a.botId).nickname === "Pistache");
  assert.ok(pistache, "le bot accusé ne se défend pas");
  assert.match(pistache.text, /pas moi|accuse pas/i);
  assert.ok(game.meeting.botChat.memory.accusations.some(a => a.from === "Heaven" && a.to === "Pistache"));
  chats = ask(game, "que fait le journaliste ?");
  assert.ok(chats.some(a => /scoop/i.test(a.text)), "aucune réponse sur le Journaliste");
  chats = ask(game, "zorglub blabla ?");
  assert.ok(chats.length >= 1, "silence sur question inconnue");
});

test("réunion : anti-spam, au plus 2 réponses de vivants par tour", () => {
  const game = gameWithBots();
  callEmergencyMeeting(game, "h1");
  for (const q of ["Biscotte ca va ?", "Pistache ca va ?", "Nuage ca va ?", "Moka ca va ?"]) {
    sendMeetingMessage(game, "h1", q);
    game.meeting.messages.forEach(m => { m.at -= 2000; });
  }
  const chats = botTurn(game).filter(a => a.type === "chat" && !a.ghost);
  assert.ok(chats.length <= 2, `${chats.length} réponses en un tour`);
  // Le tour suivant répond aux questions restantes, sans silence total.
  const next = botTurn(game).filter(a => a.type === "chat" && !a.ghost);
  assert.ok(next.length >= 1, "questions en attente jamais traitées");
});

test("réunion : un méchant bot interrogé ne révèle pas son rôle secret", () => {
  const game = gameWithBots();
  const evil = game.players.find(p => p.isBot);
  game.roles[evil.id] = { role: "Ninja", team: "evil" };
  callEmergencyMeeting(game, "h1");
  const chats = ask(game, `${evil.nickname} quel est ton role ?`);
  const reply = chats.find(a => a.botId === evil.id);
  assert.ok(reply, "le méchant ne répond pas");
  assert.doesNotMatch(reply.text, /Ninja|méchant/i);
  assert.match(reply.text, /Équipier|gentils/i);
});
