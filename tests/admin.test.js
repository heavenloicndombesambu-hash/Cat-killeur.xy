import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ADMIN_CODE_CELL_MS, ADMIN_CODE_MAX, cellMessage, decideAdminCodeClaim, hasAdminCode } from "../server/admin-code.js";

// Comptes administrateurs : code 7A3 dans le pseudo (les deux créateurs),
// panneau réservé aux admins, Cataris infini côté serveur.
// Sans PostgreSQL local, on vérifie le comportement sans base (503 propre,
// CSRF avant tout) et les garde-fous présents dans le code ; les actions
// avec base (ban, Cataris, nomination) restent à valider en production.

async function getFreePort(){
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port}=server.address();
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}

test("admin sans base : 503 propre, CSRF refusé avant tout",async t=>{
  const port=await getFreePort();
  const child=spawn(process.execPath,["server/index.js"],{
    env:{...process.env,PORT:String(port),DATABASE_URL:""},
    stdio:["ignore","pipe","pipe"]
  });
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  const base="http://127.0.0.1:"+port;
  for(let attempt=0;attempt<40;attempt++){
    try{await fetch(base+"/health");break;}
    catch{await new Promise(resolve=>setTimeout(resolve,100));}
  }
  const overview=await fetch(base+"/api/admin/overview");
  assert.equal(overview.status,503);

  const noCsrf=await fetch(base+"/api/admin/accounts/00000000-0000-4000-8000-000000000000/ban",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({banned:true})
  });
  assert.equal(noCsrf.status,403);
  assert.match((await noCsrf.json()).error,/CSRF|X-CK-Client/);

  const withCsrf=await fetch(base+"/api/admin/rooms/ABC234",{
    method:"DELETE",headers:{"Content-Type":"application/json","X-CK-Client":"1"}
  });
  assert.equal(withCsrf.status,503);
});

test("admin : garde-fous serveur, code 7A3 et Cataris infini",async ()=>{
  const server=await readFile("server/index.js","utf8");
  // Code 7A3 dans le pseudo + option de verrouillage par pseudos exacts.
  const adminCode=await readFile("server/admin-code.js","utf8");
  assert.match(adminCode,/includes\("7a3"\)/);
  assert.match(server,/evaluateAdminCode/);
  assert.match(server,/ADMIN_CODE_7A3/);
  assert.match(server,/ADMIN_USERNAMES/);
  // Chaque route admin passe par requireAdmin : 401 non connecté, 403 non-admin.
  assert.match(server,/async function requireAdmin/);
  assert.match(server,/Accès réservé aux administrateurs/);
  assert.match(server,/if\(!url\.pathname\.startsWith\("\/api\/admin\/"\)\)return false;\s*\n const admin=await requireAdmin/);
  // Actions réelles et journalisées.
  for(const marker of ["/api/admin/overview","grant_cataris","DELETE FROM account_sessions","grant_admin","revoke_admin","DELETE FROM game_rooms"])
    assert.ok(server.includes(marker),"marqueur admin manquant : "+marker);
  // Cataris infini réel : achat boutique non bloqué et non débité pour un admin.
  assert.match(server,/adminInfinite=isAdminAccount\(account\)/);
  assert.match(server,/catarisInfinite:isAdminAccount\(account\)/);
  // Jamais admin par défaut en base.
  const schema=await readFile("database/schema.sql","utf8");
  assert.match(schema,/ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(schema,/grant_admin/);
});

test("admin : panneau visible seulement pour les admins, ∞ affiché",async ()=>{
  const client=await readFile("client/app.js","utf8");
  assert.match(client,/async function adminScreen/);
  assert.match(client,/if\(!state\.account\?\.isAdmin\)/);
  assert.match(client,/state\.account\.isAdmin\?"<div class='form-actions'><button class='action-button' type='button' data-action='admin'>/);
  assert.match(client,/∞ Cataris \(infini/);
  assert.match(client,/data-admin-ban/);
  assert.match(client,/data-admin-delete-room/);
  // Aucune mention d'IA dans les textes joueur.
  assert.doesNotMatch(client,/ChatGPT|intelligence artificielle/i);
});

test("cellule 7A3 : 2 places, le 3e part en cellule 2 heures",()=>{
  const base={codeEnabled:true,hasCode:true,listed:false,panelAdmin:false,isHolder:false,cellServedForCurrent:false};
  assert.equal(ADMIN_CODE_MAX,2);
  assert.equal(ADMIN_CODE_CELL_MS,2*60*60*1000);
  // Les 2 premieres places sont accordees, la 3e demande part en cellule.
  assert.equal(decideAdminCodeClaim({...base,holders:0}),"grant");
  assert.equal(decideAdminCodeClaim({...base,holders:1}),"grant");
  assert.equal(decideAdminCodeClaim({...base,holders:2}),"cell");
  assert.equal(decideAdminCodeClaim({...base,holders:5}),"cell");
  // Un des 2 admins legitimes garde toujours sa place, jamais de cellule.
  assert.equal(decideAdminCodeClaim({...base,isHolder:true,holders:2}),"holder");
  // Admin du panneau ou pseudo exact ADMIN_USERNAMES : protege, hors places.
  assert.equal(decideAdminCodeClaim({...base,panelAdmin:true,holders:2}),"panel");
  assert.equal(decideAdminCodeClaim({...base,listed:true,holders:2}),"listed");
  // Cellule deja purgee pour ce pseudo : reconnexion normale, pas admin.
  assert.equal(decideAdminCodeClaim({...base,holders:2,cellServedForCurrent:true}),"served");
  // Code desactive (ADMIN_CODE_7A3=off) ou pas de code : aucune cellule.
  assert.equal(decideAdminCodeClaim({...base,codeEnabled:false,hasCode:false,holders:2}),"none");
  assert.equal(decideAdminCodeClaim({...base,hasCode:false,holders:2}),"none");
  assert.equal(hasAdminCode("heaven7a3",true),true);
  assert.equal(hasAdminCode("heaven7a3",false),false);
  assert.equal(hasAdminCode("heaven",true),false);
  // Message joueur clair, avec duree restante, sans mention d'IA.
  const message=cellMessage(new Date(Date.now()+ADMIN_CODE_CELL_MS));
  assert.match(message,/Cellule/);
  assert.match(message,/2 heures/);
  assert.match(message,/2 h/);
  assert.doesNotMatch(message,/ChatGPT|intelligence artificielle/i);
});

test("cellule 7A3 : garde-fous serveur, base et ecran joueur",async ()=>{
  const server=await readFile("server/index.js","utf8");
  // Verrou anti-course + comptage des seules places du code.
  assert.match(server,/pg_advisory_xact_lock\(730073\)/);
  assert.match(server,/admin_source='code_7a3'/);
  // Cellule = ban temporaire 2 h, sessions fermees, journalisee.
  assert.match(server,/banned_until=now\(\)\+interval '2 hours'/);
  assert.match(server,/'cell_7a3'/);
  assert.match(server,/DELETE FROM account_sessions WHERE account_id=\$1/);
  // Creation, connexion et changement de pseudo passent par la regle.
  assert.equal((server.match(/evaluateAdminCode\(client/g)||[]).length>=4,true);
  assert.match(server,/sendCell\(res,verdict\.cellUntil\)/);
  assert.match(server,/isCellBan\(account\)/);
  // Reconciliation au demarrage + expiration des bans temporaires.
  assert.match(server,/reconcileAdminCode/);
  assert.match(server,/banned_until<=now\(\)/);
  // Retrait d'un admin du code depuis le panneau : place liberee.
  assert.match(server,/admin_code_cell_for=\$2/);
  const schema=await readFile("database/schema.sql","utf8");
  assert.match(schema,/ADD COLUMN IF NOT EXISTS admin_source TEXT/);
  assert.match(schema,/ADD COLUMN IF NOT EXISTS admin_code_cell_for TEXT/);
  assert.match(schema,/'cell_7a3'/);
  const client=await readFile("client/app.js","utf8");
  assert.match(client,/function cellScreen/);
  assert.match(client,/Tu es en cellule/);
  assert.match(client,/error\.data\?\.code==="cell_7a3"/);
  assert.doesNotMatch(client,/ChatGPT|intelligence artificielle/i);
});

test("admin : nouvelles commandes comptes, modération, salons et stats",async ()=>{
  const server=await readFile("server/index.js","utf8");
  const client=await readFile("client/app.js","utf8");
  const schema=await readFile("database/schema.sql","utf8");
  // Routes serveur des nouvelles commandes.
  for(const marker of [
    "/api/admin/announce","/api/announcement","stats:{","sanctioned:",
    "grant_xp","gift_item","remove_item","reset_progress","set_premium",
    "account_warnings","cell_admin","room_close","room_kick","room_start","room_stop",
    "logModeration","broadcastAnnouncement","adminTarget"
  ]) assert.ok(server.includes(marker),"marqueur commande admin manquant : "+marker);
  for(const route of ["xp","items","reset","premium","warn","cell"])
    assert.ok(server.includes("/"+route+"$/i"),"route admin manquante : "+route);
  // Protections : jamais soi-même, jamais un admin en cellule, confirmations.
  assert.match(server,/Tu ne peux pas te mettre en cellule toi-même/);
  assert.match(server,/Impossible de mettre un administrateur en cellule/);
  assert.match(server,/Tu ne peux pas t'avertir toi-même/);
  assert.match(server,/scope pass, progression ou all, avec confirm=true/);
  assert.match(server,/entre 5 minutes et 7 jours/);
  // Le détail d'un compte n'expose jamais le mot de passe ni son hash.
  const adminSection=server.slice(server.indexOf("async function adminApi"));
  assert.doesNotMatch(adminSection,/password_hash/);
  // Journalisation étendue + avertissements en base, cible nullable (annonces).
  for(const action of ["grant_xp","remove_item","reset_progress","set_premium","warn","cell_admin","announce","room_close","room_kick","room_start","room_stop"])
    assert.ok(schema.includes("'"+action+"'"),"action de modération manquante en base : "+action);
  assert.match(schema,/CREATE TABLE IF NOT EXISTS account_warnings/);
  assert.match(schema,/ALTER TABLE moderation_actions ALTER COLUMN target_id DROP NOT NULL/);
  // Panneau : sections, statistiques, boutons de chaque commande.
  for(const marker of [
    "admin-stats","Joueurs en ligne","Parties jouées","data-admin-announce",
    "data-admin-detail","data-admin-xp","data-admin-gift","data-admin-remove-item",
    "data-admin-premium","data-admin-warn","data-admin-cell","data-admin-reset",
    "Cellule et bannis","data-admin-room-action","data-admin-kick-room",
    "checkAnnouncement","Avertissement :"
  ]) assert.ok(client.includes(marker),"marqueur panneau admin manquant : "+marker);
  assert.doesNotMatch(client,/ChatGPT|intelligence artificielle/i);
});

test("admin : le rôle est gardé après un changement de pseudo", async () => {
  const base = { codeEnabled: true, hasCode: false, listed: false, listedAdmin: false, listedStillValid: false, panelAdmin: false, isHolder: false, holders: 1, cellServedForCurrent: false };
  // Admin du code qui retire 7A3 de son pseudo : il garde rôle et place,
  // même si l'autre place est prise (holders = les autres détenteurs).
  assert.equal(decideAdminCodeClaim({ ...base, isHolder: true, holders: 1 }), "holder");
  assert.equal(decideAdminCodeClaim({ ...base, isHolder: true, hasCode: true, holders: 1 }), "holder");
  // Admin du panneau renommé, avec ou sans code : protégé, jamais de cellule.
  assert.equal(decideAdminCodeClaim({ ...base, panelAdmin: true, holders: 2 }), "panel");
  assert.equal(decideAdminCodeClaim({ ...base, panelAdmin: true, hasCode: true, holders: 2 }), "panel");
  // Admin ADMIN_USERNAMES renommé : gardé tant que le pseudo d'origine
  // reste dans la liste, retiré seulement si on l'enlève de la liste.
  assert.equal(decideAdminCodeClaim({ ...base, listedAdmin: true, listedStillValid: true, holders: 2 }), "listed");
  assert.equal(decideAdminCodeClaim({ ...base, listedAdmin: true, listedStillValid: false, holders: 2 }), "listed-removed");
  // Code désactivé : le rôle du code tombe, sauf admin aussi dans la liste.
  assert.equal(decideAdminCodeClaim({ ...base, isHolder: true, codeEnabled: false }), "code-off");
  assert.equal(decideAdminCodeClaim({ ...base, isHolder: true, codeEnabled: false, listed: true }), "listed");
  // Un non-admin qui ajoute 7A3 à son pseudo ne contourne pas la limite :
  // places occupées (même par des admins renommés) = cellule, place libre
  // (libérée par un retrait du panneau) = admin du code.
  assert.equal(decideAdminCodeClaim({ ...base, hasCode: true, holders: 2 }), "cell");
  assert.equal(decideAdminCodeClaim({ ...base, hasCode: true, holders: 1 }), "grant");
  // Garde-fous serveur : les détenteurs renommés comptent dans les 2 places
  // (plus de filtre sur le pseudo), pseudo d'origine de la liste conservé.
  const server = await readFile("server/index.js", "utf8");
  assert.match(server, /admin_source='code_7a3' AND \(\$1::uuid IS NULL OR id<>\$1\)/);
  assert.doesNotMatch(server, /username_normalized LIKE '%7a3%'/);
  assert.match(server, /admin_listed_username/);
  assert.match(server, /decision==="code-off"\|\|decision==="listed-removed"/);
  const schema = await readFile("database/schema.sql", "utf8");
  assert.match(schema, /ADD COLUMN IF NOT EXISTS admin_listed_username TEXT/);
  const docs = await readFile("docs/ADMIN.md", "utf8");
  assert.match(docs, /garde son rôle même s'il change de pseudo/);
});
