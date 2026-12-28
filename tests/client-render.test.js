import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");

test("le rendu en ligne déclare son état (bug canvas gris-vert du 27/12)", () => {
  assert.match(app, /const gameVisualPlayers=new Map\(\)/);
  assert.match(app, /let gameRenderCanvas=null,gameRenderContext=null,gameRenderFrame=0/);
  // La boucle d'animation se reprogramme avant tout dessin : une erreur ne fige plus l'écran.
  const draw = app.slice(app.indexOf("function drawOnlineWorld"));
  assert.ok(draw.indexOf("requestAnimationFrame(drawOnlineWorld)") < draw.indexOf("drawGameMap(ctx,time)"));
  // Les bots vaches reçoivent une vraie couleur, pas la phase d'animation.
  assert.doesNotMatch(app, /drawCow\(ctx,visual\.x,visual\.y,walkPhase/);
});

test("gameplay type Among Us : joystick, dock contextuel, mini-carte, rôle", () => {
  for (const marker of ['id="joystick"', "gameMoveVector", "dockHtml", 'id="game-minimap"', "roleRevealHtml", "task-bar", "meeting-banner"])
    assert.ok(app.includes(marker), marker + " manquant");
  for (const label of ["UTILISER", "SIGNALER", "ÉLIMINER"])
    assert.ok(app.includes(label), label + " manquant");
  assert.match(css, /#joystick\{/);
  assert.match(css, /\.action-dock\{/);
});

test("plein écran et PWA iOS", () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /apple-mobile-web-app-capable/);
  assert.match(html, /rel="manifest"/);
  assert.match(app, /requestFullscreen/);
  assert.ok(existsSync(new URL("../client/manifest.webmanifest", import.meta.url)));
  const manifest = JSON.parse(readFileSync(new URL("../client/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.display, "fullscreen");
});

test("joystick : arrêt net global, pas de déplacement fantôme (27/12)", () => {
  // Le relâchement est écouté sur tout le document : même si l'écran est reconstruit, ça s'arrête.
  assert.match(app, /document\.addEventListener\("pointerup",event=>\{if\(event\.pointerId===joystickPointer\)stopJoystick\(\);\}\)/);
  assert.match(app, /document\.addEventListener\("pointercancel",event=>\{if\(event\.pointerId===joystickPointer\)stopJoystick\(\);\}\)/);
  assert.match(app, /window\.addEventListener\("blur",stopJoystick\)/);
  // L'arrêt efface la direction en file et recentre le knob.
  const stop = app.slice(app.indexOf("function stopJoystick"), app.indexOf("function updateJoystick"));
  assert.match(stop, /joystickVector=null/);
  assert.match(stop, /gameMovePending=null/);
  assert.match(stop, /translate\(-50%,-50%\)/);
  // Plus d'écoute uniquement sur l'élément joystick détachable.
  assert.doesNotMatch(app, /joy\.onpointerup/);
});

test("pas de flash : les positions seules ne reconstruisent pas l'écran (27/12)", () => {
  assert.match(app, /function liveGameSignature\(game\)/);
  // En partie seulement : depuis le lobby, la même signature doit quand même
  // faire entrer le joueur en partie (régression multijoueur 28/12).
  assert.match(app, /if\(document\.querySelector\("#game-live"\)&&signature===state\.liveSignature\)\{refreshLiveHud\(data\.game\);refreshMeeting\(data\.game\);return;\}/);
  // Les positions visuelles ne sont effacées qu'à une nouvelle partie.
  assert.match(app, /if\(state\.renderedGameId!==game\.id\)\{gameVisualPlayers\.clear\(\)/);
  // L'animation d'entrée ne se rejoue plus à chaque mise à jour.
  assert.match(css, /\.live-game\{animation:none\}/);
  // Toast obstacle anti-spam renforcé et messages dédupliqués.
  assert.match(app, /lastObstacleToast\|\|0\)<6000/);
  assert.match(app, /const same=toast\.classList\.contains\("show"\)&&toast\.textContent===message/);
});

test("vue du haut : caméra douce centrée sur le joueur, déplacement libre", () => {
  assert.match(app, /gameCamera\.x\+=\(targetCamX-gameCamera\.x\)\*Math\.min\(1,lerpAlpha\*1\.6\)/);
  assert.match(app, /const focusX=meVisual/);
  // Vitesse proportionnelle à la poussée du joystick.
  assert.match(app, /joystickVector=len>10\?\[dx,dy,Math\.min\(1,len\/max\)\]:null/);
  assert.match(app, /speedScale=1/);
});

test("tous les skins sont adaptables en chat et visibles en partie", () => {
  const ids = ["roi-solaire","gardien-abysses","dragon-jade","astronaute-nebuleuse","samourai-ecarlate","sorcier-lucioles","chevalier-cristal","ninja-nocturne","botaniste-lunaire","dj-neon","explorateur-jungle","prince-marees","cyber-samourai","detective-vintage","champion-etoiles","gardien-recoltes","alchimiste-dore","yeti-neiges","gardien-temple","patissier-nuage","pharaon-solaire","esprit-aurores"];
  for (const id of ids) assert.ok(app.includes('"' + id + '"'), id + " sans style chat");
  assert.match(app, /drawCat\(ctx,visual\.x,visual\.y\+floatY,ghost\?"#b3e5fc":palette\[0\]/);
  assert.match(app, /drawCatPet\(ctx,visual\.x,visual\.y,pl\.cosmetics\?\.petId/);
  assert.match(app, /drawCatDecoration\(ctx,visual\.x,visual\.y,pl\.cosmetics\?\.decorationId/);
  // En partie en ligne, tout le monde est un chat (plus de vache alternée).
  const online = app.slice(app.indexOf("function drawOnlineWorld"), app.indexOf("function dockHtml"));
  assert.doesNotMatch(online, /drawCow/);
});

test("boutique : aperçu du chat portant chaque skin", () => {
  assert.match(app, /data-preview-skin=/);
  assert.match(app, /function paintSkinPreviews\(root\)/);
  assert.match(app, /drawCat\(ctx,W\/2,H\/2\+16,palette\[0\],palette\[1\],0\.6,false,cosmetics\)/);
  assert.match(css, /\.skin-preview\{/);
  // Aucune mention d'IA dans les textes du jeu.
  assert.doesNotMatch(app, /chatgpt|intelligence artificielle|généré par/i);
});

test("réunions et votes beaux : alerte, cartes, chat, résultats", () => {
  for (const marker of ["CORPS SIGNALÉ !", "RÉUNION D'URGENCE !", "meetingHtml", "voteCardHtml", "data-vote-select",
    "data-vote-confirm", "CONFIRMER", "Passer", "data-meeting-timer", "data-meeting-count", "A VOTÉ ✓",
    "meeting-chat-form", "data-quick-chat", "Je l'ai vu près du corps", "meetingResultHtml",
    "C'était un MÉCHANT", "Personne n'est éliminé", "data-game-emergency", "refreshMeeting", "startMeetingClock"])
    assert.ok(app.includes(marker), marker + " manquant");
  // Le chat et les votes se mettent à jour en place, sans reconstruire l'écran (leçon joystick).
  assert.match(app, /refreshLiveHud\(data\.game\);refreshMeeting\(data\.game\);return;/);
  assert.match(app, /box\.insertAdjacentHTML\("beforeend",chatMessageHtml\(m\)\)/);
  // Les bots qui parlent sont marqués BOT dans le chat, pas déguisés en humains.
  assert.ok(app.includes("chat-bot-tag") && css.includes(".chat-bot-tag"));
  for (const sel of [".meeting-alert{", ".vote-card{", ".chat-messages{", ".meeting-result{", ".vote-grid{"])
    assert.ok(css.includes(sel), sel + " manquant");
});

test("animations vivantes : pattes, regard, particules, carte, reduced-motion", () => {
  for (const marker of ["pawSwing", "gazeX", "earWiggle", "spawnParticles", "drawParticles", "noteGameEffects",
    "visual.moving", "reducedMotion", "confetti", "sabotage-alarm", "finishedHtml"])
    assert.ok(app.includes(marker), marker + " manquant");
  assert.match(css, /@keyframes ck-confetti/);
  assert.match(css, /@keyframes ck-alarm/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  // Particules plafonnées pour garder les performances iPhone.
  assert.match(app, /gameParticles\.length<140/);
});

test("fantômes actifs côté client : rendu translucide, dock tâches, chat séparé", () => {
  for (const marker of ["ghost-banner", "TU ES UN FANTÔME", "ghost-use", "Chat des fantômes",
    "Message aux fantômes", "ghost-msg", "floatY", "meGhost"])
    assert.ok(app.includes(marker), marker + " manquant");
  // Le dock d'un fantôme ne propose que la tâche, jamais signaler/éliminer.
  const dock = app.slice(app.indexOf("function dockHtml"), app.indexOf("function roleRevealHtml"));
  const ghostDock = dock.slice(dock.indexOf("if(!me.alive)"), dock.indexOf("if(game.yourVent)"));
  assert.ok(ghostDock.includes("data-game-task"));
  assert.doesNotMatch(ghostDock, /data-game-report|data-game-kill|data-game-emergency/);
  assert.match(css, /\.ghost-banner\{/);
  assert.match(css, /@keyframes ck-ghost-float/);
});

test("intro chat et vache : Miaou, Meuh, logo, skippable, reduced-motion", () => {
  for (const marker of ['id="intro-stage"', "Miaou", "Meuh", "startIntro", "playVoice",
    "intro-bubble-cat", "intro-bubble-cow", "intro-logo", "Passer"])
    assert.ok(app.includes(marker), marker + " manquant");
  // La vache marche (pattes, queue, oreilles) comme le chat.
  assert.match(app, /function drawCow\(ctx,x,y,color="#f5e6c8",phase=0,isSelf=false,anim=null\)/);
  // Sons seulement après interaction et si les sons sont activés.
  assert.match(app, /if\(!state\.settings\.sound\)return;/);
  assert.match(app, /canvas\.addEventListener\("pointerdown"/);
  assert.match(css, /\.intro-bubble\{/);
  assert.match(css, /@keyframes ck-logo-drop/);
  assert.match(css, /@keyframes ck-bubble-pop/);
});

test("interface finie : icônes dessinées, palette bleu/violet/cyan, textes de jeu", () => {
  assert.ok((html.match(/class="ui-icon"/g) || []).length >= 10, "icônes SVG manquantes");
  assert.doesNotMatch(html, /🎒|🏆|🏅|🐮|BUILD DE DÉVELOPPEMENT|EN CONSTRUCTION/);
  assert.match(css, /--violet:#7c4dff/);
  assert.match(css, /\.ui-icon\{/);
  assert.match(app, /Qui est le traître/);
  assert.doesNotMatch(app, /PREMIÈRE VERSION JOUABLE/);
});

test("lobby créateur : durées, rôles et réunion bloquée sur le chat", () => {
  assert.match(app, /RÉGLAGES DE LA PARTIE/);
  assert.match(app, /data-room-role/);
  assert.match(app, /TOUT ACTIVER \(22 RÔLES\)/);
  assert.match(app, /CLASSIQUE \(16 RÔLES\)/);
  assert.match(app, /meeting-locked/);
  assert.match(app, /bloqué sur le chat/);
  assert.doesNotMatch(app, /ChatGPT|intelligence artificielle/i);
});

test("chat visible immédiatement : réunion plein écran, onglets, chat de salon (27/12)", () => {
  // Le panneau de réunion est fixe plein écran : plus besoin de scroller.
  assert.match(css, /\.meeting-panel\{position:fixed;z-index:80;/);
  assert.match(css, /100dvh|env\(safe-area-inset-top\)/);
  // Onglets Discussion / Vote, discussion d'abord pendant la phase de chat.
  for (const marker of ["data-meeting-tab", "data-meeting-pane", "setMeetingTab", "meeting-pane-chat",
    "meeting-pane-vote", "data-chat-badge", "La discussion commence"])
    assert.ok(app.includes(marker), marker + " manquant");
  const meeting = app.slice(app.indexOf("function meetingHtml"), app.indexOf("function chatMessageHtml"));
  assert.ok(meeting.indexOf('data-meeting-pane="chat"') < meeting.indexOf('data-meeting-pane="vote"'),
    "le chat doit venir avant les cartes de vote");
  assert.ok(meeting.indexOf('id="chat-messages"') < meeting.indexOf('class="vote-grid"'),
    "les messages doivent précéder la grille de vote dans le DOM");
  // Le panneau n'est plus enterré à la fin des actions (tâches/pouvoirs).
  const render = app.slice(app.indexOf("function renderOnlineGame"));
  assert.ok(render.indexOf("meetingHtml(game)") < render.indexOf('class="live-controls"'),
    "la réunion doit être rendue juste après la scène");
  // Bascule automatique vers le vote quand la discussion se termine.
  assert.match(app, /!discussing&&state\.meetingTab==="chat"&&!state\.meetingTabManual/);
  // Messages rapides en rangée défilante, saisie toujours visible en bas du panneau.
  assert.match(css, /\.quick-chat\{flex:none;flex-wrap:nowrap;overflow-x:auto;/);
  assert.match(css, /\.meeting-chat \.chat-messages\{flex:1;min-height:90px;max-height:none;/);
  // Chat de salon visible sous le code, saisie préservée pendant les reconstructions.
  for (const marker of ["lobbyChatHtml", "CHAT DU SALON", "lobby-chat-form", "data-lobby-quick",
    "sendLobbyChat", "state.lobbyDraft", "lobbyWasFocused"])
    assert.ok(app.includes(marker), marker + " manquant");
  const lobby = app.slice(app.indexOf("function lobbyScreen"), app.indexOf("async function startOnlineGame"));
  assert.ok(lobby.indexOf("lobbyChatHtml(room)") < lobby.indexOf("roomSettingsHtml(room)"),
    "le chat du salon doit être avant les réglages");
  assert.match(css, /\.lobby-messages\{max-height:190px;/);
  // Clavier iPhone : le panneau suit la zone visible, saisie jamais cachée.
  assert.match(app, /visualViewport/);
  assert.match(app, /function fitMeetingPanel/);
});
