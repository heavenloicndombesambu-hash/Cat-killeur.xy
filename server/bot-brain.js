// Cerveau de conversation des bots CAT KILLEUR, 100 % local côté serveur.
// Aucun service externe, aucune clé, aucun coût : compréhension du français
// libre (fautes et langage SMS tolérés) par intentions, base de connaissances
// du jeu, et réponses composées depuis l'état réel de la partie ou du salon
// fourni par l'appelant (game-engine pour les réunions, index pour le salon).
// Les bots restent marqués BOT côté client et ne prétendent jamais être humains.
// Un gentil ne reçoit ici que des indices publics ; un méchant reçoit un faux
// alibi et un innocent à accuser, donc il ment comme un vrai imposteur.

const pickFrom = (values, random) => values[Math.floor(random() * values.length) % values.length];

// ---------- Normalisation : accents, SMS, fautes courantes ----------
const SMS_WORDS = Object.freeze({
  slt: "salut", bjr: "bonjour", bsr: "bonsoir", cc: "salut", coucouu: "coucou",
  pk: "pourquoi", pkoi: "pourquoi", pourkoi: "pourquoi", koi: "quoi", kwa: "quoi",
  ki: "qui", kan: "quand", qd: "quand", cb: "combien", kom: "comme",
  jsp: "je sais pas", jcp: "je sais pas", chpa: "je sais pas",
  tkt: "t inquiete", stp: "s il te plait", svp: "s il vous plait",
  bcp: "beaucoup", tjr: "toujours", tjrs: "toujours", avc: "avec", ds: "dans",
  ms: "mais", pr: "pour", ouai: "oui", oue: "oui", ouep: "oui", nn: "non",
  dac: "d accord", vasy: "vas y", relou: "louche", chelou: "louche",
  gg: "bien joue", wp: "bien joue", bg: "bien joue", ez: "facile",
  bravoo: "bravo", mercie: "merci", mrc: "merci", thx: "merci", pls: "s il te plait",
  pcq: "parce que", jpp: "je peux plus", pt1: "putain", wsh: "wesh",
  omg: "oh mon dieu", idk: "je sais pas", afk: "absent", brb: "je reviens",
  imp: "imposteur", crew: "equipier", elec: "electricite", med: "medical",
  secu: "securite", rea: "reacteur", oxy: "oxygene", cam: "camera",
  rep: "report", dbl: "double", trp: "triple", rdy: "pret",
  desolee: "desole", dsl: "desole", pardon2: "pardon",
  mechantt: "mechant", traitree: "traitre", soupconne: "soupconne", soupcone: "soupconne",
  etai: "etais", etait: "etait", fesais: "faisais", fessais: "faisais",
  tachee: "tache", rolee: "role", votte: "vote", killeur: "killeur",
  sa: "ca", sava: "ca va", cv: "ca va", koi2: "quoi"
});
function basicNormalizeBotText(text) {
  let t = String(text || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[̀-ͯ]/g, "");
  t = t.replace(/['’`]/g, " ").replace(/-/g, " ");
  // Lettres répétées (« saluttt », « nooon », « ouaisss ») réduites à une.
  t = t.replace(/([a-z])\1{2,}/g, "$1");
  return t.replace(/[^a-z0-9?+*/=. ]+/g, " ").replace(/\s+/g, " ").trim();
}
export function normalizeBotText(text) {
  const t = basicNormalizeBotText(text);
  const words = t.split(" ").filter(Boolean).map(word => SMS_WORDS[word] || word);
  return words.join(" ");
}
function levenshtein(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return rows[a.length][b.length];
}
// Mot présent dans le texte, avec tolérance aux fautes (distance d'édition).
function hasWord(normalized, words) {
  const tokens = normalized.split(" ");
  return words.some(word => {
    if (word.includes(" ")) return normalized.includes(word);
    if (tokens.includes(word)) return true;
    if (word.length < 5) return false;
    const maxDistance = word.length >= 8 ? 2 : 1;
    return tokens.some(token => token.length >= 4 && token[0] === word[0] && Math.abs(token.length - word.length) <= maxDistance && levenshtein(token, word) <= maxDistance);
  });
}
const has = (normalized, pattern) => pattern.test(normalized);

// ---------- Lexique de déduction, abréviations et langage SMS ----------
// Sens choisi par Heaven-Loïc : kill = tuer/éliminer, penta kill = gros
// enchaînement d'éliminations (comme un triple kill). Les bots comprennent
// ces mots, savent les expliquer et les réutilisent sans en abuser.
const KEYWORD_ROWS = [
  ["kill", "kill", ["kill", "kil", "kille", "killed", "tuer", "tue", "eliminer", "elimine"], "kill veut dire tuer ou éliminer un joueur dans la partie"],
  ["doubleKill", "double kill", ["double kill", "dbl kill", "doublekill"], "un double kill, c'est deux éliminations enchaînées très vite"],
  ["tripleKill", "triple kill", ["triple kill", "trp kill", "triplekill"], "un triple kill, c'est trois éliminations enchaînées très vite"],
  ["pentaKill", "penta kill", ["penta kill", "painta kill", "pentakill", "penta"], "un penta kill, c'est un gros enchaînement d'éliminations, comme un triple kill énorme"],
  ["hardSus", "hard sus", ["hard sus", "hardsus", "tres sus", "super sus"], "hard sus veut dire très suspect, avec de gros indices contre lui"],
  ["softSus", "soft sus", ["soft sus", "softsus", "un peu sus"], "soft sus veut dire un peu suspect, mais sans preuve solide"],
  ["sus", "sus", ["sus", "suss", "ssu", "suspect", "suspecte", "louche"], "sus veut dire suspect : on trouve ce joueur louche"],
  ["selfReport", "self report", ["self report", "selfreport", "self rep"], "un self report, c'est quand le méchant signale lui-même le corps de sa victime pour paraître innocent"],
  ["vent", "vent", ["vent", "vents", "vented", "venter", "vnt", "passage secret", "bouche"], "vent veut dire passage secret : les méchants et l'Ingénieur peuvent voyager dedans"],
  ["task", "task", ["task", "tasks", "tache", "taches"], "task veut dire tâche : les gentils doivent les finir pour gagner"],
  ["report", "report", ["report", "signaler", "signale", "signalement"], "report veut dire signaler un corps pour lancer une réunion"],
  ["emergency", "emergency", ["emergency", "urgence", "bouton urgence", "reunion urgence"], "emergency veut dire réunion d'urgence, lancée avec le bouton sans corps"],
  ["impostor", "impostor", ["impostor", "imposter", "imposteur", "mechant", "traitre"], "impostor veut dire méchant ou traître caché parmi les gentils"],
  ["crewmate", "crewmate", ["crewmate", "crew mate", "equipier", "coequipier", "gentil"], "crewmate veut dire coéquipier gentil qui fait ses tâches"],
  ["skip", "skip", ["skip", "passer le vote", "on passe", "skip vote"], "skip veut dire passer le vote sans éliminer personne"],
  ["vote", "vote", ["vote", "voter", "votez", "ejecter", "eliminer au vote"], "voter, c'est choisir qui on élimine pendant la réunion, ou skip si on n'est pas sûr"],
  ["electrical", "electrical", ["electrical", "electricite", "panne electrique", "lumiere"], "elec veut dire électricité : en panne électrique, les gentils voient beaucoup moins loin"],
  ["sabotage", "sabotage", ["sabotage", "sabotages", "saboter"], "un sabotage, c'est les méchants qui cassent un système et les gentils doivent réparer vite"],
  ["admin", "admin", ["admin", "plan admin", "salle admin"], "admin, dans le langage de déduction, c'est le plan ou la salle qui aide à voir où sont les joueurs ; ici, le panneau admin est réservé aux administrateurs"],
  ["cams", "cams", ["cams", "cameras", "camera"], "cams veut dire caméras de surveillance ; dans CAT KILLEUR, il n'y a pas encore de caméras utilisables, la mini-carte aide à se repérer"],
  ["reactor", "reactor", ["reactor", "reacteur"], "réa veut dire réacteur : en sabotage critique, il faut activer les deux consoles presque en même temps"],
  ["oxygen", "O2", ["o2", "oxygen", "oxygene"], "O2 ou oxy veut dire oxygène, un système vital à réparer quand il est saboté"],
  ["medbay", "medbay", ["medbay", "med bay", "medical", "scan", "scanner"], "medbay ou med veut dire salle médicale, là où on fait un scan pour prouver qu'on est gentil"],
  ["body", "body", ["body", "corps", "cadavre"], "body veut dire corps d'un joueur éliminé, à signaler avec report"],
  ["dead", "dead", ["dead", "mort", "morte", "decede"], "dead veut dire mort : le joueur devient un fantôme et finit ses tâches"],
  ["alibi", "alibi", ["alibi", "ou etais tu", "t etais ou"], "un alibi, c'est où tu étais et ce que tu faisais quand le corps est tombé"],
  ["safe", "safe", ["safe", "clean", "innocent", "innocente"], "safe veut dire innocent ou sans danger, on peut lui faire confiance"],
  ["stack", "stack", ["stack", "stackes", "groupes", "tous ensemble", "tas de joueurs"], "stack veut dire que plusieurs joueurs sont groupés au même endroit, pratique pour se surveiller"],
  ["camping", "camping", ["camping", "camper", "campe", "attend devant"], "camping veut dire attendre caché au même endroit, par exemple près d'une tâche ou d'un corps, c'est souvent sus"],
  ["clutch", "clutch", ["clutch", "clutche", "sauve la partie"], "clutch veut dire sauver la partie au dernier moment, quand tout semblait perdu"],
  ["gg", "gg", ["gg"], "gg veut dire bien joué, on le dit après une belle action ou une partie"],
  ["wp", "wp", ["wp", "well played"], "wp veut dire bien joué, comme gg"],
  ["ez", "ez", ["ez", "easy", "facile"], "ez veut dire facile, on le dit quand on gagne sans trop forcer"],
  ["noob", "noob", ["noob", "noub", "debutant"], "noob veut dire débutant ; on peut le dire en rigolant, mais pas pour blesser"],
  ["pro", "pro", ["pro", "professionnel", "tres fort"], "pro veut dire très fort au jeu, comme un professionnel"],
  ["troll", "troll", ["troll", "troller", "embete les autres"], "un troll embête les autres exprès au lieu de jouer sérieusement"],
  ["afk", "AFK", ["afk", "absent", "absente", "bouge pas"], "AFK veut dire absent du clavier ou du téléphone : le joueur ne bouge plus"],
  ["lag", "lag", ["lag", "rame", "ca rame", "connexion lente"], "lag veut dire que le jeu rame ou que la connexion est lente"],
  ["bug", "bug", ["bug", "bogue", "ca marche pas", "glitch"], "un bug, c'est un problème dans le jeu qui ne devrait pas arriver"],
  ["lobby", "lobby", ["lobby", "salon", "salle d attente"], "lobby veut dire salon d'attente avant de lancer la partie"],
  ["code", "code", ["code", "code du salon", "code salon"], "le code du salon sert à inviter tes copains dans la même partie"],
  ["ready", "ready", ["ready", "rdy", "pret", "prets", "prete"], "ready veut dire prêt à lancer la partie"],
  ["start", "start", ["start", "lancer", "commencer", "go"], "start veut dire lancer ou commencer la partie"],
  ["stp", "stp", ["stp", "s il te plait"], "stp veut dire s'il te plaît"],
  ["svp", "svp", ["svp", "s il vous plait"], "svp veut dire s'il vous plaît"],
  ["pk", "pk", ["pk", "pkoi", "pourquoi"], "pk veut dire pourquoi"],
  ["pcq", "pcq", ["pcq", "parce que"], "pcq veut dire parce que"],
  ["tkt", "tkt", ["tkt", "t inquiete"], "tkt veut dire t'inquiète, pas de souci"],
  ["jsp", "jsp", ["jsp", "jcp", "je sais pas"], "jsp veut dire je sais pas"],
  ["jpp", "jpp", ["jpp", "je peux plus", "j en peux plus"], "jpp veut dire je peux plus, quand on est débordé ou mort de rire"],
  ["mdr", "mdr", ["mdr", "ptdr"], "mdr veut dire mort de rire"],
  ["lol", "lol", ["lol"], "lol veut dire que ça fait rire, comme mdr"],
  ["pt1", "pt1", ["pt1", "putain"], "pt1 est un juron en SMS ; on évite de l'utiliser contre quelqu'un"],
  ["wsh", "wsh", ["wsh", "wesh"], "wsh veut dire wesh, un salut familier"],
  ["bg", "bg", ["bg", "beau gosse"], "bg veut dire beau gosse, ou bien joué entre copains"],
  ["brb", "brb", ["brb", "je reviens"], "brb veut dire je reviens tout de suite"],
  ["pls", "pls", ["pls", "please"], "pls veut dire s'il te plaît en anglais"],
  ["thx", "thx", ["thx", "thanks", "merci"], "thx veut dire merci en anglais"],
  ["omg", "omg", ["omg", "oh mon dieu"], "omg veut dire oh mon dieu, quand on est surpris"],
  ["idk", "idk", ["idk", "i dont know"], "idk veut dire je sais pas en anglais, comme jsp"],
  ["imp", "imp", ["imp"], "imp veut dire impostor, le méchant caché"],
  ["crew", "crew", ["crew"], "crew veut dire les coéquipiers gentils"],
  ["elec", "elec", ["elec"], "elec veut dire électricité : en panne électrique, les gentils voient beaucoup moins loin"],
  ["med", "med", ["med"], "med veut dire salle médicale, là où on fait un scan"],
  ["secu", "secu", ["secu", "securite"], "secu veut dire sécurité, la salle des caméras dans le langage de déduction"],
  ["rea", "rea", ["rea"], "rea veut dire réacteur : il faut activer les deux consoles presque en même temps"],
  ["oxy", "oxy", ["oxy"], "oxy veut dire oxygène, un système vital à réparer"],
  ["cam", "cam", ["cam"], "cam veut dire caméra de surveillance ; dans CAT KILLEUR, il n'y a pas encore de caméras utilisables"],
  ["rep", "rep", ["rep"], "rep veut dire report, signaler un corps"],
  ["dbl", "dbl", ["dbl", "double"], "dbl veut dire double, par exemple double kill"],
  ["trp", "trp", ["trp", "triple"], "trp veut dire triple, par exemple triple kill"],
  ["penta", "penta", ["penta"], "penta tout seul parle d'un gros enchaînement, comme penta kill"]
];
export const BOT_KEYWORDS = Object.freeze(KEYWORD_ROWS.map(([id, label, aliases, meaning]) => Object.freeze({ id, label, aliases: Object.freeze(aliases), meaning })));
export const BOT_ABBREVIATIONS = Object.freeze(BOT_KEYWORDS.filter(entry => entry.label.length <= 12 && /^[a-z0-9 /]+$/i.test(entry.label)));
const KEYWORD_ALIASES = BOT_KEYWORDS
  .flatMap(entry => entry.aliases.map(alias => ({ entry, alias })))
  .sort((a, b) => b.alias.length - a.alias.length);
export function detectBotKeywords(text) {
  const normalized = basicNormalizeBotText(text);
  const tokens = normalized.split(" ").filter(Boolean);
  const found = [];
  const usedRanges = [];
  const consider = ({ entry, alias }, fuzzyPass) => {
    if (found.some(item => item.id === entry.id)) return;
    let start = -1;
    if (!fuzzyPass && alias.includes(" ")) {
      const index = (" " + normalized + " ").indexOf(" " + alias + " ");
      if (index >= 0) start = index;
    } else if (!fuzzyPass && tokens.includes(alias)) {
      start = (" " + normalized + " ").indexOf(" " + alias + " ");
    } else if (fuzzyPass && alias.length >= 5 && !alias.includes(" ")) {
      const fuzzy = tokens.find(token => token.length >= 4 && token[0] === alias[0] && Math.abs(token.length - alias.length) <= 1 && levenshtein(token, alias) <= 1);
      if (fuzzy) start = (" " + normalized + " ").indexOf(" " + fuzzy + " ");
    }
    if (start < 0) return;
    const end = start + alias.length;
    if (usedRanges.some(([from, to]) => start < to && end > from)) return;
    usedRanges.push([start, end]);
    found.push({ ...entry, matched: alias, _start: start });
  };
  for (const item of KEYWORD_ALIASES) consider(item, false);
  for (const item of KEYWORD_ALIASES) consider(item, true);
  return found.sort((a, b) => a._start - b._start).map(({ _start, ...entry }) => entry);
}

// Style de la personne qui parle : SMS, phrases complètes, drôle, énervée.
// L'historique récent du même joueur compte aussi, pour s'adapter à lui.
const SMS_STYLE_TOKENS = new Set(["stp", "svp", "pk", "pcq", "tkt", "jsp", "jpp", "mdr", "lol", "pt1", "wsh", "bg", "gg", "wp", "ez", "afk", "brb", "pls", "thx", "omg", "idk", "sus", "imp", "crew", "elec", "med", "secu", "rea", "oxy", "cam", "vent", "task", "rep", "skip", "kill", "dbl", "trp", "penta", "slt", "cc", "koi", "ki", "kan", "cb", "bcp", "tjr", "avc", "ds", "ms", "pr", "nn", "dac", "vasy", "mrc", "dsl", "sa", "cv", "rdy", "noob"]);
export function analyzeBotStyle(text, history = []) {
  const samples = [...(Array.isArray(history) ? history.slice(-4) : []), String(text || "")].filter(Boolean);
  const joined = samples.join(" ");
  const basic = basicNormalizeBotText(joined);
  const tokens = basic.split(" ").filter(Boolean);
  const smsCount = tokens.filter(token => SMS_STYLE_TOKENS.has(token)).length;
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const capsLetters = (String(text || "").match(/[A-ZÀ-Þ]/g) || []).length;
  const letters = (String(text || "").match(/[A-Za-zÀ-ÿ]/g) || []).length;
  const funny = /\b(mdr|lol|ptdr|haha+|xd)\b/i.test(joined) || /😂|🤣|😹|😄|😆/.test(joined);
  const angry = (letters >= 8 && capsLetters / letters > 0.55) || /!{2,}/.test(String(text || "")) || /\b(arrete|stop|serieux|n importe quoi|ras le bol|enerve|furieux|injuste)\b/i.test(basicNormalizeBotText(joined));
  const formal = words.length >= 7 && smsCount === 0 && /[.!?]$/.test(String(text || "").trim()) && /^[A-ZÀ-Þ]/.test(String(text || "").trim());
  const sms = smsCount >= 2 || (smsCount >= 1 && words.length <= 8);
  return {
    sms, formal, funny, angry,
    short: words.length <= 6,
    smsCount,
    primary: angry ? "angry" : sms ? "sms" : formal ? "formal" : funny ? "funny" : "casual"
  };
}

// ---------- Base de connaissances du jeu ----------
export const BOT_ROLE_INFO = Object.freeze({
  "Équipier": { team: "Gentil", text: "l'Équipier fait ses tâches et surveille les comportements louches, c'est la base de l'équipe" },
  "Détective": { team: "Gentil", text: "le Détective peut inspecter un joueur proche pour connaître son équipe" },
  "Médecin": { team: "Gentil", text: "le Médecin protège un joueur proche pendant 20 secondes" },
  "Ingénieur": { team: "Gentil", text: "l'Ingénieur utilise les passages techniques pour rejoindre une autre zone, recharge 45 secondes" },
  "Juge": { team: "Gentil", text: "le Juge a un vote qui compte double, une fois par partie" },
  "Shérif": { team: "Gentil", text: "le Shérif peut tirer sur un joueur, mais s'il vise un innocent, c'est lui qui tombe" },
  "Scientifique": { team: "Gentil", text: "le Scientifique voit la dernière trace de déplacement d'un joueur proche" },
  "Protecteur": { team: "Gentil", text: "le Protecteur protège un joueur proche pendant 20 secondes" },
  "Infirmier": { team: "Gentil", text: "l'Infirmier fait un diagnostic : les événements récents d'un joueur, sans connaître son rôle" },
  "Inspecteur": { team: "Gentil", text: "l'Inspecteur audite un joueur proche pour voir ses tâches vraiment terminées, recharge 45 secondes" },
  "Journaliste": { team: "Gentil", text: "le Journaliste publie un scoop visible par tous : la zone où un joueur proche a été aperçu" },
  "Tueur classique": { team: "Méchant", text: "le Tueur classique élimine les gentils en secret et sabote la carte" },
  "Métamorphe": { team: "Méchant", text: "le Métamorphe prend l'apparence du pseudo d'un autre joueur pendant 15 secondes" },
  "Ninja": { team: "Méchant", text: "le Ninja devient invisible quelques secondes après son pouvoir" },
  "Sniper": { team: "Méchant", text: "le Sniper reçoit une cible désignée et peut tirer de loin" },
  "Hologramme": { team: "Méchant", text: "l'Hologramme crée un double qui suit un trajet pendant 9 secondes, parfait pour un faux alibi" },
  "Faussaire": { team: "Méchant", text: "le Faussaire pose une fausse preuve : pendant 30 secondes, le Détective voit sa cible comme méchante" },
  "Dodo": { team: "Neutre", text: "le Dodo gagne s'il se fait éliminer au vote, alors il joue les louches exprès" },
  "Pélican": { team: "Neutre", text: "le Pélican a deux vies et gagne s'il reste le dernier survivant" },
  "Mentaliste": { team: "Neutre", text: "le Mentaliste devine le rôle d'un joueur proche, deux erreurs et il perd" },
  "Death Note": { team: "Neutre", text: "Death Note élimine de loin avec un long délai entre chaque action" },
  "Voleur": { team: "Neutre", text: "le Voleur copie le pouvoir d'un joueur proche pendant 30 secondes" }
});
const ROLE_ALIASES = Object.freeze({
  equipier: "Équipier", detective: "Détective", medecin: "Médecin", ingenieur: "Ingénieur",
  juge: "Juge", sherif: "Shérif", scientifique: "Scientifique", protecteur: "Protecteur",
  infirmier: "Infirmier", inspecteur: "Inspecteur", journaliste: "Journaliste",
  "tueur classique": "Tueur classique", tueur: "Tueur classique", metamorphe: "Métamorphe",
  ninja: "Ninja", sniper: "Sniper", hologramme: "Hologramme", faussaire: "Faussaire",
  dodo: "Dodo", pelican: "Pélican", mentaliste: "Mentaliste", "death note": "Death Note", voleur: "Voleur"
});
const JOKES = Object.freeze([
  "pourquoi les chats n'aiment pas l'eau ? parce qu'ils préfèrent les miaou-sses sèches 😹",
  "que dit un chat qui tombe dans un pot de peinture ? je suis un chat-méléon 🎨",
  "comment appelle-t-on un chat tombé dans un pot de confiture ? un chat-pot de confiture 🍓",
  "pourquoi le chat a mis son ordinateur dehors ? pour avoir une meilleure souris 🐭",
  "quel est le comble pour un chat électricien ? de ne pas être au courant ⚡",
  "que fait un chat quand il a peur ? il se cache sous le tapis, en mode fantôme 👻",
  "pourquoi les chats détestent les réunions ? parce qu'on y vote toujours contre eux 🗳️",
  "comment un chat dit bonjour en anglais ? miaou are you 😸",
  "quel chat peut traverser les murs ? le chat fantôme, évidemment 👻",
  "pourquoi le méchant porte un masque ? parce que sans, on verrait ses moustaches trembler 😏"
]);
const PERSONALITIES = Object.freeze([
  { id: "joyeux", emojis: ["😸", "🐾", "✨", "🎉"], openers: ["héhé, ", "alors, ", ""] },
  { id: "detective", emojis: ["👀", "🔍", "🤨"], openers: ["hmm, ", "écoute, ", ""] },
  { id: "blagueur", emojis: ["😹", "😏", "🙃"], openers: ["mdr, ", "attends, ", ""] },
  { id: "timide", emojis: ["😿", "🐱", "💭"], openers: ["euh, ", "je crois que ", ""] },
  { id: "fier", emojis: ["👑", "💪", "😼"], openers: ["évidemment, ", "franchement, ", ""] },
  { id: "reveur", emojis: ["🌙", "⭐", "🐾"], openers: ["tu sais, ", "moi je dis, ", ""] }
]);
export function botPersonality(nickname) {
  const seed = [...String(nickname || "")].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return PERSONALITIES[seed % PERSONALITIES.length];
}

// ---------- Analyse d'un message : intention, pseudos, rôle cité ----------
const INSULT_WORDS = ["nul", "idiot", "bete", "con", "debile", "merde", "ta gueule", "ferme la", "d debile", "imbecile", "cretin", "pourri", "minable", "loser", "bouffon", "clochard", "sale chat", "stupide", "connard", "salope", "encule", "fuck you", "shut up", "stupid", "idiot"];
const ACCUSATION_WORDS = ["mechant", "traitre", "coupable", "louche", "suspect", "sus", "hard sus", "tueur", "imposteur", "impostor", "imp", "assassin", "menteur", "c est lui", "c est elle", "votez", "je vote", "vote pour", "a tue", "a kill", "m a tue", "eliminons", "ejectons", "sortons", "vent", "vented", "self report", "camping"];
export function analyzeBotMessage(text, options = {}) {
  const t = normalizeBotText(text);
  const players = options.players || [];
  const botName = options.botName || "";
  const mentionedNames = players
    .filter(p => {
      const name = normalizeBotText(p.name);
      return name && new RegExp("(^| )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$|\\?)").test(t);
    })
    .map(p => p.name);
  const directToBot = Boolean(botName && mentionedNames.some(name => normalizeBotText(name) === normalizeBotText(botName)));
  let roleMentioned = null;
  for (const [alias, role] of Object.entries(ROLE_ALIASES)) {
    if (hasWord(t, [alias])) { roleMentioned = role; break; }
  }
  const keywords = detectBotKeywords(text);
  const keywordIds = keywords.map(entry => entry.id);
  // « wsh, c'est quoi penta kill ? » : on explique le mot après « c'est quoi »,
  // pas le premier mot du message.
  const basicText = basicNormalizeBotText(text);
  const definitionCue = basicText.search(/(c est quoi|ca veut dire|veut dire quoi|que veut dire|signifie quoi|definition|explique)/);
  const definitionKeyword = definitionCue >= 0
    ? [...keywords].filter(entry => basicText.indexOf(entry.matched, definitionCue) >= 0)
        .sort((a, b) => b.matched.length - a.matched.length)[0]
      || [...keywords].sort((a, b) => b.matched.length - a.matched.length)[0]
      || null
    : null;
  const style = analyzeBotStyle(text, options.authorHistory || []);
  const isQuestion = t.includes("?") || has(t, /^(qui|quoi|ou|quand|comment|pourquoi|combien|quel|quelle|est ce|tu peux|peux tu|dis moi|explique|raconte|aide)/);
  const accusation = hasWord(t, ACCUSATION_WORDS);
  // « Pistache a kill Nuage » accuse Pistache ; « qui a kill Nuage ? » ne
  // accuse pas la victime. On cherche donc le nom placé avant le mot-clé.
  let accusedName = null;
  if (accusation) {
    const basic = basicNormalizeBotText(text);
    for (const name of mentionedNames) {
      if (normalizeBotText(name) === normalizeBotText(options.authorName || "")) continue;
      const normalizedName = basicNormalizeBotText(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp("(^| )" + normalizedName + " (est |a |vient de )?(sus|hard sus|soft sus|impostor|imposteur|imp|mechant|traitre|coupable|louche|vent|vented|kill|tue|camping|self report)( |$)").test(basic)
        || new RegExp("(votez|vote|accuse|soupconne|suspecte)( pour)? " + normalizedName + "( |$)").test(basic)
        || new RegExp("c est " + normalizedName + "( |$)").test(basic)) {
        accusedName = name;
        break;
      }
    }
    if (!accusedName && !has(t, /(qui|quoi).*(kill|tue|body|corps|dead|mort)/)) {
      accusedName = mentionedNames.find(name => normalizeBotText(name) !== normalizeBotText(options.authorName || "")) || null;
    }
  }
  const aboutMe = directToBot || has(t, /(^| )(tu|toi|ton|ta|tes|t es|t etais|t as)( |$|\?)/);
  let intent = "unknown";
  const set = value => { intent = value; };

  if (hasWord(t, ["mot de passe", "adresse", "numero de telephone", "code admin", "code secret", "ton email", "ton mail", "ou tu habites", "ton age exact"]) && has(t, /(donne|dis|quel|quoi|c est quoi|envoie)/)) set("refusePersonal");
  else if (keywords.length && !roleMentioned && (has(t, /(c est quoi|ca veut dire quoi|veut dire quoi|que veut dire|signifie quoi|definition|ca veut dire|veux dire quoi|(pk|pourquoi).*(disent|dit|veut dire))/) || (has(t, /(^| )explique( |$)/) && keywords.some(entry => entry.matched.length <= 12 && !["stp", "svp", "pls", "thx"].includes(entry.id))))) set("keywordDefinition");
  else if (hasWord(t, INSULT_WORDS) && (aboutMe || mentionedNames.length || t.split(" ").length <= 5)) set("insult");
  else if (parseMath(t)) set("math");
  else if (has(t, /(comment tu t appelles|ton nom|ton pseudo|tu t appelles comment|t es qui|qui es tu)/)) set("nameQuestion");
  else if (has(t, /(quel age|ton age|t as quel age|tu as quel age)/)) set("ageQuestion");
  else if (has(t, /(t es un bot|tu es un bot|t es un robot|tu es un robot|t es humain|tu es humain|vrai joueur|t es une machine|tu es reel|t es vrai)/)) set("areYouBot");
  else if (has(t, /(qui t a cree|qui ta cree|qui t a programme|qui a fait le jeu|qui a cree le jeu|createur du jeu|qui a invente)/)) set("whoCreated");
  else if (has(t, /(qui est l hote|qui est le createur du salon|qui a cree le salon|c est qui l hote|qui commande)/)) set("hostInfo");
  else if (has(t, /(ca va|comment vas tu|comment tu vas|la forme|tu vas bien|ca roule|quoi de neuf|comment ca va)/)) set("howAreYou");
  else if (!accusedName && t.split(" ").length <= 6 && (has(t, /^(salut|bonjour|bonsoir|coucou|hello|yo|wesh|hey|re)\b/) || hasWord(t, ["salut", "bonjour", "coucou"]))) set("greeting");
  else if (has(t, /(au revoir|a plus|bonne nuit|je pars|je dois y aller|bye)/)) set("goodbye");
  else if (hasWord(t, ["blague", "drole"]) || has(t, /(fais moi rire|raconte.*rire|dis.*truc.*drole)/)) set("joke");
  else if (!isQuestion && !keywordIds.some(id => ["sus", "hardSus", "softSus", "impostor", "kill"].includes(id)) && (has(t, /^(mdr|lol|haha+|ptdr|xd|😂|🤣)/) || (hasWord(t, ["mdr", "haha"]) && t.split(" ").length <= 4))) set("laugh");
  else if (has(t, /(merci|super gentil de)/)) set("thanks");
  else if (has(t, /(desole|pardon|excuse moi)/)) set("sorry");
  else if (has(t, /(bien joue|bravo|t es fort|tu es fort|t es intelligent|tu es intelligent|t es beau|t es mignon|t es gentil|tu es gentil|je t aime|t es le meilleur|t es trop bien|genial|incroyable|clutch|facile)/) || keywordIds.some(id => ["gg", "wp", "ez", "bg", "pro", "clutch"].includes(id))) set("compliment");
  else if (has(t, /(quelle heure|il est quelle heure|heure il est|l heure)/)) set("time");
  else if (has(t, /(quel jour|on est quel jour|la date|quelle date|quel mois)/)) set("date");
  else if (hasWord(t, ["meteo", "temps dehors", "il pleut", "il fait beau", "il fait froid", "il fait chaud"])) set("weather");
  else if (has(t, /(ton.*prefere|ta.*preferee|tu preferes|t aimes quoi|tu aimes quoi|ton plat|ta couleur|ton skin prefere|ta carte preferee)/)) set("favorite");
  else if (has(t, /(capitale|plus grand pays|combien de pattes|combien de vies|pourquoi le ciel|pourquoi les chats)/)) set("generalKnowledge");
  // --- Partie : accusations et questions de réunion ---
  else if (accusedName && botName && normalizeBotText(accusedName) === normalizeBotText(botName)) set("accuseMe");
  else if (aboutMe && has(t, /(c est toi|tu es le mechant|t es le mechant|tu es mechant|t es mechant|tu es le traitre|t es le traitre|tu m as tue|t as tue|tu as tue|tu es coupable|t es coupable|tu es l imposteur|t es louche|tu es louche|je te soupconne|je te suspecte|votez.*toi|je vote pour toi)/)) set("accuseMe");
  else if (has(t, /(tu me soupconnes|tu me suspectes|tu penses que c est moi|tu crois que c est moi|je suis louche pour toi)/)) set("suspectAuthor");
  else if (has(t, /(vote pas pour moi|ne vote pas pour moi|votez pas pour moi|m eliminez pas|me votez pas)/)) set("plea");
  else if (has(t, /(vote pour moi|votez pour moi|eliminez moi|ejectez moi)/)) set("voteForMe");
  else if (accusedName) set("accuseOther");
  else if (has(t, /(t etais ou|tu etais ou|ou etais tu|ou tu etais|tu viens d ou|t etais dans quelle|quelle salle.*toi|tu etais vers|position)/) || (has(t, /(^| )ou( |$)/) && aboutMe && has(t, /(etais|eta is|alle|parti)/))) set("whereWereYou");
  else if (has(t, /(quelle tache|quelles taches|tu faisais quoi|t as fait quoi|tu as fait quoi|tes taches|tache tu as|fini tes taches|combien de taches tu|tes objectifs|tes tasks|task tu as|fini tes tasks)/) || (hasWord(t, ["taches", "tache", "task", "tasks"]) && hasWord(t, ["fini", "finies", "termine", "terminees", "done"]))) set("whatTask");
  else if (has(t, /(ton role|quel role tu|tu es quel role|t es quel role|tu joues quel role|ton pouvoir|quel est ton role|c est quoi ton role)/)) set("claimRole");
  else if (keywordIds.some(id => ["kill", "doubleKill", "tripleKill", "pentaKill"].includes(id))) set("killInfo");
  else if (keywordIds.includes("selfReport")) set("selfReportInfo");
  else if (keywordIds.includes("vent") && !accusedName) set("ventInfo");
  else if (keywordIds.includes("report") && !has(t, /(qui|ou|corps|body|victime)/)) set("reportInfo");
  else if (keywords.some(entry => entry.id === "safe" && (["safe", "clean"].includes(entry.matched) || mentionedNames.length))) set("safeInfo");
  else if (keywordIds.some(id => ["stack", "camping"].includes(id))) set("stackInfo");
  else if (keywordIds.includes("alibi")) set("alibiInfo");
  else if ((hasWord(t, ["soupconnes", "soupconne", "suspectes"]) && has(t, /(qui|tu)/)) || has(t, /(qui tu soupconnes|qui soupconnes|ton suspect|tu soupconnes qui|qui est le mechant|qui est le traitre|qui est l imposteur|c est qui le mechant|c est qui le traitre|pour qui tu votes|qui tu votes|tu votes pour qui|on vote qui|qui eliminer|qui on elimine)/) || keywordIds.some(id => ["sus", "hardSus", "softSus", "impostor"].includes(id))) set("suspectWho");
  else if (has(t, /(^skip\b|on skip|je skip|skip le vote|skip \?|passer le vote|on passe|personne a eliminer)/)) set("skipVote");
  else if (has(t, /(preuve|prouve|comment tu sais|t es sur|tu es sur|sur de toi|certain)/)) set("proof");
  else if (has(t, /(t as vu quoi|tu as vu quoi|t as vu quelqu un|tu as vu quelqu un|vu quelque chose|temoin|tu as vu le corps|vu.*vent|vent.*vu)/)) set("sawWhat");
  else if (has(t, /(qui est mort|qui a ete tue|qui est la victime|c est qui la victime|corps.*ou|ou.*corps|qui a signale|qui a trouve le corps|pourquoi.*reunion|reunion.*pourquoi|body.*ou|ou.*body|qui est dead|dead.*qui)/) || keywordIds.some(id => ["body", "dead"].includes(id))) set("bodyInfo");
  else if (has(t, /(combien.*en vie|combien.*joueurs.*rest|combien on est|combien de joueurs|on est combien|joueurs en vie)/)) set("aliveCount");
  else if (has(t, /(progression|barre.*tache|combien de taches.*rest|taches restantes|taches finies|avancement)/)) set("tasksProgress");
  else if (has(t, /(qui va gagner|on va gagner|on peut gagner|chances de gagner|victoire|qui gagne)/)) set("winPrediction");
  else if (has(t, /(je suis gentil|je suis innocent|c est pas moi|fais moi confiance|tu me crois|crois moi|je suis pas le mechant|je suis pas mechant)/)) set("trustAuthor");
  else if (has(t, /(suis moi|reste avec moi|viens avec moi|on reste ensemble|protege moi|reste pres de moi)/)) set("followMe");
  else if (hasWord(t, ["sabotage", "sabotages"]) || has(t, /(lumiere coupee|panne electrique|reparer.*sabotage)/) || keywordIds.some(id => ["sabotage", "electrical", "elec", "reactor", "rea", "oxygen", "oxy", "cams", "cam", "secu", "admin", "medbay", "med"].includes(id))) set("sabotageInfo");
  else if (has(t, /(bouton.*urgence|reunion d urgence|appuyer.*urgence|emergency)/)) set("emergencyInfo");
  else if (hasWord(t, ["fantome", "fantomes"]) || has(t, /(je suis mort|apres la mort|quand on meurt|si je meurs)/)) set("ghostInfo");
  // --- Connaissances du jeu ---
  else if (roleMentioned && (isQuestion || hasWord(t, ["pouvoir", "explique", "comment", "quoi", "fait"]))) set("roleInfo");
  else if (has(t, /(quels roles|liste des roles|combien de roles|tous les roles|roles du jeu|roles il y a)/)) set("rolesList");
  else if (has(t, /(quelles cartes|liste des cartes|combien de cartes|cartes du jeu|toutes les cartes|maps)/)) set("mapsList");
  else if (has(t, /(quelle carte|on est sur quelle|carte on joue|quelle map|on joue ou)/)) set("mapInfo");
  else if (has(t, /(salles de la carte|quelles salles|les salles|pieces de la carte)/)) set("roomsList");
  else if (hasWord(t, ["boutique", "skins", "skin", "cataris", "promo", "promos", "acheter", "passe de combat", "magasin"])) set("shopInfo");
  else if (has(t, /(comment jouer|comment on joue|regles|aide moi|aide|objectif du jeu|but du jeu|tutoriel|c est quoi ce jeu|comment gagner|comment on gagne)/)) set("helpRules");
  else if (hasWord(t, ["conseil", "conseils", "astuce", "astuces", "strategie", "technique"])) set("tips");
  else if (keywordIds.some(id => ["lag", "bug"].includes(id))) set("techInfo");
  else if (keywordIds.some(id => ["afk", "brb"].includes(id))) set("absenceInfo");
  else if (keywordIds.some(id => ["jpp", "omg", "pt1", "idk", "jsp", "troll", "noob"].includes(id))) set("reaction");
  else if (has(t, /(on lance|on commence|vous etes prets|t es pret|tu es pret|vous etes pret|pret a jouer|go go|allez on y va|quand on joue|on attend quoi|ready|start|code du salon|code salon|lobby)/) || (hasWord(t, ["pret", "prets", "lance", "commence"]) && t.split(" ").length <= 6)) set("readyStart");
  else if (has(t, /(reglages|parametres|temps de discussion|duree.*discussion|duree.*vote|roles actives|roles choisis)/)) set("settingsInfo");
  else if (has(t, /^(pourquoi|et toi|t es sur|vraiment|explique|continue|et apres|apres|comment ca|hein|quoi)\??$/) || t.split(" ").length <= 2 && hasWord(t, ["pourquoi", "vraiment", "explique", "continue"])) set("followUp");
  else if (keywords.length) set("keywordContext");
  else if (has(t, /^(oui|non|ok|d accord|peut etre|jamais|toujours)\b/) && t.split(" ").length <= 4) set("shortAnswer");
  return { normalized: t, intent, mentionedNames, accusedName, roleMentioned, isQuestion, directToBot, keywords, keywordIds, definitionKeyword, style };
}
function parseMath(t) {
  const match = t.match(/(-?\d+(?:[.,]\d+)?)\s*([+*/x=-])\s*(-?\d+(?:[.,]\d+)?)/);
  if (!match || !has(t, /(combien|font|egal|calcule|\+|\*|\/)/)) return null;
  const a = Number(match[1].replace(",", ".")), b = Number(match[3].replace(",", "."));
  const op = match[2] === "x" ? "*" : match[2];
  if (op === "=" || (op === "/" && b === 0)) return null;
  const result = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
  return { a, b, op: op === "*" ? "×" : op === "/" ? "÷" : op, result: Math.round(result * 100) / 100 };
}

// ---------- Composition de la réponse ----------
// ctx : voir l'appelant. Champs principaux : channel (meeting/ghost/lobby),
// text, authorName, botName, deceptive (méchant qui ment), dodo, claimRole,
// alibiRoom, alibiTask, witnessName, tasksDone/tasksTotal (du bot),
// suspectName/suspectLevel (0..3), secondSuspectName, authorSuspectLevel,
// players [{name, alive, isBot}], victimName, bodyRoom, reporterName,
// emergency, mapName, mapRooms, maps [{name, tagline}], taskProgress,
// totalTasks, aliveCount, totalPlayers, discussionLeftSec, voteOpen,
// killerName (canal fantôme uniquement), lobby {...}, memory {...}, now, random.
export function composeBotReply(ctx = {}) {
  const random = typeof ctx.random === "function" ? ctx.random : Math.random;
  const channel = ctx.channel || "meeting";
  const inLobby = channel === "lobby";
  const ghost = channel === "ghost";
  const botName = ctx.botName || "Biscotte";
  const author = ctx.authorName || "toi";
  const personality = botPersonality(botName);
  const analysis = analyzeBotMessage(ctx.text || "", { players: ctx.players || [], botName, authorName: author, authorHistory: ctx.authorHistory || ctx.memory?.authorMessages || [] });
  const intent = analysis.intent;
  const memory = ctx.memory || {};
  const suspect = ctx.suspectName || null;
  const level = ctx.suspectLevel || 0;
  const alibiRoom = ctx.alibiRoom || "la carte";
  const alibiTask = ctx.alibiTask || null;
  const claim = ctx.claimRole || "Équipier";
  const mapName = ctx.mapName || ctx.lobby?.mapName || "École abandonnée";
  const maps = ctx.maps || [];
  const rooms = ctx.mapRooms || [];
  const aliveCount = ctx.aliveCount ?? (ctx.players || []).filter(p => p.alive).length;
  const deadNames = ctx.deadNames || (ctx.players || []).filter(p => p.alive === false).map(p => p.name);
  const deadCount = ctx.deadCount ?? deadNames.length;
  const sabotageLabel = ctx.sabotage?.label || ctx.sabotageLabel || null;
  const keyword = analysis.definitionKeyword || analysis.keywords?.[0] || null;
  const candidates = [];
  const add = (...texts) => candidates.push(...texts.filter(Boolean));

  const alibiText = () => alibiTask
    ? [`j'étais à ${alibiRoom}, je finissais « ${alibiTask} » 🔧`, `moi j'étais vers ${alibiRoom} pour « ${alibiTask} », loin du corps`, `à ${alibiRoom}, tâche « ${alibiTask} » presque finie, vérifie la barre`]
    : [`j'étais du côté de ${alibiRoom}, je faisais mes tâches tranquille 🐾`, `vers ${alibiRoom}, j'ai croisé personne de louche`, `j'étais à ${alibiRoom}, loin de tout ça`];
  const suspectText = () => {
    if (!suspect) return ["honnêtement, j'ai pas de suspect clair pour l'instant 🤷", "je sais pas encore, personne m'a paru louche", "pas de suspect net, je préfère observer"];
    if (level >= 3) return [`hard sus sur ${suspect}, les indices pointent sur lui 👀`, `je suis presque sûr : c'est ${suspect}, mon suspect numéro 1`, `${suspect} impostor, je le sens à 100%, faites-moi confiance`];
    if (level === 2) return [`${suspect} sus, il traînait près du body 👀`, `je soupçonne ${suspect}, il était dans le coin au mauvais moment`, `mon sus, c'est ${suspect}, trop près de l'endroit`];
    return [`soft sus sur ${suspect}, un peu bizarre depuis le début 🤨`, `petit doute sur ${suspect}, mais sans preuve`, `${suspect} me paraît louche, je le surveille`];
  };

  switch (intent) {
    case "refusePersonal":
      add("ça, je peux pas te le donner, c'est privé 🔒", "non, les infos privées restent privées, même entre chats 🐱", "je garde ça pour moi, demande-moi plutôt un truc sur la partie");
      break;
    case "keywordDefinition":
      if (keyword) add(keyword.meaning + " 🐾", `alors, ${keyword.meaning}`, `facile : ${keyword.meaning}`);
      break;
    case "killInfo": {
      const label = keyword?.label || "kill";
      if (inLobby) add(`${label} ? ça, ce sera pendant la partie 😼 pour l'instant tout le monde est vivant dans le lobby`, "pas de kill dans le lobby, on attend le start 🎮");
      else if (ghost) add(deadNames.length ? `côté fantômes, on compte ${deadCount} dead : ${deadNames.join(", ")} 👻 finis tes tasks, ça aide les vivants` : "personne n'est dead pour l'instant, profite-en pour finir tes tasks 👻");
      else if (analysis.accusedName) add(`${analysis.accusedName} a kill ? si t'as une preuve, je te suis, sinon donne son alibi 👀`, `accusation de kill contre ${analysis.accusedName} notée, qui peut confirmer ?`);
      else if (deadCount >= 3) add(`on est déjà à ${deadCount} dead${deadNames.length ? " (" + deadNames.join(", ") + ")" : ""}, ça ressemble à un gros enchaînement 😬 restez groupés`, `${deadCount} éliminations, le méchant enchaîne… on vote avec des preuves, pas au hasard`);
      else if (ctx.victimName) add(`le kill qu'on discute, c'est ${ctx.victimName}${ctx.bodyRoom ? " près de " + ctx.bodyRoom : ""} 😿 qui était dans le coin ?`, `${ctx.victimName} est dead${ctx.bodyRoom ? " vers " + ctx.bodyRoom : ""}, il nous faut les alibis`);
      else add("un kill sans body signalé ? dis-moi qui est dead et où, on enquête 👀", "qui a été éliminé exactement ? donne le nom et la salle");
      break;
    }
    case "ventInfo":
      add(inLobby ? "les vents, ce sont les passages secrets de la carte, on les verra en partie 🕳️" : suspect && level >= 2 ? `un vent ? je surveille ${suspect}, il traînait bizarrement 👀 si tu l'as vu sortir d'un passage, dis la salle` : "si quelqu'un sort d'un vent devant toi, c'est très sus sauf si c'est l'Ingénieur 👀 tu l'as vu où ?", "vent repéré ? donne le pseudo et la salle, c'est un gros indice");
      break;
    case "reportInfo":
      add(ctx.victimName ? `report fait pour ${ctx.victimName}${ctx.bodyRoom ? " près de " + ctx.bodyRoom : ""} 🚨 on discute, puis on vote` : "pour report, approche-toi du body et appuie sur SIGNALER 🚨", "report = réunion immédiate, prépare ton alibi 🐾");
      break;
    case "selfReportInfo":
      add(ctx.reporterName ? `self report possible : ${ctx.reporterName} a signalé le body, mais ça peut aussi être un gentil qui l'a trouvé 🤨 demande-lui son trajet` : "self report, c'est sus, mais il faut comparer avec l'alibi de celui qui a report 👀");
      break;
    case "safeInfo": {
      const named = analysis.mentionedNames.find(name => normalizeBotText(name) !== normalizeBotText(author));
      if (named && suspect && normalizeBotText(named) === normalizeBotText(suspect) && level >= 2) add(`${named} safe ? moi je le trouve encore sus, il était près du body 👀`, `pas si safe pour moi, ${named} doit donner un alibi solide`);
      else if (named) add(`ok, ${named} safe pour l'instant 🐾 on le laisse faire ses tasks`, `${named} clean, noté. on surveille les autres`);
      else add("safe, c'est celui qu'on peut croire. toi, t'as un alibi solide ? 🐱", "qui tu trouves safe dans cette partie ?");
      break;
    }
    case "stackInfo":
      add(keyword?.id === "camping" ? "camping près d'une task ou d'un body, c'est sus 👀 qui attendait là exactement ?" : "stack tous ensemble, bonne idée : le méchant n'osera pas kill devant témoins 🐾", "restez en stack après la réunion, mais finissez quand même les tasks 🔧");
      break;
    case "alibiInfo":
      add(...alibiText().map(text => `mon alibi : ${text}`), suspect ? `demande aussi l'alibi de ${suspect}, le sien m'intéresse 👀` : "à toi : t'étais où, et quelle task tu faisais ?");
      break;
    case "techInfo":
      add(keyword?.id === "lag" ? "lag ? recharge la page une fois, ferme les autres applis, et reviens vite, on t'attend 🐾" : "bug ? dis-moi ce qui bloque exactement, et recharge la page si ton écran est figé 🔧", "si ça rame, attends quelques secondes avant de recliquer partout, ça aide");
      break;
    case "absenceInfo":
      add(inLobby ? "AFK ou brb, pas de souci, dis ready quand tu reviens 🐾" : "quelqu'un AFK, c'est embêtant pour les tasks… on le laisse revenir, mais on surveille 👀", "brb noté, reviens vite, la partie continue 🎮");
      break;
    case "reaction":
      if (keyword?.id === "troll") add("un troll, ça embête tout le monde 😿 on l'ignore et on joue sérieusement, ok ?", "troll ou pas, il nous faut des preuves avant de voter 👀");
      else if (keyword?.id === "noob") add("noob ou pro, on a tous commencé un jour 🐱 je t'explique un truc si tu veux", "doucement avec les noobs, on est là pour s'amuser 🐾");
      else if (keyword?.id === "jpp") add("jpp aussi 😹 respire, on reprend l'enquête tranquillement", "on souffle un coup, puis on trouve le sus 🐾");
      else if (keyword?.id === "omg") add("omg oui 😱 raconte, t'as vu quoi exactement ?", "quoi quoi quoi ? dis-nous tout 👀");
      else add("tkt, jsp non plus sur tout, mais on va trouver ensemble 🐾", "pas grave si tu sais pas, dis-moi ce que t'as vu, même un petit truc");
      break;
    case "keywordContext":
      if (keyword) add(`${keyword.meaning}. ${inLobby ? "on est encore dans le lobby, ready quand tu veux 🎮" : suspect ? `dans cette partie, mon sus reste ${suspect} 👀` : "dans cette partie, donne-moi un indice et je t'aide"}`, `tu parles de ${keyword.label} ? ${keyword.meaning}`);
      break;
    case "insult":
      add("hé, doucement 😿 on est là pour jouer, pas pour se disputer", "ok ok, je prends pas mal, mais restons cool 🐾", "les insultes font pas avancer l'enquête, qui tu soupçonnes plutôt ?", "miaou... je préfère quand on est gentils, on continue la partie ?");
      break;
    case "math": {
      const math = parseMath(analysis.normalized);
      if (math) add(`${math.a} ${math.op} ${math.b} = ${math.result} 🧮 facile pour un chat`, `ça fait ${math.result} ! je compte aussi bien que je fais mes tâches`, `${math.result}, évidemment 😼`);
      break;
    }
    case "nameQuestion":
      add(`moi c'est ${botName} 🐱 enchanté ${author} !`, `${botName}, chat détective à tes pattes 🐾`, `je m'appelle ${botName}, et je compte bien gagner cette partie`);
      break;
    case "ageQuestion":
      add("j'ai l'âge d'un chat de jeu vidéo : assez vieux pour démasquer les traîtres 😼", "secret ! mais j'ai 9 vies, ça compte ?", "assez grand pour faire mes tâches tout seul 🐾");
      break;
    case "areYouBot":
      add(`oui, je suis un bot du jeu, c'est écrit BOT à côté de mon pseudo 🤖 mais je joue pour de vrai !`, `bot et fier de l'être 🐱 je fais mes tâches, je vote, je discute`, `je suis un chat-bot de CAT KILLEUR, pas un humain, mais attention je suis malin 😼`);
      break;
    case "whoCreated":
      add("CAT KILLEUR, c'est le jeu du studio CAT AND COW 🐱🐮 chat et vache, la meilleure équipe", "c'est CAT AND COW qui a créé ce jeu, miaou et meuh réunis 🎮", "le studio CAT AND COW ! d'où le chat et la vache de l'intro");
      break;
    case "hostInfo": {
      const host = ctx.lobby?.hostName;
      add(host ? `le créateur du salon, c'est ${host} 👑 c'est lui qui lance la partie et règle les rôles` : "le créateur, c'est celui avec la couronne dans le salon 👑");
      break;
    }
    case "howAreYou":
      add(ghost ? "je flotte, je regarde, ça va pour un fantôme 👻 et toi ?" : "super, prêt à démasquer le traître 😸 et toi ?", "ça va très bien, mes moustaches frétillent 🐱 et toi ?", "tranquille, j'ai fait mes tâches, je surveille tout le monde 👀 toi ça va ?");
      break;
    case "greeting":
      add(inLobby ? `salut ${author} ! 👋 prêt pour la partie ?` : `salut ${author} ! alors, qui tu soupçonnes ? 👀`, `coucou ${author} 🐱`, `miaou ${author} ! content de te voir`, `salut ! moi c'est ${botName}, on va gagner ensemble 💪`);
      break;
    case "goodbye":
      add("à plus ! reviens vite jouer 🐾", "bonne nuit, rêve de Cataris ✨", "au revoir, je garde le salon au chaud 🐱");
      break;
    case "joke":
      add(...JOKES);
      break;
    case "laugh":
      add("héhé 😹", "mdr, tu me fais rire aussi", "😹😹 on est trop drôles pour ce salon");
      break;
    case "thanks":
      add("avec plaisir 🐾", "de rien, c'est normal entre chats", "quand tu veux 😸");
      break;
    case "sorry":
      add("t'inquiète, c'est oublié 🐱", "pas de souci, on repart à zéro", "pardon accepté, miaou de paix 🕊️");
      break;
    case "compliment":
      add("oh merci, ça me fait ronronner 😻", "héhé, je sais, je suis un chat exceptionnel 😼", "merci ! toi aussi t'es un super joueur 💪", "ça me touche, je vais redoubler d'efforts sur mes tâches");
      break;
    case "time": {
      const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(ctx.now || Date.now()));
      add(`il est ${time} 🕐`, `chez les chats de France, il est ${time}`, `${time} ! l'heure de démasquer un traître`);
      break;
    }
    case "date": {
      const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).format(new Date(ctx.now || Date.now()));
      add(`on est le ${date} 📅`, `aujourd'hui c'est ${date}, beau jour pour gagner`);
      break;
    }
    case "weather":
      add(`je suis dans le jeu, je vois pas dehors 😄 mais sur ${mapName}, il fait toujours beau`, "de ma fenêtre de chat virtuel, grand soleil ☀️", "aucune idée dehors, mais ici pas une goutte, parfait pour les tâches");
      break;
    case "favorite": {
      const favorites = { joyeux: "les croquettes dorées et la carte Plage et port 🏖️", detective: "la couleur cyan et observer les suspects 🔍", blagueur: "les blagues et le skin Citrouille 🎃", timide: "les coins tranquilles et la Forêt enchantée 🌲", fier: "les couronnes, évidemment 👑 et le Ninja doré", reveur: "la Station spatiale chat, les étoiles me font rêver 🚀" };
      add(`moi j'aime ${favorites[personality.id] || "les tâches bien finies"}`, `mon préféré ? ${favorites[personality.id] || "gagner avec l'équipe"} 😸`);
      break;
    }
    case "generalKnowledge":
      if (has(analysis.normalized, /capitale/)) add("la capitale de la France, c'est Paris 🗼 facile", "Paris, évidemment !");
      else if (has(analysis.normalized, /pattes/)) add("un chat a 4 pattes, et moi je m'en sers pour courir entre les tâches 🐾");
      else if (has(analysis.normalized, /vies/)) add("les chats ont 9 vies paraît-il, mais dans le jeu j'en ai qu'une, alors je fais attention 😿");
      else add("bonne question ! les chats gardent quelques secrets 😼 demande-moi un truc sur la partie");
      break;
    case "accuseMe":
      if (ctx.dodo) add("peut-être bien, qui sait… vote pour moi si t'es sûr 😏", "je me défendrai pas trop, fais ce que tu veux 🙃");
      else if (ghost) add("trop tard pour m'accuser, je suis déjà un fantôme 👻 concentre-toi sur les vivants !");
      else add(...alibiText().map(text => `quoi ? c'est pas moi ! ${text}`), `accuse pas au hasard ${author}, je suis ${claim === "Équipier" ? "un gentil équipier" : "dans l'équipe des gentils"}, j'ai fait mes tâches`, suspect ? `c'est pas moi, regarde plutôt ${suspect}, lui il est louche 👀` : "c'est pas moi, je te jure sur mes moustaches 🐱");
      break;
    case "suspectAuthor":
      if ((ctx.authorSuspectLevel || 0) >= 2) add(`franchement ${author}, t'étais dans le coin, je te surveille 👀`, `un peu, oui… explique-moi où t'étais, toi`);
      else add(`non ${author}, pour l'instant je te fais confiance 🐾`, `toi je te soupçonne pas, t'as l'air clean`, suspect ? `non, mon doute c'est plutôt ${suspect}` : "non, personne en particulier pour l'instant");
      break;
    case "plea":
      add(`t'inquiète ${author}, je vote pas au hasard, il me faut des preuves`, suspect ? `ok, de toute façon je regarde plutôt ${suspect}` : "promis, je réfléchis avant de voter 🗳️");
      break;
    case "voteForMe":
      if (ctx.dodo) add("hé, c'est mon rôle de demander ça 😏 on verra au vote");
      else add(`quoi, tu veux être éliminé ? c'est louche ça ${author} 🤨`, "si t'insistes, c'est suspect… ou t'es le Dodo ? 👀");
      break;
    case "accuseOther": {
      const accused = analysis.accusedName;
      if (accused && suspect && normalizeBotText(accused) === normalizeBotText(suspect)) {
        add(`je suis d'accord avec toi ${author}, ${accused} est mon suspect aussi 👀`, `oui ! ${accused} avait un comportement bizarre, je vote comme toi`, `ça se tient, ${accused} était dans le coin au mauvais moment`);
      } else if (accused && level >= 2 && suspect) {
        add(`hmm, moi je penchais plutôt pour ${suspect}, mais ${accused} mérite un œil aussi`, `pas sûr pour ${accused}, mon suspect reste ${suspect} 🤔`);
      } else if (accused) {
        add(`tu penses à ${accused} ? il t'a fait quoi, raconte 👀`, `possible pour ${accused}, mais il me faut plus de preuves`, `${accused}… je l'avais pas remarqué, je vais le surveiller`);
      }
      break;
    }
    case "whereWereYou":
      if (inLobby) add("la partie a pas encore commencé 😄 je suis dans le salon avec toi", "je suis juste là, dans le salon, prêt à jouer 🐾");
      else if (ghost) add("je flotte au-dessus de la carte, je vois tout 👻 mais je peux rien dire aux vivants");
      else add(...alibiText(), ctx.witnessName ? `j'étais pas loin de ${ctx.witnessName} vers ${alibiRoom}, il peut le confirmer` : null);
      break;
    case "whatTask":
      if (inLobby) add("mes tâches arriveront quand la partie commencera, j'ai hâte 🔧");
      else if (ctx.deceptive) add(alibiTask ? `je faisais « ${alibiTask} » à ${alibiRoom}, comme tout le monde` : `mes tâches vers ${alibiRoom}, j'avance bien`);
      else if (Number.isFinite(ctx.tasksDone) && Number.isFinite(ctx.tasksTotal)) {
        add(ctx.tasksDone >= ctx.tasksTotal && ctx.tasksTotal > 0
          ? `j'ai fini toutes mes tâches, ${ctx.tasksDone}/${ctx.tasksTotal} ✅ je surveille les autres maintenant`
          : `j'en suis à ${ctx.tasksDone}/${ctx.tasksTotal} tâches, je continue après la réunion 🔧`);
      } else add("je fais mes tâches une par une, regarde la barre progresser 🔧");
      break;
    case "claimRole":
      if (inLobby) add("on saura nos rôles quand la partie commencera, suspense 😼", "secret ! le jeu me donnera mon rôle au lancement");
      else if (ctx.dodo) add("je suis juste un chat très louche, c'est tout ce que je dirai 😏");
      else add(`je suis ${claim === "Équipier" ? "Équipier" : claim}, dans l'équipe des gentils 🐱`, `mon rôle ? ${claim}. et toi, tu prétends être quoi ?`, `je joue ${claim}, je fais mes tâches et j'observe`);
      break;
    case "roleInfo": {
      const info = BOT_ROLE_INFO[analysis.roleMentioned];
      if (info) add(`${info.text} (${info.team})`, `alors : ${info.text}. rôle ${info.team.toLowerCase()} !`);
      break;
    }
    case "rolesList": {
      const enabled = ctx.lobby?.enabledRoles?.length || 22;
      add(inLobby ? `dans ce salon, ${enabled} rôles sont activés sur 22 🎭 le créateur peut les changer dans les réglages` : "il y a 22 rôles en tout : gentils, méchants et neutres 🎭 demande-moi celui que tu veux, je t'explique");
      break;
    }
    case "suspectWho":
      if (inLobby) add("la partie a pas commencé, tout le monde est innocent… pour l'instant 😏");
      else add(...suspectText(), ctx.secondSuspectName && suspect ? `entre ${suspect} et ${ctx.secondSuspectName}, je penche pour ${suspect}` : null);
      break;
    case "skipVote":
      add(level >= 2 && suspect ? `skip ? alors que ${suspect} est hard sus ? moi je vote ${suspect}` : "skip si on a pas de preuve, on évite d'éliminer un crewmate innocent", "je suis pour skip si personne est sûr, sinon on perd un gentil 😿");
      break;
    case "proof":
      if (memory.lastIntent === "suspectWho" || memory.lastIntent === "accuseOther") {
        add(level >= 2 && suspect ? `ma preuve : ${suspect} traînait près de l'endroit du corps, c'est pas un hasard 👀` : "j'ai pas de preuve en béton, juste un comportement bizarre, je reste prudent");
      } else add(...alibiText().map(text => `ma preuve ? ${text}`), "regarde la barre des tâches, elle monte grâce à moi aussi 🔧");
      break;
    case "sawWhat":
      if (suspect && level >= 2) add(`j'ai vu ${suspect} traîner près de ${ctx.bodyRoom || "l'endroit du corps"}, ça m'a paru louche 👀`);
      else if (ctx.witnessName) add(`j'ai croisé ${ctx.witnessName} vers ${alibiRoom}, rien d'anormal de son côté`);
      else add("j'ai rien vu de spécial, j'étais concentré sur mes tâches 😿", "personne de louche de mon côté, désolé");
      break;
    case "bodyInfo":
      if (ctx.emergency) add(`${ctx.reporterName || "quelqu'un"} a appuyé sur la réunion d'urgence 🚨 pas de corps, juste un gros doute`);
      else if (ctx.victimName) add(`c'est ${ctx.victimName} qui est tombé${ctx.bodyRoom ? ` près de ${ctx.bodyRoom}` : ""} 😿 ${ctx.reporterName ? `signalé par ${ctx.reporterName}` : ""}`.trim(), `la victime, c'est ${ctx.victimName}${ctx.bodyRoom ? `, trouvé vers ${ctx.bodyRoom}` : ""}. qui était par là ?`);
      else add("je sais pas exactement, mais quelqu'un est tombé, restons concentrés");
      break;
    case "aliveCount":
      if (inLobby && ctx.lobby) add(`on est ${ctx.lobby.playerCount} dans le salon sur ${ctx.lobby.maxPlayers} places, dont ${ctx.lobby.botCount} bots 🐱`);
      else add(`on est encore ${aliveCount} en vie, ça se resserre 👀`, `${aliveCount} joueurs debout, les autres sont des fantômes 👻`);
      break;
    case "tasksProgress":
      if (Number.isFinite(ctx.taskProgress) && Number.isFinite(ctx.totalTasks) && ctx.totalTasks > 0) {
        const left = Math.max(0, ctx.totalTasks - ctx.taskProgress);
        add(left === 0 ? "toutes les tâches sont finies, victoire des gentils en vue 🎉" : `on est à ${ctx.taskProgress}/${ctx.totalTasks} tâches, plus que ${left} à finir 🔧 courage !`);
      } else add("regarde la barre en haut, chaque tâche la fait monter 🔧");
      break;
    case "winPrediction":
      if (inLobby) add("les gentils, évidemment, si on fait nos tâches et qu'on discute bien 💪");
      else if (ctx.deceptive) add("les gentils ont l'air en forme… mais les méchants sont malins 😏 suspense");
      else add(aliveCount <= 5 ? "c'est serré, chaque vote compte maintenant 😬" : "si on finit les tâches et qu'on vote bien, les gentils gagnent 💪", "je parie sur les gentils, mais faut rester vigilant 👀");
      break;
    case "trustAuthor":
      add(`ok ${author}, je te crois pour l'instant, mais je garde un œil 👀`, suspect ? `d'accord, de toute façon mon doute c'est ${suspect}` : "je te fais confiance, prouve-le avec tes tâches 🔧");
      break;
    case "followMe":
      add(inLobby ? "je suis déjà là, collé au salon 🐾" : "ok, on reste ensemble après la réunion, à deux on est plus en sécurité 🐱", "d'accord, mais si tu me suis partout je vais te soupçonner 😏");
      break;
    case "sabotageInfo":
      if (sabotageLabel) add(`sabotage en cours : ${sabotageLabel} ⚠️ cours réparer, les tasks attendront`);
      else if (keyword && ["electrical", "elec", "reactor", "rea", "oxygen", "oxy", "cams", "cam", "secu", "admin", "medbay", "med"].includes(keyword.id)) add(keyword.meaning + " 🔧");
      else add("un sabotage, c'est les méchants qui cassent un truc : elec, réa, portes, communications ou cantine, faut réparer vite 🔧", "quand ça sonne, cours réparer, sinon l'impostor gagne du temps ⚠️");
      break;
    case "emergencyInfo":
      add("emergency : le bouton lance une réunion tout de suite, une fois par joueur et par partie 🚨 à utiliser quand t'as un gros doute");
      break;
    case "ghostInfo":
      add(ghost ? "bienvenue chez les fantômes 👻 finis tes tâches, elles comptent toujours !" : "quand tu meurs, tu deviens un fantôme : tu traverses les murs et tu finis tes tâches, mais les vivants te voient pas 👻");
      break;
    case "mapsList":
      add(maps.length ? `il y a ${maps.length} cartes : ${maps.map(m => m.name).join(", ")} 🗺️` : "il y a 9 cartes, de l'école à la station spatiale 🗺️");
      break;
    case "mapInfo": {
      const current = maps.find(m => normalizeBotText(m.name) === normalizeBotText(mapName));
      add(`on joue sur ${mapName}${current ? ` : ${current.tagline.toLowerCase()}` : ""} 🗺️`);
      break;
    }
    case "roomsList":
      add(rooms.length ? `les salles de ${mapName} : ${rooms.join(", ")}` : `regarde la mini-carte, les salles sont écrites dessus 🗺️`);
      break;
    case "shopInfo":
      add("la boutique change chaque jour avec des promos jusqu'à -50% 🛍️ skins, animaux, accessoires, tout se paie en Cataris", "gagne des Cataris en jouant, puis dépense-les en skins dans la boutique, il y en a 42 👕", "la boutique du jour a 6 articles en promo, elle change à minuit ⏳");
      break;
    case "helpRules":
      add("le but : gentils, finissez les tâches et démasquez les méchants au vote. méchants, éliminez sans vous faire voir 😈", "déplace-toi au joystick, fais tes tâches avec le bouton ✋, signale les corps, discute et vote en réunion 🗳️", "chaque joueur a un rôle secret. observe qui fait vraiment ses tâches, c'est l'indice numéro 1 👀");
      break;
    case "tips":
      add("astuce : reste près d'un copain, les méchants attaquent rarement devant un témoin 🐾", "astuce : en réunion, demande les alibis et compare avec les salles, les menteurs se contredisent", "astuce : finis tes tâches vite, la barre met la pression aux méchants 🔧", "astuce : si quelqu'un te suit partout sans faire de tâche, méfie-toi 👀");
      break;
    case "readyStart":
      if (inLobby) {
        const lobby = ctx.lobby || {};
        if (keyword?.id === "code" && lobby.code) add(`le code du lobby, c'est ${lobby.code} 🔑 partage-le à tes copains`, `code : ${lobby.code}, ils rejoignent avec ça 🐾`);
        else if (keyword?.id === "lobby") add(`on est dans le lobby ${lobby.code || ""}, ${lobby.playerCount || "?"} joueurs, ready quand tout le monde est prêt 🎮`.replace("  ", " "));
        else if (lobby.totalHumans && lobby.readyHumans < lobby.totalHumans) add(`moi je suis ready 🐾 on attend que tout le monde appuie sur PRÊT (${lobby.readyHumans}/${lobby.totalHumans})`);
        else add("ready ! 🐾 c'est au créateur de start la partie", "moi je suis prêt depuis longtemps, allez on y va 🎮", "ready ready ready ! qui sera l'impostor ? 👀");
      } else add("la partie est déjà lancée, concentre-toi sur tes tasks 😄");
      break;
    case "settingsInfo": {
      const lobby = ctx.lobby || {};
      add(inLobby ? `réglages du salon : discussion ${lobby.discussionSeconds ?? 12} s, vote ${lobby.voteSeconds ?? 48} s, ${lobby.enabledRoles?.length || 22} rôles activés, carte ${mapName} 🎛️ seul le créateur peut changer` : `discussion ${ctx.discussionLeftSec != null ? `encore ${Math.max(0, Math.round(ctx.discussionLeftSec))} s` : "en cours"}, puis le vote s'ouvre 🗳️`);
      break;
    }
    case "followUp":
      if ((memory.authorAccusations || []).length) {
        const lastAccusation = memory.authorAccusations[memory.authorAccusations.length - 1];
        add(`tu m'avais dit que ${lastAccusation.to || lastAccusation} était sus 👀 t'as une preuve de plus, ou on compare les alibis ?`, `je me souviens : tu trouvais ${lastAccusation.to || lastAccusation} sus. on lui demande son alibi ?`);
      }
      else if (memory.lastIntent === "suspectWho" || memory.lastIntent === "accuseOther") add(...suspectText());
      else if (memory.lastIntent === "whereWereYou" || memory.lastIntent === "accuseMe") add(...alibiText());
      else if (memory.lastIntent === "joke") add(...JOKES);
      else add(suspect ? `je te disais : mon doute, c'est ${suspect} 👀 et toi, t'en penses quoi ?` : "je te disais que j'ai pas de suspect clair, raconte-moi ce que t'as vu toi");
      break;
    case "shortAnswer":
      add("d'accord 🐾", "ok, on fait comme ça", suspect ? `alors on regarde ${suspect} de près 👀` : "parfait, restons concentrés");
      break;
    default: {
      // Question inconnue : réponse naturelle + relance sur le jeu, jamais de silence.
      const topic = analysis.normalized.split(" ").filter(word => word.length >= 5 && !["pourquoi", "comment", "quand", "alors", "vraiment"].includes(word))[0];
      if (ghost) add("chez les fantômes on sait pas tout 👻 mais finis tes tâches, ça aide l'équipe", "hmm, bonne question, je flotte et je réfléchis… courage pour les tâches 💪");
      else if (inLobby) add(topic ? `je sais pas trop pour « ${topic} » 😅 mais je connais tout sur le jeu : rôles, cartes, boutique, demande-moi !` : "hmm, je sais pas 😅 demande-moi un truc sur les rôles, les cartes ou comment jouer !", "bonne question ! moi mon truc c'est CAT KILLEUR, tu veux une astuce ou une blague ? 😸");
      else add(topic ? `je sais pas trop pour « ${topic} », mais là on doit trouver le traître 👀 qui tu soupçonnes ?` : "hmm, je sais pas 😅 concentrons-nous : qui tu soupçonnes ?", suspect ? `aucune idée, mais mon suspect reste ${suspect}, on en parle ?` : "je sèche là-dessus, raconte-moi plutôt où t'étais toi 👀");
    }
  }

  if (!candidates.length) candidates.push("miaou ? 🐱");
  const style = analysis.style || analyzeBotStyle(ctx.text || "", memory.authorMessages || []);
  const adaptStyle = value => {
    let out = String(value || "").trim();
    if (style.angry) {
      out = out.replace(/😹|😏|🙃|🎉|✨/g, "").replace(/\s+/g, " ").trim();
      if (!/^(ok|doucement|je comprends|on se calme|respire)/i.test(out)) out = "ok, on se calme 🐾 " + out.charAt(0).toLocaleLowerCase("fr") + out.slice(1);
      if (out.length > 130) out = out.slice(0, 127).replace(/\s+\S*$/, "") + "…";
      return out;
    }
    if (style.sms) {
      if (!["keywordDefinition", "sabotageInfo"].includes(intent)) out = out
        .replace(/je sais pas/gi, "jsp").replace(/pourquoi/gi, "pk").replace(/parce que/gi, "pcq")
        .replace(/s'il te plaît/gi, "stp").replace(/t'inquiète/gi, "tkt").replace(/beaucoup/gi, "bcp")
        .replace(/vraiment/gi, "vrmt").replace(/suspect/gi, "sus").replace(/méchant/gi, "impostor")
        .replace(/coéquipier/gi, "crewmate").replace(/tâches/gi, "tasks").replace(/tâche/gi, "task")
        .replace(/corps/gi, "body").replace(/signaler/gi, "report").replace(/passage secret/gi, "vent")
        .replace(/électricité/gi, "elec").replace(/réacteur/gi, "réa").replace(/caméras/gi, "cams")
        .replace(/prêt/gi, "ready").replace(/bien joué/gi, "gg");
      const firstWord = out.split(/\s+/)[0].replace(/[^\p{L}\p{N}-]/gu, "");
      const properNames = new Set([author, botName, ...(ctx.players || []).map(player => player.name)]);
      if (!properNames.has(firstWord)) out = out.charAt(0).toLocaleLowerCase("fr") + out.slice(1);
      // Petite faute légère occasionnelle, comme un vrai joueur pressé.
      if (random() < 0.14) out = out.replace(/je suis/i, "jsuis").replace(/c'est/i, "c").replace(/tu es/i, "t'es");
      return out;
    }
    if (style.formal) {
      out = out.charAt(0).toLocaleUpperCase("fr") + out.slice(1);
      if (!/[.!?…]$/.test(out.replace(/\s*\p{Extended_Pictographic}\s*$/u, ""))) out += ".";
      return out;
    }
    if (style.funny && random() < 0.45 && !/\b(mdr|lol)\b/i.test(out)) out = pickFrom(["mdr ", "lol ", "haha "], random) + out;
    return out;
  };
  const followUpQuestion = () => {
    if (style.angry || intent === "keywordDefinition" || intent === "insult" || intent === "refusePersonal") return "";
    if (random() >= 0.34) return "";
    if (inLobby) return pickFrom([" tu es ready ?", " on start quand tout le monde est prêt ?", " tu veux une astuce ou une blague ?"], random);
    if (ghost) return pickFrom([" tu finis tes tasks avec moi ?", " tu as vu qui t'a eu ?"], random);
    if (suspect && ["suspectWho", "accuseOther", "killInfo", "ventInfo", "bodyInfo"].includes(intent)) return ` tu penses aussi que ${suspect} est sus ?`;
    if (["whereWereYou", "alibiInfo", "whatTask"].includes(intent)) return " et toi, ton alibi c'est quoi ?";
    if (["skipVote", "safeInfo", "stackInfo"].includes(intent)) return " on vote ou on skip, toi ?";
    return pickFrom([" toi, tu soupçonnes qui ?", " t'as vu un truc louche ?", " on reste en stack après ?"], random);
  };
  const used = new Set(memory.usedTexts || []);
  const shuffledCandidates = [...candidates].sort(() => random() - 0.5);
  let text = "";
  for (const candidate of shuffledCandidates) {
    let adapted = adaptStyle(candidate);
    if (memory.lastIntent === intent && (memory.askedCount || 0) >= 1 && intent !== "joke" && random() < 0.65) {
      adapted = adaptStyle(pickFrom(["je te l'ai déjà dit 😄 ", "encore ? bon, je répète : ", "tu me l'as déjà demandé, mais ok : "], random) + candidate);
    } else if (!style.angry && random() < 0.18 && personality.openers.some(Boolean)) {
      const opener = pickFrom(personality.openers, random);
      if (opener && !adapted.startsWith(opener)) adapted = opener + adapted;
    }
    adapted += followUpQuestion();
    if (!style.angry && random() < 0.24 && !/\p{Extended_Pictographic}/u.test(adapted)) adapted += " " + pickFrom(personality.emojis, random);
    if (adapted.length > 160) adapted = adapted.slice(0, 157).replace(/\s+\S*$/, "") + "…";
    text = adapted;
    if (!used.has(text)) break;
  }
  return { text, intent, analysis, style };
}
