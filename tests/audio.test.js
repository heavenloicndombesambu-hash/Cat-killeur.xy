import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
const server = readFileSync(new URL("../server/index.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../client/styles.css", import.meta.url), "utf8");

test("audio 100 % synthétisé : aucun fichier audio ni musique reprise", () => {
  assert.match(app, /Audio CAT KILLEUR : 100 % synthétisé en code avec WebAudio/);
  assert.match(app, /window\.AudioContext\|\|window\.webkitAudioContext/);
  assert.match(app, /createOscillator\(\)/);
  assert.match(app, /createBuffer\(1,ctx\.sampleRate,ctx\.sampleRate\)/);
  assert.doesNotMatch(app, /\.(mp3|wav|ogg|m4a)\b/i);
  assert.doesNotMatch(app, /new Audio\(/);
});

test("musiques en boucle pour menu, lobby, partie, réunion, boutique, victoire et défaite", () => {
  for (const track of ["menu", "lobby", "game", "meeting", "shop", "victory", "defeat"]) {
    assert.match(app, new RegExp(`\\b${track}:\\{tempo:`), `piste ${track} manquante`);
  }
  for (const marker of [
    'setMusicTrack("menu")',
    'setMusicTrack("lobby")',
    'setMusicTrack("shop")',
    'setMusicTrack("meeting")',
    'setMusicTrack("game")',
    '"victory"',
    '"defeat"',
    "function scheduleMusicStep",
    "music.step%32",
    "linearRampToValueAtTime(0,t+.45)",
  ]) assert.ok(app.includes(marker), marker + " manquant");
});

test("sons du jeu : pas, tâches, élimination, alertes, vote, boutique et voix", () => {
  for (const name of [
    "click", "step", "ghost-step", "task-open", "task-progress", "task-done",
    "kill", "death", "ghost", "vent", "sabotage", "repair", "door",
    "countdown", "countdown-go", "report", "emergency", "vote-select", "vote",
    "eject", "buy", "cataris", "equip", "claim", "power", "victory", "defeat",
    "miaou", "meuh",
  ]) {
    assert.ok(app.includes(`case "${name}"`) || app.includes(`case "${name}":`), `son ${name} manquant`);
  }
  for (const marker of [
    'sfx("countdown")',
    'sfx("countdown-go")',
    'sfx("buy")',
    'sfx("claim")',
    'sfx("vote")',
    'sfx(pl.alive?"step":"ghost-step")',
    'sfx(next.meeting.kind==="emergency"?"emergency":"report")',
  ]) assert.ok(app.includes(marker), marker + " manquant");
});

test("démarrage seulement après un toucher et échec audio silencieux", () => {
  assert.match(app, /let audioCtx=null,audioUnlocked=false/);
  assert.match(app, /if\(!audioUnlocked\)return null;/);
  assert.match(app, /document\.addEventListener\("pointerdown",unlockAudio,\{capture:true\}\)/);
  assert.match(app, /document\.addEventListener\("keydown",unlockAudio,\{capture:true\}\)/);
  assert.match(app, /audioCtx\.resume\(\)\.catch\(\(\)=>\{\}\)/);
  assert.match(app, /visibilitychange/);
  // Anti-rafale après retour d'arrière-plan et anti-spam des effets.
  assert.match(app, /music\.nextTime<ctx\.currentTime-\.12/);
  assert.match(app, /lastSfxAt\.get\(name\)/);
});

test("réglages sons, musique, vibrations et volumes séparés sauvegardés", () => {
  for (const marker of [
    'id="set-sound"',
    'id="set-music"',
    'id="set-vibration"',
    'id="set-sound-volume"',
    'id="set-music-volume"',
    'id="test-sound"',
    'id="test-music"',
    "Volume des sons",
    "Volume de la musique",
    "soundVolume:clampVolume(savedSettings.soundVolume,.8)",
    "musicVolume:clampVolume(savedSettings.musicVolume,.55)",
    "soundVolume:state.settings.soundVolume",
    "musicVolume:state.settings.musicVolume",
    "function applyAudioSettings()",
    "function vibrate(pattern)",
  ]) assert.ok(app.includes(marker), marker + " manquant");
  assert.match(css, /\.setting-row\{[^}]*flex-wrap:wrap/);
  // Côté compte : valeurs par défaut, normalisation bornée et validation stricte.
  assert.match(server, /soundVolume:\.8,musicVolume:\.55/);
  assert.match(server, /\["soundVolume","musicVolume"\]/);
  assert.match(server, /Math\.min\(1,Math\.max\(0,value\[key\]\)\)/);
  assert.match(server, /key==="soundVolume"\|\|key==="musicVolume"/);
  assert.match(server, /value<0\|\|value>1/);
});
