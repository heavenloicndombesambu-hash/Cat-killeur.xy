import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  dailyShopSelection,
  dailyShopPriceFor,
  dailyPromoPrice,
  parisDateKey,
  nextParisMidnight,
  DAILY_SHOP_NEW_IDS,
} from "../server/daily-shop.js";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const server = readFileSync(new URL("../server/index.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");

// Catalogue proche du vrai : 42 skins (dont les 20 nouveautés), animaux,
// accessoires, décorations, un article gratuit et des récompenses du passe.
function catalog() {
  const rarities = ["Rare", "Épique", "Légendaire"];
  const items = [];
  const newIds = [...DAILY_SHOP_NEW_IDS];
  for (let i = 0; i < 22; i++) {
    items.push({ id: "skin-ancien-" + i, name: "Skin ancien " + i, rarity: rarities[i % 3], price_cataris: 500 + i * 250, description: "Skin.", category: "skin", is_available: true });
  }
  newIds.forEach((id, i) => {
    items.push({ id, name: "Nouveauté " + i, rarity: rarities[(i + 1) % 3], price_cataris: 1000 + i * 300, description: "Skin récent.", category: "skin", is_available: true });
  });
  for (const category of ["pet", "accessory", "decoration"]) {
    for (let i = 0; i < 3; i++) {
      items.push({ id: category + "-" + i, name: category + " " + i, rarity: rarities[i], price_cataris: 400 + i * 700, description: "Objet.", category, is_available: true });
    }
  }
  items.push({ id: "dragon-jade", name: "Dragon de jade", rarity: "Légendaire", price_cataris: 0, description: "Gratuit.", category: "skin", is_available: true });
  for (let n = 1; n <= 27; n++) {
    items.push({ id: "pass-free-" + n, name: "Badge niveau " + n, rarity: "Rare", price_cataris: 0, description: "Passe.", category: "accessory", is_available: false });
    items.push({ id: "pass-premium-" + n, name: "Skin saisonnier " + n, rarity: "Légendaire", price_cataris: 0, description: "Passe.", category: "skin", is_available: false });
  }
  return items;
}

test("boutique du jour : même sélection le même jour, différente le lendemain", () => {
  const items = catalog();
  const morning = dailyShopSelection(items, new Date("2026-12-27T08:00:00Z")); // 9 h à Paris
  const evening = dailyShopSelection(items, new Date("2026-12-27T21:30:00Z")); // 22 h 30 à Paris
  assert.equal(morning.date, "2026-12-27");
  assert.deepEqual(evening, morning); // identique pour tous, toute la journée
  assert.equal(morning.items.length, 6);

  const tomorrow = dailyShopSelection(items, new Date("2026-12-28T08:00:00Z"));
  assert.equal(tomorrow.date, "2026-12-28");
  assert.notDeepEqual(
    tomorrow.items.map((item) => item.id),
    morning.items.map((item) => item.id),
  );
  // Aucun article commun deux jours de suite.
  const todayIds = new Set(morning.items.map((item) => item.id));
  assert.ok(tomorrow.items.every((item) => !todayIds.has(item.id)));
});

test("boutique du jour : rotation sans répétition d'un jour à l'autre sur 90 jours", () => {
  const items = catalog();
  let previous = null;
  const seenCategories = new Set();
  const seenRarities = new Set();
  let sawNew = false;
  for (let day = 0; day < 90; day++) {
    const date = new Date(Date.UTC(2027, 0, 1 + day, 11, 0, 0));
    const selection = dailyShopSelection(items, date);
    assert.equal(selection.items.length, 6);
    const ids = selection.items.map((item) => item.id);
    assert.equal(new Set(ids).size, 6, "doublon dans la vitrine");
    if (previous) {
      assert.ok(ids.every((id) => !previous.includes(id)), "répétition entre deux jours : " + selection.date);
    }
    previous = ids;
    for (const item of selection.items) {
      seenCategories.add(item.category);
      seenRarities.add(item.rarity);
      if (item.isNew) sawNew = true;
    }
  }
  // Rotation équilibrée : toutes les catégories et raretés passent en vitrine,
  // et les nouveautés sont mises en avant certains jours.
  assert.deepEqual([...seenCategories].sort(), ["accessory", "decoration", "pet", "skin"]);
  assert.deepEqual([...seenRarities].sort(), ["Légendaire", "Rare", "Épique"]);
  assert.ok(sawNew);
});

test("boutique du jour : promos -20 % / -30 % / -50 % et prix promo calculé", () => {
  const items = catalog();
  const selection = dailyShopSelection(items, new Date("2026-12-27T11:00:00Z"));
  const discounts = selection.items.map((item) => item.discountPercent).sort((a, b) => a - b);
  assert.deepEqual(discounts, [20, 20, 20, 30, 30, 50]);
  for (const item of selection.items) {
    assert.equal(item.promoPrice, dailyPromoPrice(item.originalPrice, item.discountPercent));
    assert.ok(item.promoPrice < item.originalPrice);
    assert.ok(item.promoPrice >= 1);
  }
  assert.equal(dailyPromoPrice(1000, 50), 500);
  assert.equal(dailyPromoPrice(207, 20), 166);
});

test("boutique du jour : le passe de combat et le gratuit ne sont jamais en promo", () => {
  const items = catalog();
  for (let day = 0; day < 60; day++) {
    const selection = dailyShopSelection(items, new Date(Date.UTC(2027, 2, 1 + day, 11, 0, 0)));
    for (const item of selection.items) {
      assert.ok(!item.id.startsWith("pass-"), item.id + " en vitrine");
      assert.ok(item.originalPrice > 0, item.id + " gratuit en vitrine");
      assert.notEqual(item.id, "dragon-jade");
    }
  }
  // Même si un article du passe était marqué disponible par erreur, il reste exclu.
  const rigged = catalog().map((item) => ({ ...item, is_available: true, price_cataris: item.price_cataris || 999 }));
  const selection = dailyShopSelection(rigged, new Date("2026-12-27T11:00:00Z"));
  assert.ok(selection.items.every((item) => !item.id.startsWith("pass-")));
});

test("boutique du jour : le serveur applique le prix promo à l'achat", () => {
  const items = catalog();
  const date = new Date("2026-12-27T11:00:00Z");
  const selection = dailyShopSelection(items, date);
  const featured = selection.items[0];
  const price = dailyShopPriceFor(items, featured.id, date);
  assert.equal(price.isDailyDeal, true);
  assert.equal(price.price, featured.promoPrice);
  assert.equal(price.originalPrice, featured.originalPrice);
  assert.equal(price.discountPercent, featured.discountPercent);

  const notFeatured = items.find((item) => item.price_cataris > 0 && !selection.items.some((entry) => entry.id === item.id));
  const normal = dailyShopPriceFor(items, notFeatured.id, date);
  assert.equal(normal.isDailyDeal, false);
  assert.equal(normal.price, notFeatured.price_cataris);
  assert.equal(normal.discountPercent, 0);

  // Le lendemain, l'ancien article en promo repasse au prix normal.
  const nextDay = dailyShopPriceFor(items, featured.id, new Date("2026-12-28T11:00:00Z"));
  assert.equal(nextDay.isDailyDeal, false);
  assert.equal(nextDay.price, featured.originalPrice);

  // Le handler d'achat utilise bien ce prix serveur (jamais celui du client).
  assert.match(server, /dailyShopPriceFor\(catalog\.rows/);
  assert.match(server, /const price=dailyPrice\.price/);
  assert.match(server, /pricePaid:adminInfinite\?0:price/);
});

test("boutique du jour : changement à minuit heure de Paris et compte à rebours", () => {
  // Hiver (UTC+1) : 23 h 30 UTC = déjà le lendemain à Paris.
  assert.equal(parisDateKey(new Date("2026-12-27T22:30:00Z")), "2026-12-27");
  assert.equal(parisDateKey(new Date("2026-12-27T23:30:00Z")), "2026-12-28");
  // Été (UTC+2).
  assert.equal(parisDateKey(new Date("2026-07-01T21:30:00Z")), "2026-07-01");
  assert.equal(parisDateKey(new Date("2026-07-01T22:30:00Z")), "2026-07-02");

  const winter = nextParisMidnight(new Date("2026-12-27T11:00:00Z"));
  assert.equal(winter.toISOString(), "2026-12-27T23:00:00.000Z"); // minuit Paris
  const summer = nextParisMidnight(new Date("2026-07-01T11:00:00Z"));
  assert.equal(summer.toISOString(), "2026-07-01T22:00:00.000Z");

  const selection = dailyShopSelection(catalog(), new Date("2026-12-27T11:00:00Z"));
  assert.equal(selection.endsAt, "2026-12-27T23:00:00.000Z");
  assert.equal(selection.timeZone, "Europe/Paris");

  // Interface : section en haut, compte à rebours, prix barré, déjà possédé.
  assert.match(app, /Boutique du jour/);
  assert.match(app, /daily-countdown/);
  assert.match(app, /Nouvelle sélection dans/);
  assert.match(app, /ACHETER EN PROMO/);
  assert.match(app, /DÉJÀ POSSÉDÉ ✓/);
  assert.match(app, /daily-old-price/);
  assert.match(styles, /\.daily-shop\{/);
  assert.match(styles, /\.daily-badge\{/);
  // La vitrine est avant le catalogue complet.
  assert.ok(app.indexOf('id="daily-shop"') < app.indexOf("Catalogue complet"));
});
