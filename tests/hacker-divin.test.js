import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  createGame, publicGame, botTurn, botLevelProfile, BOT_DIFFICULTIES,
  eliminatePlayer, MAP_NAMES
} from "../server/game-engine.js";
import { dailyShopSelection, dailyShopPriceFor, dailyShopEligible } from "../server/daily-shop.js";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const server = readFileSync(new URL("../server/index.js", import.meta.url), "utf8");
const schema = readFileSync(new URL("../database/schema.sql", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");

function room(difficulty, map = "École abandonnée") {
  return {
    code: "HCK234", map,
    players: Array.from({ length: 10 }, (_, i) => ({
      id: "p" + i, nickname: "Joueur" + i, isBot: true, ready: true, difficulty
    }))
  };
}

test("niveaux Hacker et Divin : profils, choix créateur, lobby visible", () => {
  assert.ok(BOT_DIFFICULTIES.includes("hacker"));
  assert.ok(BOT_DIFFICULTIES.includes("divin"));
  const hacker = botLevelProfile("hacker"), divin = botLevelProfile("divin"), demon = botLevelProfile("demon");
  assert.ok(hacker.speed > demon.speed && hacker.perception > demon.perception);
  assert.ok(divin.speed > hacker.speed && divin.perception > hacker.perception);
  assert.ok(divin.cooldownFactor < hacker.cooldownFactor && hacker.cooldownFactor < 1);
  assert.ok(divin.skill > hacker.skill && hacker.skill > demon.skill);
  // Choix du créateur à la création + serveur qui accepte, niveau visible au lobby.
  assert.match(app, /value="hacker">💻 Hacker/);
  assert.match(app, /value="divin">👑 Divin/);
  assert.match(app, /BOT_LEVEL_LABELS/);
  assert.match(server, /"demon","hacker","divin"/);
  // Bots toujours marqués BOT, niveau public sans rôle secret.
  const game = createGame(room("divin"));
  const view = publicGame(game, game.players[0].id);
  assert.ok(view.players.every(p => p.botLevel === "divin"));
  assert.equal(JSON.stringify(view.players).includes("team"), false);
});

test("codes de triche : recharge réduite, portée, trace détectable", () => {
  for (const [difficulty, maxCooldown] of [["hacker", 16000], ["divin", 9000]]) {
    const game = createGame(room(difficulty));
    const evil = game.players.find(p => game.roles[p.id].team === "evil");
    game.roles[evil.id] = { role: "Tueur classique", team: "evil" };
    const target = game.players.find(p => game.roles[p.id].team === "good");
    evil.killReadyAt = 0;
    evil.x = target.x + 150; evil.y = target.y; // hors portée normale (125), dans la portée de triche
    const before = Date.now();
    const result = eliminatePlayer(game, evil.id, target.id);
    assert.ok(result.cooldownEndsAt - before <= maxCooldown,
      difficulty + " recharge " + (result.cooldownEndsAt - before));
    assert.ok(evil.cheatTraceUntil > Date.now(), difficulty + " laisse une trace");
    const witness = game.players.find(p => p.alive && p.id !== evil.id);
    witness.x = evil.x + 30; witness.y = evil.y;
    const seen = publicGame(game, witness.id).players.find(p => p.id === evil.id);
    assert.equal(seen.cheatTrace, true);
    assert.equal(seen.botLevel, difficulty);
  }
  // Un bot normal ne peut pas éliminer à 150 px.
  const normal = createGame(room("normal"));
  const evil = normal.players.find(p => normal.roles[p.id].team === "evil");
  normal.roles[evil.id] = { role: "Tueur classique", team: "evil" };
  const target = normal.players.find(p => normal.roles[p.id].team === "good");
  evil.killReadyAt = 0; evil.x = target.x + 150; evil.y = target.y;
  assert.throws(() => eliminatePlayer(normal, evil.id, target.id), /trop loin/);
});

test("skins divins Hadès 50M et Zeus 700M : prix exacts, jamais en promo", () => {
  assert.match(schema, /\('hades','Hadès','Divine',50000000,/);
  assert.match(schema, /\('zeus','Zeus','Divine',700000000,/);
  assert.match(app, /\["Hadès","Divine",50000000,/);
  assert.match(app, /\["Zeus","Divine",700000000,/);
  assert.match(app, /"hades":\["#[0-9a-f]{6}","#[0-9a-f]{6}","hades"\]/);
  assert.match(app, /"zeus":\["#[0-9a-f]{6}","#[0-9a-f]{6}","zeus"\]/);
  assert.match(app, /extra==="hades"/);
  assert.match(app, /extra==="zeus"/);
  assert.match(css, /\.skin-card\.divine-card/);
  const catalog = [
    { id: "hades", name: "Hadès", rarity: "Divine", price_cataris: 50000000, category: "skin", is_available: true },
    { id: "zeus", name: "Zeus", rarity: "Divine", price_cataris: 700000000, category: "skin", is_available: true },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: "skin-" + i, name: "Skin " + i, rarity: ["Rare", "Épique", "Légendaire"][i % 3],
      price_cataris: 500 + i * 100, category: "skin", is_available: true
    }))
  ];
  assert.equal(dailyShopEligible(catalog).some(i => i.id === "hades" || i.id === "zeus"), false);
  for (let day = 0; day < 60; day++) {
    const date = new Date(Date.UTC(2027, 0, 1 + day, 11, 0, 0));
    const selection = dailyShopSelection(catalog, date);
    assert.ok(selection.items.every(i => i.id !== "hades" && i.id !== "zeus"));
    assert.equal(dailyShopPriceFor(catalog, "hades", date).price, 50000000);
    assert.equal(dailyShopPriceFor(catalog, "zeus", date).price, 700000000);
  }
});

test("skins moins cartoon : ombrage, texture, aura divine, identité chat", () => {
  assert.match(app, /Ombrage semi-realiste/);
  assert.match(app, /texture de fourrure/);
  assert.match(app, /divineSkin/);
  assert.match(app, /createLinearGradient\(-18,-26,18,20\)/);
  assert.match(app, /drawCatIdentity/);
});

test("simulation bots Hacker et Divin : parties terminées sans erreur", () => {
  for (const difficulty of ["hacker", "divin"]) {
    const winners = { good: 0, evil: 0, neutral: 0 };
    let parties = 0, totalTurns = 0;
    for (const map of MAP_NAMES) {
      const game = createGame(room(difficulty, map));
      let turns = 0;
      while (game.status === "playing" && turns < 1000) {
        for (const p of game.players) {
          if (p.killReadyAt) p.killReadyAt -= 2500;
          if (p.powerReadyAt) p.powerReadyAt -= 2500;
          if (p.sabotageReadyAt) p.sabotageReadyAt -= 2500;
          if (p.ventReadyAt) p.ventReadyAt -= 2500;
        }
        if (game.sabotage) game.sabotage.endsAt -= 2500;
        if (game.meeting) { game.meeting.discussionEndsAt = 0; game.meeting.endsAt = 0; }
        const actions = botTurn(game);
        assert.equal(actions.some(a => a.type === "error"), false,
          difficulty + " erreur bot sur " + map);
        turns++;
      }
      assert.equal(game.status, "finished", difficulty + " " + map + " terminée en " + turns + " tours");
      winners[game.winner]++; parties++; totalTurns += turns;
    }
    console.log(`simulation ${difficulty} : ${parties} parties, moyenne ${Math.round(totalTurns / parties)} tours, gentils ${winners.good}, méchants ${winners.evil}, neutres ${winners.neutral}`);
    assert.equal(parties, 9);
  }
});
