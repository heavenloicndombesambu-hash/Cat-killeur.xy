// Règle des administrateurs par le code 7A3 (demande des créateurs) :
// seules 2 personnes peuvent être admin avec le code 7A3 dans leur pseudo.
// Une 3e personne qui met le code n'est pas admin et part en « cellule »
// pendant 2 heures (connexion et parties bloquées).
export const ADMIN_CODE_MAX = 2;
export const ADMIN_CODE_CELL_MS = 2 * 60 * 60 * 1000;
export const ADMIN_CODE_CELL_REASON = "Cellule : code 7A3 déjà utilisé par les 2 administrateurs.";

export function hasAdminCode(normalizedUsername, codeEnabled) {
  return Boolean(codeEnabled) && String(normalizedUsername || "").includes("7a3");
}

// Décide ce qui arrive à un compte qui présente (ou non) le code 7A3.
// - listed : pseudo exact de ADMIN_USERNAMES, admin sans utiliser de place 7A3.
// - panel : admin nommé depuis le panneau, protégé, sans place 7A3.
// - holder : déjà un des 2 admins du code, il garde sa place.
// - grant : une place est libre, il devient admin du code.
// - served : cellule déjà purgée pour ce pseudo exact, il joue normalement
//   (pas admin) sans repartir en cellule à chaque connexion.
// - cell : les 2 places sont prises, cellule de 2 heures.
// - none : pas de code (ou code désactivé), rien de spécial.
export function decideAdminCodeClaim({ codeEnabled, hasCode, listed, panelAdmin, isHolder, holders, cellServedForCurrent }) {
  if (listed) return "listed";
  if (panelAdmin) return "panel";
  if (!codeEnabled || !hasCode) return "none";
  if (isHolder) return "holder";
  if (holders < ADMIN_CODE_MAX) return "grant";
  if (cellServedForCurrent) return "served";
  return "cell";
}

export function cellRemainingText(cellUntil, now = new Date()) {
  const ms = new Date(cellUntil).getTime() - new Date(now).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "quelques instants";
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return minutes + " minute" + (minutes > 1 ? "s" : "");
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours + " h" + (rest ? " " + String(rest).padStart(2, "0") : "");
}

export function cellMessage(cellUntil, now = new Date()) {
  return "🔒 Cellule : les 2 places d'administrateur avec le code 7A3 sont déjà prises. "
    + "Ton compte est en cellule pendant 2 heures, tu pourras rejouer dans environ "
    + cellRemainingText(cellUntil, now) + ". Retirer 7A3 de ton pseudo ne raccourcit pas la cellule.";
}
