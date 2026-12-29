// Boutique du jour 100 % automatique.
//
// La sélection est calculée à chaque requête à partir de la date du jour
// (Europe/Paris) et du catalogue existant : aucun cron, aucune ligne de base
// à mettre à jour, aucun redéploiement. Même jour = même vitrine pour tous
// les joueurs, même après un redémarrage du serveur ; à minuit (heure de
// Paris) la vitrine change toute seule.
//
// Principe : le catalogue éligible est rangé dans un ordre fixe équilibré
// (raretés et catégories mélangées, nouveautés réparties), puis chaque jour
// prend la fenêtre de 6 articles suivante. Deux jours de suite ne partagent
// donc aucun article tant que le catalogue compte au moins 12 articles.
// Les remises (-20 % / -30 % / -50 %) sont tirées avec une graine = date,
// donc identiques pour tout le monde le même jour.

export const DAILY_SHOP_TIME_ZONE = "Europe/Paris";
export const DAILY_SHOP_SIZE = 6;

// Skins récents mis en avant avec le badge « NOUVEAU » quand ils passent
// dans la vitrine (les 20 derniers skins ajoutés à la boutique).
export const DAILY_SHOP_NEW_IDS = new Set([
  "capitaine-pirate", "vampire-minuit", "ange-gardien", "demon-gentil",
  "roi-glaces", "pompier-hero", "policier-chat", "docteur-miaou",
  "cowboy-desert", "super-chat", "citrouille-halloween", "pere-noel",
  "robot-cataris", "ninja-dore", "sirene-lagon", "fantome-brouillard",
  "licorne-arc-en-ciel", "dino-jurassique", "abeille-miel", "renard-feu",
]);

const RARITY_CYCLE = ["Légendaire", "Épique", "Rare", "Épique"];

function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seedText) {
  let state = hashSeed(seedText) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(list, seedText) {
  const random = seededRandom(seedText);
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Date du jour à Paris, au format AAAA-MM-JJ.
export function parisDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DAILY_SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

// Décalage (en ms) entre Paris et UTC à l'instant donné.
function parisOffsetMs(date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DAILY_SHOP_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type) => Number(parts.find((part) => part.type === type).value);
  const asUtc = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// Prochain minuit à Paris (fin de la vitrine du jour), en Date UTC.
export function nextParisMidnight(date = new Date()) {
  const [year, month, day] = parisDateKey(date).split("-").map(Number);
  const midnightUtcGuess = Date.UTC(year, month - 1, day + 1, 0, 0, 0);
  // Deux passes pour être exact même les nuits de changement d'heure.
  let result = midnightUtcGuess - parisOffsetMs(new Date(midnightUtcGuess));
  result = midnightUtcGuess - parisOffsetMs(new Date(result));
  return new Date(result);
}

// Articles pouvant passer en vitrine : vendus en boutique, prix > 0.
// Les récompenses du passe de combat (is_available = FALSE, ids pass-*) et
// l'article gratuit n'y apparaissent jamais.
export function dailyShopEligible(items) {
  return (items || []).filter((item) => {
    if (!item || typeof item.id !== "string") return false;
    if (item.is_available === false || item.isAvailable === false) return false;
    if (item.id.startsWith("pass-")) return false;
    // Skins divins (Hades 50M, Zeus 700M) : prix de base exacts, jamais en promo.
    if (item.rarity === "Divine" || item.id === "hades" || item.id === "zeus") return false;
    const price = Number(item.price_cataris ?? item.priceCataris ?? item.price);
    return Number.isFinite(price) && price > 0;
  });
}

function interleaveNewAndOld(list) {
  const fresh = list.filter((item) => DAILY_SHOP_NEW_IDS.has(item.id));
  const older = list.filter((item) => !DAILY_SHOP_NEW_IDS.has(item.id));
  const result = [];
  while (fresh.length || older.length) {
    if (fresh.length) result.push(fresh.shift());
    if (older.length) result.push(older.shift());
  }
  return result;
}

// Ordre fixe équilibré du catalogue : skins en cycle de raretés
// (Légendaire, Épique, Rare, Épique…) avec nouveautés réparties, et un
// animal / accessoire / décoration glissé toutes les ~5 places.
export function dailyShopOrder(items) {
  const eligible = dailyShopEligible(items);
  const skins = eligible.filter((item) => (item.category || "skin") === "skin");
  const others = eligible.filter((item) => (item.category || "skin") !== "skin");

  const byRarity = new Map();
  for (const skin of skins) {
    const rarity = skin.rarity || "Rare";
    if (!byRarity.has(rarity)) byRarity.set(rarity, []);
    byRarity.get(rarity).push(skin);
  }
  for (const [rarity, list] of byRarity) {
    const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
    byRarity.set(rarity, interleaveNewAndOld(seededShuffle(sorted, "cat-killeur-daily-order-" + rarity)));
  }
  const skinOrder = [];
  let remaining = skins.length;
  let step = 0;
  while (remaining > 0) {
    const cycleQueues = RARITY_CYCLE.map((rarity) => byRarity.get(rarity)).filter((queue) => queue && queue.length);
    if (!cycleQueues.length) {
      // Raretés hors cycle (ou cycle épuisé) : on prend ce qui reste.
      for (const queue of byRarity.values()) {
        while (queue.length) {
          skinOrder.push(queue.shift());
          remaining--;
        }
      }
      break;
    }
    const queue = byRarity.get(RARITY_CYCLE[step % RARITY_CYCLE.length]);
    step++;
    if (queue && queue.length) {
      skinOrder.push(queue.shift());
      remaining--;
    }
  }

  const otherOrder = seededShuffle(
    [...others].sort((a, b) => a.id.localeCompare(b.id)),
    "cat-killeur-daily-order-others",
  );
  const order = [];
  let skinIndex = 0;
  let otherIndex = 0;
  while (skinIndex < skinOrder.length || otherIndex < otherOrder.length) {
    // Un article non-skin toutes les 5 places, tant qu'il en reste.
    if (otherIndex < otherOrder.length && order.length % 5 === 4) {
      order.push(otherOrder[otherIndex++]);
    } else if (skinIndex < skinOrder.length) {
      order.push(skinOrder[skinIndex++]);
    } else {
      order.push(otherOrder[otherIndex++]);
    }
  }
  return order;
}

function dayNumberFromKey(dateKey) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

export function dailyPromoPrice(price, discountPercent) {
  const original = Number(price);
  if (!Number.isFinite(original) || original <= 0) return 0;
  return Math.max(1, Math.round((original * (100 - discountPercent)) / 100));
}

// Vitrine du jour pour une date donnée. Purement calculée : appeler deux
// fois avec la même date et le même catalogue donne exactement le même
// résultat, sur n'importe quel serveur, sans rien stocker.
export function dailyShopSelection(items, date = new Date()) {
  const dateKey = parisDateKey(date);
  const order = dailyShopOrder(items);
  const endsAt = nextParisMidnight(date);
  if (!order.length) {
    return { date: dateKey, timeZone: DAILY_SHOP_TIME_ZONE, endsAt: endsAt.toISOString(), items: [] };
  }
  const size = Math.min(DAILY_SHOP_SIZE, order.length);
  const start = ((dayNumberFromKey(dateKey) * size) % order.length + order.length) % order.length;
  const windowItems = [];
  for (let i = 0; i < size; i++) windowItems.push(order[(start + i) % order.length]);

  // Remises du jour : une grosse (-50 %), deux moyennes (-30 %), le reste
  // à -20 %, réparties selon la graine du jour.
  const discounts = windowItems.map((_, index) => (index === 0 ? 50 : index <= 2 ? 30 : 20));
  const shuffledDiscounts = seededShuffle(discounts, "cat-killeur-daily-discounts-" + dateKey);
  const displayOrder = seededShuffle(
    windowItems.map((item, index) => ({ item, discountPercent: shuffledDiscounts[index] })),
    "cat-killeur-daily-display-" + dateKey,
  );

  return {
    date: dateKey,
    timeZone: DAILY_SHOP_TIME_ZONE,
    endsAt: endsAt.toISOString(),
    items: displayOrder.map(({ item, discountPercent }) => {
      const originalPrice = Number(item.price_cataris ?? item.priceCataris ?? item.price);
      return {
        ...item,
        price_cataris: originalPrice,
        originalPrice,
        discountPercent,
        promoPrice: dailyPromoPrice(originalPrice, discountPercent),
        isNew: DAILY_SHOP_NEW_IDS.has(item.id),
      };
    }),
  };
}

// Prix réellement payé aujourd'hui pour un article : prix promo s'il est
// dans la vitrine du jour, sinon prix normal. Le serveur décide, jamais le
// client.
export function dailyShopPriceFor(items, itemId, date = new Date()) {
  const selection = dailyShopSelection(items, date);
  const featured = selection.items.find((item) => item.id === itemId);
  if (featured) {
    return {
      price: featured.promoPrice,
      originalPrice: featured.originalPrice,
      discountPercent: featured.discountPercent,
      isDailyDeal: true,
    };
  }
  const item = (items || []).find((entry) => entry.id === itemId);
  const price = item ? Number(item.price_cataris ?? item.priceCataris ?? item.price) : NaN;
  return { price, originalPrice: price, discountPercent: 0, isDailyDeal: false };
}
