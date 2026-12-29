// Moteur autoritaire de partie CAT KILLEUR. Les décisions importantes sont validées par le serveur.
import { randomUUID } from "node:crypto";
import { MAP_CATALOG, MAP_NAMES, getMap, normalizeMapName, publicMapData, mapCatalogSummary } from "./maps.js";
import { composeBotReply, analyzeBotMessage } from "./bot-brain.js";
export { MAP_CATALOG, MAP_NAMES, getMap, normalizeMapName, publicMapData, mapCatalogSummary };

export const ROLE_CATALOG = Object.freeze({
  good:["Équipier","Détective","Médecin","Ingénieur","Juge","Shérif","Scientifique","Protecteur","Infirmier","Inspecteur","Journaliste"],
  evil:["Tueur classique","Métamorphe","Ninja","Sniper","Hologramme","Faussaire"],
  neutral:["Dodo","Pélican","Mentaliste","Death Note","Voleur"]
});
export const ALL_ROLES=Object.freeze([...ROLE_CATALOG.good,...ROLE_CATALOG.evil,...ROLE_CATALOG.neutral]);
export const CLASSIC_ROLES=Object.freeze(["Équipier","Détective","Shérif","Protecteur","Inspecteur","Journaliste","Infirmier","Tueur classique","Métamorphe","Ninja","Faussaire","Hologramme","Pélican","Mentaliste","Death Note","Voleur"]);
export const DISCUSSION_OPTIONS=Object.freeze([0,12,15,30,45,60]);
export const VOTE_OPTIONS=Object.freeze([30,48,60,90]);
export const PLAYER_SPEED_OPTIONS=Object.freeze([0.75,1,1.25,1.5]);
export const VISION_OPTIONS=Object.freeze([180,260,340,460]);
export const KILL_COOLDOWN_OPTIONS=Object.freeze([15,25,35,45]);
export const TASK_COUNT_OPTIONS=Object.freeze([4,5,6,7,8]);
export const EMERGENCY_OPTIONS=Object.freeze([0,1,2]);
export const TASK_MINI_GAMES=Object.freeze(["fils","jauge","code","tri","nettoyage","interrupteurs","memoire","scan","antenne"]);
export const SABOTAGE_DEFS=Object.freeze({
  electricite:{label:"Panne électrique",icon:"⚡",durationMs:90000,critical:false},
  reacteur:{label:"Réacteur critique",icon:"☢️",durationMs:45000,critical:true},
  portes:{label:"Portes verrouillées",icon:"🚪",durationMs:12000,critical:false},
  communications:{label:"Communications brouillées",icon:"📡",durationMs:60000,critical:false},
  cantine:{label:"Cantine sabotée",icon:"🍽️",durationMs:60000,critical:true},
  oxygene:{label:"Oxygène coupé",icon:"🫧",durationMs:40000,critical:true}
});
export const DEFAULT_ROOM_SETTINGS=Object.freeze({discussionSeconds:12,voteSeconds:48,enabledRoles:ALL_ROLES,playerSpeed:1,visionRadius:340,killCooldownSeconds:25,taskCount:6,emergencyCount:1,confirmEject:true});
export function normalizeRoomSettings(input={}){
  const src=input&&typeof input==="object"?input:{};
  const discussionSeconds=DISCUSSION_OPTIONS.includes(Number(src.discussionSeconds))?Number(src.discussionSeconds):DEFAULT_ROOM_SETTINGS.discussionSeconds;
  const voteSeconds=VOTE_OPTIONS.includes(Number(src.voteSeconds))?Number(src.voteSeconds):DEFAULT_ROOM_SETTINGS.voteSeconds;
  const playerSpeed=PLAYER_SPEED_OPTIONS.includes(Number(src.playerSpeed))?Number(src.playerSpeed):DEFAULT_ROOM_SETTINGS.playerSpeed;
  const visionRadius=VISION_OPTIONS.includes(Number(src.visionRadius))?Number(src.visionRadius):DEFAULT_ROOM_SETTINGS.visionRadius;
  const killCooldownSeconds=KILL_COOLDOWN_OPTIONS.includes(Number(src.killCooldownSeconds))?Number(src.killCooldownSeconds):DEFAULT_ROOM_SETTINGS.killCooldownSeconds;
  const taskCount=TASK_COUNT_OPTIONS.includes(Number(src.taskCount))?Number(src.taskCount):DEFAULT_ROOM_SETTINGS.taskCount;
  const emergencyCount=EMERGENCY_OPTIONS.includes(Number(src.emergencyCount))?Number(src.emergencyCount):DEFAULT_ROOM_SETTINGS.emergencyCount;
  let enabledRoles=Array.isArray(src.enabledRoles)?[...new Set(src.enabledRoles.filter(r=>ALL_ROLES.includes(r)))]:[...ALL_ROLES];
  if(!enabledRoles.includes("Équipier"))enabledRoles=["Équipier",...enabledRoles];
  if(!enabledRoles.some(r=>ROLE_CATALOG.evil.includes(r)))throw new Error("Il faut au moins un rôle Méchant activé pour jouer.");
  if(!enabledRoles.some(r=>ROLE_CATALOG.good.includes(r)))throw new Error("Il faut au moins un rôle Gentil activé pour jouer.");
  const confirmEject=src.confirmEject===false||src.confirmEject===0||src.confirmEject==="0"?false:true;
  return {discussionSeconds,voteSeconds,enabledRoles,playerSpeed,visionRadius,killCooldownSeconds,taskCount,emergencyCount,confirmEject};
}
// Cartes : voir server/maps.js (9 cartes, géométries et tâches propres).
// Compatibilité : obstacles/tâches de la carte par défaut.
const TASKS = getMap().tasks;
export const PLAYER_RADIUS = 14;
export const MAP_OBSTACLES = getMap().obstacles;
export function gameMap(game){ return getMap(game?.map); }
const TASK_RANGE = 190;
// Un point est bloqué s'il est dans un obstacle élargi du rayon du joueur.
function pointInObstacle(x,y,margin=PLAYER_RADIUS,map=getMap()){
  return map.obstacles.some(o=>x>o.x-margin&&x<o.x+o.w+margin&&y>o.y-margin&&y<o.y+o.h+margin);
}
// Vrai si le segment traverse l'intérieur d'un obstacle élargi du rayon du joueur.
// Frôler un bord est permis, et un joueur déjà dans un obstacle peut en sortir.
function segmentBlocked(x1,y1,x2,y2,map=getMap()){
  for (const o of map.obstacles) {
    const minX=o.x-PLAYER_RADIUS,maxX=o.x+o.w+PLAYER_RADIUS,minY=o.y-PLAYER_RADIUS,maxY=o.y+o.h+PLAYER_RADIUS;
    const startInside=x1>minX&&x1<maxX&&y1>minY&&y1<maxY;
    const endInside=x2>minX&&x2<maxX&&y2>minY&&y2<maxY;
    if (startInside&&!endInside) continue; // sortie d'obstacle toujours permise
    // Découpage du segment par le rectangle (Liang-Barsky).
    const dx=x2-x1,dy=y2-y1;
    let t0=0,t1=1,clipped=true;
    for (const [p,q] of [[-dx,x1-minX],[dx,maxX-x1],[-dy,y1-minY],[dy,maxY-y1]]) {
      if (p===0) { if (q<0) { clipped=false; break; } }
      else {
        const r=q/p;
        if (p<0) { if (r>t1) { clipped=false; break; } if (r>t0) t0=r; }
        else { if (r<t0) { clipped=false; break; } if (r<t1) t1=r; }
      }
    }
    if (!clipped||t0>t1) continue;
    // Bloqué seulement si un point du segment découpé est strictement à l'intérieur.
    const tm=(t0+t1)/2,mx=x1+dx*tm,my=y1+dy*tm;
    if (mx>minX&&mx<maxX&&my>minY&&my<maxY) return true;
  }
  return false;
}
// Point de spawn garanti hors obstacle (tirage rejeté, repli sur des points sûrs).
function safeSpawn(index,map=getMap()){
  const spawns=map.spawns?.length?map.spawns:getMap().spawns;
  if(index<spawns.length&&!pointInObstacle(spawns[index].x,spawns[index].y,PLAYER_RADIUS,map))return {...spawns[index]};
  for (let attempt=0;attempt<60;attempt++) {
    const x=Math.round(60+Math.random()*880),y=Math.round(60+Math.random()*580);
    if (!pointInObstacle(x,y,PLAYER_RADIUS,map)) return {x,y};
  }
  return {...spawns[index%spawns.length]};
}
const EVIL_BY_COUNT = [[6,1],[10,2],[15,3],[20,4]];
const now = () => Date.now();
const pick = values => values[Math.floor(Math.random()*values.length)];
const shuffle = values => [...values].sort(()=>Math.random()-.5);

// ---- Vision limitée, ligne de vue, passages secrets, sabotages ----
function segmentRectInterior(x1,y1,x2,y2,o){
  const dx=x2-x1,dy=y2-y1;let t0=0,t1=1;
  for(const [pp,q] of [[-dx,x1-o.x],[dx,o.x+o.w-x1],[-dy,y1-o.y],[dy,o.y+o.h-y1]]){
    if(pp===0){if(q<0)return false;}
    else{const r=q/pp;if(pp<0){if(r>t1)return false;if(r>t0)t0=r;}else{if(r<t0)return false;if(r<t1)t1=r;}}
  }
  if(t0>t1)return false;
  const tm=(t0+t1)/2,mx=x1+dx*tm,my=y1+dy*tm;
  return mx>o.x&&mx<o.x+o.w&&my>o.y&&my<o.y+o.h;
}
function lineOfSightBlocked(game,x1,y1,x2,y2){
  return gameMap(game).obstacles.some(o=>{
    const startInside=x1>o.x&&x1<o.x+o.w&&y1>o.y&&y1<o.y+o.h;
    const endInside=x2>o.x&&x2<o.x+o.w&&y2>o.y&&y2<o.y+o.h;
    if(startInside||endInside)return false;
    return segmentRectInterior(x1,y1,x2,y2,o);
  });
}
export function effectiveVisionRadius(game,viewer){
  if(!viewer||!viewer.alive||game.meeting||game.status!=="playing")return Infinity;
  const settings=normalizeRoomSettings(game.settings);
  const team=game.roles[viewer.id]?.team;
  let radius=settings.visionRadius*(team==="evil"?1.25:1);
  if(game.sabotage?.type==="electricite")radius*=team==="evil"?0.95:team==="neutral"?0.65:0.38;
  return Math.round(radius);
}
function canSeePoint(game,viewer,x,y){
  const radius=effectiveVisionRadius(game,viewer);
  if(!Number.isFinite(radius))return true;
  if(Math.hypot(viewer.x-x,viewer.y-y)>radius)return false;
  return !lineOfSightBlocked(game,viewer.x,viewer.y,x,y);
}
export function ventPoints(game){
  const links=[[1,4],[0,4],[3,4],[2,4],[0,1,2,3]];
  return gameMap(game).vents.map((v,i)=>({id:"vent-"+i,x:v.x,y:v.y,links:(links[i]||[]).map(n=>"vent-"+n)}));
}
// ---- Consoles caméras, plan admin, bouton d'urgence central ----
// Positions dérivées des salles de chaque carte : valables sur les 9 cartes.
export function consolePoints(game){
  const rooms=gameMap(game).rooms||[];
  const at=(room,dx,dy)=>room?{x:Math.round(room.x+dx),y:Math.round(room.y+room.h+dy)}:{x:500,y:350};
  return [
    {id:"cameras",kind:"cameras",label:"📹 Caméras de sécurité",room:rooms[1]?.name||"Sécurité",...at(rooms[1],52,-46)},
    {id:"admin",kind:"admin",label:"🗺️ Plan admin",room:rooms[2]?.name||"Admin",...at(rooms[2],52,-46)}
  ];
}
export function cameraPoints(game){
  const rooms=gameMap(game).rooms||[];
  const cams=rooms.slice(0,4).map((r,i)=>({id:"cam-"+i,label:"CAM "+(i+1)+" · "+r.name,x:Math.round(r.x+r.w/2),y:Math.round(r.y+44),room:r.name}));
  cams.push({id:"cam-centre",label:"CAM CENTRE",x:500,y:350,room:"Centre"});
  return cams;
}
export function emergencyButtonPoint(game){
  const c=gameMap(game).center;
  return c?{x:Math.round(c.x+c.w/2),y:Math.round(c.y+c.h/2)}:{x:500,y:350};
}
function roomAtPoint(game,x,y){
  return (gameMap(game).rooms||[]).find(r=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h)||null;
}
export function adminPlanCounts(game){
  const rooms=(gameMap(game).rooms||[]).map(r=>({name:r.name,alive:0,bodies:0}));
  let corridors={name:"Couloirs",alive:0,bodies:0};
  for(const pl of game.players){
    if(!pl.alive||pl.inVent)continue;
    const r=roomAtPoint(game,pl.x,pl.y);
    const entry=r?rooms.find(e=>e.name===r.name):corridors;
    if(entry)entry.alive++;
  }
  for(const b of game.bodies){
    if(b.reported||!Number.isFinite(b.x))continue;
    const r=roomAtPoint(game,b.x,b.y);
    const entry=r?rooms.find(e=>e.name===r.name):corridors;
    if(entry)entry.bodies++;
  }
  return [...rooms,corridors];
}
export function cameraFeed(game){
  return cameraPoints(game).map(cam=>({
    ...cam,
    players:game.players.filter(pl=>pl.alive&&!pl.inVent&&!(pl.invisibleUntil>now())&&Math.hypot(pl.x-cam.x,pl.y-cam.y)<=240)
      .map(pl=>({id:pl.id,nickname:pl.disguiseUntil>now()&&pl.disguiseName?pl.disguiseName:pl.nickname,isBot:pl.isBot,x:pl.x,y:pl.y,cosmetics:pl.cosmetics||{}})),
    bodies:game.bodies.filter(b=>!b.reported&&Number.isFinite(b.x)&&Math.hypot(b.x-cam.x,b.y-cam.y)<=240).map(b=>({id:b.id,x:b.x,y:b.y}))
  }));
}
export function useConsole(game,playerId,kind){
  const player=alive(game,playerId);
  if(game.status!=="playing"||!player||game.meeting)throw new Error("Console indisponible pendant la réunion.");
  if(player.inVent)throw new Error("Sors du passage secret d'abord.");
  const point=consolePoints(game).find(c=>c.kind===kind);
  if(!point)throw new Error("Console inconnue.");
  if(Math.hypot(player.x-point.x,player.y-point.y)>TASK_RANGE)throw new Error("Va à la console : "+point.label+" ("+point.room+").");
  player.watchingKind=kind;player.watchingUntil=now()+15000;
  event(game,"console",{playerId,kind});
  return kind==="cameras"?{kind,until:player.watchingUntil,feed:cameraFeed(game)}:{kind,until:player.watchingUntil,counts:adminPlanCounts(game)};
}
function canUseVent(game,player){
  if(!player)return false;
  const role=game.roles[player.id];
  const effective=role?.role==="Voleur"&&player.stolenUntil>now()?player.stolenRole:role?.role;
  return role?.team==="evil"||effective==="Ingénieur";
}
function recordVentSightings(game,player,action){
  game.ventSightings??=[];
  for(const witness of game.players){
    if(witness.id===player.id||!witness.alive)continue;
    if(game.roles[witness.id]?.team==="evil")continue;
    if(canSeePoint(game,witness,player.x,player.y)){
      game.ventSightings.push({id:randomUUID(),witnessId:witness.id,playerId:player.id,nickname:player.nickname,action,at:now(),turn:game.turn||0,x:player.x,y:player.y});
      witness.suspicion??={};witness.suspicion[player.id]=Math.max(witness.suspicion[player.id]||0,5);
    }
  }
  if(game.ventSightings.length>40)game.ventSightings.splice(0,game.ventSightings.length-40);
}
export function sabotageRepairPoints(game,type){
  const map=gameMap(game),pts=map.sabotagePoints||{};
  const taskAt=i=>{const t=map.tasks[i%map.tasks.length];return{x:t.x,y:t.y,room:t.room};};
  if(type==="electricite")return[{id:"repair-a",label:"Tableau électrique",...(pts.electricite||taskAt(1))}];
  if(type==="cantine")return[{id:"repair-a",label:"Cuisine",...(pts.cantine||taskAt(2))}];
  if(type==="communications")return[{id:"repair-a",label:"Antenne",...taskAt(map.tasks.length-1)}];
  if(type==="reacteur")return[{id:"repair-a",label:"Console A",...taskAt(0)},{id:"repair-b",label:"Console B",...taskAt(6)}];
  if(type==="oxygene")return[{id:"repair-a",label:"Valve O2 A",...taskAt(2)},{id:"repair-b",label:"Valve O2 B",...taskAt(5)}];
  return [];
}
export function sabotageDoors(game){
  if(game.sabotage?.type!=="portes")return [];
  return [
    {id:"door-1",x1:350,y1:292,x2:350,y2:408},
    {id:"door-2",x1:650,y1:292,x2:650,y2:408},
    {id:"door-3",x1:442,y1:250,x2:558,y2:250},
    {id:"door-4",x1:442,y1:450,x2:558,y2:450}
  ];
}
function segmentsCross(ax,ay,bx,by,cx,cy,dx,dy){
  const d=(bx-ax)*(dy-cy)-(by-ay)*(dx-cx);
  if(!d)return false;
  const t=((cx-ax)*(dy-cy)-(cy-ay)*(dx-cx))/d;
  const u=((cx-ax)*(by-ay)-(cy-ay)*(bx-ax))/d;
  return t>0&&t<1&&u>0&&u<1;
}
function doorBlocked(game,x1,y1,x2,y2){
  return sabotageDoors(game).some(d=>segmentsCross(x1,y1,x2,y2,d.x1,d.y1,d.x2,d.y2));
}
function publicSabotage(game){
  if(!game.sabotage)return null;
  const def=SABOTAGE_DEFS[game.sabotage.type]||{label:game.sabotage.type,icon:"⚠️",critical:false};
  return {type:game.sabotage.type,label:def.label,icon:def.icon,critical:def.critical,startedAt:game.sabotage.startedAt,endsAt:game.sabotage.endsAt,repaired:game.sabotage.repaired,
    points:sabotageRepairPoints(game,game.sabotage.type).map(pt=>({...pt,activeUntil:game.sabotage.activePoints?.[pt.id]||0,active:(game.sabotage.activePoints?.[pt.id]||0)>now()})),
    doors:sabotageDoors(game)};
}
function clearSabotage(game,reason){
  const type=game.sabotage?.type;
  game.sabotage=null;
  for(const p of game.players)if(game.roles[p.id]?.team==="evil")p.sabotageReadyAt=now()+Math.round(30000*botCooldownFactor(p));
  event(game,"sabotage-ended",{type,reason});
}

export function createGame(room) {
  if (!room || room.players.length < 4) throw new Error("Il faut au moins 4 joueurs pour commencer.");
  if (room.players.some(p=>!p.ready && !p.isBot)) throw new Error("Tous les joueurs humains doivent être prêts.");
  const settings=normalizeRoomSettings(room.settings);
  const map=getMap(room.map);
  const humans=room.players.filter(p=>!p.isBot);
  const playerCount=room.players.length;
  const evilCount=EVIL_BY_COUNT.find(([limit])=>playerCount<=limit)?.[1]??4;
  const neutralPool=ROLE_CATALOG.neutral.filter(r=>settings.enabledRoles.includes(r)&&(r!=="Mentaliste"||humans.length>5));
  const neutralCount=neutralPool.length&&playerCount>=8?Math.min(1,Math.floor((playerCount-6)/5)):0;
  const shuffled=shuffle(room.players);
  const evil=shuffled.slice(0,evilCount);
  const neutral=shuffled.slice(evilCount,evilCount+neutralCount);
  const good=shuffled.slice(evilCount+neutralCount);
  const roleFor=(player,team)=> {
    if(team==="evil") return pick(ROLE_CATALOG.evil.filter(r=>settings.enabledRoles.includes(r)));
    if(team==="neutral") return pick(neutralPool);
    return pick(ROLE_CATALOG.good.filter(r=>settings.enabledRoles.includes(r)));
  };
  const roles={};
  for(const p of evil)roles[p.id]={role:roleFor(p,"evil"),team:"evil"};
  for(const p of neutral)roles[p.id]={role:roleFor(p,"neutral"),team:"neutral"};
  for(const p of good)roles[p.id]={role:roleFor(p,"good"),team:"good"};
  const taskCount=settings.taskCount;
  const assignments={};
  const taskKinds=["courte","longue","visuelle","courte","courte","visuelle","courte","longue"];
  const makeTasks=(playerIndex,fake)=>shuffle(map.tasks).slice(0,taskCount).map((t,i)=>{
    const kind=taskKinds[i%taskKinds.length];
    return {...t,completed:false,fake:!!fake,kind,visual:kind==="visuelle",stage:0,stages:kind==="longue"?2:1,miniGame:kind==="visuelle"?"scan":TASK_MINI_GAMES[(i+playerIndex)%TASK_MINI_GAMES.length]};
  });
  good.forEach((p,playerIndex)=>{assignments[p.id]=makeTasks(playerIndex,false);});
  // Fausses tâches des méchants : même liste apparente, aucun progrès réel.
  evil.forEach((p,playerIndex)=>{assignments[p.id]=makeTasks(playerIndex+3,true);});
  return {
    id:randomUUID(),roomCode:room.code,map:map.name,status:"playing",startedAt:now(),settings,
    players:room.players.map((p,index)=>({killReadyAt:roles[p.id]?.team==="evil"?now()+Math.round(10000*(p.isBot?(BOT_PROFILES[p.difficulty]?.cooldownFactor??1):1)):0,sabotageReadyAt:now()+Math.round(15000*(p.isBot?(BOT_PROFILES[p.difficulty]?.cooldownFactor??1):1)),id:p.id,nickname:p.nickname,accountId:p.accountId||null,cosmetics:p.cosmetics||{skinId:null,petId:null,accessoryId:null,decorationId:null},isBot:!!p.isBot,difficulty:p.difficulty||"normal",alive:true,lives:2,...safeSpawn(index,map),lastActionAt:now()})),
    roles, tasks:assignments, taskProgress:0, totalTasks:good.length*taskCount,
    bodies:[], holograms:[], articles:[], judgePowerUsed:{}, emergencyUsed:{}, taskAttempts:{}, ventSightings:[], meeting:null, lastMeetingResult:null, sabotage:null, events:[], winner:null, turn:0, stats:{},
    // Anti-spam des urgences de bots : grâce de 40 s (16 tours de 2,5 s),
    // un seul essai collectif toutes les 30 s, une seule urgence de bot par partie.
    botEmergencyCount:0, botEmergencyReadyTurn:16, botEmergencyNextCheckTurn:16, lastMeetingEndedTurn:null, lastMeetingEndedAt:null
  };
}
export function publicGame(game,viewerId) {
  const viewerRole=game.roles[viewerId];
  const viewer=game.players.find(p=>p.id===viewerId);
  // Fantômes actifs : un mort n'est visible que par les morts, les spectateurs et lui-même.
  const viewerSeesGhosts=!viewer||!viewer.alive;
  const vision=effectiveVisionRadius(game,viewer);
  const commsDown=game.sabotage?.type==="communications"&&viewer?.alive;
  const visiblePlayer=p=>{
    if(p.id===viewerId)return true;
    if(p.invisibleUntil>now())return false;
    if(!p.alive)return viewerSeesGhosts;
    if(p.inVent&&viewer?.alive)return false;
    return canSeePoint(game,viewer,p.x,p.y);
  };
  return {
    id:game.id,roomCode:game.roomCode,map:gameMap(game).name,mapData:publicMapData(game.map),status:game.status,settings:normalizeRoomSettings(game.settings),
    aliveCount:game.players.filter(p=>p.alive).length,totalPlayers:game.players.length,evilCount:Object.values(game.roles).filter(r=>r.team==="evil").length,neutralCount:Object.values(game.roles).filter(r=>r.team==="neutral").length,roleRevealPlayers:game.players.map(p=>({id:p.id,nickname:p.nickname,isBot:p.isBot,cosmetics:p.cosmetics||{skinId:null,petId:null,accessoryId:null,decorationId:null}})),
    yourVisionRadius:Number.isFinite(vision)?vision:null,
    players:game.players.filter(visiblePlayer).map(p=>({id:p.id,nickname:p.disguiseUntil>now()&&p.disguiseName?p.disguiseName:p.nickname,isBot:p.isBot,botLevel:p.isBot?(p.difficulty||"normal"):null,cheatTrace:!!(p.cheatTraceUntil>now()),alive:p.alive,ghost:!p.alive,x:p.x,y:p.y,disguised:!!(p.disguiseUntil>now()),inVent:p.id===viewerId?!!p.inVent:false,ventingUntil:p.ventAnimUntil||0,visualTask:!!(p.visualTaskUntil>now()),watching:p.id===viewerId&&p.watchingUntil>now()?p.watchingKind:null,cosmetics:p.cosmetics||{skinId:null,petId:null,accessoryId:null,decorationId:null}})),
    youAreGhost:!!viewer&&!viewer.alive,
    yourRole:viewerRole?{...viewerRole}:null,
    yourTasks:commsDown?[]:(game.tasks[viewerId]||[]),tasksHidden:!!commsDown,
    vents:canUseVent(game,viewer)?ventPoints(game):[],
    consoles:consolePoints(game),cameras:cameraPoints(game).map(c=>({...c,active:game.players.some(p=>p.alive&&p.watchingKind==="cameras"&&p.watchingUntil>now())})),
    emergencyButton:emergencyButtonPoint(game),
    yourConsole:viewer?.watchingUntil>now()?(viewer.watchingKind==="cameras"?{kind:"cameras",until:viewer.watchingUntil,feed:cameraFeed(game)}:{kind:"admin",until:viewer.watchingUntil,counts:adminPlanCounts(game)}):null,
    yourVent:viewer?.inVent?{ventId:viewer.inVent,enteredAt:viewer.ventEnteredAt||0}:null,
    yourVentSightings:(game.ventSightings||[]).filter(v=>v.witnessId===viewerId).slice(-5),
    yourStolenRole:viewer?.stolenUntil>now()?viewer?.stolenRole:null,yourGuessesUsed:viewer?.guessesUsed||0,yourGuessMistakes:viewer?.guessMistakes||0,yourLives:viewer?.lives??null,
    killCooldownEndsAt:viewer?.killReadyAt||0,sabotageCooldownEndsAt:viewer?.sabotageReadyAt||0,yourPowerCooldownEndsAt:viewer?.powerReadyAt||0,
    emergencyLeft:Math.max(0,normalizeRoomSettings(game.settings).emergencyCount-(game.emergencyUsed?.[viewerId]||0)),
    taskProgress:game.taskProgress,totalTasks:effectiveTotalTasks(game),
    obstacles:gameMap(game).obstacles.map(o=>({...o})),
    bodies:game.bodies.filter(b=>game.meeting||game.status!=="playing"||!Number.isFinite(b.x)||canSeePoint(game,viewer,b.x,b.y)).map(b=>({id:b.id,playerId:b.playerId||null,reported:b.reported,x:Number.isFinite(b.x)?b.x:null,y:Number.isFinite(b.y)?b.y:null})),
    holograms:(game.holograms||[]).filter(h=>h.expiresAt>now()&&canSeePoint(game,viewer,h.x,h.y)).map(h=>({id:h.id,x:h.x,y:h.y,ownerId:h.ownerId,path:h.path,createdAt:h.createdAt,expiresAt:h.expiresAt})),
    articles:(game.articles||[]).slice(-3).map(a=>({id:a.id,at:a.at,text:a.text})),
    meeting:game.meeting?{id:game.meeting.id,kind:game.meeting.kind||"report",reportedBy:game.meeting.reportedBy||null,reporterNickname:game.players.find(p=>p.id===game.meeting.reportedBy)?.nickname||null,startedAt:game.meeting.startedAt,discussionEndsAt:game.meeting.discussionEndsAt||game.meeting.startedAt,endsAt:game.meeting.endsAt,discussionSeconds:game.meeting.discussionSeconds??12,voteSeconds:game.meeting.voteSeconds??48,submitted:Object.keys(game.meeting.votes).length,votedIds:Object.keys(game.meeting.votes),aliveCount:game.players.filter(p=>p.alive).length,yourVote:game.meeting.votes[viewerId]?.target||null,messages:(game.meeting.messages||[]).filter(m=>viewerSeesGhosts||!m.ghost).map(m=>({...m}))}:null,
    lastMeetingResult:game.lastMeetingResult?{...game.lastMeetingResult,votes:(game.lastMeetingResult.votes||[]).map(v=>({...v}))}:null,
    sabotage:publicSabotage(game),
    tension:tensionLevel(game),
    yourCombo:viewer?.comboCount||0,yourStats:game.stats?.[viewerId]||null,
    endStats:endGameStats(game),
    winner:game.winner
  };
}
function alive(game,id){return game.players.find(p=>p.id===id&&p.alive);}
function event(game,type,data={}){game.events.push({id:randomUUID(),type,at:now(),...data});if(game.events.length>80)game.events.shift();}
// Statistiques de partie : tâches, combos, éliminations, réparations,
// signalements, votes justes. Servent au classement de fin et au MVP.
export function bumpStat(game,playerId,key,amount=1){
  if(!playerId)return 0;
  game.stats??={};
  const st=game.stats[playerId]??={tasks:0,comboBest:0,kills:0,repairs:0,reports:0,emergencies:0,correctVotes:0,wrongVotes:0,ejected:0,deaths:0};
  st[key]=(st[key]||0)+amount;
  return st[key];
}
export function tensionLevel(game){
  if(!game||game.status!=="playing")return {level:0,label:""};
  const total=effectiveTotalTasks(game);
  const ratio=total?game.taskProgress/total:0;
  const aliveCount=game.players.filter(p=>p.alive).length;
  const evilAlive=game.players.filter(p=>p.alive&&game.roles[p.id]?.team==="evil").length;
  let level=0;
  if(ratio>=0.55||aliveCount<=7)level=1;
  if(ratio>=0.78||aliveCount<=5)level=2;
  if(ratio>=0.9||(aliveCount<=4&&evilAlive>=1)||game.sabotage&&SABOTAGE_DEFS[game.sabotage.type]?.critical)level=3;
  const label=level===3?"🔥 FIN DE PARTIE TENDUE !":level===2?"⚡ Ça se resserre…":level===1?"👀 La tension monte":"";
  return {level,label,taskRatio:Math.round(ratio*100),aliveCount};
}
export function endGameStats(game){
  if(!game||game.status!=="finished")return null;
  const rows=game.players.map(player=>{
    const role=game.roles[player.id]||{role:"?",team:"neutral"};
    const st=game.stats?.[player.id]||{};
    const won=(game.winner==="good"&&role.team==="good")||(game.winner==="evil"&&role.team==="evil")||(game.winner==="neutral"&&role.team==="neutral");
    const score=(st.tasks||0)*30+Math.max(0,(st.comboBest||0)-1)*25+(st.kills||0)*60+(st.repairs||0)*45+(st.reports||0)*35+(st.correctVotes||0)*40-(st.wrongVotes||0)*15+(player.alive?50:0)+(won?150:0);
    return {id:player.id,nickname:player.nickname,isBot:!!player.isBot,role:role.role,team:role.team,alive:!!player.alive,won,
      tasks:st.tasks||0,comboBest:st.comboBest||0,kills:st.kills||0,repairs:st.repairs||0,reports:st.reports||0,
      correctVotes:st.correctVotes||0,wrongVotes:st.wrongVotes||0,score,
      cataris:Math.max(20,Math.round(score/2)),xp:Math.max(10,Math.round(score/3))};
  }).sort((a,b)=>b.score-a.score);
  return {players:rows,mvpId:rows[0]?.id||null,durationSeconds:Math.max(0,Math.round((now()-(game.startedAt||now()))/1000))};
}
// Total de tâches : toutes celles des gentils comptent, car un gentil mort
// devient un fantôme actif et peut terminer ses tâches restantes.
export function effectiveTotalTasks(game){
  let total=0;
  for(const player of game.players){
    if(game.roles[player.id]?.team!=="good")continue;
    total+=(game.tasks[player.id]||[]).length;
  }
  return total;
}
function checkTaskWin(game){
  const total=effectiveTotalTasks(game);
  if(game.status==="playing"&&total>0&&game.taskProgress>=total){game.status="finished";game.winner="good";event(game,"win",{winner:"good",reason:"tasks"});return true;}
  return false;
}
export function movePlayer(game,playerId,x,y){
  // Un fantôme se déplace aussi, et il traverse les obstacles.
  const player=game.players.find(p=>p.id===playerId);if(game.meeting)throw new Error("Réunion en cours : tu es bloqué sur le chat jusqu'à la fin du vote.");if(game.status!=="playing"||!player)throw new Error("Déplacement impossible.");
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1000||y<0||y>700)throw new Error("Position invalide.");
  if(player.inVent)throw new Error("Tu es dans un passage secret : sors-en d'abord.");
  const speed=normalizeRoomSettings(game.settings).playerSpeed;
  if(Math.hypot(x-player.x,y-player.y)>85*speed+30)throw new Error("Déplacement trop rapide.");
  if(now()-(player.lastMoveAt||0)<70)throw new Error("Déplacement trop rapide.");
  /* Collisions douces : au lieu de bloquer net (et d'afficher une erreur),
     on glisse le long de l'obstacle ou de la porte — vecteur complet,
     puis composante x seule, puis y seule, puis pas partiel jusqu'au bord.
     Erreur seulement si aucun avancement n'est possible. */
  let tx=x,ty=y;
  if(player.alive){
    const map=gameMap(game);
    const free=(px,py)=>!segmentBlocked(player.x,player.y,px,py,map)&&!doorBlocked(game,player.x,player.y,px,py);
    if(!free(tx,ty)){
      const candidates=[[x,player.y],[player.x,y]];
      const slid=candidates.find(([cx,cy])=>Math.hypot(cx-player.x,cy-player.y)>1&&free(cx,cy));
      if(slid){[tx,ty]=slid;}
      else{
        // Pas partiel : avance le plus loin possible sans traverser.
        let lo=0,hi=1;
        for(let i=0;i<14;i++){const mid=(lo+hi)/2;
          if(free(player.x+(x-player.x)*mid,player.y+(y-player.y)*mid))lo=mid;else hi=mid;}
        if(lo>0.04){const dist=Math.hypot(x-player.x,y-player.y),back=Math.max(0,lo*dist-2)/dist;tx=Math.round((player.x+(x-player.x)*back)*10)/10;ty=Math.round((player.y+(y-player.y)*back)*10)/10;}
        else if(doorBlocked(game,player.x,player.y,x,y))throw new Error("🚪 Porte verrouillée par le sabotage !");
        else throw new Error("Un obstacle bloque le passage.");
      }
    }
  }
  player.watchingUntil=0;player.watchingKind=null;player.x=tx;player.y=ty;player.lastActionAt=now();player.lastMoveAt=now();event(game,"move",{playerId,x:tx,y:ty});return player;
}
function taskChallenge(task){
  const type=task.miniGame||"fils";
  if(type==="fils"){
    const colors=["rouge","bleu","jaune","vert"];
    const sequence=shuffle(colors);
    return {challenge:{type,title:"Branche les fils",instruction:"Touche les fils dans l'ordre affiché.",options:shuffle(colors),sequence},solution:{sequence}};
  }
  if(type==="jauge")return {challenge:{type,title:"Remplis la jauge",instruction:"Maintiens le bouton jusqu'à la zone verte, puis relâche.",targetMs:1800},solution:{minMs:1500,maxMs:3200}};
  if(type==="code"){
    const code=String(Math.floor(1000+Math.random()*9000));
    return {challenge:{type,title:"Tape le code",instruction:"Mémorise le code, puis tape-le sur le clavier.",code},solution:{code}};
  }
  if(type==="tri"){
    const items=[{id:"pomme",label:"🍎 Pomme",bin:"nourriture"},{id:"cle",label:"🔑 Clé",bin:"outils"},{id:"fromage",label:"🧀 Fromage",bin:"nourriture"},{id:"tournevis",label:"🪛 Tournevis",bin:"outils"}];
    return {challenge:{type,title:"Trie les objets",instruction:"Range chaque objet dans le bon bac.",bins:["nourriture","outils"],items:items.map(({id,label})=>({id,label}))},
      solution:{placements:Object.fromEntries(items.map(i=>[i.id,i.bin]))}};
  }
  if(type==="nettoyage"){
    const spots=["spot-1","spot-2","spot-3","spot-4","spot-5"];
    return {challenge:{type,title:"Nettoie les traces",instruction:"Frotte toutes les traces de pattes.",spots},solution:{cleaned:spots}};
  }
  if(type==="memoire"){
    const paws=["rouge","bleu","jaune","vert","violet"];
    const sequence=Array.from({length:5},()=>pick(paws));
    return {challenge:{type,title:"Mémoire de patte",instruction:"Regarde la suite de pattes, puis refais-la dans l'ordre.",options:paws,sequence},solution:{sequence}};
  }
  if(type==="scan"){
    return {challenge:{type,title:"Scan de patte",instruction:"Maintiens ta patte sur le scanner jusqu'au bout, sans relâcher.",targetMs:2400},solution:{minMs:2100,maxMs:4200}};
  }
  if(type==="antenne"){
    const target=15+Math.floor(Math.random()*71);
    return {challenge:{type,title:"Aligne l'antenne",instruction:"L'aiguille bouge : appuie sur STOP quand elle est dans la zone verte.",target},solution:{target,tolerance:9}};
  }
  const states=[false,true,false,true];
  return {challenge:{type:"interrupteurs",title:"Remets les interrupteurs",instruction:"Allume tous les interrupteurs.",states},solution:{states:[true,true,true,true]}};
}
function validateTaskProof(attempt,proof){
  if(!attempt||!proof||proof.attemptId!==attempt.id)throw new Error("Termine le mini-jeu de la tâche pour la valider.");
  if(now()>attempt.expiresAt)throw new Error("Mini-jeu expiré : recommence la tâche.");
  if(now()-attempt.startedAt<450)throw new Error("Mini-jeu trop rapide : joue-le vraiment !");
  const sol=attempt.solution,type=attempt.challenge.type;
  const sameArray=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  let ok=false;
  if(type==="fils")ok=sameArray(proof.sequence,sol.sequence);
  else if(type==="jauge")ok=Number(proof.heldMs)>=sol.minMs&&Number(proof.heldMs)<=sol.maxMs&&now()-attempt.startedAt>=Number(proof.heldMs)-350;
  else if(type==="code")ok=String(proof.code||"")===sol.code;
  else if(type==="tri")ok=Object.entries(sol.placements).every(([id,bin])=>proof.placements?.[id]===bin);
  else if(type==="nettoyage")ok=sol.cleaned.every(id=>(proof.cleaned||[]).includes(id));
  else if(type==="memoire")ok=sameArray(proof.sequence,sol.sequence);
  else if(type==="scan")ok=Number(proof.heldMs)>=sol.minMs&&Number(proof.heldMs)<=sol.maxMs&&now()-attempt.startedAt>=Number(proof.heldMs)-350;
  else if(type==="antenne")ok=Number.isFinite(Number(proof.value))&&Math.abs(Number(proof.value)-sol.target)<=sol.tolerance;
  else if(type==="interrupteurs")ok=sameArray(proof.states,sol.states);
  if(!ok)throw new Error("Mini-jeu pas réussi : réessaie !");
}
export function startTask(game,playerId,taskId){
  const player=game.players.find(p=>p.id===playerId);const role=game.roles[playerId];
  if(game.meeting)throw new Error("Réunion en cours : les tâches attendront la fin du vote.");
  if(game.status!=="playing"||!player||!["good","evil"].includes(role?.team))throw new Error("Ton rôle ne fait pas de tâches.");
  if(player.inVent)throw new Error("Sors du passage secret d'abord.");
  const task=game.tasks[playerId]?.find(t=>t.id===taskId);if(!task)throw new Error("Tâche introuvable.");
  if(task.completed)throw new Error("Cette tâche est déjà terminée.");
  if(Number.isFinite(task.x)&&Number.isFinite(task.y)&&Math.hypot(player.x-task.x,player.y-task.y)>TASK_RANGE)throw new Error("Tu es trop loin : va dans "+task.room+" pour faire cette tâche.");
  if(task.visual)player.visualTaskUntil=now()+20000;
  const {challenge,solution}=taskChallenge(task);
  const attempt={id:randomUUID(),taskId,startedAt:now(),expiresAt:now()+120000,challenge,solution};
  game.taskAttempts??={};game.taskAttempts[playerId]=attempt;
  return {attemptId:attempt.id,taskId,taskName:task.name,room:task.room,challenge,expiresAt:attempt.expiresAt};
}
export function completeTask(game,playerId,taskId,proof){
  // Fantôme actif : un gentil mort termine ses tâches pour aider son équipe.
  // Un humain doit réussir le mini-jeu (preuve vérifiée serveur) ; les bots
  // prennent le temps de la tâche côté moteur (botTaskTurns).
  const player=game.players.find(p=>p.id===playerId);const role=game.roles[playerId];
  if(game.meeting)throw new Error("Réunion en cours : les tâches attendront la fin du vote.");if(game.status!=="playing"||!player||!["good","evil"].includes(role?.team))throw new Error("Ton rôle ne fait pas de tâches.");
  if(player.inVent)throw new Error("Sors du passage secret d'abord.");
  const task=game.tasks[playerId]?.find(t=>t.id===taskId);if(!task)throw new Error("Tâche introuvable.");
  if(task.completed)throw new Error("Cette tâche est déjà terminée.");
  if(Number.isFinite(task.x)&&Number.isFinite(task.y)&&Math.hypot(player.x-task.x,player.y-task.y)>TASK_RANGE)throw new Error("Tu es trop loin : va dans "+task.room+" pour faire cette tâche.");
  if(!player.isBot)validateTaskProof(game.taskAttempts?.[playerId]?.taskId===taskId?game.taskAttempts[playerId]:null,proof);
  if(game.taskAttempts)delete game.taskAttempts[playerId];
  player.visualTaskUntil=0;
  task.stage=(task.stage||0)+1;
  if(task.stage<(task.stages||1)){
    event(game,"task-stage",{playerId,taskId,stage:task.stage,stages:task.stages});
    return {task,partial:true,stage:task.stage,stages:task.stages,taskProgress:game.taskProgress,totalTasks:effectiveTotalTasks(game),combo:player.comboCount||0};
  }
  task.completed=true;
  if(task.fake){
    event(game,"fake-task",{playerId,taskId});
    return {task,fake:true,taskProgress:game.taskProgress,totalTasks:effectiveTotalTasks(game),combo:0};
  }
  game.taskProgress++;
  // Combo : enchaîner les tâches en moins de 50 s fait monter le multiplicateur.
  const nowAt=now();
  player.comboCount=nowAt-(player.lastTaskDoneAt||0)<=50000?(player.comboCount||0)+1:1;
  player.lastTaskDoneAt=nowAt;
  bumpStat(game,playerId,"tasks");
  const st=game.stats[playerId];if(st)st.comboBest=Math.max(st.comboBest||0,player.comboCount);
  event(game,"task",{playerId,taskId,combo:player.comboCount});
  checkTaskWin(game);
  return {task,taskProgress:game.taskProgress,totalTasks:effectiveTotalTasks(game),combo:player.comboCount};
}
export function useVent(game,playerId,action,targetVentId){
  const player=alive(game,playerId);
  if(game.status!=="playing"||!player||game.meeting)throw new Error("Passage secret indisponible.");
  if(!canUseVent(game,player))throw new Error("Seuls les méchants et l'Ingénieur peuvent utiliser les passages secrets.");
  const vents=ventPoints(game);
  if(action==="enter"){
    if(player.inVent)throw new Error("Tu es déjà dans un passage secret.");
    if((player.ventReadyAt||0)>now())throw new Error("Passage secret en recharge.");
    const vent=vents.filter(v=>Math.hypot(v.x-player.x,v.y-player.y)<=95).sort((a,b)=>Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y))[0];
    if(!vent)throw new Error("Approche-toi d'une bouche de passage secret.");
    player.x=vent.x;player.y=vent.y;player.inVent=vent.id;player.ventEnteredAt=now();player.ventAnimUntil=now()+700;
    recordVentSightings(game,player,"enter");
    event(game,"vent-enter",{playerId,ventId:vent.id});
    return {type:"vent-enter",ventId:vent.id,links:vent.links};
  }
  if(!player.inVent)throw new Error("Tu n'es pas dans un passage secret.");
  const current=vents.find(v=>v.id===player.inVent);
  if(action==="travel"){
    const dest=vents.find(v=>v.id===targetVentId);
    if(!dest||!current?.links.includes(dest.id))throw new Error("Ce passage n'est pas relié à celui-ci.");
    player.x=dest.x;player.y=dest.y;player.inVent=dest.id;player.ventAnimUntil=now()+700;
    event(game,"vent-travel",{playerId,ventId:dest.id});
    return {type:"vent-travel",ventId:dest.id,links:dest.links};
  }
  if(action==="exit"){
    player.inVent=null;player.ventEnteredAt=0;player.ventReadyAt=now()+3000;player.ventAnimUntil=now()+700;
    recordVentSightings(game,player,"exit");
    event(game,"vent-exit",{playerId,ventId:current?.id});
    return {type:"vent-exit",ventId:current?.id};
  }
  throw new Error("Action de passage inconnue.");
}
export function eliminatePlayer(game,playerId,targetId){
  const attacker=alive(game,playerId),target=alive(game,targetId);
  if(game.status!=="playing"||!attacker||!target||playerId===targetId)throw new Error("Élimination indisponible.");
  const attackerRole=game.roles[playerId];
  const isSheriff=attackerRole?.role==="Shérif"&&attackerRole?.team==="good";
  const nowAt=now();
  const neutralAttacker=attackerRole?.team==="neutral"&&["Pélican","Death Note"].includes(attackerRole?.role);
  const thiefAttacker=attackerRole?.role==="Voleur"&&attacker.stolenUntil>nowAt&&["Tueur classique","Métamorphe","Ninja","Sniper","Hologramme","Faussaire","Shérif","Pélican","Death Note"].includes(attacker.stolenRole);
  if(attackerRole?.team!=="evil"&&!isSheriff&&!neutralAttacker&&!thiefAttacker)throw new Error("Ton rôle ne permet pas cette élimination.");
  if(game.meeting)throw new Error("Attends la fin du vote.");
  if(attacker.inVent||target.inVent)throw new Error("Élimination impossible dans un passage secret.");
  if(attackerRole?.team==="evil"&&game.roles[targetId]?.team==="evil")throw new Error("Tu ne peux pas éliminer un allié.");
  if((attacker.killReadyAt||0)>nowAt)throw new Error("Action indisponible : attends la fin du délai.");
  const distance=Math.hypot(attacker.x-target.x,attacker.y-target.y);
  const rangeRole=attackerRole?.role==="Voleur"&&attacker.stolenUntil>nowAt?attacker.stolenRole:attackerRole?.role;
  const range=(["Sniper","Death Note","Pélican"].includes(rangeRole)?300:125)+(attacker.isBot?(BOT_PROFILES[attacker.difficulty]?.killRangeBonus||0):0);
  if(distance>range)throw new Error("Ce joueur est trop loin.");
  if((target.protectedUntil||0)>nowAt)throw new Error("Ce joueur est protégé pour le moment.");
  if(isSheriff&&game.roles[targetId]?.team!=="evil"){
    attacker.alive=false;bumpStat(game,playerId,"deaths");
    attacker.killReadyAt=nowAt+Math.round(normalizeRoomSettings(game.settings).killCooldownSeconds*1000*botCooldownFactor(attacker));markCheatTrace(attacker);
    const body={id:randomUUID(),playerId:attacker.id,reported:false,x:attacker.x,y:attacker.y,createdAt:nowAt};
    game.bodies.push(body);
    event(game,"sheriff-mistake",{playerId,targetId,bodyId:body.id});
    const living=game.players.filter(p=>p.alive),evilCount=living.filter(p=>game.roles[p.id]?.team==="evil").length;
    if(!evilCount){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}
    else if(evilCount>=living.length-evilCount){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}
    return {bodyId:body.id,sheriffMistake:true,cooldownEndsAt:attacker.killReadyAt};
  }
  if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=(target.lives??2)-1;target.protectedUntil=nowAt+1500;attacker.killReadyAt=nowAt+Math.round(normalizeRoomSettings(game.settings).killCooldownSeconds*1000*botCooldownFactor(attacker));markCheatTrace(attacker);event(game,"pelican-life",{playerId:attacker.id,targetId:target.id,lives:target.lives});return {pelicanLife:true,lives:target.lives,cooldownEndsAt:attacker.killReadyAt};}
  // Témoins directs : seuls les gentils vivants qui voyaient vraiment la scène
  // (pas si l'attaquant était déguisé ou invisible). Ils deviennent très suspects
  // de l'attaquant, ce qui peut justifier une urgence rare d'un bot témoin.
  const attackerHidden=(attacker.disguiseUntil||0)>nowAt||(attacker.invisibleUntil||0)>nowAt;
  const witnessIds=isSheriff||attackerHidden?[]:game.players
    .filter(p=>p.alive&&p.id!==playerId&&p.id!==targetId&&game.roles[p.id]?.team==="good"&&canSeePoint(game,p,attacker.x,attacker.y))
    .map(p=>p.id);
  for(const witnessId of witnessIds){
    const witness=game.players.find(p=>p.id===witnessId);
    witness.suspicion??={};
    witness.suspicion[playerId]=Math.max(witness.suspicion[playerId]||0,6);
  }
  target.alive=false;bumpStat(game,playerId,"kills");bumpStat(game,target.id,"deaths");
  const pelican=attackerRole?.role==="Pélican";
  const body=pelican?null:{id:randomUUID(),playerId:target.id,reported:false,x:target.x,y:target.y,createdAt:nowAt};
  if(body)game.bodies.push(body);
  attacker.killReadyAt=nowAt+Math.round((attackerRole?.role==="Voleur"?0:attackerRole?.role==="Death Note"?90000:pelican?20000:normalizeRoomSettings(game.settings).killCooldownSeconds*1000)*botCooldownFactor(attacker));markCheatTrace(attacker);
  event(game,pelican?"pelican-devour":isSheriff?"sheriff-shot":"elimination",{playerId,targetId:target.id,bodyId:body?.id||null,witnessIds,turn:game.turn||0});
  const living=game.players.filter(p=>p.alive);
  const evilCount=living.filter(p=>game.roles[p.id]?.team==="evil").length;
  if(pelican&&living.length===1){game.status="finished";game.winner="neutral";event(game,"win",{winner:"neutral",role:"Pélican"});}
  else if(!evilCount){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}
  else if(evilCount>=living.length-evilCount){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}
  return {bodyId:body?.id||null,cooldownEndsAt:attacker.killReadyAt};
}
export function useRolePower(game,playerId,power,targetId,guessRole){
  const player=alive(game,playerId);
  if(game.status!=="playing"||!player||game.meeting||player.inVent)throw new Error("Pouvoir indisponible.");
  const baseRole=game.roles[playerId]?.role,nowAt=now();
  const role=baseRole==="Voleur"&&player.stolenUntil>nowAt?player.stolenRole:baseRole;
  const noCooldown=["Mentaliste","Voleur"].includes(baseRole);
  if(!noCooldown&&(player.powerReadyAt||0)>nowAt)throw new Error("Ton pouvoir n'est pas encore rechargé.");
  const target=["hologram","vent","vanish","disguise"].includes(power)?player:targetId==="self"?player:alive(game,targetId);
  if(["protect","inspect","diagnostic","trace","guess","steal","audit","scoop","forge"].includes(power)&&!target)throw new Error("Cible indisponible.");
  const distance=target?Math.hypot(player.x-target.x,player.y-target.y):0;
  if(power==="protect"){
    if(!["Médecin","Protecteur"].includes(role))throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    target.protectedUntil=nowAt+20000;player.powerReadyAt=nowAt+Math.round(60000*botCooldownFactor(player));markCheatTrace(player);event(game,"protection",{playerId,targetId:target.id,until:target.protectedUntil});
    return {type:"protect",target:target.nickname,endsAt:target.protectedUntil,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="inspect"){
    if(role!=="Détective")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    player.powerReadyAt=nowAt+Math.round(35000*botCooldownFactor(player));markCheatTrace(player);event(game,"inspection",{playerId,targetId:target.id});
    return {type:"inspect",target:target.nickname,team:(target.framedUntil||0)>nowAt?"evil":game.roles[target.id]?.team||"unknown",cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="diagnostic"){
    if(role!=="Infirmier")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    const recent=game.events.filter(item=>item.at>=nowAt-60000&&item.targetId===target.id);
    const labels={protection:"a reçu une protection",inspection:"a été inspecté",elimination:"a été impliqué dans une élimination","sheriff-shot":"a été visé par le Shérif"};
    const activity=[...new Set(recent.map(item=>labels[item.type]).filter(Boolean))];
    player.powerReadyAt=nowAt+Math.round(45000*botCooldownFactor(player));markCheatTrace(player);event(game,"diagnostic",{playerId,targetId:target.id});
    return {type:"diagnostic",target:target.nickname,activity:activity.length?activity:["aucun événement particulier détecté"],cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="hologram"){
    if(role!=="Hologramme")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const angle=Math.random()*Math.PI*2,dx=Math.cos(angle)*100,dy=Math.sin(angle)*100;
    const hologram={id:randomUUID(),ownerId:player.id,x:player.x,y:player.y,path:[{x:player.x,y:player.y},{x:Math.max(0,Math.min(1000,player.x+dx)),y:Math.max(0,Math.min(700,player.y+dy))},{x:Math.max(0,Math.min(1000,player.x+dx*1.35)),y:Math.max(0,Math.min(700,player.y+dy*1.35))}],createdAt:nowAt,expiresAt:nowAt+9000};
    game.holograms??=[];game.holograms.push(hologram);player.powerReadyAt=nowAt+Math.round(60000*botCooldownFactor(player));markCheatTrace(player);event(game,"hologram",{playerId,hologramId:hologram.id});
    return {type:"hologram",expiresAt:hologram.expiresAt,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="vent"){
    if(role!=="Ingénieur")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const destinations=gameMap(game).vents;
    const dest=destinations.reduce((best,p)=>Math.hypot(p.x-player.x,p.y-player.y)>Math.hypot(best.x-player.x,best.y-player.y)?p:best,destinations[0]);
    player.x=dest.x;player.y=dest.y;player.powerReadyAt=nowAt+Math.round(45000*botCooldownFactor(player));markCheatTrace(player);event(game,"vent",{playerId,x:dest.x,y:dest.y});return {type:"vent",cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="trace"){
    if(role!=="Scientifique")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>350)throw new Error("La cible est trop loin.");
    const moves=game.events.filter(item=>item.type==="move"&&item.playerId===target.id&&item.at>=nowAt-30000),last=moves[moves.length-1];
    player.powerReadyAt=nowAt+Math.round(45000*botCooldownFactor(player));markCheatTrace(player);event(game,"trace",{playerId,targetId:target.id});
    return {type:"trace",target:target.nickname,lastPosition:last?{x:last.x,y:last.y}:{x:target.x,y:target.y},cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="disguise"){
    if(role!=="Métamorphe")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const others=game.players.filter(p=>p.alive&&p.id!==playerId);if(!others.length)throw new Error("Aucun déguisement disponible.");
    player.disguiseName=pick(others).nickname;player.disguiseUntil=nowAt+15000;player.powerReadyAt=nowAt+Math.round(50000*botCooldownFactor(player));markCheatTrace(player);event(game,"disguise",{playerId,until:player.disguiseUntil});
    return {type:"disguise",duration:15000,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="vanish"){
    if(role!=="Ninja")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    player.invisibleUntil=nowAt+8000;player.powerReadyAt=nowAt+Math.round(45000*botCooldownFactor(player));markCheatTrace(player);event(game,"vanish",{playerId,until:player.invisibleUntil});return {type:"vanish",duration:8000,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="arrow"){
    if(role!=="Sniper")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const candidates=game.players.filter(p=>p.alive&&p.id!==playerId&&(game.roles[playerId]?.team!=="evil"||game.roles[p.id]?.team!=="evil"));if(!candidates.length)throw new Error("Aucune cible disponible.");
    const chosen=pick(candidates);event(game,"arrow",{playerId,targetId:chosen.id});return {type:"arrow",targetId:chosen.id,target:chosen.nickname};
  }
  if(power==="guess"){
    if(role!=="Mentaliste")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if((player.guessesUsed||0)>=3)throw new Error("Tu as utilisé tes trois essais.");
    if(distance>250)throw new Error("La cible est trop loin.");
    if(!Object.values(ROLE_CATALOG).flat().includes(guessRole))throw new Error("Rôle proposé invalide.");
    player.guessesUsed=(player.guessesUsed||0)+1;const correct=game.roles[target.id]?.role===guessRole;
    if(!correct){player.guessMistakes=(player.guessMistakes||0)+1;if(player.guessMistakes>=2){player.alive=false;const body={id:randomUUID(),playerId:player.id,x:player.x,y:player.y,createdAt:nowAt,reported:false};game.bodies.push(body);event(game,"mentalist-failed",{playerId,targetId:target.id,bodyId:body.id});}}
    else{if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=1;}else{target.alive=false;const body={id:randomUUID(),playerId:target.id,x:target.x,y:target.y,createdAt:nowAt,reported:false};game.bodies.push(body);}event(game,"mentalist-correct",{playerId,targetId:target.id});const living=game.players.filter(p=>p.alive),evilAlive=living.filter(p=>game.roles[p.id]?.team==="evil").length;if(!evilAlive){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}else if(evilAlive>=living.length-evilAlive){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}}
    event(game,"mentalist-guess",{playerId,targetId:target.id,correct,guessRole});
    if(!player.alive){const living=game.players.filter(p=>p.alive),evilAlive=living.filter(p=>game.roles[p.id]?.team==="evil").length;if(!evilAlive){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}else if(evilAlive>=living.length-evilAlive){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}}
    return {type:"guess",correct,remainingMistakes:Math.max(0,2-(player.guessMistakes||0)),guessesLeft:Math.max(0,3-(player.guessesUsed||0)),target:target.nickname};
  }
  if(power==="steal"){
    if(baseRole!=="Voleur")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>180)throw new Error("La cible est trop loin.");
    const stolen=game.roles[target.id]?.role;player.stolenRole=stolen;player.stolenUntil=nowAt+30000;event(game,"steal",{playerId,targetId:target.id,stolenRole:stolen});
    return {type:"steal",target:target.nickname,stolenRole:stolen,expiresAt:player.stolenUntil};
  }
  if(power==="audit"){
    if(role!=="Inspecteur")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    const tasks=game.tasks[target.id]||[];
    const completed=tasks.filter(t=>t.completed).length;
    const recentTask=game.events.some(item=>item.type==="task"&&item.playerId===target.id&&item.at>=nowAt-60000);
    player.powerReadyAt=nowAt+Math.round(45000*botCooldownFactor(player));markCheatTrace(player);event(game,"audit",{playerId,targetId:target.id});
    return {type:"audit",target:target.nickname,tasksCompleted:completed,tasksTotal:tasks.length,recentTask,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="scoop"){
    if(role!=="Journaliste")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>300)throw new Error("La cible est trop loin.");
    const zone=(target.y<350?"nord":"sud")+"-"+(target.x<500?"ouest":"est");
    const article={id:randomUUID(),at:nowAt,text:"Scoop : un témoin a aperçu "+target.nickname+" dans la zone "+zone+" de la carte."};
    game.articles??=[];game.articles.push(article);if(game.articles.length>10)game.articles.shift();
    player.powerReadyAt=nowAt+Math.round(60000*botCooldownFactor(player));markCheatTrace(player);event(game,"scoop",{playerId,targetId:target.id,zone});
    return {type:"scoop",target:target.nickname,zone,article:article.text,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="forge"){
    if(role!=="Faussaire")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    target.framedUntil=nowAt+30000;player.powerReadyAt=nowAt+Math.round(60000*botCooldownFactor(player));markCheatTrace(player);event(game,"forge",{playerId,targetId:target.id,until:target.framedUntil});
    return {type:"forge",target:target.nickname,endsAt:target.framedUntil,cooldownEndsAt:player.powerReadyAt};
  }
  throw new Error("Pouvoir inconnu.");
}
export function startSabotage(game,playerId,type){
  if(game.meeting)throw new Error("Réunion en cours : sabotage impossible.");
  const player=alive(game,playerId);
  if(game.status!=="playing"||game.sabotage||game.roles[playerId]?.team!=="evil"||player?.inVent)throw new Error("Sabotage indisponible.");
  if(!SABOTAGE_DEFS[type])throw new Error("Sabotage inconnu.");
  if((player.sabotageReadyAt||0)>now())throw new Error("Sabotage en recharge : attends encore "+Math.ceil((player.sabotageReadyAt-now())/1000)+" s.");
  const def=SABOTAGE_DEFS[type];
  markCheatTrace(player);
  game.sabotage={type,startedAt:now(),startedTurn:game.turn||0,endsAt:now()+def.durationMs,repaired:false,activePoints:{}};
  event(game,"sabotage",{type});
  return publicSabotage(game);
}
export function repairSabotage(game,playerId,pointId){
  if(game.meeting)throw new Error("Réunion en cours : réparation impossible.");
  const player=alive(game,playerId);
  if(game.status!=="playing"||!player||game.roles[playerId]?.team==="evil"||!game.sabotage||player.inVent)throw new Error("Aucun sabotage à réparer.");
  if(game.sabotage.type==="portes")throw new Error("Les portes se rouvrent toutes seules dans quelques secondes.");
  const points=sabotageRepairPoints(game,game.sabotage.type);
  const point=pointId?points.find(pt=>pt.id===pointId):points.filter(pt=>Math.hypot(pt.x-player.x,pt.y-player.y)<=TASK_RANGE).sort((a,b)=>Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y))[0];
  if(!point)throw new Error("Point de réparation introuvable.");
  if(Math.hypot(point.x-player.x,point.y-player.y)>TASK_RANGE)throw new Error("Va au point de réparation : "+point.label+".");
  if(game.sabotage.type==="reacteur"||game.sabotage.type==="oxygene"){
    game.sabotage.activePoints??={};
    game.sabotage.activePoints[point.id]=now()+(player.isBot&&BOT_PROFILES[player.difficulty]?.divine?30000:player.isBot&&BOT_PROFILES[player.difficulty]?.cheat?16000:8000);markCheatTrace(player);
    const allActive=points.every(pt=>(game.sabotage.activePoints[pt.id]||0)>now());
    event(game,"sabotage-pad",{playerId,pointId:point.id});
    if(!allActive)return {repaired:false,partial:true,pointId:point.id,message:"Point activé ! Il faut l'autre point en même temps."};
  }
  const type=game.sabotage.type;
  bumpStat(game,playerId,"repairs");
  clearSabotage(game,"repaired");
  event(game,"sabotage-repaired",{playerId,type});
  return {repaired:true,type};
}
// Réunion bloquée sur le chat : discussion (durée choisie par le créateur,
// 12 s par défaut), puis vote (48 s par défaut, soit 60 s au total comme avant).
export const MEETING_DISCUSSION_MS=12000, MEETING_TOTAL_MS=60000;
function startMeeting(game,playerId,kind,bodyId=null){
  for(const p of game.players){p.inVent=null;p.ventEnteredAt=0;}
  if(game.sabotage&&!SABOTAGE_DEFS[game.sabotage.type]?.critical)clearSabotage(game,"meeting");
  const startedAt=now();const settings=normalizeRoomSettings(game.settings);
  const discussionMs=settings.discussionSeconds*1000,voteMs=settings.voteSeconds*1000;
  game.meeting={id:randomUUID(),kind,reportedBy:playerId,bodyId,startedAt,startedTurn:game.turn||0,discussionEndsAt:startedAt+discussionMs,endsAt:startedAt+discussionMs+voteMs,discussionSeconds:settings.discussionSeconds,voteSeconds:settings.voteSeconds,votes:{},skip:[],messages:[]};
  if(kind==="emergency"&&game.players.find(p=>p.id===playerId)?.isBot)game.botEmergencyCount=(game.botEmergencyCount||0)+1;
  event(game,"meeting",{bodyId,kind,reportedBy:playerId,turn:game.turn||0});
  return game.meeting;
}
export function reportBody(game,playerId,bodyId){
  if(game.status!=="playing"||!alive(game,playerId)||game.meeting)throw new Error("Signalement impossible.");
  if(alive(game,playerId)?.inVent)throw new Error("Sors du passage secret d'abord.");
  const body=game.bodies.find(b=>b.id===bodyId&&!b.reported);if(!body)throw new Error("Signalement introuvable.");
  const reporter=alive(game,playerId);
  if(Number.isFinite(body.x)&&Math.hypot(reporter.x-body.x,reporter.y-body.y)>260)throw new Error("Approche-toi du corps pour le signaler.");
  body.reported=true;body.reportedBy=playerId;bumpStat(game,playerId,"reports");return startMeeting(game,playerId,"report",bodyId);
}
// Réunion d'urgence : une seule par joueur et par partie, comme le bouton d'alarme.
export function callEmergencyMeeting(game,playerId){
  if(game.status!=="playing"||!alive(game,playerId))throw new Error("Réunion d'urgence impossible.");
  if(game.meeting)throw new Error("Une réunion est déjà en cours.");
  game.emergencyUsed??={};
  const allowed=normalizeRoomSettings(game.settings).emergencyCount;
  if((game.emergencyUsed[playerId]||0)>=allowed)throw new Error(allowed===0?"Les réunions d'urgence sont désactivées par le créateur.":"Tu as déjà utilisé ta réunion d'urgence dans cette partie.");
  if(alive(game,playerId)?.inVent)throw new Error("Sors du passage secret d'abord.");
  const btn=emergencyButtonPoint(game),caller=alive(game,playerId);
  if(Math.hypot(caller.x-btn.x,caller.y-btn.y)>280)throw new Error("Va au bouton d'urgence central pour appeler une réunion.");
  game.emergencyUsed[playerId]=(game.emergencyUsed[playerId]||0)+1;bumpStat(game,playerId,"emergencies");
  return startMeeting(game,playerId,"emergency");
}
// Chat de réunion : les vivants parlent entre eux ; les fantômes ont leur
// propre canal, invisible pour les vivants (ils ne peuvent pas les aider).
export function sendMeetingMessage(game,playerId,text){
  const player=game.players.find(p=>p.id===playerId);
  if(!game.meeting||now()>game.meeting.endsAt)throw new Error("Aucune réunion en cours.");
  if(!player)throw new Error("Seuls les joueurs de la partie peuvent parler pendant la réunion.");
  const clean=String(text||"").replace(/\s+/g," ").trim().slice(0,160);
  if(!clean)throw new Error("Écris un message d'abord.");
  game.meeting.messages??=[];
  const last=[...game.meeting.messages].reverse().find(m=>m.playerId===playerId);
  if(last&&now()-last.at<700)throw new Error("Doucement, laisse les autres parler.");
  const message={id:randomUUID(),playerId,nickname:player.nickname,text:clean,at:now(),ghost:!player.alive,isBot:!!player.isBot};
  game.meeting.messages.push(message);
  if(game.meeting.messages.length>80)game.meeting.messages.splice(0,game.meeting.messages.length-80);
  event(game,"meeting-message",{playerId});
  return message;
}
export function vote(game,playerId,targetId){
  const player=alive(game,playerId);if(!player||!game.meeting||now()>game.meeting.endsAt)throw new Error("Vote indisponible.");
  if(game.meeting.discussionEndsAt&&now()<game.meeting.discussionEndsAt)throw new Error("Discussion en cours : le vote s'ouvre dans quelques secondes.");
  const target=targetId==="skip"?"skip":game.players.find(p=>p.id===targetId&&p.alive)?.id;if(!target)throw new Error("Cible de vote invalide.");
  if(game.meeting.votes[playerId])throw new Error("Tu as déjà voté.");
  const isJudge=game.roles[playerId]?.role==="Juge"&&!game.judgePowerUsed?.[playerId];
  const weight=isJudge?2:1;
  if(isJudge){game.judgePowerUsed??={};game.judgePowerUsed[playerId]=true;}
  game.meeting.votes[playerId]={target,weight};event(game,"vote",{playerId,target,weight});
  const submitted=Object.keys(game.meeting.votes).length;
  if(submitted>=game.players.filter(p=>p.alive).length)resolveMeeting(game);
  return {ok:true,submitted};
}
export function resolveMeeting(game){
  if(!game.meeting)return null;
  const totals={};for(const vote of Object.values(game.meeting.votes))totals[vote.target]=(totals[vote.target]||0)+vote.weight;
  const sorted=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
  const nameOf=id=>id==="skip"?"Passer":game.players.find(p=>p.id===id)?.nickname||"?";
  const detailedVotes=Object.entries(game.meeting.votes).map(([voterId,v])=>({voterId,voterNickname:nameOf(voterId),targetId:v.target,targetNickname:nameOf(v.target),weight:v.weight}));
  const tie=sorted.length>1&&sorted[0][1]===sorted[1][1];
  const skipped=!sorted.length||sorted[0][0]==="skip";
  let eliminated=null,survived=false;
  if(sorted.length&&!tie&&sorted[0][0]!=="skip"){
    const target=game.players.find(p=>p.id===sorted[0][0]);
    if(target){
      if(game.roles[target.id]?.role==="Dodo"&&game.roles[target.id]?.team==="neutral"){game.status="finished";game.winner="neutral";target.alive=false;eliminated=target;event(game,"win",{winner:"neutral",role:"Dodo"});}
      else if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=1;survived=true;eliminated=target;}
      else{target.alive=false;eliminated=target;}
    }
  }
  for(const [voterId,v] of Object.entries(game.meeting.votes)){
    if(v.target!=="skip"){
      if(game.roles[v.target]?.team==="evil")bumpStat(game,voterId,"correctVotes");
      else bumpStat(game,voterId,"wrongVotes");
    }
  }
  if(eliminated&&!survived)bumpStat(game,eliminated.id,"ejected");
  // Résultat public détaillé : qui a voté pour qui, égalité, et si l'éliminé était Méchant.
  game.lastMeetingResult={
    id:randomUUID(),meetingId:game.meeting.id,kind:game.meeting.kind||"report",at:now(),
    eliminatedId:eliminated?.id||null,eliminatedNickname:eliminated?.nickname||null,
    eliminatedCosmetics:eliminated?.cosmetics||null,eliminatedAlive:!eliminated||survived,
    wasEvil:eliminated&&normalizeRoomSettings(game.settings).confirmEject?game.roles[eliminated.id]?.team==="evil":null,confirmEject:normalizeRoomSettings(game.settings).confirmEject,
    tie,skipped:skipped&&!eliminated,totals,votes:detailedVotes
  };
  game.meeting=null;
  // Après chaque réunion, les bots attendent 40 s avant même d'envisager une urgence.
  game.lastMeetingEndedTurn=game.turn||0;game.lastMeetingEndedAt=now();
  game.botEmergencyReadyTurn=Math.max(game.botEmergencyReadyTurn||0,(game.turn||0)+16);
  game.botEmergencyNextCheckTurn=Math.max(game.botEmergencyNextCheckTurn||0,game.botEmergencyReadyTurn);
  for(const p of game.players)if(game.roles[p.id]?.team==="evil")p.killReadyAt=Math.max(p.killReadyAt||0,now()+8000);event(game,"meeting-result",{totals});
  const alivePlayers=game.players.filter(p=>p.alive);
  const evilAlive=alivePlayers.filter(p=>game.roles[p.id]?.team==="evil").length;
  if(game.status!=="finished"){if(alivePlayers.length===1&&game.roles[alivePlayers[0].id]?.role==="Pélican"){game.status="finished";game.winner="neutral";event(game,"win",{winner:"neutral",role:"Pélican"});}
  else if(!evilAlive){game.status="finished";game.winner="good";}
  else if(evilAlive>=alivePlayers.length-evilAlive){game.status="finished";game.winner="evil";}}
  return totals;
}
// ---- IA des bots ----
// Les bots jouent avec les mêmes fonctions autoritaires que les humains
// (eliminatePlayer, useRolePower, reportBody, vote, repairSabotage, completeTask)
// et se déplacent en contournant les obstacles. La difficulté module la vitesse,
// la perception et les probabilités de réaction.
const BOT_PROFILES = Object.freeze({
  facile:{skill:0.35,speed:55,perception:140,reaction:0.45},
  normal:{skill:0.55,speed:75,perception:170,reaction:0.65},
  difficile:{skill:0.72,speed:95,perception:200,reaction:0.8},
  impossible:{skill:0.86,speed:110,perception:225,reaction:0.9},
  demon:{skill:0.95,speed:115,perception:250,reaction:0.97},
  // Niveaux speciaux choisis explicitement par le createur, visibles au lobby.
  // Hacker : codes de triche dans le jeu (vitesse, vision, recharges, scan),
  // mais chaque triche laisse une trace visible, donc detectable et battable.
  hacker:{skill:1.02,speed:145,perception:430,reaction:0.99,cheat:true,cooldownFactor:0.55,killRangeBonus:35,scanBonus:2.6,label:"Hacker"},
  // Divin : plus puissant que tout le monde, niveau extreme assume.
  divin:{skill:1.18,speed:178,perception:720,reaction:1,cheat:true,divine:true,cooldownFactor:0.3,killRangeBonus:65,scanBonus:5.5,label:"Divin"}
});
export const BOT_DIFFICULTIES=Object.freeze(Object.keys(BOT_PROFILES));
export function botLevelProfile(difficulty){return BOT_PROFILES[difficulty]??BOT_PROFILES.normal;}
function botCooldownFactor(player){return player?.isBot?(BOT_PROFILES[player.difficulty]?.cooldownFactor??1):1;}
function markCheatTrace(player){if(player?.isBot&&BOT_PROFILES[player.difficulty]?.cheat)player.cheatTraceUntil=now()+12000;}
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
function botProfile(bot){return BOT_PROFILES[bot.difficulty]??BOT_PROFILES.normal;}
function otherAlive(game,bot){return game.players.filter(p=>p.alive&&p.id!==bot.id&&!p.inVent);}
function nearestOf(bot,players){return [...players].sort((a,b)=>dist(bot,a)-dist(bot,b))[0]||null;}

// Chemin des bots : A* sur une grille fine de 20 px (passe les portes et
// les couloirs étroits des salles fermées). Grille libre en cache par carte.
const botGridCache = new Map();
function botGrid(map) {
  if (botGridCache.has(map.name)) return botGridCache.get(map.name);
  const step = 20, cols = 50, rows = 35;
  const free = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      free[j * cols + i] = pointInObstacle(10 + i * step, 10 + j * step, PLAYER_RADIUS, map) ? 0 : 1;
  const grid = { step, cols, rows, free };
  botGridCache.set(map.name, grid);
  return grid;
}
export function findBotPath(start, goal, map = getMap()) {
  if (!segmentBlocked(start.x, start.y, goal.x, goal.y, map)) return [{ x: goal.x, y: goal.y }];
  const { step, cols, rows, free } = botGrid(map);
  const nodeXY = index => ({ x: 10 + (index % cols) * step, y: 10 + Math.floor(index / cols) * step });
  const nearestFree = point => {
    let best = -1, bestDist = Infinity;
    for (let index = 0; index < free.length; index++) {
      if (!free[index]) continue;
      const n = nodeXY(index), d = (point.x - n.x) ** 2 + (point.y - n.y) ** 2;
      if (d < bestDist) { bestDist = d; best = index; }
    }
    return best;
  };
  const startIndex = nearestFree(start), goalIndex = nearestFree(goal);
  if (startIndex < 0 || goalIndex < 0) return [{ x: goal.x, y: goal.y }];
  const goalNode = nodeXY(goalIndex);
  const gScore = new Float64Array(cols * rows).fill(Infinity);
  const cameFrom = new Int32Array(cols * rows).fill(-1);
  const closed = new Uint8Array(cols * rows);
  const heap = [], heapF = [];
  const push = (index, f) => {
    heap.push(index); heapF.push(f);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapF[parent] <= heapF[i]) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      [heapF[parent], heapF[i]] = [heapF[i], heapF[parent]];
      i = parent;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop(), lastF = heapF.pop();
    if (heap.length) {
      heap[0] = last; heapF[0] = lastF;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1, right = left + 1;
        let smallest = i;
        if (left < heap.length && heapF[left] < heapF[smallest]) smallest = left;
        if (right < heap.length && heapF[right] < heapF[smallest]) smallest = right;
        if (smallest === i) break;
        [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
        [heapF[smallest], heapF[i]] = [heapF[i], heapF[smallest]];
        i = smallest;
      }
    }
    return top;
  };
  gScore[startIndex] = 0;
  push(startIndex, dist(nodeXY(startIndex), goalNode));
  let reached = false;
  while (heap.length) {
    const current = pop();
    if (closed[current]) continue;
    closed[current] = 1;
    if (current === goalIndex) { reached = true; break; }
    const ci = current % cols, cj = Math.floor(current / cols);
    for (const [di, dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
      const next = nj * cols + ni;
      if (!free[next] || closed[next]) continue;
      if (di && dj && (!free[cj * cols + ni] || !free[nj * cols + ci])) continue;
      const tentative = gScore[current] + Math.hypot(di, dj) * step;
      if (tentative < gScore[next]) {
        gScore[next] = tentative; cameFrom[next] = current;
        push(next, tentative + dist(nodeXY(next), goalNode));
      }
    }
  }
  if (!reached) return [{ x: goal.x, y: goal.y }];
  const cells = [];
  let cursor = goalIndex;
  while (cursor !== -1) { cells.unshift(nodeXY(cursor)); cursor = cameFrom[cursor]; }
  const path = cells;
  const last = path[path.length - 1];
  if (!pointInObstacle(goal.x, goal.y, PLAYER_RADIUS, map) && !segmentBlocked(last.x, last.y, goal.x, goal.y, map))
    path.push({ x: goal.x, y: goal.y });
  return path;
}
// Déplacement interne respectant les collisions, avec glissement le long des obstacles
// (essaie le vecteur complet, puis x seul, puis y seul) si un tronçon est bloqué.
function moveBotTowards(game,bot,goal,profile,actions,stopDistance=0,speedBoost=1){
  if(dist(bot,goal)<=stopDistance)return 0;
  const map=gameMap(game);const waypoints=findBotPath(bot,goal,map);
  let budget=profile.speed*normalizeRoomSettings(game.settings).playerSpeed*speedBoost,moved=0;
  for(let step=0;step<40&&budget>1;step++){
    // Se recaler sur le point de grille proche : évite de rester coincé
    // à quelques dixièmes de pixel du bord d'une porte.
    while(waypoints.length>1&&dist(bot,waypoints[0])<7){
      if(!segmentBlocked(bot.x,bot.y,waypoints[0].x,waypoints[0].y,map)){bot.x=waypoints[0].x;bot.y=waypoints[0].y;}
      waypoints.shift();
    }
    if(!waypoints.length)break;
    // Vise le point visible le plus lointain parmi les prochains points.
    let targetIndex=0;
    for(let i=Math.min(waypoints.length-1,12);i>=0;i--){if(!segmentBlocked(bot.x,bot.y,waypoints[i].x,waypoints[i].y,map)){targetIndex=i;break;}}
    const target=waypoints[targetIndex];
    const toTarget=dist(bot,target);
    if(toTarget<1){waypoints.splice(0,targetIndex+1);continue;}
    let advance=Math.min(budget,toTarget);
    if(targetIndex===waypoints.length-1)advance=Math.min(advance,Math.max(0,dist(bot,goal)-stopDistance));
    if(advance<=0.5)break;
    const candidate={x:bot.x+(target.x-bot.x)/toTarget*advance,y:bot.y+(target.y-bot.y)/toTarget*advance};
    const attempts=[candidate,{x:candidate.x,y:bot.y},{x:bot.x,y:candidate.y}];
    const chosen=attempts.find(p=>dist(bot,p)>0.5&&!segmentBlocked(bot.x,bot.y,p.x,p.y,map)&&!doorBlocked(game,bot.x,bot.y,p.x,p.y));
    if(!chosen)break;
    const stepDistance=dist(bot,chosen);
    bot.x=Math.round(chosen.x*10)/10;bot.y=Math.round(chosen.y*10)/10;
    moved+=stepDistance;budget-=stepDistance;
    if(targetIndex===waypoints.length-1&&dist(bot,goal)<=stopDistance+1)break;
  }
  if(moved>0){
    bot.lastActionAt=now();bot.lastMoveAt=now();
    event(game,"move",{playerId:bot.id,x:bot.x,y:bot.y});
    actions.push({type:"move",botId:bot.id,x:bot.x,y:bot.y});
  }
  return moved;
}
function botWander(game,bot,profile,actions){
  if(!bot.botWander||dist(bot,bot.botWander)<35){
    bot.botWander=null;
    for(let attempt=0;attempt<30&&!bot.botWander;attempt++){
      const point={x:Math.round(60+Math.random()*880),y:Math.round(60+Math.random()*580)};
      if(!pointInObstacle(point.x,point.y,PLAYER_RADIUS,gameMap(game)))bot.botWander=point;
    }
    if(!bot.botWander){const task=pick(gameMap(game).tasks);bot.botWander={x:task.x,y:task.y};}
  }
  moveBotTowards(game,bot,bot.botWander,profile,actions);
}
// Mémoire de suspicion simple, calculée depuis des indices publics : proximité
// d'un corps (actuelle ou dans les déplacements juste avant l'élimination),
// fausse preuve du Faussaire, tâche récente qui innocente un peu. S'y ajoute
// ce que le bot a appris lui-même (ex. inspection du Détective).
function suspicionScores(game,bot){
  const scores={};
  for(const p of otherAlive(game,bot))scores[p.id]=0;
  const at=now();
  for(const body of game.bodies){
    if(!Number.isFinite(body.x)||!Number.isFinite(body.y))continue;
    for(const p of otherAlive(game,bot)){
      if(p.id===body.playerId||p.id===body.reportedBy)continue;
      const d=dist(p,body);
      if(d<160)scores[p.id]+=(160-d)/160;
    }
    const bodyAt=body.createdAt||game.meeting?.startedAt;
    if(bodyAt){
      const seen=new Set();
      for(const item of game.events){
        if(item.type!=="move"||item.playerId===body.playerId||item.playerId===body.reportedBy)continue;
        if(!(item.playerId in scores)||seen.has(item.playerId))continue;
        if(item.at>=bodyAt-15000&&item.at<=bodyAt&&Math.hypot(item.x-body.x,item.y-body.y)<190){
          scores[item.playerId]+=0.8;seen.add(item.playerId);
        }
      }
    }
  }
  for(const p of otherAlive(game,bot)){
    if((p.framedUntil||0)>at)scores[p.id]+=3;
    if(game.events.some(item=>item.type==="task"&&item.playerId===p.id&&item.at>=at-60000))scores[p.id]-=0.5;
  }
  for(const [playerId,score] of Object.entries(bot.suspicion||{})){
    if(playerId in scores)scores[playerId]+=score;
  }
  // Code de triche assume : le scan Hacker/Divin d'un bot gentil repere
  // beaucoup mieux les mechants. C'est le pouvoir du niveau special choisi
  // par le createur, pas une fuite pour les autres niveaux.
  const cheatProfile=BOT_PROFILES[bot.difficulty];
  if(bot.isBot&&cheatProfile?.cheat&&game.roles[bot.id]?.team==="good"){
    for(const p of otherAlive(game,bot))if(game.roles[p.id]?.team==="evil")scores[p.id]+=cheatProfile.scanBonus;
    markCheatTrace(bot);
  }
  return scores;
}
function botVoteChoice(game,bot,profile){
  const role=game.roles[bot.id];
  const others=otherAlive(game,bot);
  if(!others.length)return "skip";
  if(role?.role==="Dodo"&&Math.random()<0.3+profile.skill*0.35)return bot.id;
  const scores=suspicionScores(game,bot);
  // Perception imparfaite : chaque bot interprète les indices avec un bruit selon sa difficulté.
  for(const id of Object.keys(scores))scores[id]+=Math.random()*Math.max(0.02,1.2-profile.skill);
  const bySuspicion=[...others].sort((a,b)=>(scores[b.id]||0)-(scores[a.id]||0));
  // Les méchants (et les neutres tueurs) détournent le vote vers un innocent suspect.
  if(role?.team==="evil"||["Pélican","Death Note"].includes(role?.role)){
    const innocents=bySuspicion.filter(p=>game.roles[p.id]?.team!=="evil");
    if(!innocents.length)return "skip";
    if((scores[innocents[0].id]||0)<=0){
      if(Math.random()<0.15)return "skip";
      return pick(innocents).id;
    }
    return innocents[0].id;
  }
  const top=bySuspicion[0];
  if(top&&(scores[top.id]||0)>=(profile.cheat?0.8:1.5)){
    if(Math.random()<0.25+profile.skill*0.55)return top.id;
    return Math.random()<0.5?"skip":pick(others).id;
  }
  return Math.random()<0.55+profile.skill*0.35?"skip":pick(others).id;
}
function botVotes(game,actions){
  if(game.meeting.discussionEndsAt&&now()<game.meeting.discussionEndsAt)return;
  const remaining=game.meeting.endsAt-now();
  for(const bot of game.players.filter(p=>p.isBot&&p.alive)){
    if(!game.meeting||game.status!=="playing")break;
    if(game.meeting.votes[bot.id])continue;
    const profile=botProfile(bot);
    // Les bots votent d'autant plus vite que la réunion touche à sa fin.
    const chance=remaining<12000?1:profile.reaction*0.8;
    if(Math.random()>chance)continue;
    const target=botVoteChoice(game,bot,profile);
    try{
      vote(game,bot.id,target);
      actions.push({type:"vote",botId:bot.id,target});
      botAnnounceVote(game,bot,target,actions);
    }catch{/* vote déjà enregistré ou réunion terminée entre-temps */}
  }
}
// ---- Les bots parlent pendant les réunions ----
// Messages en français, étalés pendant la discussion, composés au moment de
// l'envoi depuis ce que le bot sait vraiment : tâche terminée, position,
// indices publics de suspicion (suspicionScores) et sa propre mémoire
// (inspection du Détective). Un gentil n'utilise jamais le rôle secret des
// autres. Les méchants mentent : faux alibi, accusation d'un innocent.
// Tout passe par sendMeetingMessage, comme les joueurs humains.
const BOT_CHAT = Object.freeze({
  reporterBody:[
    "body trouvé : {victim} près de {room} 😱 report fait, qui était par là ?",
    "j'ai report le body de {victim} vers {room}, donnez vos alibis",
    "oh non, {victim} est tombé près de {room} ! vous avez vu quelqu'un ?",
    "je viens de trouver {victim} vers {room}, j'ai signalé direct"
  ],
  reporterEmergency:[
    "emergency ! j'ai un gros doute, on discute 🤔",
    "réunion ! quelqu'un se comporte bizarrement, t'étais où {name} ?",
    "stop, on discute : qui a vu quelque chose ?"
  ],
  alibiTask:[
    "moi j'étais à {room}, je viens de finir « {task} » 🔧",
    "j'étais vers {room} pour ma tâche, j'ai rien vu",
    "alibi : {room}, task « {task} » terminée, vérifiez la barre !"
  ],
  alibiPlace:[
    "j'étais du côté de {room}, loin de tout ça",
    "moi je traînais vers {room}, j'ai croisé personne de louche",
    "j'étais à {room}, je faisais mes tâches tranquille 🐾"
  ],
  alibiWith:[
    "j'étais avec {name} vers {room}, il peut le dire",
    "{name} m'a vu vers {room}, demandez-lui",
    "j'étais pas loin de {name}, on était vers {room}"
  ],
  accuseNearBody:[
    "hard sus sur {name}, je l'ai vu près du body 👀",
    "{name} sus, il traînait juste à côté du body…",
    "attendez, {name} était vers {room} quand c'est arrivé, non ?"
  ],
  accuseSure:[
    "faites-moi confiance, c'est {name}. je le sens à 100%",
    "{name} impostor, je suis sûr de moi, votez-le",
    "{name} est le traître, croyez-moi sur ce coup"
  ],
  accuseVague:[
    "soft sus sur {name}, bizarre depuis le début 🤨",
    "{name} me suit partout, ça sent pas bon",
    "hmm, {name} avait l'air de fuir tout à l'heure…",
    "je sais pas vous, mais {name} me paraît louche"
  ],
  question:[
    "{name}, alibi ? t'étais où ?",
    "{name}, tu faisais quoi vers {room} ?",
    "quelqu'un a vu {name} faire une tâche, au moins ?",
    "et toi {name}, t'as vu quoi ?"
  ],
  defend:[
    "quoi ? c'est pas moi ! j'étais à {room} 😿",
    "accusez pas au hasard, j'ai fait mes tâches moi",
    "non mais sérieux, c'est pas moi, regardez ailleurs",
    "je suis gentil, promis, j'étais vers {room}"
  ],
  defendEvil:[
    "moi ? jamais de la vie, j'étais à {room} en train de bosser",
    "c'est faux, demandez à {name}, on s'est croisés",
    "vous allez éliminer un innocent, bravo… j'étais à {room}"
  ],
  agree:[
    "oui, {name} sus, je suis d'accord",
    "pareil, je vote {name} aussi, trop sus",
    "ça se tient, {name} avait un comportement bizarre"
  ],
  unsure:[
    "j'ai rien vu moi 🤷",
    "je sais pas qui voter, on a pas de preuve",
    "pas de preuve, on skip ?",
    "hmm… je préfère attendre, pas d'élimination au hasard"
  ],
  dodo:[
    "votez pour moi si vous voulez, je suis très sus 😏",
    "c'est peut-être moi, qui sait…",
    "je me défendrai pas, faites ce que vous voulez"
  ],
  ghostKiller:[
    "bouh 👻 c'est {name} qui m'a eu, mais chut, les vivants entendent pas",
    "je sais qui c'est… {name} ! dommage que je peux rien dire aux vivants 😭"
  ],
  ghost:[
    "bouh 👻 finissez vos tasks, je compte sur vous",
    "je flotte et je regarde… courage l'équipe !",
    "les fantômes aussi font leurs tâches, on lâche rien 💪",
    "j'aurais dû rester près du groupe 😿"
  ],
  voteFor:[
    "ok je vote {name}, sus",
    "mon vote va pour {name}, désolé si je me trompe",
    "je mets mon vote sur {name}"
  ],
  voteSkip:[
    "je skip, pas assez de preuves",
    "je passe ce tour, on verra au prochain corps… enfin j'espère pas"
  ]
});
function fillBotTemplate(template,vars){
  return template.replace(/\{(\w+)\}/g,(all,key)=>vars[key]??all);
}
// Petite personnalité stable par pseudo : émojis, majuscules, ponctuation.
function botChatStyle(bot){
  const seed=[...bot.nickname].reduce((sum,ch)=>sum+ch.charCodeAt(0),0);
  return seed%4;
}
function styleBotText(bot,text){
  const style=botChatStyle(bot);
  let out=text;
  if(style===1&&Math.random()<0.6)out=out.charAt(0).toUpperCase()+out.slice(1);
  if(style===2&&Math.random()<0.5&&!/[.!?…]$/.test(out))out+=" !";
  if(style===3&&Math.random()<0.45&&!/\p{Extended_Pictographic}/u.test(out))out+=" "+pick(["🐱","👀","😅","🐾"]);
  return out.slice(0,160);
}
function roomNameAt(game,x,y){
  if(!Number.isFinite(x)||!Number.isFinite(y))return "la carte";
  const map=gameMap(game);
  const inside=map.rooms.find(r=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h);
  if(inside)return inside.name.charAt(0)+inside.name.slice(1).toLocaleLowerCase("fr");
  return [...map.tasks].sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0].room;
}
function botLastCompletedTask(game,bot){
  const done=[...game.events].reverse().find(item=>item.type==="task"&&item.playerId===bot.id);
  if(!done)return null;
  return (game.tasks[bot.id]||[]).find(t=>t.id===done.taskId)||null;
}
function botIsDeceptive(game,bot){
  const role=game.roles[bot.id];
  return role?.team==="evil"||["Pélican","Death Note"].includes(role?.role);
}
// Cible d'accusation crédible : indices publics uniquement pour les gentils ;
// les méchants détournent vers l'innocent le plus suspect aux yeux des autres.
function botAccuseTarget(game,bot){
  const others=otherAlive(game,bot);
  if(!others.length)return null;
  const scores=suspicionScores(game,bot);
  const ranked=[...others].sort((a,b)=>(scores[b.id]||0)-(scores[a.id]||0));
  if(botIsDeceptive(game,bot)){
    const innocents=ranked.filter(p=>game.roles[p.id]?.team!=="evil");
    return innocents.length?{target:innocents[0],score:scores[innocents[0].id]||0}:null;
  }
  if(game.roles[bot.id]?.role==="Dodo")return {target:pick(others),score:0};
  const top=ranked[0];
  return top?{target:top,score:scores[top.id]||0}:null;
}
function composeBotChat(game,bot,kind){
  const meeting=game.meeting;
  const role=game.roles[bot.id];
  const body=game.bodies.find(b=>b.id===meeting.bodyId)||game.bodies[game.bodies.length-1];
  const victim=body?game.players.find(p=>p.id===body.playerId):null;
  const vars={
    victim:victim?.nickname||"un joueur",
    room:body&&Number.isFinite(body.x)?roomNameAt(game,body.x,body.y):roomNameAt(game,bot.x,bot.y),
    name:"",task:""
  };
  const pickFrom=bank=>fillBotTemplate(pick(BOT_CHAT[bank]),vars);
  if(!bot.alive){
    const killerEvent=[...game.events].reverse().find(item=>(item.type==="elimination"||item.type==="sheriff-shot"||item.type==="pelican-devour")&&item.targetId===bot.id);
    const killer=killerEvent?game.players.find(p=>p.id===killerEvent.playerId):null;
    if(killer&&role?.team==="good"&&Math.random()<0.7){vars.name=killer.nickname;return pickFrom("ghostKiller");}
    return pickFrom("ghost");
  }
  if(kind==="reporter"){
    if(meeting.kind==="emergency"){
      const suspect=botAccuseTarget(game,bot);
      vars.name=suspect?.target.nickname||"tout le monde";
      return pickFrom("reporterEmergency");
    }
    return pickFrom("reporterBody");
  }
  if(role?.role==="Dodo"&&Math.random()<0.55)return pickFrom("dodo");
  if(kind==="defend"){
    vars.room=botIsDeceptive(game,bot)?botFakeTaskPoint(game,bot).room:roomNameAt(game,bot.x,bot.y);
    const other=nearestOf(bot,otherAlive(game,bot));
    vars.name=other?.nickname||"quelqu'un";
    return pickFrom(botIsDeceptive(game,bot)?"defendEvil":"defend");
  }
  if(kind==="accuse"||kind==="agree"){
    const suspect=botAccuseTarget(game,bot);
    if(!suspect)return pickFrom("unsure");
    vars.name=suspect.target.nickname;
    vars.room=body&&Number.isFinite(body.x)?roomNameAt(game,body.x,body.y):roomNameAt(game,suspect.target.x,suspect.target.y);
    if(kind==="agree")return pickFrom("agree");
    const nearBody=body&&Number.isFinite(body.x)&&dist(suspect.target,body)<200;
    if((bot.suspicion?.[suspect.target.id]||0)>=6)return pickFrom("accuseSure");
    if(nearBody&&suspect.score>=0.8)return pickFrom("accuseNearBody");
    if(suspect.score>=1.5)return pickFrom("accuseVague");
    return botIsDeceptive(game,bot)?pickFrom("accuseVague"):pickFrom("unsure");
  }
  if(kind==="question"){
    const suspect=botAccuseTarget(game,bot);
    const target=suspect?.target||pick(otherAlive(game,bot));
    if(!target)return pickFrom("unsure");
    vars.name=target.nickname;
    vars.room=roomNameAt(game,target.x,target.y);
    return pickFrom("question");
  }
  if(kind==="unsure")return pickFrom("unsure");
  // Alibi (par défaut) : vrai pour les gentils, inventé pour les méchants.
  if(botIsDeceptive(game,bot)){
    const fake=botFakeTaskPoint(game,bot);
    vars.room=fake.room;vars.task=fake.name;
    return pickFrom(Math.random()<0.6?"alibiTask":"alibiPlace");
  }
  const done=botLastCompletedTask(game,bot);
  if(done){vars.room=done.room;vars.task=done.name;return pickFrom("alibiTask");}
  const witness=otherAlive(game,bot).filter(p=>dist(bot,p)<230).sort((a,b)=>dist(bot,a)-dist(bot,b))[0];
  if(witness&&Math.random()<0.55){vars.name=witness.nickname;vars.room=roomNameAt(game,bot.x,bot.y);return pickFrom("alibiWith");}
  const nextTask=botNearestTask(game,bot);
  vars.room=nextTask?.room||roomNameAt(game,bot.x,bot.y);
  // Pas encore de tâche terminée : le gentil dit où il était, sans inventer.
  return pickFrom("alibiPlace");
}
// Plan de discussion : qui parle, quand, avec quelle intention. Le texte est
// composé à l'envoi pour réagir à l'état réel de la réunion.
function planBotChat(game){
  const meeting=game.meeting;
  const aliveBots=game.players.filter(p=>p.isBot&&p.alive);
  const ghostBots=game.players.filter(p=>p.isBot&&!p.alive);
  const shuffledBots=shuffle(aliveBots);
  const plan=[];
  const reporter=aliveBots.find(p=>p.id===meeting.reportedBy);
  if(reporter)plan.push({botId:reporter.id,kind:"reporter",dueAt:meeting.startedAt+700});
  const kinds=["alibi","question","accuse","alibi","unsure","accuse","question","agree"];
  let slot=0;
  for(const bot of shuffledBots){
    if(bot.id===meeting.reportedBy)continue;
    // Les premiers bots parlent à coup sûr, les autres selon l'ambiance.
    if(slot>=4&&Math.random()<0.35)continue;
    plan.push({botId:bot.id,kind:kinds[slot%kinds.length],dueAt:meeting.startedAt+2000+slot*1900+Math.random()*900});
    slot++;
    if(plan.length>=8)break;
  }
  // Deuxième vague courte : réactions pendant le début du vote.
  for(const bot of shuffle(aliveBots).slice(0,2)){
    plan.push({botId:bot.id,kind:pick(["agree","unsure","question"]),dueAt:meeting.discussionEndsAt+2500+Math.random()*6000});
  }
  for(const [index,bot] of shuffle(ghostBots).slice(0,2).entries()){
    plan.push({botId:bot.id,kind:"ghost",dueAt:meeting.startedAt+3000+index*6000+Math.random()*1500});
  }
  meeting.botChat={plan,spoken:{},aliveSent:0,ghostSent:0,announcedVotes:0,reacted:[],usedTexts:[],replySent:0,processedMessages:[],memory:{accusations:[],lastIntentByBot:{},askedCountByBot:{},lastMentionedName:null}};
  return meeting.botChat;
}
function sendBotChat(game,bot,kind,actions){
  const state=game.meeting.botChat;
  let text="";
  for(let attempt=0;attempt<4;attempt++){
    text=styleBotText(bot,composeBotChat(game,bot,kind));
    if(!state.usedTexts.includes(text))break;
  }
  try{
    const message=sendMeetingMessage(game,bot.id,text);
    state.usedTexts.push(text);
    state.spoken[bot.id]=(state.spoken[bot.id]||0)+1;
    if(bot.alive)state.aliveSent++;else state.ghostSent++;
    actions.push({type:"chat",botId:bot.id,text:message.text,ghost:message.ghost});
    return true;
  }catch{return false;}
}
// ---- Réponses intelligentes aux joueurs (cerveau local bot-brain.js) ----
// Chaque message humain est analysé : intention, pseudos cités, accusation.
// Le bot visé répond toujours ; une question au groupe reçoit la réponse d'un
// bot (rotation) ; une accusation contre un joueur fait réagir un bot.
// Mémoire de réunion : qui a accusé qui, dernière intention par bot, nombre
// de fois où on lui a posé la même question. Anti-spam : budget par tour,
// plafond de réponses, jamais deux fois le même texte.
function botReplyContext(game,bot,message){
  const meeting=game.meeting,state=meeting.botChat;
  const role=game.roles[bot.id];
  const deceptive=botIsDeceptive(game,bot);
  const body=game.bodies.find(b=>b.id===meeting.bodyId)||game.bodies[game.bodies.length-1];
  const victim=body?game.players.find(p=>p.id===body.playerId):null;
  const suspectInfo=botAccuseTarget(game,bot);
  const scores=suspicionScores(game,bot);
  const ranked=otherAlive(game,bot).sort((a,b)=>(scores[b.id]||0)-(scores[a.id]||0));
  const author=game.players.find(p=>p.id===message.playerId);
  const authorScore=author?(scores[author.id]||0):0;
  let alibiRoom,alibiTask=null;
  if(deceptive){const fake=botFakeTaskPoint(game,bot);alibiRoom=fake.room;alibiTask=fake.name;}
  else{
    const done=botLastCompletedTask(game,bot);
    if(done){alibiRoom=done.room;alibiTask=done.name;}
    else{const next=botNearestTask(game,bot);alibiRoom=next?.room||roomNameAt(game,bot.x,bot.y);alibiTask=null;}
  }
  const witness=otherAlive(game,bot).filter(p=>dist(bot,p)<230).sort((a,b)=>dist(bot,a)-dist(bot,b))[0];
  const ownTasks=game.tasks[bot.id]||[];
  const killerEvent=!bot.alive?[...game.events].reverse().find(item=>(item.type==="elimination"||item.type==="sheriff-shot"||item.type==="pelican-devour")&&item.targetId===bot.id):null;
  const map=gameMap(game);
  return {
    channel:bot.alive?"meeting":"ghost",
    text:message.text,authorName:message.nickname,botName:bot.nickname,
    deceptive,dodo:role?.role==="Dodo",
    // Un gentil annonce son vrai rôle ou reste vague ; un méchant prétend un rôle gentil.
    claimRole:deceptive?"Équipier":(role?.team==="good"?role.role:"Équipier"),
    alibiRoom,alibiTask,witnessName:witness?.nickname||null,
    tasksDone:ownTasks.filter(t=>t.completed).length,tasksTotal:ownTasks.length,
    // Sans indice, un gentil n'invente pas de suspect ; un méchant accuse toujours un innocent.
    suspectName:suspectInfo&&(deceptive||role?.role==="Dodo"||suspectInfo.score>0||(bot.suspicion?.[suspectInfo.target.id]||0)>=6)?suspectInfo.target.nickname:null,
    suspectLevel:!suspectInfo?0:(bot.suspicion?.[suspectInfo.target.id]||0)>=6?3:suspectInfo.score>=0.8?2:suspectInfo.score>0?1:0,
    secondSuspectName:ranked.find(p=>p.id!==suspectInfo?.target.id&&(scores[p.id]||0)>0)?.nickname||null,
    authorSuspectLevel:authorScore>=1.5?2:authorScore>0?1:0,
    players:game.players.map(p=>({name:p.nickname,alive:p.alive,isBot:!!p.isBot})),
    victimName:victim?.nickname||null,
    bodyRoom:body&&Number.isFinite(body.x)?roomNameAt(game,body.x,body.y):null,
    reporterName:game.players.find(p=>p.id===meeting.reportedBy)?.nickname||null,
    emergency:meeting.kind==="emergency",
    mapName:map.name,mapRooms:map.rooms.map(r=>r.name.charAt(0)+r.name.slice(1).toLocaleLowerCase("fr")),
    maps:mapCatalogSummary(),
    taskProgress:game.taskProgress,totalTasks:effectiveTotalTasks(game),
    aliveCount:game.players.filter(p=>p.alive).length,totalPlayers:game.players.length,evilCount:Object.values(game.roles).filter(r=>r.team==="evil").length,neutralCount:Object.values(game.roles).filter(r=>r.team==="neutral").length,roleRevealPlayers:game.players.map(p=>({id:p.id,nickname:p.nickname,isBot:p.isBot,cosmetics:p.cosmetics||{skinId:null,petId:null,accessoryId:null,decorationId:null}})),
    discussionLeftSec:(meeting.discussionEndsAt-now())/1000,voteOpen:now()>=meeting.discussionEndsAt,
    killerName:killerEvent?game.players.find(p=>p.id===killerEvent.playerId)?.nickname||null:null,
    deadNames:game.players.filter(p=>!p.alive).map(p=>p.nickname),
    deadCount:game.players.filter(p=>!p.alive).length,
    sabotage:game.sabotage?{type:game.sabotage.type,label:SABOTAGE_DEFS[game.sabotage.type]?.label||game.sabotage.type}:null,
    authorHistory:(meeting.messages||[]).filter(m=>m.playerId===message.playerId&&m.id!==message.id).slice(-4).map(m=>m.text),
    memory:{
      accusations:state.memory.accusations,
      authorAccusations:state.memory.accusations.filter(a=>a.from===message.nickname),
      authorMessages:(meeting.messages||[]).filter(m=>m.playerId===message.playerId&&m.id!==message.id).slice(-4).map(m=>m.text),
      lastIntent:state.memory.lastIntentByBot[bot.id]||null,
      askedCount:state.memory.askedCountByBot[bot.id]||0,
      usedTexts:state.usedTexts
    },
    now:now()
  };
}
function sendBotReply(game,bot,message,actions){
  const state=game.meeting.botChat;
  const reply=composeBotReply(botReplyContext(game,bot,message));
  if(!reply?.text)return false;
  try{
    const sent=sendMeetingMessage(game,bot.id,styleBotText(bot,reply.text));
    state.usedTexts.push(sent.text);
    state.spoken[bot.id]=(state.spoken[bot.id]||0)+1;
    state.replySent++;
    if(bot.alive)state.aliveSent++;else state.ghostSent++;
    const key=bot.id+":"+reply.intent;
    state.memory.askedCountByBot[bot.id]=state.memory.lastIntentByBot[bot.id]===reply.intent?(state.memory.askedCountByBot[bot.id]||0)+1:0;
    state.memory.lastIntentByBot[bot.id]=reply.intent;
    actions.push({type:"chat",botId:bot.id,text:sent.text,ghost:sent.ghost,intent:reply.intent});
    return true;
  }catch{return false;}
}
const KEYWORD_INTENTS=new Set(["keywordDefinition","keywordContext","killInfo","ventInfo","reportInfo","selfReportInfo","safeInfo","stackInfo","alibiInfo","techInfo","absenceInfo","reaction","suspectWho","skipVote","bodyInfo","sabotageInfo","emergencyInfo","readyStart"]);
const SOCIAL_INTENTS=new Set(["greeting","howAreYou","goodbye","thanks","sorry","compliment","insult","joke","laugh","nameQuestion","ageQuestion","areYouBot","whoCreated","time","date","weather","favorite","generalKnowledge","math","refusePersonal","trustAuthor","followMe","plea","voteForMe","shortAnswer","followUp"]);
export function addModerationMeetingMessage(game,authorId,text){
  if(!game.meeting)return null;
  const author=game.players.find(p=>p.id===authorId);
  const ghost=author?!author.alive:false;
  const bot=game.players.find(p=>p.isBot&&p.alive===!ghost);
  const message={id:randomUUID(),playerId:bot?.id||"moderation",nickname:bot?.nickname||"Modération",text:String(text||"").slice(0,160),at:now(),ghost,isBot:Boolean(bot),moderation:true};
  game.meeting.messages??=[];
  game.meeting.messages.push(message);
  if(game.meeting.messages.length>80)game.meeting.messages.splice(0,game.meeting.messages.length-80);
  event(game,"moderation-message",{playerId:authorId,botId:bot?.id||null});
  return message;
}
function botChatReactions(game,actions,budgets){
  const meeting=game.meeting,state=meeting.botChat;
  state.memory??={accusations:[],lastIntentByBot:{},askedCountByBot:{},lastMentionedName:null};
  state.processedMessages??=[];state.replySent??=0;
  const used={alive:0,ghost:0};
  for(const message of meeting.messages||[]){
    const author=game.players.find(p=>p.id===message.playerId);
    if(!author||author.isBot||state.processedMessages.includes(message.id))continue;
    const channelBots=game.players.filter(p=>p.isBot&&p.alive===!message.ghost);
    if(!channelBots.length){state.processedMessages.push(message.id);continue;}
    const analysis=analyzeBotMessage(message.text,{players:game.players.map(p=>({name:p.nickname})),authorName:author.nickname});
    if(message.moderated&&analysis.intent==="insult"){state.processedMessages.push(message.id);continue;}
    // Mémoire : accusations et dernier pseudo cité, pour les relances.
    if(analysis.accusedName&&!state.memory.accusations.some(a=>a.messageId===message.id)){
      state.memory.accusations.push({from:author.nickname,to:analysis.accusedName,messageId:message.id});
    }
    if(analysis.mentionedNames.length)state.memory.lastMentionedName=analysis.mentionedNames[analysis.mentionedNames.length-1];
    // Rythme humain : chaque réponse attend un petit délai différent
    // (0,7 à 1,8 s après le message), jamais instantanée ni en rafale.
    const delaySeed=[...message.id].reduce((sum,ch)=>sum+ch.charCodeAt(0),0);
    if(now()<message.at+700+(delaySeed%1100))continue;
    const budgetKey=message.ghost?"ghost":"alive";
    const budgetLeft=budgets[budgetKey]-used[budgetKey];
    if(budgetLeft<=0)continue; // message gardé pour le tour suivant
    if(state.replySent>=16){state.processedMessages.push(message.id);continue;}
    // Qui répond ? Les bots cités par pseudo d'abord, sinon le bot accusé,
    // sinon un bot du canal en rotation pour les questions au groupe.
    let responders=channelBots.filter(bot=>analysis.mentionedNames.some(name=>name.toLocaleLowerCase("fr")===bot.nickname.toLocaleLowerCase("fr")));
    const direct=responders.length>0;
    if(!responders.length&&analysis.accusedName){
      const accusedBot=channelBots.find(bot=>bot.nickname.toLocaleLowerCase("fr")===analysis.accusedName.toLocaleLowerCase("fr"));
      if(accusedBot)responders=[accusedBot];
    }
    const wantsReply=direct||analysis.isQuestion||SOCIAL_INTENTS.has(analysis.intent)||KEYWORD_INTENTS.has(analysis.intent)||analysis.intent==="accuseOther";
    if(!responders.length&&wantsReply){
      const sorted=[...channelBots].sort((a,b)=>(state.spoken[a.id]||0)-(state.spoken[b.id]||0));
      responders=[sorted[0]];
    }
    if(!responders.length){state.processedMessages.push(message.id);continue;}
    // Une accusation contre un humain ne fait réagir un bot que parfois,
    // pour ne pas noyer la discussion ; une question directe, toujours.
    if(!direct&&analysis.intent==="accuseOther"&&!channelBots.some(bot=>bot.nickname===analysis.accusedName)&&Math.random()<0.35){
      state.processedMessages.push(message.id);continue;
    }
    let answered=false;
    for(const bot of responders.slice(0,2)){
      if(used[budgetKey]>=budgets[budgetKey])break;
      if(sendBotReply(game,bot,message,actions)){used[budgetKey]++;answered=true;}
    }
    if(answered||direct)state.processedMessages.push(message.id);
  }
  return used;
}
function botChatTurn(game,actions){
  const meeting=game.meeting;
  if(!meeting||now()>meeting.endsAt)return;
  if(!meeting.botChat)planBotChat(game);
  const state=meeting.botChat;
  // Rythme humain : au plus 2 messages de vivants et 1 de fantôme par tour
  // (le tour des bots dure environ 2,5 s), jamais tout le monde d'un coup.
  let aliveBudget=2,ghostBudget=1;
  const reactionUsed=botChatReactions(game,actions,{alive:aliveBudget,ghost:ghostBudget});
  aliveBudget-=reactionUsed.alive;ghostBudget-=reactionUsed.ghost;
  const due=state.plan.filter(entry=>entry.dueAt<=now()).sort((a,b)=>a.dueAt-b.dueAt);
  for(const entry of due){
    const bot=game.players.find(p=>p.id===entry.botId);
    if(!bot){state.plan.splice(state.plan.indexOf(entry),1);continue;}
    if(bot.alive&&(aliveBudget<=0||state.aliveSent>=9))continue;
    if(!bot.alive&&(ghostBudget<=0||state.ghostSent>=3))continue;
    if((state.spoken[bot.id]||0)>=3){state.plan.splice(state.plan.indexOf(entry),1);continue;}
    state.plan.splice(state.plan.indexOf(entry),1);
    if(sendBotChat(game,bot,entry.kind,actions)){
      if(bot.alive)aliveBudget--;else ghostBudget--;
    }
  }
}
// Annonce de vote : seulement quelques bots, pour ne pas noyer le chat.
function botAnnounceVote(game,bot,target,actions){
  const meeting=game.meeting;
  if(!meeting)return;
  if(!meeting.botChat)planBotChat(game);
  const state=meeting.botChat;
  if(state.announcedVotes>=2||state.aliveSent>=10||Math.random()<0.5)return;
  const targetPlayer=target==="skip"?null:game.players.find(p=>p.id===target);
  let text;
  if(game.roles[bot.id]?.role==="Dodo"&&target===bot.id)text=pick(BOT_CHAT.dodo);
  else if(!targetPlayer)text=pick(BOT_CHAT.voteSkip);
  else text=fillBotTemplate(pick(BOT_CHAT.voteFor),{name:targetPlayer.nickname});
  try{
    const message=sendMeetingMessage(game,bot.id,styleBotText(bot,text));
    state.announcedVotes++;state.aliveSent++;
    state.spoken[bot.id]=(state.spoken[bot.id]||0)+1;
    actions.push({type:"chat",botId:bot.id,text:message.text,ghost:false});
  }catch{/* réunion terminée par ce vote, ou anti-spam */}
}
function botReportIfSeen(game,bot,profile,actions){
  if(bot.inVent)return false;
  const sight=profile.cheat?profile.perception:Math.min(profile.perception,effectiveVisionRadius(game,bot));
  const body=game.bodies.find(b=>!b.reported&&Number.isFinite(b.x)&&Number.isFinite(b.y)&&dist(bot,b)<=sight&&canSeePoint(game,bot,b.x,b.y));
  if(!body)return false;
  // Un méchant ne signale que rarement, pour brouiller les pistes.
  if(game.roles[bot.id]?.team==="evil"&&Math.random()>=0.12*profile.skill)return false;
  try{
    reportBody(game,bot.id,body.id);
    actions.push({type:"report",botId:bot.id,bodyId:body.id});
    return true;
  }catch{return false;}
}
// ---- Urgences de bots : rares, jamais au hasard ----
// Un tour de bots dure environ 2,5 s. Grâce de 16 tours (40 s) au lancement
// et après chaque réunion, un seul essai collectif toutes les 12 tours (30 s),
// et au maximum UNE urgence de bot par partie, même si le créateur autorise
// 2 urgences par joueur. Le joueur humain n'est pas concerné par ces limites.
export const BOT_EMERGENCY_GRACE_TURNS=16;
export const BOT_EMERGENCY_CHECK_INTERVAL_TURNS=12;
export const BOT_EMERGENCY_MAX_PER_GAME=1;
function botVisibleBody(game,bot,profile){
  const sight=profile.cheat?profile.perception:Math.min(profile.perception,effectiveVisionRadius(game,bot));
  return game.bodies.find(b=>!b.reported&&Number.isFinite(b.x)&&Number.isFinite(b.y)&&dist(bot,b)<=sight&&canSeePoint(game,bot,b.x,b.y))||null;
}
function botRepairCrewIds(game){
  if(!game.sabotage||game.sabotage.type==="portes")return [];
  return game.players.filter(p=>p.isBot&&p.alive&&game.roles[p.id]?.team==="good")
    .sort((a,b)=>dist(a,botRepairPoint(game,a)||a)-dist(b,botRepairPoint(game,b)||b))
    .slice(0,2).map(p=>p.id);
}
// Décision pure (aucun tirage) : renvoie {reason,probability,suspectId} si ce
// bot a une VRAIE raison d'appuyer sur l'urgence, sinon null.
export function botEmergencyDecision(game,botId){
  const bot=game.players.find(p=>p.id===botId);
  if(game.status!=="playing"||game.meeting||!bot?.isBot||!bot.alive||bot.inVent)return null;
  if(game.roles[bot.id]?.team!=="good")return null; // méchants et neutres n'appuient pas
  const turn=game.turn||0;
  const readyTurn=Math.max(BOT_EMERGENCY_GRACE_TURNS,game.botEmergencyReadyTurn??BOT_EMERGENCY_GRACE_TURNS,game.botEmergencyNextCheckTurn??BOT_EMERGENCY_GRACE_TURNS);
  if(turn<readyTurn)return null; // jamais dès le début, jamais juste après une réunion
  if((game.botEmergencyCount||0)>=BOT_EMERGENCY_MAX_PER_GAME)return null;
  const allowed=normalizeRoomSettings(game.settings).emergencyCount;
  if(allowed<=0||(game.emergencyUsed?.[bot.id]||0)>=allowed)return null; // réglage du créateur respecté
  const profile=botProfile(bot);
  if(botVisibleBody(game,bot,profile))return null; // un corps proche se signale, pas d'urgence
  if(botRepairCrewIds(game).includes(bot.id))return null; // réparer passe avant discuter
  const scale=0.7+profile.skill*0.6;
  const decision=(reason,base,suspectId=null)=>({reason,probability:Math.min(0.45,base*scale),suspectId});
  const lastMeetingTurn=game.lastMeetingEndedTurn??-Infinity;
  // 1) Élimination vue directement par ce bot, très récente.
  const witnessed=[...game.events].reverse().find(item=>
    (item.type==="elimination"||item.type==="pelican-devour")&&
    Array.isArray(item.witnessIds)&&item.witnessIds.includes(bot.id)&&
    (item.turn??-Infinity)>lastMeetingTurn&&turn-(item.turn??turn)<=8&&
    game.players.find(p=>p.id===item.playerId)?.alive);
  if(witnessed)return decision("elimination-vue",0.32,witnessed.playerId);
  // 2) Passage secret vu par ce bot, très récent.
  const ventSeen=[...(game.ventSightings||[])].reverse().find(v=>{
    if(v.witnessId!==bot.id)return false;
    if(!game.players.find(p=>p.id===v.playerId)?.alive)return false;
    const sightingTurn=Number.isFinite(v.turn)?v.turn:(now()-(v.at||0)<=20000?turn:-Infinity);
    return sightingTurn>lastMeetingTurn&&turn-sightingTurn<=8;
  });
  if(ventSeen)return decision("passage-secret-vu",0.30,ventSeen.playerId);
  // 3) Sabotage critique ignoré : personne au point de réparation, temps qui presse.
  if(game.sabotage&&SABOTAGE_DEFS[game.sabotage.type]?.critical){
    const points=sabotageRepairPoints(game,game.sabotage.type);
    const ageTurns=Number.isFinite(game.sabotage.startedTurn)?turn-game.sabotage.startedTurn:Infinity;
    const timeLeft=game.sabotage.endsAt-now();
    const someoneRepairing=points.some(pt=>(game.sabotage.activePoints?.[pt.id]||0)>now())||
      game.players.some(p=>p.alive&&game.roles[p.id]?.team==="good"&&points.some(pt=>dist(p,pt)<=TASK_RANGE));
    if(!someoneRepairing&&(ageTurns>=6||timeLeft<=20000))return decision("sabotage-critique-ignore",0.16);
    return null; // pendant un sabotage critique, on répare, on ne discute pas
  }
  // 4) Suspect très fort (inspection du Détective, indices publics accablants).
  const scores=suspicionScores(game,bot);
  const ranked=otherAlive(game,bot).sort((a,b)=>(scores[b.id]||0)-(scores[a.id]||0));
  const top=ranked[0];
  if(top&&((bot.suspicion?.[top.id]||0)>=6||(scores[top.id]||0)>=4.5))return decision("suspect-tres-fort",0.28,top.id);
  // 5) Fin de partie tendue avec un suspect crédible.
  const aliveCount=game.players.filter(p=>p.alive).length;
  const totalTasks=effectiveTotalTasks(game);
  const tasksNearlyDone=totalTasks>0&&game.taskProgress/totalTasks>=0.85;
  if(top&&((aliveCount<=5&&(scores[top.id]||0)>=2.2)||(aliveCount<=6&&tasksNearlyDone&&(scores[top.id]||0)>=1.8)))
    return decision("fin-de-partie-tendue",0.12,top.id);
  return null;
}
// Un seul essai collectif par fenêtre : on choisit le bot avec la raison la
// plus forte, on tire une fois, et quoi qu'il arrive on attend 30 s.
function botEmergencyTurn(game,actions){
  if(game.status!=="playing"||game.meeting)return false;
  const turn=game.turn||0;
  if(game.botEmergencyReadyTurn==null)game.botEmergencyReadyTurn=Math.max(BOT_EMERGENCY_GRACE_TURNS,turn+(game.lastMeetingResult?BOT_EMERGENCY_GRACE_TURNS:0));
  if(game.botEmergencyNextCheckTurn==null)game.botEmergencyNextCheckTurn=game.botEmergencyReadyTurn;
  if(turn<Math.max(game.botEmergencyReadyTurn,game.botEmergencyNextCheckTurn))return false;
  if((game.botEmergencyCount||0)>=BOT_EMERGENCY_MAX_PER_GAME)return false;
  // Si un bot gentil voit un corps, il le signalera pendant ce tour : pas d'urgence.
  const bodySeenByBot=game.players.some(p=>p.isBot&&p.alive&&game.roles[p.id]?.team==="good"&&!p.inVent&&botVisibleBody(game,p,botProfile(p)));
  if(bodySeenByBot)return false;
  const candidates=game.players.filter(p=>p.isBot&&p.alive)
    .map(bot=>({bot,decision:botEmergencyDecision(game,bot.id)}))
    .filter(entry=>entry.decision)
    .sort((a,b)=>b.decision.probability-a.decision.probability);
  if(!candidates.length)return false; // aucune vraie raison : on réessaiera au prochain tour
  const {bot,decision}=candidates[0];
  const btn=emergencyButtonPoint(game);
  if(Math.hypot(bot.x-btn.x,bot.y-btn.y)>280){
    // Le bot court d'abord au bouton central, comme un vrai joueur.
    bot.botEmergencyIntent=true;
    game.botEmergencyNextCheckTurn=turn+1;
    moveBotTowards(game,bot,btn,botProfile(bot),actions,40,1.35);
    return false;
  }
  game.botEmergencyNextCheckTurn=turn+BOT_EMERGENCY_CHECK_INTERVAL_TURNS;
  if(!bot.botEmergencyIntent&&Math.random()>decision.probability)return false; // probabilité faible, même avec une raison
  bot.botEmergencyIntent=false;
  try{
    callEmergencyMeeting(game,bot.id);
    actions.push({type:"emergency",botId:bot.id,reason:decision.reason,suspectId:decision.suspectId});
    return true;
  }catch{return false;}
}
function botTryPower(game,bot,profile,actions,force=false){
  const roleInfo=game.roles[bot.id],baseRole=roleInfo?.role,at=now();
  const stolen=baseRole==="Voleur"&&bot.stolenUntil>at;
  const role=stolen?bot.stolenRole:baseRole;
  if(!["Mentaliste","Voleur"].includes(baseRole)&&(bot.powerReadyAt||0)>at)return false;
  const others=otherAlive(game,bot);
  const nearest=nearestOf(bot,others);
  const witnesses=others.filter(p=>dist(bot,p)<210).length;
  let power=null,target=null,range=Infinity,probability=0.4;
  if(baseRole==="Voleur"&&!stolen){power="steal";target=nearest;range=180;probability=0.7;}
  else if(["Médecin","Protecteur"].includes(role)){power="protect";target=nearest||bot;range=220;probability=0.5;}
  else if(role==="Détective"){power="inspect";target=nearest;range=220;probability=0.55;}
  else if(role==="Infirmier"){power="diagnostic";target=nearest;range=220;probability=0.45;}
  else if(role==="Scientifique"){power="trace";target=nearest;range=350;probability=0.4;}
  else if(role==="Inspecteur"){power="audit";target=nearest;range=220;probability=0.5;}
  else if(role==="Journaliste"){power="scoop";target=nearest;range=300;probability=0.45;}
  else if(role==="Faussaire"){power="forge";target=nearestOf(bot,others.filter(p=>game.roles[p.id]?.team!=="evil"));range=220;probability=0.5;}
  else if(role==="Métamorphe"){power="disguise";probability=witnesses>=2?0.6:0.22;}
  else if(role==="Ninja"){power="vanish";probability=witnesses>=2?0.6:0.22;}
  else if(role==="Hologramme"){power="hologram";probability=witnesses>=2?0.55:0.28;}
  else if(role==="Sniper"){
    if(at-(bot.botArrowAt||0)<45000)return false;
    power="arrow";probability=0.35;
  }
  else return false; // Ingénieur (vent géré à part), Mentaliste (devinette trop risquée), rôles sans pouvoir
  if(target&&dist(bot,target)>range)return false;
  if(!target&&["steal","protect","inspect","diagnostic","trace","audit","scoop","forge"].includes(power))return false;
  if(!force&&Math.random()>Math.min(1,probability*(0.6+profile.skill*0.7)))return false;
  try{
    const result=useRolePower(game,bot.id,power,target?.id);
    if(power==="arrow")bot.botArrowAt=at;
    if(power==="inspect"&&target){
      bot.suspicion??={};
      bot.suspicion[target.id]=result.team==="evil"?6:-2;
    }
    actions.push({type:"power",botId:bot.id,power,targetId:target?.id||null});
    return true;
  }catch{return false;}
}
function botKillRange(bot,roleInfo){
  const rangeRole=roleInfo?.role==="Voleur"&&bot.stolenUntil>now()?bot.stolenRole:roleInfo?.role;
  return (["Sniper","Death Note","Pélican"].includes(rangeRole)?300:125)+(BOT_PROFILES[bot.difficulty]?.killRangeBonus||0);
}
function botKillCandidates(game,bot){
  const role=game.roles[bot.id],others=otherAlive(game,bot);
  if(role?.team==="evil")return others.filter(p=>game.roles[p.id]?.team!=="evil");
  if(role?.team==="neutral"&&["Pélican","Death Note"].includes(role?.role))return others;
  if(role?.role==="Voleur"&&bot.stolenUntil>now()&&["Tueur classique","Métamorphe","Ninja","Sniper","Hologramme","Faussaire","Shérif","Pélican","Death Note"].includes(bot.stolenRole))return others;
  if(role?.role==="Shérif"){
    const scores=suspicionScores(game,bot);
    return others.filter(p=>(scores[p.id]||0)>=4);
  }
  return [];
}
function botTryEliminate(game,bot,profile,actions){
  if(game.meeting||(bot.killReadyAt||0)>now())return false;
  const range=botKillRange(bot,game.roles[bot.id]);
  const inRange=botKillCandidates(game,bot).filter(p=>dist(bot,p)<=range).sort((a,b)=>dist(bot,a)-dist(bot,b));
  if(!inRange.length)return false;
  const target=inRange[0];
  const witnesses=otherAlive(game,bot).filter(p=>p.id!==target.id&&dist(p,target)<210).length;
  // Un méchant expérimenté attend s'il y a trop de témoins, et se couvre avec son pouvoir.
  // Mais sa patience a des limites : après quelques tours, il passe quand même à l'acte.
  if(game.roles[bot.id]?.team==="evil"&&witnesses>=2&&profile.skill>=0.5&&!profile.divine){
    bot.botPatience=(bot.botPatience||0)+1;
    if(bot.botPatience<=(profile.cheat?0:2)){
      botTryPower(game,bot,profile,actions,true);
      return false;
    }
  }else bot.botPatience=0;
  if(Math.random()>0.55+profile.skill*0.45)return false;
  try{
    const result=eliminatePlayer(game,bot.id,target.id);
    actions.push({type:"elimination",botId:bot.id,targetId:target.id,bodyId:result.bodyId||null});
    if(["Métamorphe","Ninja","Hologramme"].includes(game.roles[bot.id]?.role)&&Math.random()<profile.skill*0.6){
      botTryPower(game,bot,profile,actions,true);
    }
    return true;
  }catch{return false;}
}
function botNearestTask(game,bot){
  const tasks=(game.tasks[bot.id]||[]).filter(t=>!t.completed);
  return tasks.sort((a,b)=>{
    const da=Number.isFinite(a.x)?dist(bot,a):0,db=Number.isFinite(b.x)?dist(bot,b):0;
    return da-db;
  })[0]||null;
}
function botTryCompleteTask(game,bot,profile,actions){
  const task=botNearestTask(game,bot);
  if(!task){bot.botTask=null;return false;}
  // Le bot s'approche vraiment du point de tâche, puis prend le temps du mini-jeu.
  if(Number.isFinite(task.x)&&dist(bot,task)>90){bot.botTask=null;return false;}
  if(!bot.botTask||bot.botTask.id!==task.id){
    if(bot.alive&&!profile.cheat&&Math.random()>profile.reaction)return false;
    bot.botTask={id:task.id,turns:0,lastTurn:-1};if(task.visual)bot.visualTaskUntil=now()+15000;
    actions.push({type:"task-start",botId:bot.id,taskId:task.id});
    return true;
  }
  if(bot.botTask.lastTurn!==game.turn){bot.botTask.lastTurn=game.turn;bot.botTask.turns++;}
  if(bot.botTask.turns<1&&!profile.cheat)return true; // en plein mini-jeu, il reste sur place (Hacker/Divin : code de triche, tache instantanee)
  if(profile.cheat)markCheatTrace(bot);
  bot.botTask=null;
  try{
    completeTask(game,bot.id,task.id);
    actions.push({type:"task",botId:bot.id,taskId:task.id});
    return true;
  }catch{return false;}
}
function botRepairPoint(game,bot){
  if(!game.sabotage)return null;
  const points=sabotageRepairPoints(game,game.sabotage.type);
  if(!points.length)return null;
  if(game.sabotage.type==="reacteur"||game.sabotage.type==="oxygene"){
    const index=game.players.filter(p=>p.isBot&&p.alive&&game.roles[p.id]?.team!=="evil").findIndex(p=>p.id===bot.id);
    const inactive=points.filter(pt=>(game.sabotage.activePoints?.[pt.id]||0)<=now());
    if(inactive.length)return inactive[Math.max(0,index)%inactive.length];
  }
  return [...points].sort((a,b)=>dist(bot,a)-dist(bot,b))[0];
}
function botTryRepair(game,bot,profile,actions){
  if(!game.sabotage||game.roles[bot.id]?.team==="evil"||game.sabotage.type==="portes")return false;
  const point=botRepairPoint(game,bot);
  if(!point||dist(bot,point)>TASK_RANGE)return false;
  if(!profile.cheat&&Math.random()>0.55+profile.skill*0.45)return false;
  try{
    const result=repairSabotage(game,bot.id,point.id);
    actions.push({type:result.partial?"repair-pad":"repair",botId:bot.id,pointId:point.id});
    return true;
  }catch{return false;}
}
function botFakeTaskPoint(game,bot,far=false){
  const own=(game.tasks[bot.id]||[]).filter(t=>!t.completed);
  if(own.length)return far?[...own].sort((a,b)=>dist(bot,b)-dist(bot,a))[0]:own[0];
  const tasks=gameMap(game).tasks;if(far)return [...tasks].sort((a,b)=>dist(bot,b)-dist(bot,a))[0];
  const seed=[...bot.id].reduce((sum,ch)=>sum+ch.charCodeAt(0),0);
  return tasks[(game.turn+seed)%tasks.length];
}
function botGhostAct(game,bot,actions){
  // Bot fantôme gentil : il flotte en ligne droite (il traverse les murs)
  // vers sa prochaine tâche et la termine, comme un joueur humain mort.
  if(game.roles[bot.id]?.team!=="good")return;
  const task=botNearestTask(game,bot);
  if(!task)return;
  if(Number.isFinite(task.x)&&dist(bot,task)>60){
    const d=dist(bot,task),step=Math.min(botProfile(bot).speed*1.4*normalizeRoomSettings(game.settings).playerSpeed,d);
    bot.x=Math.round((bot.x+(task.x-bot.x)/d*step)*10)/10;
    bot.y=Math.round((bot.y+(task.y-bot.y)/d*step)*10)/10;
    bot.lastActionAt=now();bot.lastMoveAt=now();
    event(game,"move",{playerId:bot.id,x:bot.x,y:bot.y,ghost:true});
    actions.push({type:"ghost-move",botId:bot.id,x:bot.x,y:bot.y});
  }
  if(Number.isFinite(task.x)&&dist(bot,task)<=90){
    if(botTryCompleteTask(game,bot,botProfile(bot),actions)&&task.completed)actions.push({type:"ghost-task",botId:bot.id,taskId:task.id});
  }
}
function botTryConsole(game,bot,profile,actions){
  // Parfois, un bot va regarder les caméras ou le plan admin, comme un joueur.
  if(game.sabotage||game.meeting||!bot.alive||bot.inVent)return false;
  if(now()-(bot.botConsoleAt||0)<90000)return false;
  const point=consolePoints(game).sort((a,b)=>dist(bot,a)-dist(bot,b))[0];
  if(!point||dist(bot,point)>320)return false;
  if(dist(bot,point)>TASK_RANGE){
    if(Math.random()>0.05*profile.skill+0.015)return false;
    moveBotTowards(game,bot,point,profile,actions,40);
    return true;
  }
  if(Math.random()>0.35+profile.skill*0.4)return false;
  try{
    const result=useConsole(game,bot.id,point.kind);
    bot.botConsoleAt=now();
    actions.push({type:"console",botId:bot.id,kind:point.kind});
    if(point.kind==="cameras"){
      // Vu aux caméras près d'un corps non signalé : gros soupçon.
      for(const cam of result.feed){
        if(!cam.bodies.length)continue;
        for(const seen of cam.players){
          if(seen.id===bot.id||game.roles[seen.id]?.team==="evil"&&game.roles[bot.id]?.team==="evil")continue;
          bot.suspicion??={};bot.suspicion[seen.id]=Math.max(bot.suspicion[seen.id]||0,4);
        }
      }
    }
    return true;
  }catch{return false;}
}
function botAct(game,bot,actions){
  const profile=botProfile(bot),role=game.roles[bot.id];
  if(!bot.alive){botGhostAct(game,bot,actions);return;}
  if(bot.inVent){
    // Voyage prudent : un tour dans le passage, puis sortie loin de la scène.
    try{
      const dest=bot.botVentDest;
      if(dest&&dest!==bot.inVent){useVent(game,bot.id,"travel",dest);actions.push({type:"vent-travel",botId:bot.id,ventId:dest});}
      else{useVent(game,bot.id,"exit");actions.push({type:"vent-exit",botId:bot.id});bot.botVentDest=null;}
    }catch{bot.inVent=null;bot.botVentDest=null;}
    return;
  }
  if(botReportIfSeen(game,bot,profile,actions))return;
  // Réparer un sabotage passe avant les tâches pour les non-méchants.
  const repairCrew=game.sabotage&&game.sabotage.type!=="portes"
    ?game.players.filter(p=>p.isBot&&p.alive&&game.roles[p.id]?.team!=="evil")
      .sort((a,b)=>dist(a,botRepairPoint(game,a)||a)-dist(b,botRepairPoint(game,b)||b)).slice(0,SABOTAGE_DEFS[game.sabotage.type]?.critical?3:2).map(p=>p.id)
    :[];
  if(game.sabotage&&game.sabotage.type!=="portes"&&role?.team!=="evil"&&repairCrew.includes(bot.id)){
    const point=botRepairPoint(game,bot);
    if(botTryRepair(game,bot,profile,actions))return;
    if(point)moveBotTowards(game,bot,point,profile,actions,60,SABOTAGE_DEFS[game.sabotage.type]?.critical?1.5:1.25);
    if(botReportIfSeen(game,bot,profile,actions))return;
    botTryRepair(game,bot,profile,actions);
    return;
  }
  if(role?.team==="evil"){
    if(botTryEliminate(game,bot,profile,actions)){
      // Fuite prudente : passage secret si une bouche est proche et peu de témoins, sinon fausse tâche lointaine.
      const witnesses=otherAlive(game,bot).filter(p=>dist(bot,p)<240).length;
      const vent=ventPoints(game).filter(v=>dist(bot,v)<=95)[0];
      if(vent&&witnesses<=1&&Math.random()<0.35+profile.skill*0.5){
        try{
          useVent(game,bot.id,"enter");
          const far=[...vent.links].sort((a,b)=>{
            const va=ventPoints(game).find(v=>v.id===a),vb=ventPoints(game).find(v=>v.id===b);
            return dist(bot,vb)-dist(bot,va);
          })[0];
          bot.botVentDest=far||null;
          actions.push({type:"vent-enter",botId:bot.id,ventId:vent.id});
          return;
        }catch{/* passage en recharge */}
      }
      const fake=botFakeTaskPoint(game,bot,true);
      moveBotTowards(game,bot,fake,profile,actions,40,1.4);
      return;
    }
    botTryPower(game,bot,profile,actions);
    if(!game.sabotage&&game.turn>=2&&Math.random()<(profile.divine?0.5:profile.cheat?0.32:profile.skill*0.08)){
      try{
        const type=pick(["electricite","electricite","portes","communications","reacteur","cantine","electricite","portes"]);
        startSabotage(game,bot.id,type);
        actions.push({type:"sabotage",botId:bot.id,sabotageType:type});
      }catch{/* sabotage déjà en cours */}
    }
    const candidates=botKillCandidates(game,bot);
    const nearBody=game.bodies.some(b=>!b.reported&&Number.isFinite(b.x)&&dist(bot,b)<=profile.perception);
    if(nearBody||!candidates.length){
      // Faire semblant de faire une tâche (loin du corps si on vient d'en croiser un).
      const fake=botFakeTaskPoint(game,bot,nearBody);
      moveBotTowards(game,bot,fake,profile,actions,40);
    }else{
      let target;
      if(profile.skill>=0.72){
        // Préférer une cible isolée.
        const isolation=p=>otherAlive(game,bot).filter(o=>o.id!==p.id&&dist(o,p)<210).length;
        target=[...candidates].sort((a,b)=>(dist(bot,a)+(isolation(a)?90:0))-(dist(bot,b)+(isolation(b)?90:0)))[0];
      }else{
        const sorted=[...candidates].sort((a,b)=>dist(bot,a)-dist(bot,b));
        target=profile.skill<0.6&&sorted.length>1&&Math.random()<0.4?pick(sorted.slice(0,3)):sorted[0];
      }
      moveBotTowards(game,bot,target,profile,actions,botKillRange(bot,role)*0.72);
    }
    if(game.status!=="playing"||game.meeting)return;
    if(botReportIfSeen(game,bot,profile,actions))return;
    botTryEliminate(game,bot,profile,actions);
    return;
  }
  if(role?.team==="good"){
    if(role?.role==="Shérif"){
      const suspects=botKillCandidates(game,bot);
      if(suspects.length){
        if(botTryEliminate(game,bot,profile,actions))return;
        const target=nearestOf(bot,suspects);
        moveBotTowards(game,bot,target,profile,actions,90);
        if(botReportIfSeen(game,bot,profile,actions))return;
        botTryEliminate(game,bot,profile,actions);
        return;
      }
    }
    if(botTryConsole(game,bot,profile,actions))return;
    if(botTryCompleteTask(game,bot,profile,actions))return;
    const powerTried=botTryPower(game,bot,profile,actions);
    const task=botNearestTask(game,bot);
    if(task&&Number.isFinite(task.x)){
      // L'Ingénieur prend le passage technique s'il le rapproche vraiment de sa tâche.
      if(role?.role==="Ingénieur"&&dist(bot,task)>480&&(bot.powerReadyAt||0)<=now()&&Math.random()<profile.skill){
        const destination=[...gameMap(game).vents].sort((a,b)=>dist(bot,b)-dist(bot,a))[0];
        if(dist(destination,task)<dist(bot,task)-120){
          try{
            useRolePower(game,bot.id,"vent");
            actions.push({type:"power",botId:bot.id,power:"vent",targetId:null});
          }catch{/* recharge en cours */}
        }
      }
      moveBotTowards(game,bot,task,profile,actions,40,tensionLevel(game).level>=2?1.3:1);
      if(game.status!=="playing"||game.meeting)return;
      if(botReportIfSeen(game,bot,profile,actions))return;
      if(botTryCompleteTask(game,bot,profile,actions))return;
      if(!powerTried)botTryPower(game,bot,profile,actions);
    }else if(task){
      botTryCompleteTask(game,bot,profile,actions);
    }else{
      botWander(game,bot,profile,actions);
      botReportIfSeen(game,bot,profile,actions);
    }
    return;
  }
  // Neutres : chacun suit son objectif.
  if(role?.role==="Voleur"){
    if(botKillCandidates(game,bot).length){
      if(botTryEliminate(game,bot,profile,actions))return;
      const target=nearestOf(bot,botKillCandidates(game,bot));
      if(target)moveBotTowards(game,bot,target,profile,actions,botKillRange(bot,role)*0.72);
      botTryEliminate(game,bot,profile,actions);
      return;
    }
    if(botTryPower(game,bot,profile,actions))return;
    const target=nearestOf(bot,otherAlive(game,bot));
    if(target)moveBotTowards(game,bot,target,profile,actions,100);
    if(botReportIfSeen(game,bot,profile,actions))return;
    botTryPower(game,bot,profile,actions);
    return;
  }
  if(["Pélican","Death Note"].includes(role?.role)){
    if(botTryEliminate(game,bot,profile,actions))return;
    const target=nearestOf(bot,botKillCandidates(game,bot));
    if(target)moveBotTowards(game,bot,target,profile,actions,botKillRange(bot,role)*0.72);
    if(botReportIfSeen(game,bot,profile,actions))return;
    botTryEliminate(game,bot,profile,actions);
    return;
  }
  if(role?.role==="Dodo"){
    // Le Dodo traîne près des autres pour avoir l'air suspect.
    const target=nearestOf(bot,otherAlive(game,bot));
    if(target&&Math.random()<0.75)moveBotTowards(game,bot,target,profile,actions,130);
    else botWander(game,bot,profile,actions);
    botReportIfSeen(game,bot,profile,actions);
    return;
  }
  botWander(game,bot,profile,actions);
  botReportIfSeen(game,bot,profile,actions);
}
export function botTurn(game){
  if(game.status!=="playing")return [];
  const actions=[];
  // Anti-blocage de rythme : si rien ne bouge depuis longtemps (aucune tâche,
  // aucune élimination, aucune réunion), un bot convoque une réunion pour
  // relancer la partie au lieu de laisser tout le monde tourner en rond.
  const progressKey=game.taskProgress+":"+game.players.filter(p=>p.alive).length+":"+(game.lastMeetingResult?.id||"");
  if(game.progressKey!==progressKey){game.progressKey=progressKey;game.lastProgressTurn=game.turn||0;}
  if(!game.meeting&&(game.turn||0)-(game.lastProgressTurn||0)>=48){
    const caller=game.players.find(p=>p.isBot&&p.alive&&game.roles[p.id]?.team==="good")
      ||game.players.find(p=>p.isBot&&p.alive);
    if(caller){
      try{
        game.emergencyUsed??={};
        game.emergencyUsed[caller.id]=Math.max(0,(game.emergencyUsed[caller.id]||1)-1);
        startMeeting(game,caller.id,"emergency");
        actions.push({type:"stall-meeting",botId:caller.id,stallBreaker:true});
        game.lastProgressTurn=game.turn||0;
      }catch{/* réunion impossible : on réessaiera plus tard */}
    }
  }
  // Expirations : sabotage non réparé = victoire des méchants, réunion terminée = résultat du vote.
  if(game.sabotage&&now()>game.sabotage.endsAt){
    if(SABOTAGE_DEFS[game.sabotage.type]?.critical){
      game.status="finished";game.winner="evil";
      event(game,"win",{winner:"evil",reason:"sabotage"});
      actions.push({type:"sabotage-expired"});
    }else{
      clearSabotage(game,"expired");
      actions.push({type:"sabotage-ended"});
    }
  }
  if(game.status==="playing"&&game.meeting&&now()>game.meeting.endsAt){
    resolveMeeting(game);
    actions.push({type:"meeting-result"});
  }
  if(game.status==="playing"&&game.meeting){
    botChatTurn(game,actions);
    botVotes(game,actions);
  }else if(game.status==="playing"){
    // Urgence de bot éventuelle : rare, une seule par partie, vraie raison requise.
    botEmergencyTurn(game,actions);
    for(const bot of game.players.filter(p=>p.isBot&&(p.alive||game.roles[p.id]?.team==="good"))){
      if(game.status!=="playing"||game.meeting)break;
      try{botAct(game,bot,actions);}
      catch(error){actions.push({type:"error",botId:bot.id,message:error.message});}
    }
    // Un corps signalé pendant le tour ouvre la réunion : les bots parlent et votent.
    if(game.status==="playing"&&game.meeting){botChatTurn(game,actions);botVotes(game,actions);}
  }
  if(game.status==="playing"&&!game.meeting){
    if(!checkTaskWin(game)){
      const alivePlayers=game.players.filter(p=>p.alive),evilAlive=alivePlayers.filter(p=>game.roles[p.id]?.team==="evil").length;
      if(!evilAlive||evilAlive>=alivePlayers.length-evilAlive){game.status="finished";game.winner=evilAlive?"evil":"good";event(game,"win",{winner:game.winner});}
    }
  }
  game.turn++;event(game,"bot-turn",{actions});return actions;
}
