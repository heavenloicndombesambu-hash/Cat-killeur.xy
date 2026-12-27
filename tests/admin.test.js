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
