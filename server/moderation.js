// Modération du chat CAT KILLEUR : détection d'insultes et échelle de
// sanctions automatique. Les mots du jeu (kill, sus, impostor, vent, report,
// body, dead, troll, noob...) ne sont jamais des insultes à eux seuls.
// Demander la définition d'un mot ou le citer pour l'expliquer ne sanctionne
// pas non plus. Aucun service externe : tout est local côté serveur.

const STRONG_PHRASES = [
  "fils de pute", "fille de pute", "va te faire foutre", "ferme ta gueule",
  "ta gueule", "kill yourself", "go die", "va mourir", "suicide toi",
  "fuck you", "fuck off", "piece of shit", "sale pute", "sale salope",
  "sale connard", "sale con", "gros con", "grosse conne", "sale pd",
  "sale tapette"
];
const STRONG_WORDS = new Set([
  "connard", "connasse", "salope", "pute", "putain", "encule", "enculee",
  "batard", "batarde", "pd", "tapette", "faggot", "nigger", "nigga",
  "bitch", "asshole", "motherfucker", "dickhead", "wanker", "mongol", "trisomique"
]);
const MILD_WORDS = new Set([
  "idiot", "idiote", "debile", "imbecile", "cretin", "cretine", "stupide",
  "loser", "bouffon", "bouffonne", "minable", "pourri", "pourrie",
  "clochard", "clochardes", "bougre", "andouille", "abruti", "abrutie",
  "neuneu", "gogol", "boloss", "bolosse", "guignol", "pignouf"
]);
// Mots seulement insultants quand ils visent quelqu'un (« t'es nul »),
// pas quand on parle du jeu (« ce kill était nul », « je suis nul aux tasks »).
const DIRECTED_MILD = new Set(["nul", "nulle", "bete", "con", "conne", "merdeux", "merdeuse", "chiant", "chiante", "relou"]);
const GAME_WORDS = new Set([
  "kill", "killer", "sus", "impostor", "imposter", "imposteur", "vent",
  "report", "body", "dead", "task", "tasks", "skip", "vote", "troll",
  "noob", "pro", "gg", "wp", "ez", "afk", "crewmate", "crew", "imp",
  "sabotage", "emergency", "alibi", "safe", "clutch", "camping", "stack"
]);

function deobfuscate(text) {
  let t = String(text || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[̀-ͯ]/g, "");
  t = t
    .replace(/[@]/g, "a").replace(/[0]/g, "o").replace(/[1!|]/g, "i")
    .replace(/[3]/g, "e").replace(/[4]/g, "a").replace(/[5$]/g, "s")
    .replace(/[7]/g, "t").replace(/[*]/g, "")
    .replace(/['’`_-]/g, " ");
  // Lettres répétées pour contourner (« connnnard », « idiiooot »).
  t = t.replace(/([a-z])\1{2,}/g, "$1$1");
  return t.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}
function compact(text) {
  return deobfuscate(text).replace(/ /g, "").replace(/([a-z])\1+/g, "$1");
}
function fuzzyWord(token, word) {
  if (token === word) return true;
  if (word.length < 5 || token.length < 4 || token[0] !== word[0]) return false;
  if (Math.abs(token.length - word.length) > 1) return false;
  const rows = Array.from({ length: token.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= word.length; j++) rows[0][j] = j;
  for (let i = 1; i <= token.length; i++) {
    for (let j = 1; j <= word.length; j++) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (token[i - 1] === word[j - 1] ? 0 : 1)
      );
    }
  }
  return rows[token.length][word.length] <= 1;
}

export function detectInsult(text) {
  const raw = String(text || "");
  const normalized = deobfuscate(raw);
  const tokens = normalized.split(" ").filter(Boolean);
  const joined = compact(raw);
  // Contexte éducatif ou citation : « c'est quoi connard ? », « il m'a dit
  // idiot, je report » ne doivent pas sanctionner celui qui en parle.
  const educational = /(c est quoi|ca veut dire|que veut dire|signifie|definition|explique|il m a dit|elle m a dit|on m a dit|il a dit|elle a dit|je report|je signale|report pour insulte)/.test(normalized);
  if (educational) return { isInsult: false, severity: null, matched: [], normalized };
  const matched = [];
  let severity = null;
  const mark = (word, level) => {
    if (!matched.includes(word)) matched.push(word);
    if (level === "strong" || !severity) severity = level;
  };
  for (const phrase of STRONG_PHRASES) {
    if ((" " + normalized + " ").includes(" " + phrase + " ") || joined.includes(compact(phrase))) {
      mark(phrase, "strong");
    }
  }
  const directed = /(^| )(tu|toi|t es|tu es|vous|il|elle|lui|ce joueur|cette joueuse|biscotte|pistache)( |$)/.test(normalized)
    || tokens.length <= 4;
  for (const token of tokens) {
    if (GAME_WORDS.has(token)) continue;
    if (STRONG_WORDS.has(token)) mark(token, "strong");
    else if (MILD_WORDS.has(token)) mark(token, "mild");
    else if (DIRECTED_MILD.has(token) && directed && !/(je suis|j ai|ce kill|cette task|ma task|mon kill|la partie|le jeu)/.test(normalized)) mark(token, "mild");
    else {
      // Fautes simples : « idiote » sans e, « debille », « connar »...
      for (const word of STRONG_WORDS) if (fuzzyWord(token, word)) { mark(word, "strong"); break; }
      if (!matched.length) for (const word of MILD_WORDS) if (fuzzyWord(token, word)) { mark(word, "mild"); break; }
    }
  }
  // Lettres séparées ou collées : « s a l o p e », « connarddd » déjà réduit.
  if (!matched.length) {
    for (const word of STRONG_WORDS) {
      if (word.length >= 5 && joined.includes(compact(word))) { mark(word, "strong"); break; }
    }
  }
  return { isInsult: matched.length > 0, severity, matched, normalized };
}

// Échelle claire, comptée sur les signalements des 7 derniers jours :
// 1er = avertissement, 2e = avertissement fort, 3e = cellule 10 minutes,
// ensuite cellule 30 puis 60 minutes. Un admin reçoit les avertissements
// (visibles par l'autre admin) mais jamais de cellule automatique.
export const MODERATION_STRIKE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export function moderationSanction(strike, { isAdmin = false } = {}) {
  const count = Math.max(1, Number(strike) || 1);
  if (isAdmin) {
    return {
      strike: count,
      kind: count >= 3 ? "admin-warning-strong" : "admin-warning",
      cellMinutes: 0,
      label: count >= 3
        ? `Avertissement admin renforcé ${count} : les autres admins voient ce signalement`
        : `Avertissement admin ${count} : les autres admins voient ce signalement`
    };
  }
  if (count === 1) return { strike: count, kind: "warning", cellMinutes: 0, label: "Avertissement 1/3 : les insultes sont interdites" };
  if (count === 2) return { strike: count, kind: "warning-strong", cellMinutes: 0, label: "Avertissement fort 2/3 : la prochaine insulte = cellule 10 minutes" };
  const cellMinutes = count === 3 ? 10 : count === 4 ? 30 : 60;
  return { strike: count, kind: "cell", cellMinutes, label: `Cellule ${cellMinutes} minutes après ${count} insultes signalées` };
}

export function moderationWarningMessage(sanction, nickname) {
  if (!sanction) return "";
  if (sanction.kind === "cell") {
    return `🔒 ${nickname}, cellule ${sanction.cellMinutes} minutes pour insultes répétées. Reviens quand tu seras calme.`;
  }
  if (sanction.kind.startsWith("admin-warning")) {
    return `⚠️ ${nickname}, avertissement admin automatique : les insultes sont interdites, même pour un admin. Signalement envoyé à la modération.`;
  }
  return `⚠️ ${nickname}, ${sanction.label.toLocaleLowerCase("fr")}. Signalement envoyé à la modération.`;
}
