// Moteur autoritaire de partie CAT KILLEUR. Les décisions importantes sont validées par le serveur.
import { randomUUID } from "node:crypto";

export const ROLE_CATALOG = Object.freeze({
  good:["Équipier","Détective","Médecin","Ingénieur","Juge","Shérif","Scientifique","Protecteur","Infirmier"],
  evil:["Tueur classique","Métamorphe","Ninja","Sniper","Hologramme"],
  neutral:["Dodo","Pélican","Mentaliste","Death Note","Voleur"]
});
const TASKS = Object.freeze([
  {id:"classer-livres",name:"Classer les livres",room:"Bibliothèque",reward:1},
  {id:"reparer-lumiere",name:"Réparer la lumière",room:"Couloir",reward:1},
  {id:"ranger-cantine",name:"Ranger la cantine",room:"Cantine",reward:1},
  {id:"arroser-plantes",name:"Arroser les plantes",room:"Cour",reward:1},
  {id:"nettoyer-aquarium",name:"Nettoyer l'aquarium",room:"Salle humide",reward:1},
  {id:"trier-cahiers",name:"Trier les cahiers",room:"Salle 1",reward:1},
  {id:"reparer-horloge",name:"Régler l'horloge",room:"Salle 2",reward:1},
  {id:"ranger-cartons",name:"Ranger les cartons",room:"Réserve",reward:1}
]);
const EVIL_BY_COUNT = [[6,1],[10,2],[15,3],[20,4]];
const now = () => Date.now();
const pick = values => values[Math.floor(Math.random()*values.length)];
const shuffle = values => [...values].sort(()=>Math.random()-.5);

export function createGame(room) {
  if (!room || room.players.length < 4) throw new Error("Il faut au moins 4 joueurs pour commencer.");
  if (room.players.some(p=>!p.ready && !p.isBot)) throw new Error("Tous les joueurs humains doivent être prêts.");
  const humans=room.players.filter(p=>!p.isBot);
  const playerCount=room.players.length;
  const evilCount=EVIL_BY_COUNT.find(([limit])=>playerCount<=limit)?.[1]??4;
  const neutralCount=playerCount>=8?Math.min(1,Math.floor((playerCount-6)/5)):0;
  const shuffled=shuffle(room.players);
  const evil=shuffled.slice(0,evilCount);
  const neutral=shuffled.slice(evilCount,evilCount+neutralCount);
  const good=shuffled.slice(evilCount+neutralCount);
  const roleFor=(player,team)=> {
    if(team==="evil") return pick(ROLE_CATALOG.evil);
    if(team==="neutral") return pick(ROLE_CATALOG.neutral);
    return pick(ROLE_CATALOG.good);
  };
  const roles={};
  for(const p of evil)roles[p.id]={role:roleFor(p,"evil"),team:"evil"};
  for(const p of neutral)roles[p.id]={role:roleFor(p,"neutral"),team:"neutral"};
  for(const p of good)roles[p.id]={role:roleFor(p,"good"),team:"good"};
  // Les rôles à conditions sont attribués seulement si leurs conditions sont remplies.
  const realHumans=humans.length;
  for(const p of room.players){if(roles[p.id].role==="Mentaliste"&&realHumans<=5)roles[p.id]={role:"Équipier",team:"good"};}
  const taskCount=6;
  const assignments={};
  for(const p of good){assignments[p.id]=shuffle(TASKS).slice(0,taskCount).map(t=>({...t,completed:false}));}
  return {
    id:randomUUID(),roomCode:room.code,map:room.map,status:"playing",startedAt:now(),
    players:room.players.map(p=>({id:p.id,nickname:p.nickname,accountId:p.accountId||null,isBot:!!p.isBot,difficulty:p.difficulty||"normal",alive:true,lives:2,x:Math.round(100+Math.random()*800),y:Math.round(100+Math.random()*500),lastActionAt:now()})),
    roles, tasks:assignments, taskProgress:0, totalTasks:good.length*taskCount,
    bodies:[], holograms:[], judgePowerUsed:{}, meeting:null, sabotage:null, events:[], winner:null, turn:0
  };
}
export function publicGame(game,viewerId) {
  const viewerRole=game.roles[viewerId];
  return {
    id:game.id,roomCode:game.roomCode,map:game.map,status:game.status,
    players:game.players.filter(p=>p.id===viewerId||!(p.invisibleUntil>now())).map(p=>({id:p.id,nickname:p.disguiseUntil>now()&&p.disguiseName?p.disguiseName:p.nickname,isBot:p.isBot,alive:p.alive,x:p.x,y:p.y,disguised:!!(p.disguiseUntil>now())})),
    yourRole:viewerRole?{...viewerRole}:null,
    yourTasks:game.tasks[viewerId]||[],yourStolenRole:game.players.find(p=>p.id===viewerId)?.stolenUntil>now()?game.players.find(p=>p.id===viewerId)?.stolenRole:null,yourGuessesUsed:game.players.find(p=>p.id===viewerId)?.guessesUsed||0,yourGuessMistakes:game.players.find(p=>p.id===viewerId)?.guessMistakes||0,yourLives:game.players.find(p=>p.id===viewerId)?.lives??null,killCooldownEndsAt:game.players.find(p=>p.id===viewerId)?.killReadyAt||0,yourPowerCooldownEndsAt:game.players.find(p=>p.id===viewerId)?.powerReadyAt||0,taskProgress:game.taskProgress,totalTasks:game.totalTasks,
    bodies:game.bodies.map(b=>({id:b.id,reported:b.reported})),holograms:(game.holograms||[]).filter(h=>h.expiresAt>now()).map(h=>({id:h.id,x:h.x,y:h.y,ownerId:h.ownerId,path:h.path,createdAt:h.createdAt,expiresAt:h.expiresAt})),
    meeting:game.meeting?{id:game.meeting.id,endsAt:game.meeting.endsAt,submitted:Object.keys(game.meeting.votes).length}:null,
    sabotage:game.sabotage?{type:game.sabotage.type,endsAt:game.sabotage.endsAt,repaired:game.sabotage.repaired}:null,
    winner:game.winner
  };
}
function alive(game,id){return game.players.find(p=>p.id===id&&p.alive);}
function event(game,type,data={}){game.events.push({id:randomUUID(),type,at:now(),...data});if(game.events.length>80)game.events.shift();}
export function movePlayer(game,playerId,x,y){
  const player=alive(game,playerId);if(game.status!=="playing"||!player)throw new Error("Déplacement impossible.");
  if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||x>1000||y<0||y>700)throw new Error("Position invalide.");
  if(Math.hypot(x-player.x,y-player.y)>115)throw new Error("Déplacement trop rapide.");
  if(now()-(player.lastMoveAt||0)<70)throw new Error("Déplacement trop rapide.");player.x=x;player.y=y;player.lastActionAt=now();player.lastMoveAt=now();event(game,"move",{playerId,x,y});return player;
}
export function completeTask(game,playerId,taskId){
  const player=alive(game,playerId);const role=game.roles[playerId];
  if(game.status!=="playing"||!player||role?.team!=="good")throw new Error("Seuls les joueurs de l'équipe des gentils peuvent accomplir les tâches.");
  const task=game.tasks[playerId]?.find(t=>t.id===taskId);if(!task)throw new Error("Tâche introuvable.");
  if(task.completed)throw new Error("Cette tâche est déjà terminée.");
  task.completed=true;game.taskProgress++;event(game,"task",{playerId,taskId});
  if(game.taskProgress>=game.totalTasks){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}
  return {task,taskProgress:game.taskProgress,totalTasks:game.totalTasks};
}
export function eliminatePlayer(game,playerId,targetId){
  const attacker=alive(game,playerId),target=alive(game,targetId);
  if(game.status!=="playing"||!attacker||!target||playerId===targetId)throw new Error("Élimination indisponible.");
  const attackerRole=game.roles[playerId];
  const isSheriff=attackerRole?.role==="Shérif"&&attackerRole?.team==="good";
  const nowAt=now();
  const neutralAttacker=attackerRole?.team==="neutral"&&["Pélican","Death Note"].includes(attackerRole?.role);
  const thiefAttacker=attackerRole?.role==="Voleur"&&attacker.stolenUntil>nowAt&&["Tueur classique","Métamorphe","Ninja","Sniper"].includes(player.stolenRole);
  if(attackerRole?.team!=="evil"&&!isSheriff&&!neutralAttacker&&!thiefAttacker)throw new Error("Ton rôle ne permet pas cette élimination.");
  if(game.meeting)throw new Error("Attends la fin du vote.");
  if(attackerRole?.team==="evil"&&game.roles[targetId]?.team==="evil")throw new Error("Tu ne peux pas éliminer un allié.");
  if(attackerRole?.team==="evil"&&game.roles[targetId]?.team==="evil")throw new Error("Tu ne peux pas éliminer un allié.");
  if((attacker.killReadyAt||0)>nowAt)throw new Error("Action indisponible : attends la fin du délai.");
  const distance=Math.hypot(attacker.x-target.x,attacker.y-target.y);
  const rangeRole=attackerRole?.role==="Voleur"&&attacker.stolenUntil>nowAt?attacker.stolenRole:attackerRole?.role;
  const range=["Sniper","Death Note","Pélican"].includes(rangeRole)?300:125;
  if(distance>range)throw new Error("Ce joueur est trop loin.");
  if((target.protectedUntil||0)>nowAt)throw new Error("Ce joueur est protégé pour le moment.");
  if(isSheriff&&game.roles[targetId]?.team!=="evil"){
    attacker.alive=false;
    attacker.killReadyAt=nowAt+25000;
    const body={id:randomUUID(),playerId:attacker.id,reported:false};
    game.bodies.push(body);
    event(game,"sheriff-mistake",{playerId,targetId,bodyId:body.id});
    const living=game.players.filter(p=>p.alive),evilCount=living.filter(p=>game.roles[p.id]?.team==="evil").length;
    if(!evilCount){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}
    else if(evilCount>=living.length-evilCount){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}
    return {bodyId:body.id,sheriffMistake:true,cooldownEndsAt:attacker.killReadyAt};
  }
  if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=(target.lives??2)-1;target.protectedUntil=nowAt+1500;attacker.killReadyAt=nowAt+25000;event(game,"pelican-life",{playerId:attacker.id,targetId:target.id,lives:target.lives});return {pelicanLife:true,lives:target.lives,cooldownEndsAt:attacker.killReadyAt};}
  target.alive=false;
  const pelican=attackerRole?.role==="Pélican";
  const body=pelican?null:{id:randomUUID(),playerId:target.id,reported:false};
  if(body)game.bodies.push(body);
  attacker.killReadyAt=nowAt+(attackerRole?.role==="Voleur"?0:attackerRole?.role==="Death Note"?90000:pelican?20000:25000);
  event(game,pelican?"pelican-devour":isSheriff?"sheriff-shot":"elimination",{playerId,targetId:target.id,bodyId:body?.id||null});
  const living=game.players.filter(p=>p.alive);
  const evilCount=living.filter(p=>game.roles[p.id]?.team==="evil").length;
  if(pelican&&living.length===1){game.status="finished";game.winner="neutral";event(game,"win",{winner:"neutral",role:"Pélican"});}
  else if(!evilCount){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}
  else if(evilCount>=living.length-evilCount){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}
  return {bodyId:body?.id||null,cooldownEndsAt:attacker.killReadyAt};
}
export function useRolePower(game,playerId,power,targetId,guessRole){
  const player=alive(game,playerId);
  if(game.status!=="playing"||!player||game.meeting)throw new Error("Pouvoir indisponible.");
  const baseRole=game.roles[playerId]?.role,nowAt=now();
  const role=baseRole==="Voleur"&&player.stolenUntil>nowAt?player.stolenRole:baseRole;
  const noCooldown=["Mentaliste","Voleur"].includes(role);
  if(!noCooldown&&(player.powerReadyAt||0)>nowAt)throw new Error("Ton pouvoir n'est pas encore rechargé.");
  const target=["hologram","vent","vanish","disguise"].includes(power)?player:targetId==="self"?player:alive(game,targetId);
  if(["protect","inspect","diagnostic","trace","guess","steal"].includes(power)&&!target)throw new Error("Cible indisponible.");
  const distance=target?Math.hypot(player.x-target.x,player.y-target.y):0;
  if(power==="protect"){
    if(!["Médecin","Protecteur"].includes(role))throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    target.protectedUntil=nowAt+20000;player.powerReadyAt=nowAt+60000;event(game,"protection",{playerId,targetId:target.id,until:target.protectedUntil});
    return {type:"protect",target:target.nickname,endsAt:target.protectedUntil,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="inspect"){
    if(role!=="Détective")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    player.powerReadyAt=nowAt+35000;event(game,"inspection",{playerId,targetId:target.id});
    return {type:"inspect",target:target.nickname,team:game.roles[target.id]?.team||"unknown",cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="diagnostic"){
    if(role!=="Infirmier")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>220)throw new Error("La cible est trop loin.");
    const recent=game.events.filter(item=>item.at>=nowAt-60000&&item.targetId===target.id);
    const labels={protection:"a reçu une protection",inspection:"a été inspecté",elimination:"a été impliqué dans une élimination","sheriff-shot":"a été visé par le Shérif"};
    const activity=[...new Set(recent.map(item=>labels[item.type]).filter(Boolean))];
    player.powerReadyAt=nowAt+45000;event(game,"diagnostic",{playerId,targetId:target.id});
    return {type:"diagnostic",target:target.nickname,activity:activity.length?activity:["aucun événement particulier détecté"],cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="hologram"){
    if(role!=="Hologramme")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const angle=Math.random()*Math.PI*2,dx=Math.cos(angle)*100,dy=Math.sin(angle)*100;
    const hologram={id:randomUUID(),ownerId:player.id,x:player.x,y:player.y,path:[{x:player.x,y:player.y},{x:Math.max(0,Math.min(1000,player.x+dx)),y:Math.max(0,Math.min(700,player.y+dy))},{x:Math.max(0,Math.min(1000,player.x+dx*1.35)),y:Math.max(0,Math.min(700,player.y+dy*1.35))}],createdAt:nowAt,expiresAt:nowAt+9000};
    game.holograms??=[];game.holograms.push(hologram);player.powerReadyAt=nowAt+60000;event(game,"hologram",{playerId,hologramId:hologram.id});
    return {type:"hologram",expiresAt:hologram.expiresAt,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="vent"){
    if(role!=="Ingénieur")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const destinations=[{x:140,y:120},{x:850,y:120},{x:140,y:580},{x:850,y:580},{x:500,y:350}];
    const dest=destinations.reduce((best,p)=>Math.hypot(p.x-player.x,p.y-player.y)>Math.hypot(best.x-player.x,best.y-player.y)?p:best,destinations[0]);
    player.x=dest.x;player.y=dest.y;player.powerReadyAt=nowAt+45000;event(game,"vent",{playerId,x:dest.x,y:dest.y});return {type:"vent",cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="trace"){
    if(role!=="Scientifique")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>350)throw new Error("La cible est trop loin.");
    const moves=game.events.filter(item=>item.type==="move"&&item.playerId===target.id&&item.at>=nowAt-30000),last=moves[moves.length-1];
    player.powerReadyAt=nowAt+45000;event(game,"trace",{playerId,targetId:target.id});
    return {type:"trace",target:target.nickname,lastPosition:last?{x:last.x,y:last.y}:{x:target.x,y:target.y},cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="disguise"){
    if(role!=="Métamorphe")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const others=game.players.filter(p=>p.alive&&p.id!==playerId);if(!others.length)throw new Error("Aucun déguisement disponible.");
    player.disguiseName=pick(others).nickname;player.disguiseUntil=nowAt+15000;player.powerReadyAt=nowAt+50000;event(game,"disguise",{playerId,until:player.disguiseUntil});
    return {type:"disguise",duration:15000,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="vanish"){
    if(role!=="Ninja")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    player.invisibleUntil=nowAt+8000;player.powerReadyAt=nowAt+45000;event(game,"vanish",{playerId,until:player.invisibleUntil});return {type:"vanish",duration:8000,cooldownEndsAt:player.powerReadyAt};
  }
  if(power==="arrow"){
    if(role!=="Sniper")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    const candidates=game.players.filter(p=>p.alive&&p.id!==playerId&&(game.roles[playerId]?.team!=="evil"||game.roles[p.id]?.team!=="evil"));if(!candidates.length)throw new Error("Aucune cible disponible.");
    const chosen=pick(candidates);event(game,"arrow",{playerId,targetId:chosen.id});return {type:"arrow",targetId:chosen.id,target:chosen.nickname};
  }
  if(power==="guess"){
    if(role!=="Mentaliste")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>250)throw new Error("La cible est trop loin.");
    if(!Object.values(ROLE_CATALOG).flat().includes(guessRole))throw new Error("Rôle proposé invalide.");
    player.guessesUsed=(player.guessesUsed||0)+1;const correct=game.roles[target.id]?.role===guessRole;
    if(!correct){player.guessMistakes=(player.guessMistakes||0)+1;if(player.guessMistakes>=2){player.alive=false;event(game,"mentalist-failed",{playerId,targetId:target.id});}}
    else{if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=1;}else target.alive=false;event(game,"mentalist-correct",{playerId,targetId:target.id});const living=game.players.filter(p=>p.alive),evilAlive=living.filter(p=>game.roles[p.id]?.team==="evil").length;if(!evilAlive){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}else if(evilAlive>=living.length-evilAlive){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}}
    event(game,"mentalist-guess",{playerId,targetId:target.id,correct,guessRole});
    if(player.guessesUsed>=3&&player.alive)player.guessesUsed=0;
    if(!player.alive){const living=game.players.filter(p=>p.alive),evilAlive=living.filter(p=>game.roles[p.id]?.team==="evil").length;if(!evilAlive){game.status="finished";game.winner="good";event(game,"win",{winner:"good"});}else if(evilAlive>=living.length-evilAlive){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil"});}}
    return {type:"guess",correct,remainingMistakes:Math.max(0,2-(player.guessMistakes||0)),guessesLeft:Math.max(0,3-(player.guessesUsed||0)),target:target.nickname};
  }
  if(power==="steal"){
    if(baseRole!=="Voleur")throw new Error("Ce rôle ne possède pas ce pouvoir.");
    if(distance>180)throw new Error("La cible est trop loin.");
    const stolen=game.roles[target.id]?.role;player.stolenRole=stolen;player.stolenUntil=nowAt+30000;event(game,"steal",{playerId,targetId:target.id,stolenRole:stolen});
    return {type:"steal",target:target.nickname,stolenRole:stolen,expiresAt:player.stolenUntil};
  }
  throw new Error("Pouvoir inconnu.");
}
export function startSabotage(game,playerId,type){
  const player=alive(game,playerId);if(game.status!=="playing"||game.sabotage||game.roles[playerId]?.team!=="evil")throw new Error("Sabotage indisponible.");
  if(!["cantine","electricite"].includes(type))throw new Error("Sabotage inconnu.");
  game.sabotage={type,startedAt:now(),endsAt:now()+90000,repaired:false};event(game,"sabotage",{type});
  return game.sabotage;
}
export function repairSabotage(game,playerId){
  if(game.status!=="playing"||!alive(game,playerId)||game.roles[playerId]?.team==="evil"||!game.sabotage)throw new Error("Aucun sabotage à réparer.");
  game.sabotage.repaired=true;game.sabotage=null;event(game,"sabotage-repaired",{playerId});return true;
}
export function reportBody(game,playerId,bodyId){
  if(game.status!=="playing"||!alive(game,playerId))throw new Error("Signalement impossible.");
  const body=game.bodies.find(b=>b.id===bodyId&&!b.reported);if(!body)throw new Error("Signalement introuvable.");
  body.reported=true;game.meeting={id:randomUUID(),startedAt:now(),endsAt:now()+45000,votes:{},skip:[]};event(game,"meeting",{bodyId});return game.meeting;
}
export function vote(game,playerId,targetId){
  const player=alive(game,playerId);if(!player||!game.meeting||now()>game.meeting.endsAt)throw new Error("Vote indisponible.");
  const target=targetId==="skip"?"skip":game.players.find(p=>p.id===targetId&&p.alive)?.id;if(!target)throw new Error("Cible de vote invalide.");
  if(game.meeting.votes[playerId])throw new Error("Tu as déjà voté.");
  const isJudge=game.roles[playerId]?.role==="Juge"&&!game.judgePowerUsed?.[playerId];
  const weight=isJudge?2:1;
  if(isJudge){game.judgePowerUsed??={};game.judgePowerUsed[playerId]=true;}
  game.meeting.votes[playerId]={target,weight};event(game,"vote",{playerId,target,weight});
  if(Object.keys(game.meeting.votes).length>=game.players.filter(p=>p.alive).length)resolveMeeting(game);
  return game.meeting;
}
export function resolveMeeting(game){
  if(!game.meeting)return null;
  const totals={};for(const vote of Object.values(game.meeting.votes))totals[vote.target]=(totals[vote.target]||0)+vote.weight;
  const sorted=Object.entries(totals).sort((a,b)=>b[1]-a[1]);
  if(sorted.length&&(!sorted[1]||sorted[0][1]>sorted[1][1])&&sorted[0][0]!=="skip"){
    const target=game.players.find(p=>p.id===sorted[0][0]);if(target){if(game.roles[target.id]?.role==="Dodo"&&game.roles[target.id]?.team==="neutral"){game.status="finished";game.winner="neutral";event(game,"win",{winner:"neutral",role:"Dodo"});}else if(game.roles[target.id]?.role==="Pélican"&&(target.lives??2)>1){target.lives=1;}else target.alive=false;}
  }
  game.meeting=null;event(game,"meeting-result",{totals});
  const alivePlayers=game.players.filter(p=>p.alive);
  const evilAlive=alivePlayers.filter(p=>game.roles[p.id]?.team==="evil").length;
  if(game.status!=="finished"){if(alivePlayers.length===1&&game.roles[alivePlayers[0].id]?.role==="Pélican"){game.status="finished";game.winner="neutral";event(game,"win",{winner:"neutral",role:"Pélican"});}
  else if(!evilAlive){game.status="finished";game.winner="good";}
  else if(evilAlive>=alivePlayers.length-evilAlive){game.status="finished";game.winner="evil";}}
  return totals;
}
export function botTurn(game){
  if(game.status!=="playing")return [];
  const actions=[];
  for(const bot of game.players.filter(p=>p.isBot&&p.alive)){
    const role=game.roles[bot.id];const targets=game.players.filter(p=>p.alive&&p.id!==bot.id);
    const skill={facile:0.35,normal:0.55,difficile:0.72,impossible:0.86,demon:0.95}[bot.difficulty]??0.55;
    if(role?.team==="evil"&&targets.length>1&&Math.random()<skill*0.32){
      const candidates=targets.filter(target=>game.roles[target.id]?.team!=="evil");
      if(candidates.length){const target=pick(candidates);target.alive=false;const body={id:randomUUID(),reported:false};game.bodies.push(body);actions.push({type:"elimination",botId:bot.id,bodyId:body.id});}
    }else if(role?.team==="good"&&Math.random()<skill){
      const task=game.tasks[bot.id]?.find(t=>!t.completed);if(task){task.completed=true;game.taskProgress++;actions.push({type:"task",botId:bot.id,taskId:task.id});}
    }
    const dx=(Math.random()-.5)*60,dy=(Math.random()-.5)*60;bot.x=Math.max(0,Math.min(1000,bot.x+dx));bot.y=Math.max(0,Math.min(700,bot.y+dy));
  }
  if(game.sabotage&&now()>game.sabotage.endsAt){game.status="finished";game.winner="evil";event(game,"win",{winner:"evil",reason:"sabotage"});}
  if(game.status==="playing"&&game.taskProgress>=game.totalTasks){game.status="finished";game.winner="good";}
  const alivePlayers=game.players.filter(p=>p.alive),evilAlive=alivePlayers.filter(p=>game.roles[p.id]?.team==="evil").length;
  if(game.status==="playing"&&(!evilAlive||evilAlive>=alivePlayers.length-evilAlive)){game.status="finished";game.winner=evilAlive?"evil":"good";}
  game.turn++;event(game,"bot-turn",{actions});return actions;
}
