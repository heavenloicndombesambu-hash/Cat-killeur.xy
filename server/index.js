import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import { ADMIN_CODE_CELL_REASON, cellMessage, decideAdminCodeClaim, hasAdminCode } from "./admin-code.js";
import { dailyShopSelection, dailyShopPriceFor } from "./daily-shop.js";
import { composeBotReply, analyzeBotMessage } from "./bot-brain.js";
import { detectInsult, moderationSanction, moderationWarningMessage, MODERATION_STRIKE_WINDOW_MS } from "./moderation.js";
import { createGame, publicGame, normalizeRoomSettings, ROLE_CATALOG, CLASSIC_ROLES, DISCUSSION_OPTIONS, VOTE_OPTIONS, PLAYER_SPEED_OPTIONS, VISION_OPTIONS, KILL_COOLDOWN_OPTIONS, TASK_COUNT_OPTIONS, EMERGENCY_OPTIONS, MAP_NAMES, normalizeMapName, mapCatalogSummary, publicMapData, movePlayer, completeTask, startTask, useVent, eliminatePlayer, useRolePower, startSabotage, repairSabotage, reportBody, callEmergencyMeeting, sendMeetingMessage, vote, botTurn, addModerationMeetingMessage, endGameStats, useConsole } from "./game-engine.js";
const scrypt=promisify(scryptCallback);
const pool=process.env.DATABASE_URL?new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.NODE_ENV==="production"?{rejectUnauthorized:false}:undefined,max:8,idleTimeoutMillis:30000,connectionTimeoutMillis:10000}):null;
let databaseReady=false;
let globalAnnouncement=null; // annonce admin en memoire, expiree automatiquement
// Modération du chat : signalements des bots en mémoire (et en base si
// disponible), avertissements automatiques, cellule en cas de récidive.
const moderationReports=[];
const moderationCells=new Map();
const SESSION_COOKIE="ck_session";
const SESSION_DAYS=30;
function cookieValue(req,name){const raw=req.headers.cookie||"";for(const part of raw.split(";")){const [key,...value]=part.trim().split("=");if(key===name)return decodeURIComponent(value.join("="));}return null;}
function sessionHash(token){return createHash("sha256").update(token).digest("hex");}
function setSessionCookie(res,token,maxAge=SESSION_DAYS*86400){res.setHeader("Set-Cookie",SESSION_COOKIE+"="+encodeURIComponent(token)+"; Path=/; HttpOnly; SameSite=Lax; Max-Age="+maxAge+(process.env.NODE_ENV==="production"?"; Secure":""));}
async function passwordHash(password){const salt=randomBytes(16);const derived=await scrypt(password,salt,64);return "scrypt$"+salt.toString("hex")+"$"+Buffer.from(derived).toString("hex");}
async function verifyPassword(password,encoded){try{const [scheme,saltHex,keyHex]=encoded.split("$");if(scheme!=="scrypt")return false;const expected=Buffer.from(keyHex,"hex");const actual=Buffer.from(await scrypt(password,Buffer.from(saltHex,"hex"),expected.length));return expected.length===actual.length&&timingSafeEqual(expected,actual);}catch{return false;}}
function normalizedUsername(value){return value.normalize("NFKC").toLocaleLowerCase("fr");}
// Comptes administrateurs (demande des createurs du jeu) : seuls 2 comptes
// peuvent etre admin avec le code "7A3" dans le pseudo (les deux createurs,
// premieres places prises = premieres gardees). Une 3e personne qui met le
// code n'est pas admin et part en "cellule" 2 heures (ban temporaire).
// Un admin déjà en place (code, panneau ou liste) garde son rôle même s'il
// change de pseudo, y compris sans 7A3, et sa place 7A3 reste occupée :
// seul un retrait explicite depuis le panneau la libère.
// Un admin peut aussi en nommer d'autres depuis le panneau (admin_source
// 'panel', sans utiliser de place 7A3). Pour verrouiller sur les deux pseudos
// exacts, definir ADMIN_USERNAMES (pseudos exacts separes par des virgules)
// ET ADMIN_CODE_7A3=off sur Render : le code est alors desactive, plus de
// cellule, seuls les pseudos exacts (et les admins du panneau) sont admins.
// Voir docs/ADMIN.md.
const ADMIN_USERNAMES=new Set(String(process.env.ADMIN_USERNAMES||"").split(",").map(name=>normalizedUsername(name.trim())).filter(Boolean));
const ADMIN_CODE_ENABLED=String(process.env.ADMIN_CODE_7A3||"on").toLocaleLowerCase("fr")!=="off";
function isListedAdmin(username){return ADMIN_USERNAMES.has(normalizedUsername(String(username||"")));}
function isEnvAdmin(username){return isListedAdmin(username);}
function isAdminAccount(account){return Boolean(account&&(account.is_admin||isListedAdmin(account.username)));}
function isCellBan(account){return Boolean(account&&account.is_banned&&account.ban_reason===ADMIN_CODE_CELL_REASON&&account.banned_until&&new Date(account.banned_until)>new Date());}
function sendCell(res,cellUntil){sendJson(res,403,{error:cellMessage(cellUntil),code:"cell_7a3",cellUntil:new Date(cellUntil).toISOString()});}
// Verrou transactionnel : deux creations/changements de pseudo simultanes ne
// peuvent pas prendre la meme place 7A3 ni depasser la limite de 2.
async function lockAdminCode(client){await client.query("SELECT pg_advisory_xact_lock(730073)");}
async function countCodeHolders(client,excludeId){
 const result=await client.query("SELECT COUNT(*)::int AS total FROM accounts WHERE is_admin=TRUE AND admin_source='code_7a3' AND ($1::uuid IS NULL OR id<>$1)",[excludeId||null]);
 return result.rows[0].total;
}
async function putInCell(client,account){
 const updated=await client.query("UPDATE accounts SET is_admin=FALSE,admin_source=NULL,admin_code_since=NULL,admin_code_cell_for=$2,is_banned=TRUE,ban_reason=$3,banned_until=now()+interval '2 hours',updated_at=now() WHERE id=$1 RETURNING banned_until",[account.id,account.username_normalized,ADMIN_CODE_CELL_REASON]);
 await client.query("DELETE FROM account_sessions WHERE account_id=$1",[account.id]);
 await client.query("INSERT INTO moderation_actions(actor_id,target_id,action,reason,metadata) VALUES(NULL,$1,'cell_7a3',$2,$3::jsonb)",[account.id,ADMIN_CODE_CELL_REASON,JSON.stringify({hours:2,username:account.username})]);
 return updated.rows[0].banned_until;
}
// Applique la regle 7A3 a un compte, dans une transaction deja verrouillee.
// Retourne {decision, cellUntil?} et met account a jour (is_admin, source).
async function evaluateAdminCode(client,account){
 const normalized=account.username_normalized||normalizedUsername(account.username);
 const holders=await countCodeHolders(client,account.id);
 const listedNow=isListedAdmin(account.username);
 // Pseudo d'origine qui a donne le role via ADMIN_USERNAMES : le compte
 // garde son role apres un changement de pseudo tant que ce pseudo
 // d'origine reste dans la liste. Anciens comptes 'listed' sans pseudo
 // d'origine enregistre : leur pseudo actuel faisait foi.
 const listedOrigin=account.admin_listed_username||(account.admin_source==="listed"?normalized:null);
 const decision=decideAdminCodeClaim({
  codeEnabled:ADMIN_CODE_ENABLED,
  hasCode:hasAdminCode(normalized,ADMIN_CODE_ENABLED),
  listed:listedNow,
  listedAdmin:account.admin_source==="listed"&&account.is_admin,
  listedStillValid:Boolean(listedOrigin&&ADMIN_USERNAMES.has(listedOrigin)),
  panelAdmin:account.admin_source==="panel"&&account.is_admin,
  isHolder:account.admin_source==="code_7a3"&&account.is_admin,
  holders,
  cellServedForCurrent:account.admin_code_cell_for===normalized
 });
 if(decision==="listed"){
  // Ne jamais ecraser une place 7A3 ou un role du panneau : la liste
  // confirme le role, elle ne le remplace pas.
  if(account.admin_source==="code_7a3"||account.admin_source==="panel"){
   account.is_admin=true;
  }else{
   const origin=listedNow?normalized:listedOrigin;
   await client.query("UPDATE accounts SET is_admin=TRUE,admin_source='listed',admin_listed_username=$2,is_banned=CASE WHEN ban_reason=$3 THEN FALSE ELSE is_banned END,ban_reason=CASE WHEN ban_reason=$3 THEN NULL ELSE ban_reason END,banned_until=CASE WHEN ban_reason=$3 THEN NULL ELSE banned_until END,updated_at=now() WHERE id=$1",[account.id,origin,ADMIN_CODE_CELL_REASON]);
   account.is_admin=true;account.admin_source="listed";account.admin_listed_username=origin;
  }
 }else if(decision==="panel"){
  account.is_admin=true;
 }else if(decision==="holder"||decision==="grant"){
  // holder : meme sans 7A3 dans le pseudo, le role et la place restent.
  await client.query("UPDATE accounts SET is_admin=TRUE,admin_source='code_7a3',admin_code_since=COALESCE(admin_code_since,now()),admin_code_cell_for=NULL,updated_at=now() WHERE id=$1",[account.id]);
  account.is_admin=true;account.admin_source="code_7a3";account.admin_code_cell_for=null;
 }else if(decision==="cell"){
  const cellUntil=await putInCell(client,{...account,username_normalized:normalized});
  account.is_admin=false;account.admin_source=null;account.admin_code_cell_for=normalized;
  return {decision,cellUntil};
 }else if(decision==="code-off"||decision==="listed-removed"){
  // Seules desactivations explicites : ADMIN_CODE_7A3=off pour les admins
  // du code, retrait de ADMIN_USERNAMES pour les admins de la liste.
  await client.query("UPDATE accounts SET is_admin=FALSE,admin_source=NULL,admin_code_since=NULL,admin_listed_username=NULL,updated_at=now() WHERE id=$1",[account.id]);
  account.is_admin=false;account.admin_source=null;account.admin_listed_username=null;
 }else{
  // none / served : pas admin par le code. Un changement de pseudo ne
  // retire jamais un role deja obtenu (code, panneau ou liste, traites
  // plus haut) ; on oublie seulement la cellule purgee si le pseudo a
  // change depuis, et on nettoie un eventuel is_admin sans origine.
  const clearMarker=account.admin_code_cell_for&&account.admin_code_cell_for!==normalized;
  if(clearMarker){
   await client.query("UPDATE accounts SET admin_code_cell_for=NULL,updated_at=now() WHERE id=$1",[account.id]);
   account.admin_code_cell_for=null;
  }
  if(decision==="served"&&account.is_admin&&!account.admin_source){
   await client.query("UPDATE accounts SET is_admin=FALSE,admin_code_since=NULL,updated_at=now() WHERE id=$1",[account.id]);
   account.is_admin=false;
  }
 }
 return {decision};
}
// Au demarrage : attribue les 2 places aux comptes 7A3 les plus anciens,
// met les suivants en cellule (sauf cellule deja purgee pour ce pseudo),
// garde le role des admins deja en place meme si leur pseudo ne contient
// plus 7A3, retire le role du code si ADMIN_CODE_7A3=off et celui de la
// liste si le pseudo d'origine a ete retire de ADMIN_USERNAMES, et libere
// les bans expires.
async function reconcileAdminCode(){
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  await lockAdminCode(client);
  await client.query("UPDATE accounts SET is_banned=FALSE,ban_reason=NULL,banned_until=NULL,updated_at=now() WHERE is_banned=TRUE AND banned_until IS NOT NULL AND banned_until<=now()");
  const all=await client.query("SELECT id,username,username_normalized,is_admin,admin_source,admin_code_since,admin_code_cell_for,admin_listed_username,created_at FROM accounts ORDER BY COALESCE(admin_code_since,created_at) ASC,created_at ASC,id ASC FOR UPDATE");
  for(const account of all.rows){
   // Ancien admin sans origine enregistree : on le protege comme un admin
   // du panneau, il ne perd pas son role au redemarrage.
   if(account.is_admin&&!account.admin_source){
    await client.query("UPDATE accounts SET admin_source='panel',updated_at=now() WHERE id=$1",[account.id]);
    account.admin_source="panel";
   }
   await evaluateAdminCode(client,account);
  }
  await client.query("COMMIT");
 }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
}
async function requireAccount(req){if(!pool)return null;const token=cookieValue(req,SESSION_COOKIE);if(!token)return null;const result=await pool.query("SELECT a.id,a.username,a.username_normalized,a.is_admin,a.admin_source,a.admin_code_cell_for,a.is_banned,a.ban_reason,a.banned_until,p.cataris,p.xp,p.level,p.wins,p.losses,p.equipped_skin_id,p.equipped_pet_id,p.equipped_accessory_id,p.lobby_decoration_id,p.settings FROM account_sessions s JOIN accounts a ON a.id=s.account_id JOIN player_profiles p ON p.account_id=a.id WHERE s.token_hash=$1 AND s.expires_at>now()",[sessionHash(token)]);if(!result.rowCount)return null;const account=result.rows[0];if(account.is_banned&&(!account.banned_until||new Date(account.banned_until)>new Date()))return null;return account;}

// --- Ajouts CAT KILLEUR : securite, mode invite, passe reclamable, personnalisation ---
const SECURITY_HEADERS={"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Content-Security-Policy":"frame-ancestors 'none'"};
const DEFAULT_SETTINGS={sound:true,music:true,vibrations:true,soundVolume:.8,musicVolume:.55,sensitivity:1,controls:"joystick"};
function normalizeSettings(value){const settings={...DEFAULT_SETTINGS};if(value&&typeof value==="object"&&!Array.isArray(value)){for(const key of["sound","music","vibrations"])if(typeof value[key]==="boolean")settings[key]=value[key];for(const key of["soundVolume","musicVolume"])if(typeof value[key]==="number"&&Number.isFinite(value[key]))settings[key]=Math.min(1,Math.max(0,value[key]));
if(typeof value.sensitivity==="number"&&Number.isFinite(value.sensitivity))settings.sensitivity=Math.min(2,Math.max(0.5,value.sensitivity));if(value.controls==="arrows"||value.controls==="joystick")settings.controls=value.controls;}return settings;}
function validateSettingsPatch(body){if(!body||typeof body!=="object"||Array.isArray(body))return null;const patch={};for(const [key,value] of Object.entries(body)){if(key==="sound"||key==="music"||key==="vibrations"){if(typeof value!=="boolean")return null;patch[key]=value;}else if(key==="soundVolume"||key==="musicVolume"){if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>1)return null;patch[key]=value;}
else if(key==="sensitivity"){if(typeof value!=="number"||!Number.isFinite(value)||value<0.5||value>2)return null;patch[key]=value;}else if(key==="controls"){if(value!=="arrows"&&value!=="joystick")return null;patch[key]=value;}else return null;}return patch;}
function publicAccount(account){return{id:account.id,username:account.username,cataris:Number(account.cataris||0),xp:Number(account.xp||0),level:account.level??1,wins:account.wins??0,losses:account.losses??0,equippedSkinId:account.equipped_skin_id??null,equippedPetId:account.equipped_pet_id??null,equippedAccessoryId:account.equipped_accessory_id??null,lobbyDecorationId:account.lobby_decoration_id??null,settings:normalizeSettings(account.settings),isAdmin:isAdminAccount(account),catarisInfinite:isAdminAccount(account)};}
function sendDatabaseUnavailable(res){sendJson(res,503,{error:!pool?"La base PostgreSQL n’est pas encore reliée au serveur (DATABASE_URL).":"La base de données est en cours de préparation ou indisponible. Réessaie dans un instant."});}
// CSRF : le client envoie toujours X-CK-Client: 1 ; un Origin/Referer de meme origine est aussi accepte.
function csrfOk(req){if(req.headers["x-ck-client"]==="1")return true;const source=req.headers.origin||req.headers.referer;if(!source||!req.headers.host)return false;try{return new URL(source).host===req.headers.host;}catch{return false;}}
// Limitation de debit en memoire, par IP (X-Forwarded-For derriere le proxy Render, sinon socket).
// Limites ajustables par variables d'environnement (utile pour les tests).
function envLimit(name,fallback){const value=Number.parseInt(process.env[name]??"",10);return Number.isInteger(value)&&value>0?value:fallback;}
const RATE_LIMITS={
 auth:{limit:envLimit("CK_RATE_LIMIT_AUTH",10),windowMs:5*60*1000},
 room:{limit:envLimit("CK_RATE_LIMIT_ROOM",60),windowMs:5*60*1000},
 game:{limit:envLimit("CK_RATE_LIMIT_GAME",3000),windowMs:60*1000},
 general:{limit:envLimit("CK_RATE_LIMIT_GENERAL",300),windowMs:5*60*1000}
};
const rateLimitBuckets=new Map();
function clientIp(req){const forwarded=req.headers["x-forwarded-for"];if(typeof forwarded==="string"&&forwarded.trim())return forwarded.split(",")[0].trim();return req.socket?.remoteAddress||"inconnue";}
function rateLimitAllows(req,res,bucket){const conf=RATE_LIMITS[bucket],nowMs=Date.now(),key=bucket+":"+clientIp(req);let entry=rateLimitBuckets.get(key);if(!entry||nowMs>=entry.resetAt){entry={count:0,resetAt:nowMs+conf.windowMs};rateLimitBuckets.set(key,entry);}entry.count++;if(entry.count>conf.limit){const retry=Math.max(1,Math.ceil((entry.resetAt-nowMs)/1000));sendJson(res,429,{error:"Trop de requêtes. Réessaie dans "+retry+" secondes."},{"Retry-After":String(retry)});return false;}if(rateLimitBuckets.size>10000){for(const [k,v] of rateLimitBuckets)if(nowMs>=v.resetAt)rateLimitBuckets.delete(k);}return true;}
function rateLimitBucketFor(url){if(url.pathname==="/api/account/login"||url.pathname==="/api/account/register")return"auth";if(/^\/api\/rooms\/[A-Z0-9]{6}\/game\//.test(url.pathname))return"game";if(url.pathname==="/api/rooms"||/^\/api\/rooms\/[A-Z0-9]{6}\/(join|spectate)$/.test(url.pathname))return"room";return"general";}
// Recompenses du passe : piste gratuite %3 = Cataris (100*niveau), sinon objet dedie (voir schema.sql).
function passReward(track,level){
 if(track==="free"){
  if(level===5)return{kind:"item",itemId:"pass-free-5",label:"Lapin de combat"};
  if(level===27)return{kind:"item",itemId:"pass-free-27",label:"Roi couronné"};
  if(level%3===0)return{kind:"cataris",amount:100*level,label:(100*level)+" Cataris"};
  return{kind:"item",itemId:"pass-free-"+level,label:"Badge de saison niveau "+level};
 }
 if(level===27)return{kind:"item",itemId:"pass-premium-27",label:"Couronne royale exclusive"};
 if(level%3===0)return{kind:"item",itemId:"pass-premium-"+level,label:"Skin saisonnier niveau "+level};
 return{kind:"item",itemId:"pass-premium-"+level,label:"Accessoire cosmétique niveau "+level};
}

const PASS_SEASONS=[
 {id:1,name:"Finale du Roi",start:[11,28],end:[12,29]},
 {id:2,name:"Viking",start:[12,30],end:[1,29]},
 {id:3,name:"Afrique",start:[1,30],end:[2,26]},
 {id:4,name:"Italie",start:[2,27],end:[3,29]},
 {id:5,name:"Jardin merveilleux",start:[3,30],end:[4,28]},
 {id:6,name:"Royaume des océans",start:[4,29],end:[5,28]},
 {id:7,name:"Festival d'été",start:[5,29],end:[6,27]},
 {id:8,name:"Préhistoire",start:[6,28],end:[7,27]},
 {id:9,name:"Cité cyber",start:[7,28],end:[8,26]},
 {id:10,name:"Mystères d'Halloween",start:[8,27],end:[9,25]},
 {id:11,name:"Récolte enchantée",start:[9,26],end:[10,25]},
 {id:12,name:"Royaume de glace",start:[10,26],end:[11,24]}
];
function passSeasonAt(date=new Date()){
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",month:"2-digit",day:"2-digit",year:"numeric"}).formatToParts(date);
 const month=Number(parts.find(part=>part.type==="month").value),day=Number(parts.find(part=>part.type==="day").value),year=Number(parts.find(part=>part.type==="year").value);
 const key=month*100+day;
 if(key>=1125&&key<=1127)return {event:true,id:"convergence-"+year,name:"Convergence CAT AND COW",cycleYear:year};
 let season;
 for(const item of PASS_SEASONS){const start=item.start[0]*100+item.start[1],end=item.end[0]*100+item.end[1];if(start<=end?key>=start&&key<=end:key>=start||key<=end){season=item;break;}}
 if(!season)season=PASS_SEASONS[11];
 const cycleYear=(month===11&&day>=28)||month===12?year:year-1;
 return {event:false,id:cycleYear+"-s"+season.id,name:season.name,number:season.id,cycleYear};
}
const PASS_XP_PER_LEVEL=500;
const PASS_LEVELS=Array.from({length:27},(_,index)=>index+1);
async function accountApi(req,res,url){
if(!url.pathname.startsWith("/api/account")&&!url.pathname.startsWith("/api/shop")&&!url.pathname.startsWith("/api/inventory")&&!url.pathname.startsWith("/api/friends")&&!url.pathname.startsWith("/api/pass")&&url.pathname!=="/api/leaderboard"&&url.pathname!=="/api/invitations")return false;
if(!pool||!databaseReady){sendDatabaseUnavailable(res);return true;}
if(url.pathname==="/api/account/register"&&req.method==="POST"){const body=await readJson(req);const username=cleanNickname(body.username);const password=typeof body.password==="string"?body.password:"";if(username.length<3||username.length>18||!/^[\p{L}\p{N}_ -]+$/u.test(username)){sendJson(res,400,{error:"Pseudo : 3 à 18 caractères, lettres, chiffres, espaces, tirets ou _."});return true;}if(password.length<10||password.length>128){sendJson(res,400,{error:"Le mot de passe doit contenir entre 10 et 128 caractères."});return true;}const hash=await passwordHash(password);const client=await pool.connect();try{await client.query("BEGIN");await lockAdminCode(client);const created=await client.query("INSERT INTO accounts(username,username_normalized,password_hash) VALUES($1,$2,$3) RETURNING id,username,username_normalized,is_admin,admin_source,admin_code_cell_for,admin_listed_username",[username,normalizedUsername(username),hash]);const account=created.rows[0];await client.query("INSERT INTO player_profiles(account_id) VALUES($1)",[account.id]);const verdict=await evaluateAdminCode(client,account);if(verdict.decision==="cell"){await client.query("COMMIT");sendCell(res,verdict.cellUntil);return true;}const token=randomBytes(32).toString("base64url");await client.query("INSERT INTO account_sessions(account_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')",[account.id,sessionHash(token)]);await client.query("COMMIT");setSessionCookie(res,token);sendJson(res,201,{account:publicAccount({id:account.id,username:account.username,is_admin:account.is_admin,cataris:0,xp:0,level:1,wins:0,losses:0})});}catch(error){await client.query("ROLLBACK").catch(()=>{});if(error.code==="23505")sendJson(res,409,{error:"Ce pseudo est déjà utilisé."});else throw error;}finally{client.release();}return true;}
if(url.pathname==="/api/account/login"&&req.method==="POST"){const body=await readJson(req);const username=cleanNickname(body.username);const password=typeof body.password==="string"?body.password:"";const found=await pool.query("SELECT id,password_hash FROM accounts WHERE username_normalized=$1",[normalizedUsername(username)]);if(!found.rowCount||!(await verifyPassword(password,found.rows[0].password_hash))){sendJson(res,401,{error:"Pseudo ou mot de passe incorrect."});return true;}const client=await pool.connect();try{await client.query("BEGIN");await lockAdminCode(client);const result=await client.query("SELECT id,username,username_normalized,is_admin,admin_source,admin_code_cell_for,admin_listed_username,is_banned,ban_reason,banned_until FROM accounts WHERE id=$1 FOR UPDATE",[found.rows[0].id]);const account=result.rows[0];if(account.is_banned&&(!account.banned_until||new Date(account.banned_until)>new Date())){await client.query("COMMIT");if(isCellBan(account))sendCell(res,account.banned_until);else sendJson(res,403,{error:"Ce compte est suspendu."});return true;}if(account.is_banned)await client.query("UPDATE accounts SET is_banned=FALSE,ban_reason=NULL,banned_until=NULL,updated_at=now() WHERE id=$1",[account.id]);const verdict=await evaluateAdminCode(client,account);if(verdict.decision==="cell"){await client.query("COMMIT");sendCell(res,verdict.cellUntil);return true;}const token=randomBytes(32).toString("base64url");await client.query("INSERT INTO account_sessions(account_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 days')",[account.id,sessionHash(token)]);await client.query("UPDATE accounts SET last_login_at=now() WHERE id=$1",[account.id]);const profile=await client.query("SELECT cataris,xp,level,wins,losses,equipped_skin_id,equipped_pet_id,equipped_accessory_id,lobby_decoration_id,settings FROM player_profiles WHERE account_id=$1",[account.id]);await client.query("COMMIT");setSessionCookie(res,token);sendJson(res,200,{account:publicAccount({id:account.id,username:account.username,is_admin:account.is_admin,...profile.rows[0]})});}catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}return true;}
if(url.pathname==="/api/account/logout"&&req.method==="POST"){const token=cookieValue(req,SESSION_COOKIE);if(token)await pool.query("DELETE FROM account_sessions WHERE token_hash=$1",[sessionHash(token)]);setSessionCookie(res,"",0);sendJson(res,200,{loggedOut:true});return true;}
if(url.pathname==="/api/account/history"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour consulter ton historique."});return true;}const result=await pool.query("SELECT player_name,role_name,team,won,created_at FROM match_history WHERE account_id=$1 ORDER BY created_at DESC LIMIT 30",[account.id]);sendJson(res,200,{matches:result.rows});return true;}
if(url.pathname==="/api/account/me"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour accéder à ton compte."});return true;}let warnings=[];try{const found=await pool.query("SELECT id,message,created_at FROM account_warnings WHERE account_id=$1 AND read_at IS NULL ORDER BY created_at ASC LIMIT 10",[account.id]);warnings=found.rows.map(row=>({id:row.id,message:row.message,createdAt:row.created_at}));}catch{warnings=[];}let moderationAlerts=[];if(isAdminAccount(account)){try{moderationAlerts=(await listModerationReports()).filter(report=>report.accountId!==account.id).slice(0,5);}catch{moderationAlerts=[];}}sendJson(res,200,{account:publicAccount(account),warnings,moderationAlerts});return true;}
if(url.pathname==="/api/account/warnings/ack"&&req.method==="POST"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour accéder à ton compte."});return true;}await pool.query("UPDATE account_warnings SET read_at=now() WHERE account_id=$1 AND read_at IS NULL",[account.id]);sendJson(res,200,{acknowledged:true});return true;}
if(url.pathname==="/api/account/username"&&req.method==="PATCH"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour modifier ton pseudo."});return true;}const body=await readJson(req);const username=cleanNickname(body.username);if(username.length<3||username.length>18||!/^[\p{L}\p{N}_ -]+$/u.test(username)){sendJson(res,400,{error:"Pseudo : 3 à 18 caractères, lettres, chiffres, espaces, tirets ou _."});return true;}const client=await pool.connect();try{await client.query("BEGIN");await lockAdminCode(client);const current=await client.query("SELECT id,username,username_normalized,is_admin,admin_source,admin_code_cell_for,admin_listed_username,is_banned,ban_reason,banned_until FROM accounts WHERE id=$1 FOR UPDATE",[account.id]);if(!current.rowCount){await client.query("ROLLBACK");sendJson(res,401,{error:"Connecte-toi pour modifier ton pseudo."});return true;}const row=current.rows[0];const updated=await client.query("UPDATE accounts SET username=$1,username_normalized=$2,updated_at=now() WHERE id=$3 RETURNING id,username,username_normalized,is_admin,admin_source,admin_code_cell_for,admin_listed_username",[username,normalizedUsername(username),account.id]);const renamed={...row,...updated.rows[0]};const verdict=await evaluateAdminCode(client,renamed);if(verdict.decision==="cell"){await client.query("COMMIT");setSessionCookie(res,"",0);sendCell(res,verdict.cellUntil);return true;}await client.query("COMMIT");sendJson(res,200,{username:renamed.username,isAdmin:isAdminAccount(renamed),catarisInfinite:isAdminAccount(renamed)});}catch(error){await client.query("ROLLBACK").catch(()=>{});if(error.code==="23505")sendJson(res,409,{error:"Ce pseudo est déjà utilisé."});else throw error;}finally{client.release();}return true;}
if(url.pathname==="/api/account/settings"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour consulter tes réglages."});return true;}sendJson(res,200,{settings:normalizeSettings(account.settings)});return true;}
if(url.pathname==="/api/account/settings"&&req.method==="PUT"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour modifier tes réglages."});return true;}const body=await readJson(req);const patch=validateSettingsPatch(body);if(!patch){sendJson(res,400,{error:"Réglages invalides : sound, music et vibrations sont des oui/non, les volumes sont entre 0 et 1, sensitivity est un nombre entre 0.5 et 2."});return true;}const settings={...normalizeSettings(account.settings),...patch};await pool.query("UPDATE player_profiles SET settings=$1::jsonb,updated_at=now() WHERE account_id=$2",[JSON.stringify(settings),account.id]);sendJson(res,200,{settings});return true;}
if(url.pathname==="/api/account/me"||url.pathname==="/api/account/username"||url.pathname==="/api/account/settings"){sendJson(res,405,{error:"Méthode non autorisée."});return true;}

if(url.pathname==="/api/friends"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour accéder à tes amis."});return true;}const result=await pool.query("SELECT fr.id,fr.status,fr.created_at,fr.sender_id,fr.receiver_id,s.username AS sender_username,r.username AS receiver_username FROM friend_requests fr JOIN accounts s ON s.id=fr.sender_id JOIN accounts r ON r.id=fr.receiver_id WHERE (fr.sender_id=$1 OR fr.receiver_id=$1) AND fr.status IN ('pending','accepted') ORDER BY fr.created_at DESC",[account.id]);sendJson(res,200,{friends:result.rows.filter(row=>row.status==="accepted").map(row=>({id:row.id,username:row.sender_id===account.id?row.receiver_username:row.sender_username})),incoming:result.rows.filter(row=>row.status==="pending"&&row.receiver_id===account.id).map(row=>({id:row.id,username:row.sender_username})),outgoing:result.rows.filter(row=>row.status==="pending"&&row.sender_id===account.id).map(row=>({id:row.id,username:row.receiver_username}))});return true;}
if(url.pathname==="/api/friends/request"&&req.method==="POST"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour ajouter un ami."});return true;}const body=await readJson(req);const username=cleanNickname(body.username);const target=await pool.query("SELECT id,username FROM accounts WHERE username_normalized=$1",[normalizedUsername(username)]);if(!target.rowCount){sendJson(res,404,{error:"Aucun compte ne correspond à ce pseudo."});return true;}if(target.rows[0].id===account.id){sendJson(res,400,{error:"Tu ne peux pas t'ajouter toi-même."});return true;}const existing=await pool.query("SELECT id,status FROM friend_requests WHERE (sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1)",[account.id,target.rows[0].id]);if(existing.rows.some(row=>row.status==="accepted")){sendJson(res,409,{error:"Vous êtes déjà amis."});return true;}if(existing.rows.some(row=>row.status==="pending")){sendJson(res,409,{error:"Une demande existe déjà entre ces deux comptes."});return true;}await pool.query("INSERT INTO friend_requests(sender_id,receiver_id,status) VALUES($1,$2,'pending') ON CONFLICT(sender_id,receiver_id) DO UPDATE SET status='pending',updated_at=now()",[account.id,target.rows[0].id]);sendJson(res,201,{sentTo:target.rows[0].username});return true;}
const friendAction=url.pathname.match(/^\/api\/friends\/([0-9a-f-]{36})$/i);
if(friendAction&&req.method==="PATCH"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour gérer tes demandes."});return true;}const body=await readJson(req);if(!["accepted","rejected"].includes(body.status)){sendJson(res,400,{error:"Action de demande invalide."});return true;}const result=await pool.query("UPDATE friend_requests SET status=$1,updated_at=now() WHERE id=$2 AND receiver_id=$3 AND status='pending' RETURNING id,status",[body.status,friendAction[1],account.id]);if(!result.rowCount){sendJson(res,404,{error:"Demande introuvable ou déjà traitée."});return true;}sendJson(res,200,{request:result.rows[0]});return true;}



if(url.pathname==="/api/leaderboard"&&req.method==="GET"){const result=await pool.query("SELECT a.username,p.wins,p.losses,p.xp,p.level FROM player_profiles p JOIN accounts a ON a.id=p.account_id WHERE a.is_banned=FALSE ORDER BY p.wins DESC,p.xp DESC,a.username ASC LIMIT 20");sendJson(res,200,{leaderboard:result.rows.map((row,index)=>({rank:index+1,username:row.username,wins:row.wins,losses:row.losses,xp:Number(row.xp),level:row.level}))});return true;}
if(url.pathname==="/api/invitations"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour voir tes invitations."});return true;}const result=await pool.query("SELECT i.id,i.room_code,i.expires_at,a.username AS from_username FROM room_invitations i JOIN accounts a ON a.id=i.from_account_id WHERE i.to_account_id=$1 AND i.expires_at>now() ORDER BY i.created_at DESC",[account.id]);const invitations=result.rows.filter(row=>{const room=rooms.get(row.room_code);return room&&room.status==="waiting";}).map(row=>({id:row.id,roomCode:row.room_code,fromUsername:row.from_username,expiresAt:row.expires_at,room:publicRoom(rooms.get(row.room_code))}));sendJson(res,200,{invitations});return true;}

if(url.pathname==="/api/pass"&&req.method==="GET"){
 const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour consulter ton passe."});return true;}
 const season=passSeasonAt();if(season.event){sendJson(res,200,{season,active:false,message:"L'événement Convergence est en préparation.",progress:null});return true;}
 await pool.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[account.id,season.id]);
 const result=await pool.query("SELECT xp,level,premium_unlocked,claimed_free_levels,claimed_premium_levels FROM battle_pass_progress WHERE account_id=$1 AND season_id=$2",[account.id,season.id]);
 const progress=result.rows[0],xp=Number(progress.xp),level=Math.min(27,Math.floor(xp/PASS_XP_PER_LEVEL)+1),xpInLevel=level===27?PASS_XP_PER_LEVEL:xp%PASS_XP_PER_LEVEL;
 if(level!==progress.level)await pool.query("UPDATE battle_pass_progress SET level=$1,updated_at=now() WHERE account_id=$2 AND season_id=$3",[level,account.id,season.id]);
 sendJson(res,200,{season,active:true,progress:{xp,level,xpInLevel,xpPerLevel:PASS_XP_PER_LEVEL,premiumUnlocked:progress.premium_unlocked,claimedFreeLevels:progress.claimed_free_levels,claimedPremiumLevels:progress.claimed_premium_levels},rewards:{free:PASS_LEVELS.map(rewardLevel=>({level:rewardLevel,...passReward("free",rewardLevel),claimed:progress.claimed_free_levels.includes(rewardLevel),claimable:rewardLevel<=level&&!progress.claimed_free_levels.includes(rewardLevel)})),premium:PASS_LEVELS.map(rewardLevel=>({level:rewardLevel,...passReward("premium",rewardLevel),claimed:progress.claimed_premium_levels.includes(rewardLevel),claimable:progress.premium_unlocked&&rewardLevel<=level&&!progress.claimed_premium_levels.includes(rewardLevel)}))}});
 return true;
}
if(url.pathname==="/api/pass/claim"&&req.method==="POST"){
 const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour réclamer une récompense du passe."});return true;}
 const body=await readJson(req);const level=body.level,track=body.track;
 if(!Number.isInteger(level)||level<1||level>27||(track!=="free"&&track!=="premium")){sendJson(res,400,{error:"Récompense invalide : niveau entre 1 et 27, piste free ou premium."});return true;}
 const season=passSeasonAt();if(season.event){sendJson(res,409,{error:"L'événement Convergence est en préparation : pas de récompense à réclamer pour le moment."});return true;}
 const client=await pool.connect();
 try{
  await client.query("BEGIN");
  await client.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[account.id,season.id]);
  const result=await client.query("SELECT xp,premium_unlocked,claimed_free_levels,claimed_premium_levels FROM battle_pass_progress WHERE account_id=$1 AND season_id=$2 FOR UPDATE",[account.id,season.id]);
  const progress=result.rows[0],currentLevel=Math.min(27,Math.floor(Number(progress.xp)/PASS_XP_PER_LEVEL)+1);
  if(level>currentLevel){await client.query("ROLLBACK");sendJson(res,409,{error:"Niveau "+level+" pas encore atteint : tu es niveau "+currentLevel+"."});return true;}
  const claimedLevels=track==="free"?progress.claimed_free_levels:progress.claimed_premium_levels;
  if(claimedLevels.includes(level)){await client.query("ROLLBACK");sendJson(res,409,{error:"Cette récompense a déjà été réclamée."});return true;}
  if(track==="premium"&&!progress.premium_unlocked){await client.query("ROLLBACK");sendJson(res,403,{error:"La piste premium du passe n'est pas débloquée."});return true;}
  const reward=passReward(track,level);let cataris=null;
  if(reward.kind==="cataris"){
   const updated=await client.query("UPDATE player_profiles SET cataris=cataris+$1,updated_at=now() WHERE account_id=$2 RETURNING cataris",[reward.amount,account.id]);
   cataris=Number(updated.rows[0].cataris);
   await client.query("INSERT INTO currency_ledger(account_id,amount,reason,reference_id) VALUES($1,$2,$3,$4)",[account.id,reward.amount,"battle_pass_"+track,season.id+":"+level]);
  }else{
   await client.query("INSERT INTO player_inventory(account_id,item_id,source) VALUES($1,$2,'battle_pass') ON CONFLICT(account_id,item_id) DO NOTHING",[account.id,reward.itemId]);
  }
  const column=track==="free"?"claimed_free_levels":"claimed_premium_levels";
  await client.query("UPDATE battle_pass_progress SET "+column+"=array_append("+column+",$1),level=$2,updated_at=now() WHERE account_id=$3 AND season_id=$4",[level,currentLevel,account.id,season.id]);
  await client.query("COMMIT");
  sendJson(res,200,{claimed:{level,track,reward},cataris});
 }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
 return true;
}
if(url.pathname==="/api/pass"&&req.method!=="GET"){sendJson(res,405,{error:"Méthode non autorisée."});return true;}

if(url.pathname==="/api/shop/items"&&req.method==="GET"){
 // Boutique du jour automatique : selection calculee depuis la date
 // (Europe/Paris), aucun cron ni redeploiement. Voir server/daily-shop.js.
 const result=await pool.query("SELECT id,name,rarity,price_cataris,description,category,is_available FROM shop_items WHERE is_available=TRUE ORDER BY price_cataris ASC,name ASC");
 const items=result.rows.map(item=>({...item,price_cataris:Number(item.price_cataris)}));
 const account=await requireAccount(req);
 let ownedIds=new Set();
 if(account){const owned=await pool.query("SELECT item_id FROM player_inventory WHERE account_id=$1",[account.id]);ownedIds=new Set(owned.rows.map(row=>row.item_id));}
 const daily=dailyShopSelection(items);
 daily.items=daily.items.map(item=>({...item,owned:ownedIds.has(item.id)}));
 sendJson(res,200,{items:items.map(item=>({...item,owned:ownedIds.has(item.id)})),daily});
 return true;
}
if(url.pathname==="/api/inventory"&&req.method==="GET"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour voir ton inventaire."});return true;}const result=await pool.query("SELECT i.id,i.name,i.rarity,i.description,i.category,v.acquired_at FROM player_inventory v JOIN shop_items i ON i.id=v.item_id WHERE v.account_id=$1 ORDER BY v.acquired_at DESC",[account.id]);sendJson(res,200,{items:result.rows});return true;}
const purchaseMatch=url.pathname.match(/^\/api\/shop\/purchase\/([a-z0-9-]+)$/);
if(purchaseMatch&&req.method==="POST"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour acheter un skin."});return true;}const client=await pool.connect();try{await client.query("BEGIN");const catalog=await client.query("SELECT id,name,rarity,price_cataris,description,category,is_available FROM shop_items WHERE is_available=TRUE");const item={rows:catalog.rows.filter(row=>row.id===purchaseMatch[1]),rowCount:catalog.rows.some(row=>row.id===purchaseMatch[1])?1:0};if(!item.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Skin introuvable."});return true;}const owned=await client.query("SELECT 1 FROM player_inventory WHERE account_id=$1 AND item_id=$2",[account.id,item.rows[0].id]);if(owned.rowCount){await client.query("ROLLBACK");sendJson(res,409,{error:"Tu possèdes déjà ce skin."});return true;}const profile=await client.query("SELECT cataris FROM player_profiles WHERE account_id=$1 FOR UPDATE",[account.id]);const dailyPrice=dailyShopPriceFor(catalog.rows.map(row=>({...row,price_cataris:Number(row.price_cataris)})),item.rows[0].id);const price=dailyPrice.price;const adminInfinite=isAdminAccount(account);if(!adminInfinite&&Number(profile.rows[0].cataris)<price){await client.query("ROLLBACK");sendJson(res,400,{error:"Tu n'as pas assez de Cataris."});return true;}if(!adminInfinite)await client.query("UPDATE player_profiles SET cataris=cataris-$1,updated_at=now() WHERE account_id=$2",[price,account.id]);await client.query("INSERT INTO player_inventory(account_id,item_id,source) VALUES($1,$2,'purchase')",[account.id,item.rows[0].id]);if(price>0&&!adminInfinite)await client.query("INSERT INTO currency_ledger(account_id,amount,reason,reference_id) VALUES($1,$2,'skin_purchase',$3)",[account.id,-price,item.rows[0].id]);const balance=await client.query("SELECT cataris FROM player_profiles WHERE account_id=$1",[account.id]);await client.query("COMMIT");sendJson(res,200,{purchased:item.rows[0].id,cataris:Number(balance.rows[0].cataris),catarisInfinite:adminInfinite,pricePaid:adminInfinite?0:price,originalPrice:dailyPrice.originalPrice,discountPercent:dailyPrice.discountPercent,isDailyDeal:dailyPrice.isDailyDeal});}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}return true;}
const equipMatch=url.pathname.match(/^\/api\/inventory\/equip\/([a-z0-9-]+)$/);
if(equipMatch&&req.method==="POST"){const account=await requireAccount(req);if(!account){sendJson(res,401,{error:"Connecte-toi pour équiper un objet."});return true;}const owned=await pool.query("SELECT i.category FROM player_inventory v JOIN shop_items i ON i.id=v.item_id WHERE v.account_id=$1 AND v.item_id=$2",[account.id,equipMatch[1]]);if(!owned.rowCount){sendJson(res,404,{error:"Tu ne possèdes pas cet objet."});return true;}const category=owned.rows[0].category||"skin";const column={skin:"equipped_skin_id",pet:"equipped_pet_id",accessory:"equipped_accessory_id",decoration:"lobby_decoration_id"}[category]||"equipped_skin_id";const result=await pool.query("UPDATE player_profiles SET "+column+"=$1,updated_at=now() WHERE account_id=$2 RETURNING equipped_skin_id,equipped_pet_id,equipped_accessory_id,lobby_decoration_id",[equipMatch[1],account.id]);const slots=result.rows[0];sendJson(res,200,{category,equippedItemId:equipMatch[1],equippedSkinId:slots.equipped_skin_id,equippedPetId:slots.equipped_pet_id,equippedAccessoryId:slots.equipped_accessory_id,lobbyDecorationId:slots.lobby_decoration_id});return true;}

sendJson(res,404,{error:"Route de compte introuvable."});return true;
}


// --- Panneau d'administration -------------------------------------------------
// Toutes les routes /api/admin/* exigent un compte connecte ET administrateur,
// verifie cote serveur a chaque requete. CSRF et limitation de debit sont
// deja appliques par handleApi avant d'arriver ici.
async function requireAdmin(req,res){
 if(!pool||!databaseReady){sendDatabaseUnavailable(res);return null;}
 const account=await requireAccount(req);
 if(!account){sendJson(res,401,{error:"Connecte-toi à ton compte pour accéder à l'administration."});return null;}
 if(!isAdminAccount(account)){sendJson(res,403,{error:"Accès réservé aux administrateurs."});return null;}
 return account;
}

async function logModeration(db,adminId,targetId,action,reason,metadata){
 await db.query("INSERT INTO moderation_actions(actor_id,target_id,action,reason,metadata) VALUES($1,$2,$3,$4,$5::jsonb)",
  [adminId,targetId||null,action,reason||null,JSON.stringify(metadata||{})]);
}
function currentAnnouncement(){
 if(globalAnnouncement&&globalAnnouncement.expiresAt>Date.now())return globalAnnouncement;
 globalAnnouncement=null;return null;
}
function broadcastAnnouncement(){
 const announcement=currentAnnouncement();if(!announcement)return 0;
 let sent=0;
 for(const clients of roomStreams.values())for(const client of clients){client.write("event: announcement\ndata: "+JSON.stringify({announcement})+"\n\n");sent++;}
 return sent;
}
async function adminTarget(db,id){
 const result=await db.query("SELECT a.id,a.username,a.is_admin,a.admin_source,a.is_banned,a.ban_reason,a.banned_until,a.created_at,a.last_login_at,p.cataris,p.xp,p.level,p.wins,p.losses,p.equipped_skin_id,p.equipped_pet_id,p.equipped_accessory_id,p.lobby_decoration_id FROM accounts a JOIN player_profiles p ON p.account_id=a.id WHERE a.id=$1",[id]);
 return result.rowCount?result.rows[0]:null;
}
async function adminApi(req,res,url){
 if(!url.pathname.startsWith("/api/admin/"))return false;
 const admin=await requireAdmin(req,res);if(!admin)return true;
 if(url.pathname==="/api/admin/overview"&&req.method==="GET"){
  const accounts=await pool.query("SELECT a.id,a.username,a.is_admin,a.admin_source,a.admin_listed_username,a.is_banned,a.ban_reason,a.banned_until,a.created_at,a.last_login_at,p.cataris,p.xp,p.level,p.wins,p.losses FROM accounts a JOIN player_profiles p ON p.account_id=a.id ORDER BY a.created_at ASC LIMIT 200");
  const items=await pool.query("SELECT id,name,rarity,category,is_available FROM shop_items ORDER BY category ASC,name ASC");
  let gamesPlayed=games.size;
  try{const played=await pool.query("SELECT COUNT(*)::int AS total FROM game_sessions");gamesPlayed=played.rows[0].total;}catch{}
  const now=Date.now();
  const mappedAccounts=accounts.rows.map(row=>({id:row.id,username:row.username,isAdmin:isAdminAccount(row),isEnvAdmin:isListedAdmin(row.username)||(row.admin_source==="listed"&&row.is_admin&&Boolean(row.admin_listed_username&&ADMIN_USERNAMES.has(row.admin_listed_username))),adminSource:row.admin_source,isCodeAdmin:row.admin_source==="code_7a3"&&row.is_admin,isBanned:row.is_banned,banReason:row.ban_reason,bannedUntil:row.banned_until,cataris:Number(row.cataris),xp:Number(row.xp),level:row.level,wins:row.wins,losses:row.losses,createdAt:row.created_at,lastLoginAt:row.last_login_at}));
  const roomList=[...rooms.values()];
  const reports=await listModerationReports();
  sendJson(res,200,{
   stats:{
    accounts:mappedAccounts.length,
    onlinePlayers:roomList.reduce((total,room)=>total+room.players.filter(player=>!player.isBot).length+(room.spectators||[]).length,0),
    connectedStreams:[...roomStreams.values()].reduce((total,clients)=>total+clients.size,0),
    activeRooms:roomList.length,
    playingRooms:roomList.filter(room=>room.status==="playing").length,
    gamesPlayed
   },
   announcement:currentAnnouncement(),
   reports,
   items:items.rows.map(row=>({id:row.id,name:row.name,rarity:row.rarity,category:row.category,isAvailable:row.is_available})),
   sanctioned:mappedAccounts.filter(account=>account.isBanned).map(account=>({...account,remainingMinutes:account.bannedUntil?Math.max(0,Math.ceil((new Date(account.bannedUntil).getTime()-now)/60000)):null})),
   accounts:mappedAccounts,
   rooms:roomList.map(room=>({...publicRoom(room),visibility:room.visibility,createdAt:room.createdAt,players:room.players.map(player=>({id:player.id,nickname:player.nickname,isHost:Boolean(player.isHost),isBot:Boolean(player.isBot),isGuest:Boolean(player.isGuest),ready:Boolean(player.ready)}))}))
  });
  return true;
 }
 const catarisMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/cataris$/i);
 if(catarisMatch&&req.method==="POST"){
  const body=await readJson(req);const amount=body.amount;
  if(!Number.isInteger(amount)||amount===0||Math.abs(amount)>1000000){sendJson(res,400,{error:"Montant invalide : nombre entier non nul, entre -1 000 000 et 1 000 000 Cataris."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT a.username,p.cataris FROM accounts a JOIN player_profiles p ON p.account_id=a.id WHERE a.id=$1 FOR UPDATE OF p",[catarisMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   if(Number(target.rows[0].cataris)+amount<0){await client.query("ROLLBACK");sendJson(res,400,{error:"Solde insuffisant : ce compte n'a que "+Number(target.rows[0].cataris)+" Cataris."});return true;}
   const updated=await client.query("UPDATE player_profiles SET cataris=cataris+$1,updated_at=now() WHERE account_id=$2 RETURNING cataris",[amount,catarisMatch[1]]);
   await client.query("INSERT INTO currency_ledger(account_id,amount,reason,reference_id) VALUES($1,$2,'admin_grant',$3)",[catarisMatch[1],amount,admin.id]);
   await client.query("INSERT INTO moderation_actions(actor_id,target_id,action,metadata) VALUES($1,$2,'grant_cataris',$3::jsonb)",[admin.id,catarisMatch[1],JSON.stringify({amount})]);
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,cataris:Number(updated.rows[0].cataris)});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const detailMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})$/i);
 if(detailMatch&&req.method==="GET"){
  const target=await adminTarget(pool,detailMatch[1]);
  if(!target){sendJson(res,404,{error:"Compte introuvable."});return true;}
  const inventory=await pool.query("SELECT i.id,i.name,i.rarity,i.category,i.is_available,v.source,v.acquired_at FROM player_inventory v JOIN shop_items i ON i.id=v.item_id WHERE v.account_id=$1 ORDER BY i.category ASC,i.name ASC",[target.id]);
  const season=passSeasonAt();
  let pass=null;
  if(!season.event){
   await pool.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[target.id,season.id]);
   const found=await pool.query("SELECT xp,level,premium_unlocked,claimed_free_levels,claimed_premium_levels FROM battle_pass_progress WHERE account_id=$1 AND season_id=$2",[target.id,season.id]);
   if(found.rowCount)pass={seasonId:season.id,seasonName:season.name,xp:Number(found.rows[0].xp),level:found.rows[0].level,premiumUnlocked:found.rows[0].premium_unlocked,claimedFreeLevels:found.rows[0].claimed_free_levels,claimedPremiumLevels:found.rows[0].claimed_premium_levels};
  }
  const warnings=await pool.query("SELECT id,message,created_at,read_at FROM account_warnings WHERE account_id=$1 ORDER BY created_at DESC LIMIT 20",[target.id]);
  const matches=await pool.query("SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE won)::int AS wins FROM match_history WHERE account_id=$1",[target.id]);
  sendJson(res,200,{account:{id:target.id,username:target.username,isAdmin:isAdminAccount(target),adminSource:target.admin_source,isBanned:target.is_banned,banReason:target.ban_reason,bannedUntil:target.banned_until,createdAt:target.created_at,lastLoginAt:target.last_login_at,cataris:Number(target.cataris),xp:Number(target.xp),level:target.level,wins:target.wins,losses:target.losses,equipped:{skinId:target.equipped_skin_id,petId:target.equipped_pet_id,accessoryId:target.equipped_accessory_id,decorationId:target.lobby_decoration_id}},inventory:inventory.rows.map(row=>({id:row.id,name:row.name,rarity:row.rarity,category:row.category,isAvailable:row.is_available,source:row.source,acquiredAt:row.acquired_at})),pass,warnings:warnings.rows.map(row=>({id:row.id,message:row.message,createdAt:row.created_at,readAt:row.read_at})),matches:matches.rows[0]});
  return true;
 }
 const xpMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/xp$/i);
 if(xpMatch&&req.method==="POST"){
  const body=await readJson(req);
  const xpAmount=body.xp===undefined?0:body.xp,levels=body.levels===undefined?0:body.levels;
  if(!Number.isInteger(xpAmount)||!Number.isInteger(levels)||Math.abs(xpAmount)>1000000||Math.abs(levels)>100){sendJson(res,400,{error:"XP invalide : xp entier entre -1 000 000 et 1 000 000, levels entier entre -100 et 100."});return true;}
  const amount=xpAmount+levels*PASS_XP_PER_LEVEL;
  if(amount===0){sendJson(res,400,{error:"Donne une quantité d'XP ou un nombre de niveaux non nul."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT a.username,p.xp FROM accounts a JOIN player_profiles p ON p.account_id=a.id WHERE a.id=$1 FOR UPDATE OF p",[xpMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   const newXp=Math.max(0,Number(target.rows[0].xp)+amount);
   const updated=await client.query("UPDATE player_profiles SET xp=$1,level=LEAST(100,GREATEST(1,FLOOR($1/500.0)+1)),updated_at=now() WHERE account_id=$2 RETURNING xp,level",[newXp,xpMatch[1]]);
   const season=passSeasonAt();let pass=null;
   if(!season.event){
    await client.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[xpMatch[1],season.id]);
    const current=await client.query("SELECT xp FROM battle_pass_progress WHERE account_id=$1 AND season_id=$2 FOR UPDATE",[xpMatch[1],season.id]);
    const passXp=Math.max(0,Number(current.rows[0].xp)+amount);
    const passUpdated=await client.query("UPDATE battle_pass_progress SET xp=$1,level=LEAST(27,FLOOR($1/500.0)+1),updated_at=now() WHERE account_id=$2 AND season_id=$3 RETURNING xp,level",[passXp,xpMatch[1],season.id]);
    pass={xp:Number(passUpdated.rows[0].xp),level:passUpdated.rows[0].level};
   }
   await logModeration(client,admin.id,xpMatch[1],"grant_xp",null,{amount,xp:xpAmount,levels});
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,xp:Number(updated.rows[0].xp),level:updated.rows[0].level,pass});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const itemMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/items$/i);
 if(itemMatch&&req.method==="POST"){
  const body=await readJson(req);
  const itemId=typeof body.itemId==="string"?body.itemId.trim():"";
  const action=body.action;
  if(!/^[a-z0-9-]{2,80}$/.test(itemId)||(action!=="gift"&&action!=="remove")){sendJson(res,400,{error:"Objet invalide : itemId et action gift ou remove requis."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT username FROM accounts WHERE id=$1 FOR UPDATE",[itemMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   const item=await client.query("SELECT id,name,category FROM shop_items WHERE id=$1",[itemId]);
   if(!item.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Objet introuvable dans le catalogue."});return true;}
   if(action==="gift"){
    const inserted=await client.query("INSERT INTO player_inventory(account_id,item_id,source) VALUES($1,$2,'admin_gift') ON CONFLICT(account_id,item_id) DO NOTHING RETURNING item_id",[itemMatch[1],itemId]);
    if(!inserted.rowCount){await client.query("ROLLBACK");sendJson(res,409,{error:"Ce joueur possède déjà cet objet."});return true;}
    await logModeration(client,admin.id,itemMatch[1],"gift_item",null,{itemId});
   }else{
    const removed=await client.query("DELETE FROM player_inventory WHERE account_id=$1 AND item_id=$2 RETURNING item_id",[itemMatch[1],itemId]);
    if(!removed.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Ce joueur ne possède pas cet objet."});return true;}
    await client.query("UPDATE player_profiles SET equipped_skin_id=CASE WHEN equipped_skin_id=$2 THEN NULL ELSE equipped_skin_id END,equipped_pet_id=CASE WHEN equipped_pet_id=$2 THEN NULL ELSE equipped_pet_id END,equipped_accessory_id=CASE WHEN equipped_accessory_id=$2 THEN NULL ELSE equipped_accessory_id END,lobby_decoration_id=CASE WHEN lobby_decoration_id=$2 THEN NULL ELSE lobby_decoration_id END,updated_at=now() WHERE account_id=$1",[itemMatch[1],itemId]);
    await logModeration(client,admin.id,itemMatch[1],"remove_item",null,{itemId});
   }
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,item:item.rows[0],action});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const resetMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/reset$/i);
 if(resetMatch&&req.method==="POST"){
  const body=await readJson(req);const scope=body.scope;
  if(!["pass","progression","all"].includes(scope)||body.confirm!==true){sendJson(res,400,{error:"Réinitialisation invalide : scope pass, progression ou all, avec confirm=true."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT username FROM accounts WHERE id=$1 FOR UPDATE",[resetMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   if(scope==="progression"||scope==="all")
    await client.query("UPDATE player_profiles SET xp=0,level=1,wins=0,losses=0,updated_at=now() WHERE account_id=$1",[resetMatch[1]]);
   if(scope==="pass"||scope==="all"){
    const season=passSeasonAt();
    if(!season.event){
     await client.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[resetMatch[1],season.id]);
     await client.query("UPDATE battle_pass_progress SET xp=0,level=1,premium_unlocked=FALSE,claimed_free_levels='{}',claimed_premium_levels='{}',updated_at=now() WHERE account_id=$1 AND season_id=$2",[resetMatch[1],season.id]);
    }
   }
   await logModeration(client,admin.id,resetMatch[1],"reset_progress",null,{scope});
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,scope,reset:true});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const premiumMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/premium$/i);
 if(premiumMatch&&req.method==="POST"){
  const body=await readJson(req);
  if(typeof body.unlocked!=="boolean"){sendJson(res,400,{error:"Précise unlocked=true ou false."});return true;}
  const season=passSeasonAt();
  if(season.event){sendJson(res,409,{error:"L'événement Convergence est en préparation : pas de piste premium à modifier."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT username FROM accounts WHERE id=$1 FOR UPDATE",[premiumMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   await client.query("INSERT INTO battle_pass_progress(account_id,season_id,premium_unlocked) VALUES($1,$2,$3) ON CONFLICT(account_id,season_id) DO UPDATE SET premium_unlocked=EXCLUDED.premium_unlocked,updated_at=now()",[premiumMatch[1],season.id,body.unlocked]);
   await logModeration(client,admin.id,premiumMatch[1],"set_premium",null,{unlocked:body.unlocked,seasonId:season.id});
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,premiumUnlocked:body.unlocked,seasonId:season.id});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const warnMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/warn$/i);
 if(warnMatch&&req.method==="POST"){
  const body=await readJson(req);
  const message=typeof body.message==="string"?body.message.trim().slice(0,300):"";
  if(!message){sendJson(res,400,{error:"Écris le message d'avertissement."});return true;}
  if(warnMatch[1]===admin.id){sendJson(res,400,{error:"Tu ne peux pas t'avertir toi-même."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT username FROM accounts WHERE id=$1 FOR UPDATE",[warnMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   const inserted=await client.query("INSERT INTO account_warnings(account_id,actor_id,message) VALUES($1,$2,$3) RETURNING id,created_at",[warnMatch[1],admin.id,message]);
   await logModeration(client,admin.id,warnMatch[1],"warn",message,{warningId:inserted.rows[0].id});
   await client.query("COMMIT");
   sendJson(res,201,{username:target.rows[0].username,warning:{id:inserted.rows[0].id,message,createdAt:inserted.rows[0].created_at}});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const cellMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/cell$/i);
 if(cellMatch&&req.method==="POST"){
  const body=await readJson(req);
  const minutes=body.minutes;
  if(!Number.isInteger(minutes)||minutes<5||minutes>10080){sendJson(res,400,{error:"Durée de cellule invalide : entre 5 minutes et 7 jours (10080 minutes)."});return true;}
  if(cellMatch[1]===admin.id){sendJson(res,400,{error:"Tu ne peux pas te mettre en cellule toi-même."});return true;}
  const reason=typeof body.reason==="string"?body.reason.trim().slice(0,200):"";
  const client=await pool.connect();
  try{
   await client.query("BEGIN");
   const target=await client.query("SELECT username,is_admin FROM accounts WHERE id=$1 FOR UPDATE",[cellMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   if(isAdminAccount(target.rows[0])){await client.query("ROLLBACK");sendJson(res,400,{error:"Impossible de mettre un administrateur en cellule. Retire-lui d'abord le rôle admin."});return true;}
   const updated=await client.query("UPDATE accounts SET is_banned=TRUE,ban_reason=$1,banned_until=now()+($2::int*interval '1 minute'),updated_at=now() WHERE id=$3 RETURNING banned_until",["Cellule admin"+(reason?" : "+reason:""),minutes,cellMatch[1]]);
   await client.query("DELETE FROM account_sessions WHERE account_id=$1",[cellMatch[1]]);
   await logModeration(client,admin.id,cellMatch[1],"cell_admin",reason||null,{minutes});
   await client.query("COMMIT");
   sendJson(res,200,{username:target.rows[0].username,cellUntil:updated.rows[0].banned_until,minutes});
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
  return true;
 }
 const banMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/ban$/i);
 if(banMatch&&req.method==="POST"){
  const body=await readJson(req);const banned=body.banned===true;
  if(banMatch[1]===admin.id){sendJson(res,400,{error:"Tu ne peux pas te bannir toi-même."});return true;}
  const target=await pool.query("SELECT username,is_admin FROM accounts WHERE id=$1",[banMatch[1]]);
  if(!target.rowCount){sendJson(res,404,{error:"Compte introuvable."});return true;}
  if(banned&&isAdminAccount(target.rows[0])){sendJson(res,400,{error:"Impossible de bannir un administrateur. Retire-lui d'abord le rôle admin."});return true;}
  const reason=typeof body.reason==="string"?body.reason.trim().slice(0,200):"";
  await pool.query("UPDATE accounts SET is_banned=$1,ban_reason=$2,banned_until=NULL,updated_at=now() WHERE id=$3",[banned,banned?(reason||null):null,banMatch[1]]);
  if(banned)await pool.query("DELETE FROM account_sessions WHERE account_id=$1",[banMatch[1]]);
  await pool.query("INSERT INTO moderation_actions(actor_id,target_id,action,reason) VALUES($1,$2,$3,$4)",[admin.id,banMatch[1],banned?"ban":"unban",reason||null]);
  sendJson(res,200,{username:target.rows[0].username,isBanned:banned});
  return true;
 }
 const roleMatch=url.pathname.match(/^\/api\/admin\/accounts\/([0-9a-f-]{36})\/admin$/i);
 if(roleMatch&&req.method==="POST"){
  const body=await readJson(req);const grant=body.isAdmin===true;
  if(roleMatch[1]===admin.id&&!grant){sendJson(res,400,{error:"Tu ne peux pas te retirer ton propre rôle admin."});return true;}
  const client=await pool.connect();
  try{
   await client.query("BEGIN");await lockAdminCode(client);
   const target=await client.query("SELECT id,username,username_normalized,is_admin,admin_source,admin_code_cell_for,admin_listed_username,is_banned,ban_reason,banned_until FROM accounts WHERE id=$1 FOR UPDATE",[roleMatch[1]]);
   if(!target.rowCount){await client.query("ROLLBACK");sendJson(res,404,{error:"Compte introuvable."});return true;}
   const row=target.rows[0];
   const listedProtected=isListedAdmin(row.username)||(row.admin_source==="listed"&&row.is_admin&&Boolean(row.admin_listed_username&&ADMIN_USERNAMES.has(row.admin_listed_username)));
   if(!grant&&listedProtected){await client.query("ROLLBACK");sendJson(res,400,{error:"Ce compte est admin via la liste ADMIN_USERNAMES sur Render : retire son pseudo de la liste pour lui enlever le rôle."});return true;}
   if(grant){
    // Nomination depuis le panneau : ne prend pas de place 7A3 et protege
    // le compte de la cellule meme si son pseudo contient le code.
    // Nommer un compte deja admin ne change pas son origine : un admin du
    // code garde sa place 7A3, seul un retrait explicite la libere.
    await client.query("UPDATE accounts SET is_admin=TRUE,admin_source=CASE WHEN is_admin AND admin_source IS NOT NULL THEN admin_source WHEN $2 THEN 'listed' ELSE 'panel' END,admin_listed_username=CASE WHEN $2 AND admin_listed_username IS NULL THEN $4 ELSE admin_listed_username END,admin_code_since=CASE WHEN admin_source='code_7a3' THEN admin_code_since ELSE NULL END,is_banned=CASE WHEN ban_reason=$3 THEN FALSE ELSE is_banned END,ban_reason=CASE WHEN ban_reason=$3 THEN NULL ELSE ban_reason END,banned_until=CASE WHEN ban_reason=$3 THEN NULL ELSE banned_until END,updated_at=now() WHERE id=$1",[row.id,isListedAdmin(row.username),ADMIN_CODE_CELL_REASON,row.username_normalized]);
    await client.query("INSERT INTO moderation_actions(actor_id,target_id,action) VALUES($1,$2,'grant_admin')",[admin.id,row.id]);
    await client.query("COMMIT");
    sendJson(res,200,{username:row.username,isAdmin:true});
    return true;
   }
   if(row.admin_source==="code_7a3"){
    // Retrait d'un des 2 admins du code : sa place se libere. Le marqueur
    // l'empeche de reprendre la place tout seul a la prochaine connexion
    // avec le meme pseudo ; il devra changer de pseudo ou etre renomme.
    await client.query("UPDATE accounts SET is_admin=FALSE,admin_source=NULL,admin_code_since=NULL,admin_listed_username=NULL,admin_code_cell_for=$2,updated_at=now() WHERE id=$1",[row.id,row.username_normalized]);
    await client.query("INSERT INTO moderation_actions(actor_id,target_id,action) VALUES($1,$2,'revoke_admin')",[admin.id,row.id]);
    await client.query("COMMIT");
    sendJson(res,200,{username:row.username,isAdmin:false});
    return true;
   }
   await client.query("UPDATE accounts SET is_admin=FALSE,admin_source=NULL,admin_code_since=NULL,admin_listed_username=NULL,updated_at=now() WHERE id=$1",[row.id]);
   await client.query("INSERT INTO moderation_actions(actor_id,target_id,action) VALUES($1,$2,'revoke_admin')",[admin.id,row.id]);
   // Sans la protection du panneau, un pseudo avec le code retombe sous la
   // regle des 2 places : place libre = admin du code, sinon cellule.
   const verdict=await evaluateAdminCode(client,{...row,is_admin:false,admin_source:null});
   await client.query("COMMIT");
   sendJson(res,200,{username:row.username,isAdmin:verdict.decision==="grant"||verdict.decision==="holder",cellUntil:verdict.cellUntil?new Date(verdict.cellUntil).toISOString():null});
   return true;
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
 }
 if(url.pathname==="/api/admin/announce"&&req.method==="POST"){
  const body=await readJson(req);
  const message=typeof body.message==="string"?body.message.trim().slice(0,240):"";
  const durationMinutes=body.durationMinutes===undefined?30:body.durationMinutes;
  if(!message){sendJson(res,400,{error:"Écris le message d'annonce."});return true;}
  if(!Number.isInteger(durationMinutes)||durationMinutes<1||durationMinutes>1440){sendJson(res,400,{error:"Durée d'annonce invalide : entre 1 minute et 24 heures."});return true;}
  globalAnnouncement={id:randomUUID(),message,from:admin.username,createdAt:Date.now(),expiresAt:Date.now()+durationMinutes*60000};
  let roomsTouched=0;
  for(const room of rooms.values()){
   if(room.status==="waiting"){addLobbyChatMessage(room,{id:admin.id,nickname:"👑 Administration",isBot:false},"📣 "+message);roomsTouched++;}
   broadcastRoom(room);
  }
  const sent=broadcastAnnouncement();
  await logModeration(pool,admin.id,null,"announce",message,{durationMinutes,roomsTouched,sent});
  sendJson(res,201,{announcement:globalAnnouncement,roomsTouched,sent});
  return true;
 }
 const roomActionMatch=url.pathname.match(/^\/api\/admin\/rooms\/([A-Z0-9]{6})\/(close|kick|start|stop)$/);
 if(roomActionMatch&&req.method==="POST"){
  const code=roomActionMatch[1],action=roomActionMatch[2];
  const room=rooms.get(code);
  if(!room){sendJson(res,404,{error:"Salon introuvable."});return true;}
  const body=await readJson(req);
  if(action==="kick"){
   const index=room.players.findIndex(player=>player.id===body.playerId);
   if(index<0){sendJson(res,404,{error:"Joueur introuvable dans ce salon."});return true;}
   const [removed]=room.players.splice(index,1);
   const game=games.get(code);
   if(game){
    const gamePlayer=game.players.find(player=>player.id===removed.id);
    if(gamePlayer){gamePlayer.alive=false;gamePlayer.expelled=true;}
    const living=game.players.filter(player=>player.alive);
    const evilAlive=living.filter(player=>game.roles[player.id]?.team==="evil").length;
    if(game.status==="playing"&&(!evilAlive||evilAlive>=living.length-evilAlive)){game.status="finished";game.winner=evilAlive?"evil":"good";}
    await persistGame(game);broadcastGame(game);
   }
   if(removed.isHost&&room.players.length)room.players[0].isHost=true;
   if(!room.players.length){
    const timer=gameTimers.get(code);if(timer){clearInterval(timer);gameTimers.delete(code);}
    games.delete(code);rooms.delete(code);
    if(pool)await pool.query("DELETE FROM game_rooms WHERE code=$1",[code]);
   }else{await persistRoom(room);broadcastRoom(room);}
   await logModeration(pool,admin.id,removed.accountId||null,"room_kick",null,{roomCode:code,nickname:removed.nickname});
   sendJson(res,200,{roomCode:code,kicked:{id:removed.id,nickname:removed.nickname},room:rooms.has(code)?publicRoom(room):null});
   return true;
  }
  if(action==="start"){
   if(room.players.length<4){sendJson(res,409,{error:"Il faut au moins 4 joueurs pour lancer la partie."});return true;}
   if(room.status==="playing"&&games.get(code)?.status==="playing"){sendJson(res,409,{error:"Une partie est déjà en cours dans ce salon."});return true;}
   const oldTimer=gameTimers.get(code);if(oldTimer){clearInterval(oldTimer);gameTimers.delete(code);}
   games.delete(code);
   for(const player of room.players)player.ready=true;
   let game;
   try{game=createGame(room);}catch(error){sendJson(res,409,{error:error.message});return true;}
   room.status="playing";games.set(code,game);
   await persistGame(game);startBotLoop(game);broadcastRoom(room);broadcastGame(game);
   await logModeration(pool,admin.id,null,"room_start",null,{roomCode:code,players:room.players.length});
   sendJson(res,201,{roomCode:code,started:true,room:publicRoom(room)});
   return true;
  }
  if(action==="stop"){
   const game=games.get(code);
   if(!game||game.status!=="playing"){sendJson(res,409,{error:"Aucune partie en cours à arrêter dans ce salon."});return true;}
   game.status="finished";game.winner=null;
   const timer=gameTimers.get(code);if(timer){clearInterval(timer);gameTimers.delete(code);}
   await persistGame(game);
   games.delete(code);room.status="waiting";
   for(const player of room.players)player.ready=Boolean(player.isBot);
   await persistRoom(room);broadcastRoom(room);broadcastGame(game);
   await logModeration(pool,admin.id,null,"room_stop",null,{roomCode:code});
   sendJson(res,200,{roomCode:code,stopped:true,room:publicRoom(room)});
   return true;
  }
  // close : ferme le salon et la partie, previent les clients connectes.
  for(const client of roomStreams.get(code)||[]){
   client.write("event: closed\ndata: "+JSON.stringify({roomCode:code,message:"Salon fermé par un administrateur."})+"\n\n");
   client.end();
  }
  roomStreams.delete(code);
  const timer=gameTimers.get(code);if(timer){clearInterval(timer);gameTimers.delete(code);}
  games.delete(code);rooms.delete(code);
  if(pool)await pool.query("DELETE FROM game_rooms WHERE code=$1",[code]);
  await logModeration(pool,admin.id,null,"room_close",null,{roomCode:code});
  sendJson(res,200,{roomCode:code,closed:true});
  return true;
 }
 const roomMatch=url.pathname.match(/^\/api\/admin\/rooms\/([A-Z0-9]{6})$/);
 if(roomMatch&&req.method==="DELETE"){
  const code=roomMatch[1];
  const existed=rooms.has(code);
  const timer=gameTimers.get(code);if(timer){clearInterval(timer);gameTimers.delete(code);}
  games.delete(code);rooms.delete(code);
  if(pool)await pool.query("DELETE FROM game_rooms WHERE code=$1",[code]);
  await logModeration(pool,admin.id,null,"room_close",null,{roomCode:code,existed,via:"delete"});
  sendJson(res,200,{deleted:code,existed});
  return true;
 }
 sendJson(res,404,{error:"Route d'administration introuvable."});return true;
}

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const CLIENT_DIR=path.join(ROOT,"client");
const PORT=Number.parseInt(process.env.PORT??"3000",10);
const MAX_BODY_BYTES=8*1024;
const rooms=new Map();
const roomInvitations=new Map(); // invitations entre amis (miroir mémoire de room_invitations)
const games=new Map();
const roomStreams=new Map();
const gameTimers=new Map();
async function persistRoom(room){try{await persistRoomInner(room);}catch(error){console.error("Sauvegarde salon impossible (le salon continue en mémoire) :",error.message);}}
async function persistRoomInner(room){if(!pool)return;await pool.query("INSERT INTO game_rooms(code,state,status,updated_at,expires_at) VALUES($1,$2::jsonb,$3,now(),now()+interval '24 hours') ON CONFLICT(code) DO UPDATE SET state=EXCLUDED.state,status=EXCLUDED.status,updated_at=now(),expires_at=now()+interval '24 hours'",[room.code,JSON.stringify(room),room.status]);}
async function persistGame(game){try{await persistGameInner(game);}catch(error){console.error("Sauvegarde partie impossible (la partie continue en mémoire) :",error.message);}}
async function persistGameInner(game){
 if(!pool)return;
 const room=rooms.get(game.roomCode);
 if(room){if(game.status==="finished")room.status="finished";await persistRoom(room);}
 await pool.query("INSERT INTO game_sessions(id,room_code,state,status,winner,started_at,updated_at,finished_at) VALUES($1,$2,$3::jsonb,$4,$5,to_timestamp($6/1000.0),now(),CASE WHEN $4='finished' THEN now() ELSE NULL END) ON CONFLICT(id) DO UPDATE SET state=EXCLUDED.state,status=EXCLUDED.status,winner=EXCLUDED.winner,updated_at=now(),finished_at=EXCLUDED.finished_at",[game.id,game.roomCode,JSON.stringify(game),game.status,game.winner,game.startedAt]);
 for(const item of game.events){await pool.query("INSERT INTO game_events(id,game_id,event_type,payload,created_at) VALUES($1,$2,$3,$4::jsonb,to_timestamp($5/1000.0)) ON CONFLICT(id) DO NOTHING",[item.id,game.id,item.type,JSON.stringify(item),item.at]);}
 if(game.status==="finished"){for(const player of game.players){if(!player.accountId)continue;const role=game.roles[player.id];if(!role)continue;const won=role.team===game.winner;const inserted=await pool.query("INSERT INTO match_history(game_id,account_id,player_name,role_name,team,won) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",[game.id,player.accountId,player.nickname,role.role,role.team,won]);if(inserted.rowCount){const reward=endGameStats(game)?.players.find(r=>r.id===player.id);const gainedXp=reward?.xp??(won?100:50);const gainedCataris=reward?.cataris??0;await pool.query("UPDATE player_profiles SET wins=wins+$1,losses=losses+$2,xp=xp+$3,cataris=cataris+$5,level=LEAST(100,GREATEST(1,FLOOR((xp+$3)/500.0)+1)),updated_at=now() WHERE account_id=$4",[won?1:0,won?0:1,gainedXp,player.accountId,gainedCataris]);if(gainedCataris>0)await pool.query("INSERT INTO currency_ledger(account_id,amount,reason,reference_id) VALUES($1,$2,'match_reward',$3)",[player.accountId,gainedCataris,game.id]).catch(()=>{});const season=passSeasonAt();if(!season.event){await pool.query("INSERT INTO battle_pass_progress(account_id,season_id) VALUES($1,$2) ON CONFLICT(account_id,season_id) DO NOTHING",[player.accountId,season.id]);await pool.query("UPDATE battle_pass_progress SET xp=xp+$1,level=LEAST(27,FLOOR((xp+$1)/500.0)+1),updated_at=now() WHERE account_id=$2 AND season_id=$3",[gainedXp,player.accountId,season.id]);}}}}
}
function broadcastRoom(room){for(const res of roomStreams.get(room.code)||[]){res.write("event: room\ndata: "+JSON.stringify({room:publicRoom(room)})+"\n\n");}}
function broadcastGame(game){for(const res of roomStreams.get(game.roomCode)||[]){res.write("event: game\ndata: "+JSON.stringify({gameId:game.id,updatedAt:Date.now()})+"\n\n");}}
function streamRoom(req,res,room){res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no",...SECURITY_HEADERS});res.write("event: room\ndata: "+JSON.stringify({room:publicRoom(room)})+"\n\n");const liveGame=games.get(room.code);if(liveGame)res.write("event: game\ndata: "+JSON.stringify({gameId:liveGame.id,updatedAt:Date.now()})+"\n\n");const clients=roomStreams.get(room.code)||new Set();clients.add(res);roomStreams.set(room.code,clients);const heartbeat=setInterval(()=>res.write(": ping\n\n"),20000);req.on("close",()=>{clearInterval(heartbeat);clients.delete(res);if(!clients.size)roomStreams.delete(room.code);});}
async function restorePersistentRooms(){if(!pool)return;const result=await pool.query("SELECT state FROM game_rooms WHERE expires_at>now() AND status<>'finished'");for(const row of result.rows){const room=row.state;if(room?.code&&Array.isArray(room.players))rooms.set(room.code,room);}const active=await pool.query("SELECT state FROM game_sessions WHERE status='playing'");for(const row of active.rows){const game=row.state;if(game?.roomCode&&rooms.has(game.roomCode)){games.set(game.roomCode,game);startBotLoop(game);}}}
function startBotLoop(game){if(gameTimers.has(game.roomCode))return;const timer=setInterval(async()=>{if(game.status!=='playing'){clearInterval(timer);gameTimers.delete(game.roomCode);await persistGame(game).catch(()=>{});return;}botTurn(game);await persistGame(game).catch(error=>console.error("Sauvegarde partie impossible",error));broadcastGame(game);},2500);gameTimers.set(game.roomCode,timer);}
const CONTENT_TYPES=new Map([[".html","text/html; charset=utf-8"],[".css","text/css; charset=utf-8"],[".js","text/javascript; charset=utf-8"],[".json","application/json; charset=utf-8"],[".svg","image/svg+xml"],[".webmanifest","application/manifest+json; charset=utf-8"]]);
function sendJson(res,status,data,extraHeaders){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...SECURITY_HEADERS,...(extraHeaders||{})});res.end(JSON.stringify(data));}
function readJson(req){return new Promise((resolve,reject)=>{let body="",size=0;req.setEncoding("utf8");req.on("data",chunk=>{size+=Buffer.byteLength(chunk);if(size>MAX_BODY_BYTES){reject(Object.assign(new Error("Requête trop volumineuse."),{status:413}));req.destroy();return;}body+=chunk;});req.on("end",()=>{if(!body)return resolve({});try{const value=JSON.parse(body);if(!value||Array.isArray(value)||typeof value!=="object")throw new Error();resolve(value);}catch{reject(Object.assign(new Error("Corps JSON invalide."),{status:400}));}});req.on("error",reject);});}
function cleanNickname(value){return typeof value==="string"?value.trim().replace(/\s+/g," ").slice(0,18):"";}
function roomTokenHash(token){return createHash("sha256").update(String(token||"")).digest("hex");}
function roomPlayerToken(){return randomBytes(32).toString("base64url");}
function authenticateRoomPlayer(room,body){if(!body||typeof body.playerId!=="string"||typeof body.playerToken!=="string")return null;const player=room.players.find(item=>item.id===body.playerId&&!item.isBot);if(!player?.tokenHash)return null;const supplied=Buffer.from(roomTokenHash(body.playerToken),"hex"),expected=Buffer.from(player.tokenHash,"hex");return supplied.length===expected.length&&timingSafeEqual(supplied,expected)?player:null;}

// Mode invite : sans compte (ou sans base), un pseudo temporaire suffit pour jouer.
// Si un compte est connecte, son pseudo est utilise comme avant.
async function resolveRoomIdentity(req,body){
 let account=null;
 try{account=await requireAccount(req);}catch{account=null;}
 if(account)return{nickname:cleanNickname(account.username),accountId:account.id,isGuest:false,isAdmin:isAdminAccount(account),cosmetics:{skinId:account.equipped_skin_id||null,petId:account.equipped_pet_id||null,accessoryId:account.equipped_accessory_id||null,decorationId:account.lobby_decoration_id||null}};
 const nickname=cleanNickname(body?.nickname);
 if(nickname.length<3||nickname.length>18||!/^[\p{L}\p{N}_ -]+$/u.test(nickname))return{error:"Choisis un pseudo invité de 3 à 18 caractères (lettres, chiffres, espaces, tirets ou _), ou connecte-toi à ton compte."};
 return{nickname,accountId:null,isGuest:true,isAdmin:false,cosmetics:{skinId:null,petId:null,accessoryId:null,decorationId:null}};
}
const MAX_SPECTATORS=20;
function authenticateSpectator(room,creds){
 const spectatorId=creds?.spectatorId||creds?.playerId;
 const spectatorToken=creds?.spectatorToken||creds?.playerToken;
 if(typeof spectatorId!=="string"||typeof spectatorToken!=="string")return null;
 const spectator=(room.spectators||[]).find(item=>item.id===spectatorId);
 if(!spectator?.tokenHash)return null;
 const supplied=Buffer.from(roomTokenHash(spectatorToken),"hex"),expected=Buffer.from(spectator.tokenHash,"hex");
 return supplied.length===expected.length&&timingSafeEqual(supplied,expected)?spectator:null;
}
function publicRoom(room){let settings;try{settings=normalizeRoomSettings(room.settings);}catch{settings=normalizeRoomSettings();}return{code:room.code,settings,roleCatalog:ROLE_CATALOG,classicRoles:CLASSIC_ROLES,discussionOptions:DISCUSSION_OPTIONS,voteOptions:VOTE_OPTIONS,playerSpeedOptions:PLAYER_SPEED_OPTIONS,visionOptions:VISION_OPTIONS,killCooldownOptions:KILL_COOLDOWN_OPTIONS,taskCountOptions:TASK_COUNT_OPTIONS,emergencyOptions:EMERGENCY_OPTIONS,map:room.map,maps:mapCatalogSummary(),mapData:publicMapData(room.map),maxPlayers:room.maxPlayers,playerCount:room.players.length,botCount:room.botCount,botDifficulty:room.botDifficulty,visibility:room.visibility,status:room.status,spectatorCount:(room.spectators||[]).length,announcement:currentAnnouncement(),chatMessages:(room.chatMessages||[]).slice(-50).map(m=>({id:m.id,playerId:m.playerId,nickname:m.nickname,isBot:Boolean(m.isBot),text:m.text,at:m.at})),players:room.players.map(player=>({id:player.id,nickname:player.nickname,isHost:player.isHost,isBot:Boolean(player.isBot),isGuest:Boolean(player.isGuest),ready:Boolean(player.ready),difficulty:player.isBot?player.difficulty:undefined,cosmetics:player.cosmetics||{skinId:null,petId:null,accessoryId:null,decorationId:null}}))};}
const BOT_NAMES=["Moustache","Pistache","Pixel","Biscotte","Nuage","Caramel","Pompom","Réglisse","Chaussette","Moka","Flocon","Praline","Kiwi","Bulle","Choco","Sushi","Pollen","Cookie","Plume"];
const BOT_SKINS=["dragon-jade","ninja-nocturne","dj-neon","explorateur-jungle","yeti-neiges","sorcier-lucioles","detective-vintage","patissier-nuage","champion-etoiles","botaniste-lunaire"];
const LOBBY_BOT_READY=["ready ! 🐾","Moi je suis prêt, gg d'avance !","ready, on start quand vous voulez 🎮","Présent ! Qui sera l'impostor cette fois ? 👀","Prêt ! Miaou ! 🐱","ready wp tout le monde, pas de troll hein 😸"];
function addLobbyChatMessage(room,player,text){
 room.chatMessages=room.chatMessages||[];
 const message={id:randomUUID(),playerId:player.id,nickname:player.nickname,isBot:Boolean(player.isBot),text,at:Date.now()};
 room.chatMessages.push(message);
 if(room.chatMessages.length>80)room.chatMessages=room.chatMessages.slice(-80);
 return message;
}


// --- Modération des insultes dans le chat -----------------------------------
// Un bot signale calmement dans le chat, le signalement part à la
// modération (mémoire serveur + moderation_actions si la base répond),
// le joueur reçoit un avertissement automatique visible, la récidive
// accumule les avertissements puis la cellule courte. Un admin est averti
// aussi, sans cellule automatique, et l'autre admin voit le signalement.
function moderationIdentity(player){
 return player?.accountId?"account:"+player.accountId:"guest:"+normalizedUsername(player?.nickname||"");
}
function moderationCellFor(identity,nickname){
 const nowMs=Date.now();
 for(const key of [identity,nickname?"guest:"+normalizedUsername(nickname):null]){
  if(!key)continue;
  const cell=moderationCells.get(key);
  if(cell&&cell.until>nowMs)return cell;
  if(cell)moderationCells.delete(key);
 }
 return null;
}
async function playerIsAdminForModeration(player){
 if(player?.isAdmin)return true;
 if(!player?.accountId||!pool||!databaseReady)return false;
 try{
  const found=await pool.query("SELECT username,is_admin FROM accounts WHERE id=$1",[player.accountId]);
  return found.rowCount?isAdminAccount(found.rows[0]):false;
 }catch{return false;}
}
async function previousModerationStrikes(player,identity){
 const since=Date.now()-MODERATION_STRIKE_WINDOW_MS;
 let count=moderationReports.filter(report=>report.identity===identity&&report.at>since).length;
 if(player?.accountId&&pool&&databaseReady){
  try{
   const found=await pool.query("SELECT COUNT(*)::int AS total FROM moderation_actions WHERE action='chat_report' AND target_id=$1 AND created_at>now()-interval '7 days'",[player.accountId]);
   count=Math.max(count,found.rows[0].total);
  }catch{/* mémoire serveur seulement */}
 }
 return count;
}
async function handleChatModeration({room,player,text,channel}){
 const detection=detectInsult(text);
 if(!detection.isInsult)return null;
 const identity=moderationIdentity(player);
 const nowMs=Date.now();
 // Anti-spam : le même message répété dans les 2 secondes ne crée pas
 // plusieurs signalements ; des insultes différentes comptent en récidive.
 const duplicate=moderationReports.find(report=>report.identity===identity&&report.normalized===detection.normalized&&nowMs-report.at<2000);
 if(duplicate)return {...duplicate,duplicate:true};
 const isAdmin=await playerIsAdminForModeration(player);
 const strike=await previousModerationStrikes(player,identity)+1;
 const sanction=moderationSanction(strike,{isAdmin});
 const bot=(room?.players||[]).find(item=>item.isBot);
 const report={
  id:randomUUID(),at:nowMs,createdAt:new Date(nowMs).toISOString(),
  roomCode:room?.code||null,channel,nickname:player.nickname,
  accountId:player.accountId||null,isGuest:!player.accountId,isAdmin,
  message:String(text||"").slice(0,160),normalized:detection.normalized,
  matched:detection.matched,severity:detection.severity,strike,
  sanctionKind:sanction.kind,sanctionLabel:sanction.label,cellMinutes:sanction.cellMinutes,
  reporterBot:bot?.nickname||"Modération",identity,
  warning:moderationWarningMessage(sanction,player.nickname)
 };
 moderationReports.push(report);
 if(moderationReports.length>200)moderationReports.splice(0,moderationReports.length-200);
 if(sanction.kind==="cell"){
  const until=nowMs+sanction.cellMinutes*60000;
  report.cellUntil=new Date(until).toISOString();
  moderationCells.set(identity,{until,nickname:player.nickname,accountId:player.accountId||null});
  player.cellUntil=until;player.mutedUntil=until;
 }
 if(pool&&databaseReady){
  try{
   const metadata={reportId:report.id,roomCode:report.roomCode,channel:report.channel,nickname:report.nickname,message:report.message,matched:report.matched,severity:report.severity,strike:report.strike,sanctionKind:report.sanctionKind,cellMinutes:report.cellMinutes,isAdmin:report.isAdmin,isGuest:report.isGuest,reporterBot:report.reporterBot};
   await logModeration(pool,null,player.accountId||null,"chat_report","Insulte signalée par un bot",metadata);
   if(player.accountId){
    await pool.query("INSERT INTO account_warnings(account_id,actor_id,message) VALUES($1,NULL,$2)",[player.accountId,report.warning.slice(0,300)]);
    await logModeration(pool,null,player.accountId,sanction.kind==="cell"?"auto_cell":"auto_warn",report.warning,metadata);
    if(sanction.kind==="cell"&&!isAdmin){
     await pool.query("UPDATE accounts SET is_banned=TRUE,ban_reason=$1,banned_until=now()+($2::int*interval '1 minute'),updated_at=now() WHERE id=$3",["Cellule modération : insultes répétées",sanction.cellMinutes,player.accountId]);
     await pool.query("DELETE FROM account_sessions WHERE account_id=$1",[player.accountId]);
    }
   }
  }catch(error){console.error("Journalisation modération impossible (signalement gardé en mémoire) :",error.message);}
 }
 return report;
}
function moderationAnnouncement(report){
 return "⚠️ Report envoyé à la modération pour insulte. "+report.warning+" On reste cool ici 🐾";
}
async function listModerationReports(){
 const byId=new Map(moderationReports.map(report=>[report.id,report]));
 if(pool&&databaseReady){
  try{
   const found=await pool.query("SELECT m.id,m.target_id,m.reason,m.metadata,m.created_at,a.username FROM moderation_actions m LEFT JOIN accounts a ON a.id=m.target_id WHERE m.action='chat_report' ORDER BY m.created_at DESC LIMIT 50");
   for(const row of found.rows){
    const meta=row.metadata||{};
    const id=meta.reportId||row.id;
    if(byId.has(id))continue;
    byId.set(id,{id,at:new Date(row.created_at).getTime(),createdAt:row.created_at,roomCode:meta.roomCode||null,channel:meta.channel||"chat",nickname:meta.nickname||row.username||"Joueur",accountId:row.target_id,isGuest:Boolean(meta.isGuest),isAdmin:Boolean(meta.isAdmin),message:meta.message||"",matched:meta.matched||[],severity:meta.severity||null,strike:meta.strike||1,sanctionKind:meta.sanctionKind||"warning",cellMinutes:meta.cellMinutes||0,reporterBot:meta.reporterBot||"Modération"});
   }
  }catch{/* mémoire serveur seulement */}
 }
 return [...byId.values()].sort((a,b)=>b.at-a.at).slice(0,50)
  .map(({identity,normalized,...report})=>report);
}

// Réponse intelligente d'un bot dans le salon (cerveau local bot-brain.js) :
// le bot cité par pseudo répond toujours, une question au groupe reçoit la
// réponse d'un bot en rotation, mémoire courte par salon (relances, répétitions).
function lobbyBotReply(room,player,text){
 const bots=room.players.filter(item=>item.isBot);
 if(!bots.length)return null;
 const analysis=analyzeBotMessage(text,{players:room.players.map(item=>({name:item.nickname})),authorName:player.nickname,authorHistory:(room.chatMessages||[]).filter(m=>m.playerId===player.id).slice(-4).map(m=>m.text)});
 const mentioned=bots.filter(bot=>analysis.mentionedNames.some(name=>name.toLocaleLowerCase("fr")===bot.nickname.toLocaleLowerCase("fr")));
 const social=new Set(["greeting","howAreYou","goodbye","thanks","sorry","compliment","insult","joke","laugh","nameQuestion","ageQuestion","areYouBot","whoCreated","time","date","weather","favorite","generalKnowledge","math","refusePersonal","readyStart","helpRules","tips","roleInfo","rolesList","mapsList","mapInfo","roomsList","shopInfo","settingsInfo","hostInfo","aliveCount","followUp","sabotageInfo","emergencyInfo","ghostInfo","winPrediction","keywordDefinition","keywordContext","killInfo","ventInfo","reportInfo","selfReportInfo","safeInfo","stackInfo","alibiInfo","techInfo","absenceInfo","reaction","suspectWho","skipVote","bodyInfo"]);
 if(!mentioned.length&&!analysis.isQuestion&&!social.has(analysis.intent))return null;
 room.botChatMemory??={lastIntentByBot:{},askedCountByBot:{},cursor:0,accusations:[]};
 const memory=room.botChatMemory;
 memory.accusations??=[];
 if(analysis.accusedName)memory.accusations.push({from:player.nickname,to:analysis.accusedName});
 const bot=mentioned[0]||bots[(memory.cursor++)%bots.length];
 // Rythme humain : délai varié avant la réponse, jamais instantané.
 const delay=700+Math.floor(Math.random()*1500);
 const timer=setTimeout(async()=>{
  if(!rooms.has(room.code)||room.status!=="waiting")return;
  let settings;try{settings=normalizeRoomSettings(room.settings);}catch{settings=normalizeRoomSettings();}
  const humans=room.players.filter(item=>!item.isBot);
  const authorMessages=(room.chatMessages||[]).filter(m=>m.playerId===player.id).slice(-4).map(m=>m.text);
  const reply=composeBotReply({
   channel:"lobby",text,authorName:player.nickname,botName:bot.nickname,
   players:room.players.map(item=>({name:item.nickname,alive:true,isBot:Boolean(item.isBot)})),
   mapName:room.map,mapRooms:publicMapData(room.map).rooms.map(r=>r.name.charAt(0)+r.name.slice(1).toLocaleLowerCase("fr")),
   maps:mapCatalogSummary(),
   lobby:{code:room.code,playerCount:room.players.length,maxPlayers:room.maxPlayers,botCount:bots.length,
    hostName:room.players.find(item=>item.isHost)?.nickname||null,
    readyHumans:humans.filter(item=>item.ready).length,totalHumans:humans.length,
    discussionSeconds:settings.discussionSeconds,voteSeconds:settings.voteSeconds,
    enabledRoles:settings.enabledRoles,mapName:room.map},
   authorHistory:authorMessages,
   memory:{lastIntent:memory.lastIntentByBot[bot.id]||null,askedCount:memory.askedCountByBot[bot.id]||0,
    authorMessages,authorAccusations:memory.accusations.filter(a=>a.from===player.nickname),
    usedTexts:(room.chatMessages||[]).filter(m=>m.isBot).map(m=>m.text)},
   now:Date.now()
  });
  if(!reply?.text)return;
  memory.askedCountByBot[bot.id]=memory.lastIntentByBot[bot.id]===reply.intent?(memory.askedCountByBot[bot.id]||0)+1:0;
  memory.lastIntentByBot[bot.id]=reply.intent;
  addLobbyChatMessage(room,bot,reply.text);
  await persistRoom(room);broadcastRoom(room);
 },delay);
 if(timer.unref)timer.unref();
 return {scheduled:true,delay};
}
function seedLobbyBotChat(room){
 // Les bots du salon disent bonjour / « Prêt ! » dans le chat, marqués BOT côté client.
 room.players.filter(player=>player.isBot).slice(0,3).forEach((bot,index)=>{
  addLobbyChatMessage(room,bot,LOBBY_BOT_READY[index%LOBBY_BOT_READY.length]);
 });
}
function makeBots(count,difficulty){return Array.from({length:count},(_,index)=>({id:randomUUID(),nickname:BOT_NAMES[index%BOT_NAMES.length],isHost:false,isBot:true,difficulty,ready:true,cosmetics:{skinId:difficulty==="divin"?(index%2?"zeus":"hades"):difficulty==="hacker"?"cyber-samourai":BOT_SKINS[index%BOT_SKINS.length],petId:null,accessoryId:null,decorationId:null}}));}
function makeRoomCode(){const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let code;do{const bytes=randomBytes(6);code=Array.from(bytes,byte=>alphabet[byte%alphabet.length]).join("");}while(rooms.has(code));return code;}
/* Version automatique du client : empreinte du contenu de app.js + styles.css.
   Après chaque déploiement, l'index pointe vers les nouveaux fichiers et les
   navigateurs (Safari iPhone compris) ne peuvent plus garder l'ancien jeu. */
let clientVersionCache={key:null,version:"dev"};
async function clientVersion(){
 try{
  const [app,css]=await Promise.all([readFile(path.join(CLIENT_DIR,"app.js")),readFile(path.join(CLIENT_DIR,"styles.css"))]);
  const key=app.length+":"+css.length+":"+createHash("sha256").update(app).update(css).digest("hex").slice(0,16);
  if(clientVersionCache.key!==key)clientVersionCache={key,version:"v"+key.split(":")[2].slice(0,8)};
  return clientVersionCache.version;
 }catch{return "dev";}
}
async function serveClient(pathname,res,search=""){
 const requestedPath=pathname==="/" ? "/index.html" : pathname;
 const filePath=path.resolve(CLIENT_DIR,"."+requestedPath);
 if(!filePath.startsWith(CLIENT_DIR+path.sep)&&filePath!==path.join(CLIENT_DIR,"index.html")){sendJson(res,403,{error:"Accès refusé."});return;}
 try{
  let content=await readFile(filePath);
  const extension=path.extname(filePath).toLowerCase();
  const version=await clientVersion();
  if(requestedPath==="/index.html"){
   content=Buffer.from(content.toString("utf8")
    .replaceAll("__CK_VERSION__",version)
    .replace(/\/app\.js\?v=[^"']*/g,"/app.js?v="+version)
    .replace(/\/styles\.css\?v=[^"']*/g,"/styles.css?v="+version),"utf8");
  }
  const versioned=search.includes("v="+version);
  const cacheControl=extension===".html"||extension===".webmanifest"
   ? "no-store, must-revalidate"
   : (extension===".js"||extension===".css")
     ? (versioned?"public, max-age=31536000, immutable":"no-cache, must-revalidate")
     : "public, max-age=3600";
  res.writeHead(200,{"Content-Type":CONTENT_TYPES.get(extension)??"application/octet-stream",...SECURITY_HEADERS,"Referrer-Policy":"strict-origin-when-cross-origin","Cache-Control":cacheControl,"X-CK-Version":version});
  res.end(content);
 }catch(error){
  if(error?.code==="ENOENT"||error?.code==="EISDIR"){sendJson(res,404,{error:"Fichier introuvable."});return;}
  sendJson(res,500,{error:"Erreur interne du serveur."});
 }
}
async function handleApi(req,res,url){
if(url.pathname.startsWith("/api/")&&req.method!=="GET"&&req.method!=="HEAD"&&req.method!=="OPTIONS"){
 if(!csrfOk(req)){sendJson(res,403,{error:"Requête refusée (protection CSRF) : en-tête X-CK-Client manquant."});return true;}
 if(!rateLimitAllows(req,res,rateLimitBucketFor(url)))return true;
}
if(url.pathname==="/api/announcement"&&req.method==="GET"){sendJson(res,200,{announcement:currentAnnouncement()});return true;}
if(await adminApi(req,res,url))return true;
if(await accountApi(req,res,url))return true;
const streamMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/stream$/);
if(streamMatch&&req.method==="GET"){const room=rooms.get(streamMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const creds={playerId:url.searchParams.get("playerId"),playerToken:url.searchParams.get("playerToken"),spectatorId:url.searchParams.get("spectatorId"),spectatorToken:url.searchParams.get("spectatorToken")};const viewer=authenticateRoomPlayer(room,creds)||authenticateSpectator(room,creds);if(!viewer){sendJson(res,403,{error:"Session de joueur ou de spectateur invalide."});return true;}streamRoom(req,res,room);return true;}
const startMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/start$/);
if(startMatch&&req.method==="POST"){const room=rooms.get(startMatch[1]);if(!room){sendJson(res,404,{error:"Salon introuvable."});return true;}const body=await readJson(req);if(authenticateSpectator(room,body)){sendJson(res,403,{error:"Les spectateurs sont en lecture seule."});return true;}const host=authenticateRoomPlayer(room,body);if(!host?.isHost){sendJson(res,403,{error:"Seul l'hôte peut lancer la partie."});return true;}if(room.status!=="waiting"||room.players.length<4||room.players.some(p=>!p.isBot&&!p.ready)){sendJson(res,409,{error:"Il faut au moins 4 joueurs et tous les humains doivent être prêts."});return true;}if(games.has(room.code)){sendJson(res,409,{error:"Une partie est déjà lancée."});return true;}let game;try{game=createGame(room);}catch(error){sendJson(res,409,{error:error.message});return true;}room.status="playing";games.set(room.code,game);await persistGame(game);startBotLoop(game);broadcastRoom(room);broadcastGame(game);sendJson(res,201,{game:publicGame(game,host.id)});return true;}
const gameMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/game$/);
if(gameMatch&&req.method==="GET"){const room=rooms.get(gameMatch[1]),game=games.get(gameMatch[1]);if(!room||!game){sendJson(res,404,{error:"Aucune partie active."});return true;}const creds={playerId:url.searchParams.get("playerId"),playerToken:url.searchParams.get("playerToken"),spectatorId:url.searchParams.get("spectatorId"),spectatorToken:url.searchParams.get("spectatorToken")};const player=authenticateRoomPlayer(room,creds);const spectator=player?null:authenticateSpectator(room,creds);if(!player&&!spectator){sendJson(res,403,{error:"Session de joueur ou de spectateur invalide."});return true;}sendJson(res,200,{game:publicGame(game,player?player.id:spectator.id),spectator:Boolean(spectator)});return true;}
const gameAction=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/game\/(move|task|task-start|vent|kill|power|sabotage|repair|report|vote|emergency|chat|console)$/);
if(gameAction&&req.method==="POST"){const room=rooms.get(gameAction[1]),game=games.get(gameAction[1]);if(!room||!game){sendJson(res,404,{error:"Aucune partie active."});return true;}const body=await readJson(req);if(authenticateSpectator(room,body)){sendJson(res,403,{error:"Les spectateurs sont en lecture seule : action refusée."});return true;}const player=authenticateRoomPlayer(room,body);if(!player){sendJson(res,403,{error:"Session de joueur invalide."});return true;}try{let result;switch(gameAction[2]){case"move":result=movePlayer(game,player.id,Number(body.x),Number(body.y));break;case"task":result=completeTask(game,player.id,String(body.taskId||""),body.proof);break;case"task-start":result=startTask(game,player.id,String(body.taskId||""));break;case"vent":result=useVent(game,player.id,String(body.action||""),body.targetVentId?String(body.targetVentId):undefined);break;case"kill":result=eliminatePlayer(game,player.id,String(body.targetId||""));break;case"power":result=useRolePower(game,player.id,String(body.power||""),String(body.targetId||""),body.guessRole?String(body.guessRole):undefined);break;case"sabotage":result=startSabotage(game,player.id,String(body.type||""));break;case"repair":result=repairSabotage(game,player.id,body.pointId?String(body.pointId):undefined);break;case"report":result=reportBody(game,player.id,String(body.bodyId||""));break;case"vote":result=vote(game,player.id,String(body.targetId||""));break;case"emergency":result=callEmergencyMeeting(game,player.id);break;case"console":result=useConsole(game,player.id,String(body.kind||""));break;case"chat":{
   const cell=moderationCellFor(moderationIdentity(player),player.nickname);
   if(cell||(player.mutedUntil&&player.mutedUntil>Date.now()))throw new Error("🔒 Tu es en cellule pour insultes répétées, tu ne peux pas parler pour l'instant.");
   result=sendMeetingMessage(game,player.id,String(body.text||""));
   const report=await handleChatModeration({room,player,text:result.text,channel:result.ghost?"ghost":"meeting"});
   if(report&&!report.duplicate){
    result.moderated=true;
    addModerationMeetingMessage(game,player.id,moderationAnnouncement(report));
    if(report.sanctionKind==="cell"){
     const gamePlayer=game.players.find(item=>item.id===player.id);
     if(gamePlayer&&gamePlayer.alive){gamePlayer.alive=false;gamePlayer.expelled=true;}
     if(gamePlayer){gamePlayer.mutedUntil=player.mutedUntil;gamePlayer.cellUntil=player.cellUntil;}
     const living=game.players.filter(item=>item.alive);
     const evilAlive=living.filter(item=>game.roles[item.id]?.team==="evil").length;
     if(game.status==="playing"&&(!evilAlive||evilAlive>=living.length-evilAlive)){game.status="finished";game.winner=evilAlive?"evil":"good";}
    }
    result.moderation={strike:report.strike,sanctionKind:report.sanctionKind,cellMinutes:report.cellMinutes,cellUntil:report.cellUntil||null,warning:report.warning,isAdmin:report.isAdmin};
   }
   break;
  }}await persistGame(game);broadcastGame(game);sendJson(res,200,{result,game:publicGame(game,player.id)});}catch(error){sendJson(res,400,{error:error.message});}return true;}
if(url.pathname==="/api/rooms"&&req.method==="GET"){const available=[...rooms.values()].filter(room=>room.visibility==="public"&&room.status==="waiting"&&room.players.length<room.maxPlayers).map(publicRoom);sendJson(res,200,{rooms:available});return true;}
if(url.pathname==="/api/rooms"&&req.method==="POST"){const body=await readJson(req);const identity=await resolveRoomIdentity(req,body);if(identity.error){sendJson(res,400,{error:identity.error});return true;}const nickname=identity.nickname;
 const createCell=moderationCellFor(identity.accountId?"account:"+identity.accountId:"guest:"+normalizedUsername(nickname),nickname);
 if(createCell){sendJson(res,403,{error:"🔒 Tu es en cellule pour insultes répétées, reviens quand tu seras calme.",cellUntil:new Date(createCell.until).toISOString()});return true;}
 const maxPlayers=Number(body.maxPlayers);const botCount=Number(body.botCount??0);const botDifficulty=typeof body.botDifficulty==="string"?body.botDifficulty:"normal";const map=typeof body.map==="string"?body.map:"";const visibility=body.visibility==="private"?"private":"public";const allowedDifficulties=new Set(["facile","normal","difficile","impossible","demon","hacker","divin"]);const allowedMaps=new Set(MAP_NAMES);if(!Number.isInteger(maxPlayers)||maxPlayers<4||maxPlayers>20){sendJson(res,400,{error:"La capacité doit être comprise entre 4 et 20 joueurs."});return true;}if(!allowedMaps.has(map)){sendJson(res,400,{error:"Carte non reconnue."});return true;}if(!Number.isInteger(botCount)||botCount<0||botCount>maxPlayers-1){sendJson(res,400,{error:"Le nombre de bots doit être compris entre 0 et la capacité moins un joueur."});return true;}if(!allowedDifficulties.has(botDifficulty)){sendJson(res,400,{error:"Difficulté des bots non reconnue."});return true;}const playerToken=roomPlayerToken();const player={id:randomUUID(),nickname,accountId:identity.accountId,isGuest:identity.isGuest,isAdmin:Boolean(identity.isAdmin),cosmetics:identity.cosmetics,isHost:true,isBot:false,ready:false,tokenHash:roomTokenHash(playerToken)};const bots=makeBots(botCount,botDifficulty);const room={code:makeRoomCode(),map,maxPlayers,botCount,botDifficulty,visibility,status:"waiting",settings:(()=>{try{return normalizeRoomSettings(body.settings);}catch{return normalizeRoomSettings();}})(),players:[player,...bots],spectators:[],chatMessages:[],createdAt:Date.now()};seedLobbyBotChat(room);rooms.set(room.code,room);await persistRoom(room);broadcastRoom(room);sendJson(res,201,{room:publicRoom(room),playerId:player.id,playerToken,nickname:player.nickname,isGuest:player.isGuest});return true;}
const joinMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/join$/);
if(joinMatch&&req.method==="POST"){const room=rooms.get(joinMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}if(room.status!=="waiting"||room.players.length>=room.maxPlayers){sendJson(res,409,{error:"Ce salon est complet ou fermé."});return true;}const body=await readJson(req);const identity=await resolveRoomIdentity(req,body);if(identity.error){sendJson(res,400,{error:identity.error});return true;}const nickname=identity.nickname;
 const joinCell=moderationCellFor(identity.accountId?"account:"+identity.accountId:"guest:"+normalizedUsername(nickname),nickname);
 if(joinCell){sendJson(res,403,{error:"🔒 Tu es en cellule pour insultes répétées, reviens quand tu seras calme.",cellUntil:new Date(joinCell.until).toISOString()});return true;}
 if(room.players.some(player=>!player.isBot&&player.nickname.toLocaleLowerCase("fr")===nickname.toLocaleLowerCase("fr"))){sendJson(res,409,{error:"Ce pseudo est déjà utilisé dans ce salon, choisis-en un autre."});return true;}const playerToken=roomPlayerToken();const player={id:randomUUID(),nickname,accountId:identity.accountId,isGuest:identity.isGuest,isAdmin:Boolean(identity.isAdmin),cosmetics:identity.cosmetics,isHost:false,isBot:false,ready:false,tokenHash:roomTokenHash(playerToken)};room.players.push(player);const greeter=room.players.find(item=>item.isBot);if(greeter)addLobbyChatMessage(room,greeter,"Salut "+nickname+" ! 👋");await persistRoom(room);broadcastRoom(room);sendJson(res,200,{room:publicRoom(room),playerId:player.id,playerToken,nickname:player.nickname,isGuest:player.isGuest});return true;}
const spectateMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/spectate$/);
if(spectateMatch&&req.method==="POST"){const room=rooms.get(spectateMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}if(room.status==="finished"){sendJson(res,409,{error:"Cette partie est terminée."});return true;}room.spectators=room.spectators||[];if(room.spectators.length>=MAX_SPECTATORS){sendJson(res,409,{error:"Nombre maximum de spectateurs atteint ("+MAX_SPECTATORS+")."});return true;}const body=await readJson(req);let nickname="Spectateur";let account=null;try{account=await requireAccount(req);}catch{account=null;}if(account)nickname=cleanNickname(account.username);else if(body.nickname!==undefined){nickname=cleanNickname(body.nickname);if(nickname.length<3||nickname.length>18||!/^[\p{L}\p{N}_ -]+$/u.test(nickname)){sendJson(res,400,{error:"Pseudo de spectateur : 3 à 18 caractères (lettres, chiffres, espaces, tirets ou _)."});return true;}}const spectatorToken=roomPlayerToken();const spectator={id:randomUUID(),nickname,accountId:account?.id??null,isAdmin:account?isAdminAccount(account):false,tokenHash:roomTokenHash(spectatorToken),createdAt:Date.now()};room.spectators.push(spectator);await persistRoom(room);broadcastRoom(room);const game=games.get(room.code);sendJson(res,201,{room:publicRoom(room),spectatorId:spectator.id,spectatorToken,nickname:spectator.nickname,game:game?publicGame(game,spectator.id):null});return true;}
const inviteMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/invite$/);
if(inviteMatch&&req.method==="POST"){
 if(!pool||!databaseReady){sendJson(res,503,{error:"Les invitations entre amis exigent les comptes et la base de données. Sans base, partage simplement le code du salon : "+inviteMatch[1]+"."});return true;}
 const room=rooms.get(inviteMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}
 if(room.status!=="waiting"){sendJson(res,409,{error:"On ne peut inviter que dans un salon en attente."});return true;}
 const body=await readJson(req);const inviter=authenticateRoomPlayer(room,body);if(!inviter){sendJson(res,403,{error:"Session de joueur invalide."});return true;}
 const account=await requireAccount(req);if(!account||inviter.accountId!==account.id){sendJson(res,403,{error:"Connecte-toi à ton compte pour inviter un ami. En invité, partage le code du salon."});return true;}
 const username=cleanNickname(body.username);const target=await pool.query("SELECT id,username FROM accounts WHERE username_normalized=$1",[normalizedUsername(username)]);
 if(!target.rowCount){sendJson(res,404,{error:"Aucun compte ne correspond à ce pseudo."});return true;}
 if(target.rows[0].id===account.id){sendJson(res,400,{error:"Tu es déjà dans ce salon."});return true;}
 if(room.players.some(player=>player.accountId===target.rows[0].id)){sendJson(res,409,{error:"Cet ami est déjà dans le salon."});return true;}
 const friendship=await pool.query("SELECT 1 FROM friend_requests WHERE status='accepted' AND ((sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1))",[account.id,target.rows[0].id]);
 if(!friendship.rowCount){sendJson(res,403,{error:"Vous devez d'abord être amis pour t'inviter dans un salon."});return true;}
 const expiresAt=new Date(Date.now()+30*60*1000);
 const inserted=await pool.query("INSERT INTO room_invitations(room_code,from_account_id,to_account_id,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT(room_code,from_account_id,to_account_id) DO UPDATE SET expires_at=EXCLUDED.expires_at,created_at=now() RETURNING id,expires_at",[room.code,account.id,target.rows[0].id,expiresAt]);
 const invitation={id:inserted.rows[0].id,roomCode:room.code,fromAccountId:account.id,fromUsername:account.username,toAccountId:target.rows[0].id,toUsername:target.rows[0].username,expiresAt:inserted.rows[0].expires_at};
 roomInvitations.set(invitation.id,invitation);
 for(const [id,item] of roomInvitations)if(new Date(item.expiresAt)<=new Date())roomInvitations.delete(id);
 sendJson(res,201,{invitation:{id:invitation.id,roomCode:room.code,fromUsername:account.username,toUsername:target.rows[0].username,expiresAt:invitation.expiresAt}});return true;
}
const settingsMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/settings$/);
if(settingsMatch&&req.method==="POST"){const room=rooms.get(settingsMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const body=await readJson(req);const host=authenticateRoomPlayer(room,body);if(!host?.isHost){sendJson(res,403,{error:"Seul le créateur du salon peut modifier les réglages et les rôles."});return true;}if(room.status!=="waiting"){sendJson(res,409,{error:"Les réglages se changent avant le lancement de la partie."});return true;}try{room.settings=normalizeRoomSettings({...normalizeRoomSettings(room.settings),...(body.settings||{})});
const requestedMap=body.map??body.settings?.map;
if(requestedMap!==undefined){const mapName=normalizeMapName(requestedMap);if(!mapName){sendJson(res,400,{error:"Carte non reconnue."});return true;}room.map=mapName;}
}catch(error){sendJson(res,400,{error:error.message});return true;}await persistRoom(room);broadcastRoom(room);sendJson(res,200,{room:publicRoom(room)});return true;}
const lobbyChatMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/chat$/);
if(lobbyChatMatch&&req.method==="POST"){const room=rooms.get(lobbyChatMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const body=await readJson(req);if(authenticateSpectator(room,body)){sendJson(res,403,{error:"Les spectateurs regardent le salon sans parler."});return true;}const player=authenticateRoomPlayer(room,body);if(!player){sendJson(res,403,{error:"Session de joueur invalide. Rejoins de nouveau le salon."});return true;}if(room.status!=="waiting"){sendJson(res,409,{error:"Le chat du salon est fermé pendant la partie : discute en réunion !"});return true;}const text=String(body.text||"").replace(/\s+/g," ").trim().slice(0,160);if(!text){sendJson(res,400,{error:"Écris un message avant d'envoyer."});return true;}const now=Date.now();if(now-(player.lastLobbyChatAt||0)<700){sendJson(res,400,{error:"Doucement, laisse les autres chats parler !"});return true;}const cell=moderationCellFor(moderationIdentity(player),player.nickname);
 if(cell||(player.mutedUntil&&player.mutedUntil>now)){sendJson(res,403,{error:"🔒 Tu es en cellule pour insultes répétées, tu ne peux pas parler pour l'instant.",cellUntil:new Date(cell?.until||player.mutedUntil).toISOString()});return true;}
 player.lastLobbyChatAt=now;const message=addLobbyChatMessage(room,player,text);
 const report=await handleChatModeration({room,player,text,channel:"lobby"});
 let moderation=null;
 if(report&&!report.duplicate){
  const bot=room.players.find(item=>item.isBot);
  addLobbyChatMessage(room,bot||{id:"moderation",nickname:"Modération",isBot:false},moderationAnnouncement(report));
  moderation={strike:report.strike,sanctionKind:report.sanctionKind,cellMinutes:report.cellMinutes,cellUntil:report.cellUntil||null,warning:report.warning,isAdmin:report.isAdmin};
  if(report.sanctionKind==="cell"){
   const index=room.players.findIndex(item=>item.id===player.id);
   if(index>=0){const [removed]=room.players.splice(index,1);if(removed.isHost&&room.players.length)(room.players.find(item=>!item.isBot)||room.players[0]).isHost=true;}
  }
 }else if(!report){
  lobbyBotReply(room,player,text);
 }
 await persistRoom(room);broadcastRoom(room);sendJson(res,201,{message,moderation,room:publicRoom(room)});return true;}
const readyMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ready$/);
if(readyMatch&&req.method==="POST"){const room=rooms.get(readyMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const body=await readJson(req);const player=authenticateRoomPlayer(room,body);if(!player){sendJson(res,403,{error:"Session de joueur invalide. Rejoins de nouveau le salon."});return true;}player.ready=body.ready===true;await persistRoom(room);broadcastRoom(room);sendJson(res,200,{ready:player.ready,room:publicRoom(room)});return true;}
const kickMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/kick$/);
if(kickMatch&&req.method==="POST"){const room=rooms.get(kickMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const body=await readJson(req);const host=authenticateRoomPlayer(room,body);if(!host?.isHost){sendJson(res,403,{error:"Seul l'hôte authentifié peut retirer un joueur."});return true;}const targetIndex=room.players.findIndex(player=>player.id===body.targetPlayerId);if(targetIndex<0){sendJson(res,404,{error:"Joueur introuvable."});return true;}if(room.players[targetIndex].isHost){sendJson(res,400,{error:"L'hôte ne peut pas se retirer lui-même."});return true;}const [removed]=room.players.splice(targetIndex,1);await persistRoom(room);broadcastRoom(room);sendJson(res,200,{removedPlayerId:removed.id,room:publicRoom(room)});return true;}
const leaveMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/leave$/);
if(leaveMatch&&req.method==="POST"){const room=rooms.get(leaveMatch[1]);if(!room){sendJson(res,404,{error:"Ce salon n'existe pas."});return true;}const body=await readJson(req);const authenticatedPlayer=authenticateRoomPlayer(room,body);const playerIndex=authenticatedPlayer?room.players.findIndex(player=>player.id===authenticatedPlayer.id):-1;if(playerIndex<0){sendJson(res,403,{error:"Session de joueur invalide. Rejoins de nouveau le salon."});return true;}const [leavingPlayer]=room.players.splice(playerIndex,1);if(room.players.length===0){rooms.delete(room.code);if(pool)await pool.query("DELETE FROM game_rooms WHERE code=$1",[room.code]);sendJson(res,200,{left:true,roomDeleted:true});return true;}if(leavingPlayer.isHost){room.players[0].isHost=true;}await persistRoom(room);broadcastRoom(room);sendJson(res,200,{left:true,room:publicRoom(room)});return true;}
const roomMatch=url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})$/);
if(roomMatch&&req.method==="GET"){const room=rooms.get(roomMatch[1]);if(!room)sendJson(res,404,{error:"Ce salon n'existe pas."});else sendJson(res,200,{room:publicRoom(room)});return true;}
if(url.pathname.startsWith("/api/")){sendJson(res,404,{error:"Route API introuvable."});return true;}return false;}
const server=createServer(async(req,res)=>{let url;try{url=new URL(req.url??"/","http://localhost");}catch{sendJson(res,400,{error:"Adresse invalide."});return;}try{if(url.pathname==="/health"&&req.method==="GET"){sendJson(res,200,{status:"ok",project:"CAT KILLEUR",stage:"jeu-en-developpement",database:databaseReady,gameplayReady:true,guestMode:true});return;}if(await handleApi(req,res,url))return;if(req.method!=="GET"&&req.method!=="HEAD"){sendJson(res,405,{error:"Méthode non autorisée."});return;}await serveClient(decodeURIComponent(url.pathname),res,url.search);}catch(error){if(!res.headersSent)sendJson(res,error.status??500,{error:error.status?error.message:"Erreur interne du serveur."});}});
async function initializeDatabase(){if(!pool){console.warn("PostgreSQL non configuré : les comptes et sauvegardes persistantes restent indisponibles.");return;}try{const schema=await readFile(path.join(ROOT,"database","schema.sql"),"utf8");await pool.query(schema);await pool.query("DELETE FROM account_sessions WHERE expires_at<=now()");await reconcileAdminCode();databaseReady=true;console.log("CAT KILLEUR — schéma PostgreSQL prêt.");await restorePersistentRooms();}catch(error){databaseReady=false;console.error("Initialisation PostgreSQL impossible :",error.message);}}
await initializeDatabase();
server.listen(PORT,"0.0.0.0",()=>{console.log("CAT KILLEUR — serveur disponible sur le port "+PORT);});
