import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const schema = readFileSync(new URL("../database/schema.sql", import.meta.url), "utf8");

const NEW_SKINS = [
  ["capitaine-pirate", "Capitaine pirate", "Épique", 4500, "pirate"],
  ["vampire-minuit", "Vampire de minuit", "Épique", 6000, "vampire"],
  ["ange-gardien", "Ange gardien", "Légendaire", 15000, "halo"],
  ["demon-gentil", "Démon gentil", "Épique", 5500, "devil"],
  ["roi-glaces", "Roi des glaces", "Légendaire", 18000, "icecrown"],
  ["pompier-hero", "Pompier héros", "Rare", 1500, "firehelmet"],
  ["policier-chat", "Policier chat", "Rare", 1800, "policecap"],
  ["docteur-miaou", "Docteur Miaou", "Rare", 1600, "medic"],
  ["cowboy-desert", "Cow-boy du désert", "Rare", 1400, "cowboy"],
  ["super-chat", "Super Chat", "Légendaire", 25000, "hero"],
  ["citrouille-halloween", "Citrouille d'Halloween", "Épique", 3500, "pumpkin"],
  ["pere-noel", "Père Noël", "Épique", 4000, "santa"],
  ["robot-cataris", "Robot Cataris", "Épique", 8000, "antenna"],
  ["ninja-dore", "Ninja doré", "Légendaire", 30000, "goldninja"],
  ["sirene-lagon", "Sirène du lagon", "Épique", 7000, "tiara"],
  ["fantome-brouillard", "Fantôme du brouillard", "Rare", 2200, "ghosthood"],
  ["licorne-arc-en-ciel", "Licorne arc-en-ciel", "Légendaire", 22000, "unicorn"],
  ["dino-jurassique", "Dino jurassique", "Épique", 6500, "dino"],
  ["abeille-miel", "Abeille miel", "Rare", 1100, "bee"],
  ["renard-feu", "Renard de feu", "Épique", 5000, "fox"],
];

function extractArray(name) {
  const m = new RegExp("const " + name + "\\s*=").exec(app);
  assert.ok(m, name + " introuvable");
  const start = m.index + m[0].length;
  const end = app.indexOf("];", start);
  return new Function("return " + app.slice(start, end + 1))();
}

test("20 nouveaux skins : boutique, achat, styles et base cohérents", () => {
  const shopSkins = extractArray("shopSkins");
  const shopItemIds = extractArray("shopItemIds");
  const skinIds = extractArray("SKIN_IDS");
  assert.equal(shopSkins.length, 44); // 22 existants + 20 nouveaux + Hades/Zeus divins
  assert.equal(shopItemIds.length, 44);
  assert.equal(skinIds.length, 44);
  assert.deepEqual(shopItemIds, skinIds);
  for (const [id, name, rarity, price, extra] of NEW_SKINS) {
    const i = skinIds.indexOf(id);
    assert.ok(i >= 22, id + " absent des ids");
    assert.deepEqual(shopSkins[i].slice(0, 3), [name, rarity, price], id + " boutique incohérente");
    assert.ok(shopSkins[i][3].length > 10, id + " sans description");
    // Style chat : couleurs + accessoire distinct.
    assert.match(app, new RegExp('"' + id + '":\\["#[0-9a-f]{6}","#[0-9a-f]{6}","' + extra + '"\\]'));
    // Base idempotente, achetable en boutique.
    assert.ok(schema.includes("('" + id + "','"), id + " absent de schema.sql");
    assert.ok(schema.includes(",'" + rarity + "'," + price + ","), id + " prix/rareté base incohérents");
  }
  assert.match(schema, /20 skins supplementaires/);
  assert.match(schema, /'skin',TRUE\)/);
  // Aucune mention d'IA dans les textes du jeu.
  assert.doesNotMatch(app, /chatgpt|intelligence artificielle|généré par/i);
});

test("aperçus : chaque nouvel accessoire se dessine vraiment", () => {
  const start = app.indexOf("function drawCatExtra");
  const end = app.indexOf("function drawCatAccessory");
  const drawCatExtra = new Function(app.slice(start, end) + "; return drawCatExtra;")();
  for (const [, , , , extra] of NEW_SKINS) {
    let calls = 0;
    const ctx = new Proxy({}, {
      get: (t, p) => (p in t ? t[p] : () => { calls++; }),
      set: (t, p, v) => { t[p] = v; return true; },
    });
    drawCatExtra(ctx, extra, "#ffd740");
    assert.ok(calls >= 4, extra + " ne dessine presque rien (" + calls + " appels)");
  }
});

/* --- Cohérence chat : chaque skin reste un chat reconnaissable --- */
function catModule() {
  const start = app.indexOf("const SKIN_IDS");
  const end = app.indexOf("function drawCow");
  return new Function(app.slice(start, end) +
    "; return {SKIN_IDS,SKIN_STYLES,skinStyle,drawCat,drawCatExtra,drawCatAccessory};")();
}
function recordingCtx() {
  const ops = [];
  const ctx = { ops };
  for (const m of ["save","restore","translate","rotate","scale","beginPath","closePath",
    "moveTo","lineTo","quadraticCurveTo","arc","ellipse","roundRect","fillRect","stroke","fill","clip","setLineDash"])
    ctx[m] = (...args) => ops.push({ op: m, args });
  const gradient={addColorStop(){}};
  ctx.createLinearGradient=()=>gradient;ctx.createRadialGradient=()=>gradient;
  return ctx;
}
const pointsOf = (ops) => ops.flatMap(({ op, args }) => {
  if (op === "moveTo" || op === "lineTo") return [[args[0], args[1]]];
  if (op === "quadraticCurveTo") return [[args[0], args[1]], [args[2], args[3]]];
  if (op === "arc" || op === "ellipse") return [[args[0] - args[2], args[1] - (args[3] ?? args[2])],
    [args[0] + args[2], args[1] + (args[3] ?? args[2])], [args[0], args[1]]];
  if (op === "roundRect" || op === "fillRect") return [[args[0], args[1]], [args[0] + args[2], args[1] + args[3]]];
  return [];
});
const near = (pts, x, y, tol = 0.6) => pts.filter(([px, py]) => Math.abs(px - x) <= tol && Math.abs(py - y) <= tol).length;

test("cohérence chat : oreilles, yeux, museau, queue et pattes visibles pour les 44 skins + passe + accessoires", () => {
  const { SKIN_IDS, skinStyle, drawCat } = catModule();
  const skinIds = [...SKIN_IDS];
  for (let n = 1; n <= 27; n++) skinIds.push("pass-free-" + n, "pass-premium-" + n);
  const accessories = [null, "accessoire-chapeau-melon", "accessoire-lunettes-etoile",
    "accessoire-couronne-papier", "pass-free-5", "pass-premium-27"];
  for (const skinId of skinIds) {
    const style = skinStyle(skinId, null);
    assert.ok(style, skinId + " sans style");
    for (const accessoryId of accessories) {
      const ctx = recordingCtx();
      drawCat(ctx, 0, 0, style[0], style[1], 0, false, { skinId, accessoryId });
      const pts = pointsOf(ctx.ops);
      const label = skinId + (accessoryId ? " + " + accessoryId : "");
      // Pointes d'oreilles de chat redessinées par-dessus le costume.
      assert.ok(near(pts, 16.5, -25) >= 1 && near(pts, -16.5, -25) >= 1, label + " : oreilles cachées");
      // Yeux redessinés (sauf œil droit sous le cache-œil du pirate).
      assert.ok(near(pts, -5, -1) >= 2, label + " : œil gauche caché");
      assert.ok(near(pts, 5, -1) >= (style[2] === "pirate" ? 1 : 2), label + " : œil droit caché");
      // Museau et moustaches, sauf masque ninja posé sur le museau.
      if (style[2] !== "mask" && style[2] !== "goldninja")
        assert.ok(near(pts, 11.5, 8.6) >= 1 && near(pts, -11.5, 8.6) >= 1, label + " : moustaches cachées");
      // Queue et pattes du chat toujours dessinées.
      assert.ok(near(pts, 25, -5) >= 1, label + " : queue absente");
      assert.ok(near(pts, 11, 17) >= 1 && near(pts, -11, 17) >= 1, label + " : pattes absentes");
    }
  }
});

test("cohérence chat : aucun accessoire flottant, décalé ou démesuré", () => {
  const { SKIN_STYLES, drawCatExtra, drawCatAccessory } = catModule();
  const extras = [...new Set(Object.values(SKIN_STYLES).map((s) => s[2]).concat(["star"]))];
  for (const extra of extras) {
    const ctx = recordingCtx();
    drawCatExtra(ctx, extra, "#ffd740");
    const pts = pointsOf(ctx.ops);
    assert.ok(ctx.ops.length >= 3 && pts.length >= 2, extra + " ne dessine presque rien");
    for (const [x, y] of pts) {
      assert.ok(x >= -30 && x <= 30, extra + " trop large en x=" + x);
      assert.ok(y >= -44 && y <= 20, extra + " hors zone en y=" + y);
    }
    // L'accessoire touche le chat (tête, joues, dos ou poitrine), il ne flotte pas.
    assert.ok(pts.some(([, y]) => y >= -20), extra + " flotte au-dessus du chat");
  }
  // Bijoux posés : front ou poitrine, jamais au-dessus de la tête.
  for (const extra of ["crystal", "gem", "shell", "star", "medal", "flask"]) {
    const ctx = recordingCtx();
    drawCatExtra(ctx, extra, "#ffd740");
    const centers = ctx.ops.filter((o) => o.op === "arc").map((o) => o.args[1]);
    assert.ok(centers.every((y) => y >= -16), extra + " flotte au-dessus de la tête");
  }
  // Corne de licorne posée sur le front, crête dino et oreilles renard entre les oreilles du chat.
  const uni = recordingCtx(); drawCatExtra(uni, "unicorn", "#ea80fc");
  assert.ok(near(pointsOf(uni.ops), -4, -17) >= 1 && near(pointsOf(uni.ops), 4, -17) >= 1,
    "corne de licorne non posée sur le front");
  for (const extra of ["fox", "dino"]) {
    const ctx = recordingCtx(); drawCatExtra(ctx, extra, "#ffd740");
    const maxX = Math.max(...pointsOf(ctx.ops).map(([x]) => Math.abs(x)));
    assert.ok(maxX <= 12.5, extra + " couvre les oreilles du chat (maxX=" + maxX + ")");
  }
  // Badge d'accessoire du passe sur la poitrine, pas flottant sur l'oreille.
  const badge = recordingCtx(); drawCatAccessory(badge, "pass-free-5");
  assert.ok(near(pointsOf(badge.ops), 0, 12) >= 1, "badge du passe non posé sur la poitrine");
  // Descriptions en costume de chat, pas en autre animal.
  assert.match(app, /Chapeau citrouille/);
  assert.doesNotMatch(app, /Tête citrouille|queue en flèche/);
  assert.doesNotMatch(schema, /Tête citrouille|queue en flèche/);
});
