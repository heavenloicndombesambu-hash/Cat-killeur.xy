import assert from "node:assert/strict";
import test from "node:test";
import {createGame,publicGame,movePlayer,completeTask,startTask,eliminatePlayer,useRolePower,startSabotage,repairSabotage,reportBody,callEmergencyMeeting,sendMeetingMessage,vote,resolveMeeting,botTurn,MAP_OBSTACLES,normalizeRoomSettings,ALL_ROLES,CLASSIC_ROLES} from "../server/game-engine.js";

function completeWithMiniGame(game,player,task){
 const started=startTask(game,player.id,task.id);
 const attempt=game.taskAttempts[player.id];
 attempt.startedAt=Date.now()-2500;
 const sol=attempt.solution,type=attempt.challenge.type;
 const proof={attemptId:started.attemptId};
 if(type==="fils")proof.sequence=sol.sequence;
 else if(type==="jauge")proof.heldMs=2000;
 else if(type==="code")proof.code=sol.code;
 else if(type==="tri")proof.placements=sol.placements;
 else if(type==="nettoyage")proof.cleaned=sol.cleaned;
 else if(type==="memoire")proof.sequence=sol.sequence;
 else if(type==="scan")proof.heldMs=2400;
 else if(type==="antenne")proof.value=sol.target;
 else proof.states=sol.states;
 return completeTask(game,player.id,task.id,proof);
}
function room(){return{code:"ABC234",map:"École abandonnée",players:Array.from({length:6},(_,i)=>({id:"p"+i,nickname:"Joueur"+i,isBot:i>=4,ready:true,difficulty:"normal"}))};}
test("création de partie attribue un rôle secret et des tâches",()=>{
 const game=createGame(room());
 assert.equal(game.status,"playing");assert.equal(game.players.length,6);
 for(const p of game.players){assert.ok(["good","evil","neutral"].includes(game.roles[p.id].team));}
 const view=publicGame(game,"p0");assert.ok(view.yourRole);assert.ok(Array.isArray(view.yourTasks));
 assert.equal(JSON.stringify(view).includes("tokenHash"),false);
});
test("déplacement et tâches sont validés par le serveur",()=>{
 const game=createGame(room()),p=game.players[0];
 assert.throws(()=>movePlayer(game,p.id,9999,9999),/Position invalide/);
 p.x=300;p.y=300;p.lastMoveAt=0;
 movePlayer(game,p.id,320,310);
 const good=game.players.find(x=>game.roles[x.id].team==="good");
 if(good){const task=game.tasks[good.id][0];good.x=task.x;good.y=task.y;assert.equal(completeWithMiniGame(game,good,task).task.completed,true);assert.throws(()=>completeTask(game,good.id,task.id),/déjà terminée/);}
});
test("un méchant peut éliminer une cible proche avec un délai",()=>{
 const game=createGame(room());
 const attacker=game.players.find(p=>game.roles[p.id].team==="evil");
 const target=game.players.find(p=>p.id!==attacker.id&&game.roles[p.id].team!=="evil");
 attacker.x=300;attacker.y=300;target.x=330;target.y=300;attacker.killReadyAt=0;
 const result=eliminatePlayer(game,attacker.id,target.id);
 assert.equal(game.players.find(p=>p.id===target.id).alive,false);
 assert.ok(game.bodies.some(body=>body.id===result.bodyId));
 const body=game.bodies.find(b=>b.id===result.bodyId);
 assert.equal(body.x,330);assert.equal(body.y,300);
 const publicBody=publicGame(game,attacker.id).bodies.find(b=>b.id===result.bodyId);
 assert.equal(publicBody.x,330);assert.equal(publicBody.y,300);
 assert.throws(()=>eliminatePlayer(game,attacker.id,game.players.find(p=>p.id!==attacker.id&&p.alive).id),/délai/);
});
test("un gentil ne peut pas éliminer un autre joueur",()=>{
 const game=createGame(room());
 const good=game.players.find(p=>game.roles[p.id].team==="good");
 game.roles[good.id]={role:"Équipier",team:"good"};
 const target=game.players.find(p=>p.id!==good.id&&p.alive);
 assert.throws(()=>eliminatePlayer(game,good.id,target.id),/Ton rôle/);
});
test("le Médecin peut protéger un joueur et empêcher une élimination",()=>{
 const game=createGame(room());
 const doctor=game.players[0],target=game.players[1],attacker=game.players[2];
 game.roles[doctor.id]={role:"Médecin",team:"good"};
 game.roles[target.id]={role:"Équipier",team:"good"};
 game.roles[attacker.id]={role:"Tueur classique",team:"evil"};
 doctor.x=300;doctor.y=300;target.x=320;target.y=300;attacker.x=330;attacker.y=300;attacker.killReadyAt=0;
 const protection=useRolePower(game,doctor.id,"protect",target.id);
 assert.equal(protection.type,"protect");
 assert.throws(()=>eliminatePlayer(game,attacker.id,target.id),/protégé/);
});
test("le Détective inspecte une cible proche sans révéler son rôle exact",()=>{
 const game=createGame(room());
 const detective=game.players[0],target=game.players[1];
 game.roles[detective.id]={role:"Détective",team:"good"};
 game.roles[target.id]={role:"Métamorphe",team:"evil"};
 detective.x=300;detective.y=300;target.x=340;target.y=300;
 const result=useRolePower(game,detective.id,"inspect",target.id);
 assert.equal(result.team,"evil");
 assert.equal(result.role,undefined);
 assert.throws(()=>useRolePower(game,detective.id,"inspect",target.id),/rechargé/);
});
test("un rôle sans pouvoir ne peut pas protéger",()=>{
 const game=createGame(room());
 const player=game.players[0],target=game.players[1];
 game.roles[player.id]={role:"Équipier",team:"good"};
 assert.throws(()=>useRolePower(game,player.id,"protect",target.id),/ne possède pas/);
});
test("sabotage peut être réparé par un joueur non malveillant",()=>{
 const game=createGame(room()),evil=game.players.find(p=>game.roles[p.id].team==="evil"),good=game.players.find(p=>game.roles[p.id].team!=="evil");
 evil.sabotageReadyAt=0;startSabotage(game,evil.id,"electricite");assert.ok(game.sabotage);
 const point=publicGame(game,good.id).sabotage.points[0];good.x=point.x;good.y=point.y;
 repairSabotage(game,good.id,point.id);assert.equal(game.sabotage,null);
});
test("signalement et vote terminent la réunion",()=>{
 const game=createGame(room()),players=game.players;
 game.bodies.push({id:"body-1",reported:false});
 reportBody(game,players[0].id,"body-1");
 // Discussion d'abord : le vote est fermé pendant les 12 premières secondes.
 assert.throws(()=>vote(game,players[0].id,"skip"),/Discussion en cours/);
 game.meeting.discussionEndsAt=Date.now()-1;
 for(const p of players)if(p.alive)vote(game,p.id,"skip");
 assert.equal(game.meeting,null);
 assert.equal(game.lastMeetingResult.skipped,true);
 assert.equal(game.lastMeetingResult.eliminatedId,null);
});
test("réunion : chat des vivants, urgence unique, votes cachés avant la fin",()=>{
 const game=createGame(room()),players=game.players;
 for(const pl of players)game.roles[pl.id]={role:"Équipier",team:"good"};
 game.roles[players[4].id]={role:"Tueur classique",team:"evil"};
 callEmergencyMeeting(game,players[0].id);
 assert.equal(game.meeting.kind,"emergency");
 assert.throws(()=>callEmergencyMeeting(game,players[1].id),/déjà en cours/);
 const msg=sendMeetingMessage(game,players[1].id,"  Je   l'ai vu près du corps  ");
 assert.equal(msg.text,"Je l'ai vu près du corps");
 players[2].alive=false;
 // Fantôme : il parle dans le canal des morts, invisible pour les vivants.
 const ghostMsg=sendMeetingMessage(game,players[2].id,"bouh");
 assert.equal(ghostMsg.ghost,true);
 assert.equal(publicGame(game,players[0].id).meeting.messages.some(m=>m.text==="bouh"),false);
 game.meeting.discussionEndsAt=Date.now()-1;
 vote(game,players[0].id,players[3].id);
 const view=publicGame(game,players[1].id);
 assert.deepEqual(view.meeting.votedIds,[players[0].id]);
 assert.equal(view.meeting.yourVote,null);
 // Le choix des autres n'est pas révélé avant la fin de la réunion.
 assert.equal(JSON.stringify(view.meeting).includes('"target"'),false);
 assert.equal(view.meeting.messages.length,1);
 assert.equal(view.meeting.reporterNickname,players[0].nickname);
 resolveMeeting(game);
 assert.equal(game.lastMeetingResult.eliminatedId,players[3].id);
 assert.equal(game.lastMeetingResult.votes[0].targetNickname,players[3].nickname);
 // Une seule réunion d'urgence par joueur et par partie.
 assert.throws(()=>callEmergencyMeeting(game,players[0].id),/déjà utilisé/);
});
test("résultat de vote : égalité, révélation Méchant, poids du Juge",()=>{
 const game=createGame(room()),players=game.players;
 for(const pl of players)game.roles[pl.id]={role:"Équipier",team:"good"};
 game.roles[players[1].id]={role:"Tueur classique",team:"evil"};
 game.roles[players[0].id]={role:"Juge",team:"good"};
 game.meeting={id:"m1",kind:"report",reportedBy:players[2].id,startedAt:Date.now(),discussionEndsAt:Date.now()-1,endsAt:Date.now()+30000,votes:{},messages:[]};
 vote(game,players[0].id,players[1].id); // Juge : poids 2
 vote(game,players[2].id,players[3].id);
 vote(game,players[3].id,players[4].id);
 resolveMeeting(game);
 assert.equal(game.lastMeetingResult.eliminatedId,players[1].id);
 assert.equal(game.lastMeetingResult.wasEvil,true);
 assert.equal(game.lastMeetingResult.votes.find(v=>v.voterId===players[0].id).weight,2);
 const game2=createGame(room()),p2=game2.players;
 for(const pl of p2)game2.roles[pl.id]={role:"Équipier",team:"good"};
 game2.meeting={id:"m2",kind:"report",reportedBy:p2[0].id,startedAt:Date.now(),discussionEndsAt:Date.now()-1,endsAt:Date.now()+30000,votes:{},messages:[]};
 vote(game2,p2[0].id,p2[1].id);vote(game2,p2[2].id,p2[3].id);
 resolveMeeting(game2);
 assert.equal(game2.lastMeetingResult.tie,true);
 assert.equal(game2.lastMeetingResult.eliminatedId,null);
 assert.ok(p2[1].alive&&p2[3].alive);
});
test("les bots avancent leurs tâches ou actions sans erreur",()=>{
 const game=createGame(room());assert.doesNotThrow(()=>botTurn(game));assert.ok(game.turn===1);
});

test("l'Infirmier établit un diagnostic sans révéler le rôle",()=>{
 const game=createGame(room()),nurse=game.players[0],target=game.players[1];
 game.roles[nurse.id]={role:"Infirmier",team:"good"};
 game.roles[target.id]={role:"Métamorphe",team:"evil"};
 game.events.push({id:"e1",type:"protection",at:Date.now(),targetId:target.id});
 nurse.x=300;nurse.y=300;target.x=330;target.y=300;
 const result=useRolePower(game,nurse.id,"diagnostic",target.id);
 assert.equal(result.type,"diagnostic");
 assert.ok(result.activity.includes("a reçu une protection"));
 assert.equal(result.role,undefined);
 assert.throws(()=>useRolePower(game,nurse.id,"diagnostic",target.id),/rechargé/);
});
test("l'Hologramme crée une projection temporaire sans interaction",()=>{
 const game=createGame(room()),player=game.players[0];
 game.roles[player.id]={role:"Hologramme",team:"evil"};
 const result=useRolePower(game,player.id,"hologram");
 assert.equal(result.type,"hologram");
 assert.equal(game.holograms.length,1);
 assert.equal(game.holograms[0].path.length,3);
 assert.ok(game.holograms[0].expiresAt>Date.now());
 assert.throws(()=>useRolePower(game,player.id,"hologram"),/rechargé/);
 assert.equal(publicGame(game,player.id).holograms.length,1);
});

test("le Shérif élimine un méchant mais meurt s'il se trompe",()=>{
 const game=createGame(room()),sheriff=game.players[0],evil=game.players[1],innocent=game.players[2];
 game.roles[sheriff.id]={role:"Shérif",team:"good"};
 game.roles[evil.id]={role:"Tueur classique",team:"evil"};
 game.roles[innocent.id]={role:"Équipier",team:"good"};
 sheriff.x=300;sheriff.y=300;sheriff.killReadyAt=0;evil.x=320;evil.y=300;innocent.x=310;innocent.y=320;
 const result=eliminatePlayer(game,sheriff.id,evil.id);
 assert.equal(result.sheriffMistake,undefined);
 assert.equal(evil.alive,false);
 const second=createGame(room()),wrong=second.players[0],target=second.players[1];
 second.roles[wrong.id]={role:"Shérif",team:"good"};
 second.roles[target.id]={role:"Équipier",team:"good"};
 wrong.x=300;wrong.y=300;target.x=320;target.y=300;wrong.killReadyAt=0;
 const mistake=eliminatePlayer(second,wrong.id,target.id);
 assert.equal(mistake.sheriffMistake,true);
 assert.equal(wrong.alive,false);
 assert.equal(target.alive,true);
});
test("le Juge ne double son vote qu'une seule fois par partie",()=>{
 const game=createGame(room()),judge=game.players[0],target=game.players[1];
 game.roles[judge.id]={role:"Juge",team:"good"};
 game.meeting={id:"meeting-1",startedAt:Date.now(),endsAt:Date.now()+45000,votes:{},skip:[]};
 vote(game,judge.id,target.id);
 assert.equal(game.meeting.votes[judge.id].weight,2);
 game.meeting={id:"meeting-2",startedAt:Date.now(),endsAt:Date.now()+45000,votes:{},skip:[]};
 vote(game,judge.id,target.id);
 assert.equal(game.meeting.votes[judge.id].weight,1);
});

test("l'Ingénieur utilise un passage technique avec recharge",()=>{
 const game=createGame(room()),p=game.players[0];game.roles[p.id]={role:"Ingénieur",team:"good"};
 const before={x:p.x,y:p.y};const result=useRolePower(game,p.id,"vent");
 assert.equal(result.type,"vent");assert.notDeepEqual({x:p.x,y:p.y},before);
 assert.throws(()=>useRolePower(game,p.id,"vent"),/rechargé/);
});
test("le Scientifique obtient une trace récente",()=>{
 const game=createGame(room()),p=game.players[0],target=game.players[1];
 game.roles[p.id]={role:"Scientifique",team:"good"};p.x=300;p.y=300;target.x=330;target.y=300;
 game.events.push({type:"move",playerId:target.id,x:325,y:295,at:Date.now()});
 const result=useRolePower(game,p.id,"trace",target.id);
 assert.equal(result.type,"trace");assert.equal(result.lastPosition.x,325);
});
test("le Métamorphe change temporairement de pseudo dans la vue publique",()=>{
 const game=createGame(room()),p=game.players[0];game.roles[p.id]={role:"Métamorphe",team:"evil"};
 useRolePower(game,p.id,"disguise");
 const view=publicGame(game,game.players[1].id);
 assert.notEqual(view.players.find(x=>x.id===p.id).nickname,p.nickname);
});
test("le Ninja devient invisible pour les autres joueurs",()=>{
 const game=createGame(room()),p=game.players[0];game.roles[p.id]={role:"Ninja",team:"evil"};
 useRolePower(game,p.id,"vanish");
 assert.equal(publicGame(game,game.players[1].id).players.some(x=>x.id===p.id),false);
 assert.equal(publicGame(game,p.id).players.some(x=>x.id===p.id),true);
});
test("la flèche du Sniper désigne une cible sans tirer automatiquement",()=>{
 const game=createGame(room()),p=game.players[0];game.roles[p.id]={role:"Sniper",team:"evil"};
 const result=useRolePower(game,p.id,"arrow");
 assert.equal(result.type,"arrow");assert.ok(game.players.some(x=>x.id===result.targetId&&x.alive));
 assert.equal(game.bodies.length,0);
});
test("le Mentaliste est éliminé après deux mauvaises réponses et n'a pas de recharge",()=>{
 const game=createGame(room()),p=game.players[0],target=game.players[1];
 game.roles[p.id]={role:"Mentaliste",team:"neutral"};game.roles[target.id]={role:"Équipier",team:"good"};
 p.x=300;p.y=300;target.x=320;target.y=300;
 const first=useRolePower(game,p.id,"guess",target.id,"Ninja");
 assert.equal(first.correct,false);assert.equal(p.alive,true);
 const second=useRolePower(game,p.id,"guess",target.id,"Sniper");
 assert.equal(second.correct,false);assert.equal(p.alive,false);
});
test("le Voleur copie un rôle pendant 30 secondes sans recharge",()=>{
 const game=createGame(room()),p=game.players[0],target=game.players[1],other=game.players[2];
 game.roles[p.id]={role:"Voleur",team:"neutral"};game.roles[target.id]={role:"Détective",team:"good"};
 game.roles[other.id]={role:"Tueur classique",team:"evil"};
 p.x=300;p.y=300;target.x=320;target.y=300;other.x=340;other.y=300;
 const stolen=useRolePower(game,p.id,"steal",target.id);
 assert.equal(stolen.stolenRole,"Détective");
 const result=useRolePower(game,p.id,"inspect",other.id);
 assert.equal(result.type,"inspect");
});
test("le Dodo gagne lorsqu'il est éliminé par le vote",()=>{
 const game=createGame(room()),dodo=game.players[0];game.roles[dodo.id]={role:"Dodo",team:"neutral"};
 game.meeting={id:"meeting-dodo",startedAt:Date.now(),endsAt:Date.now()+45000,votes:{},skip:[]};
 for(const p of game.players)vote(game,p.id,p.id===dodo.id?"skip":dodo.id);
 assert.equal(game.status,"finished");assert.equal(game.winner,"neutral");
});
test("le Pélican survit à la première élimination et a un délai de 20 secondes",()=>{
 const game=createGame(room()),killer=game.players[0],pelican=game.players[1];
 game.roles[killer.id]={role:"Tueur classique",team:"evil"};game.roles[pelican.id]={role:"Pélican",team:"neutral"};
 killer.x=300;killer.y=300;pelican.x=320;pelican.y=300;killer.killReadyAt=0;
 const first=eliminatePlayer(game,killer.id,pelican.id);
 assert.equal(first.pelicanLife,true);assert.equal(pelican.alive,true);assert.equal(pelican.lives,1);
});
test("le Death Note impose une recharge de 90 secondes",()=>{
 const game=createGame(room()),note=game.players[0],target=game.players[1];
 game.roles[note.id]={role:"Death Note",team:"neutral"};note.x=300;note.y=300;target.x=320;target.y=300;note.killReadyAt=0;
 const result=eliminatePlayer(game,note.id,target.id);
 assert.equal(target.alive,false);assert.equal(result.cooldownEndsAt-Date.now()>=89900,true);
});

test("le Voleur peut réutiliser un pouvoir copié sans recharge",()=>{
 const game=createGame(room()),thief=game.players[0],target=game.players[1],other=game.players[2];
 game.roles[thief.id]={role:"Voleur",team:"neutral"};game.roles[target.id]={role:"Détective",team:"good"};game.roles[other.id]={role:"Tueur classique",team:"evil"};
 thief.x=300;thief.y=300;target.x=320;target.y=300;other.x=340;other.y=300;
 useRolePower(game,thief.id,"steal",target.id);
 assert.equal(useRolePower(game,thief.id,"inspect",other.id).type,"inspect");
 assert.equal(useRolePower(game,thief.id,"inspect",other.id).type,"inspect");
});
test("le Pélican gagne lorsqu'il devient le dernier survivant",()=>{
 const game=createGame(room()),pelican=game.players[0],target=game.players[1];
 game.roles[pelican.id]={role:"Pélican",team:"neutral"};game.roles[target.id]={role:"Équipier",team:"good"};
 for(const p of game.players)if(p.id!==pelican.id&&p.id!==target.id)p.alive=false;
 pelican.x=300;pelican.y=300;target.x=320;target.y=300;pelican.killReadyAt=0;
 const result=eliminatePlayer(game,pelican.id,target.id);
 assert.equal(result.bodyId,null);assert.equal(game.status,"finished");assert.equal(game.winner,"neutral");
});

test("les méchants ne peuvent pas éliminer leurs alliés",()=>{
 const game=createGame(room()),a=game.players[0],b=game.players[1];
 game.roles[a.id]={role:"Tueur classique",team:"evil"};game.roles[b.id]={role:"Ninja",team:"evil"};
 a.x=300;a.y=300;b.x=320;b.y=300;
 assert.throws(()=>eliminatePlayer(game,a.id,b.id),/allié/);
 assert.equal(b.alive,true);
});

test("le Mentaliste dispose de trois essais au total",()=>{
 const game=createGame(room()),p=game.players[0];
 game.roles[p.id]={role:"Mentaliste",team:"neutral"};p.x=300;p.y=300;
 for(let i=1;i<=3;i++){const target=game.players[i];game.roles[target.id]={role:"Équipier",team:"good"};target.x=300+i*10;target.y=300;}
 game.roles[game.players[4].id]={role:"Équipier",team:"good"};game.players[4].x=340;game.players[4].y=300;
 game.roles[game.players[5].id]={role:"Tueur classique",team:"evil"};
 for(let i=1;i<=3;i++)useRolePower(game,p.id,"guess",game.players[i].id,"Équipier");
 assert.equal(p.guessesUsed,3);
 assert.throws(()=>useRolePower(game,p.id,"guess",game.players[4].id,"Équipier"),/trois essais/);
});

test("l'Inspecteur audite les tâches réelles d'un joueur proche",()=>{
 const game=createGame(room()),inspector=game.players[0],target=game.players[1],fake=game.players[2];
 game.roles[inspector.id]={role:"Inspecteur",team:"good"};
 game.roles[target.id]={role:"Équipier",team:"good"};
 game.roles[fake.id]={role:"Faussaire",team:"evil"};
 game.tasks[target.id]=[{id:"t1",name:"Tâche",room:"Salle",reward:1,completed:true},{id:"t2",name:"Tâche 2",room:"Salle",reward:1,completed:false}];
 game.tasks[fake.id]=[];
 inspector.x=300;inspector.y=300;target.x=330;target.y=300;fake.x=340;fake.y=300;
 const result=useRolePower(game,inspector.id,"audit",target.id);
 assert.equal(result.type,"audit");assert.equal(result.tasksCompleted,1);assert.equal(result.tasksTotal,2);
 assert.equal(result.role,undefined);
 assert.throws(()=>useRolePower(game,inspector.id,"audit",fake.id),/rechargé/);
});
test("le Journaliste publie un scoop visible par tous sans révéler de rôle",()=>{
 const game=createGame(room()),journalist=game.players[0],target=game.players[1];
 game.roles[journalist.id]={role:"Journaliste",team:"good"};
 game.roles[target.id]={role:"Faussaire",team:"evil"};
 journalist.x=300;journalist.y=300;target.x=800;target.y=600;
 assert.throws(()=>useRolePower(game,journalist.id,"scoop",target.id),/trop loin/);
 target.x=420;target.y=420;
 const result=useRolePower(game,journalist.id,"scoop",target.id);
 assert.equal(result.type,"scoop");assert.equal(result.zone,"sud-ouest");
 const view=publicGame(game,game.players[2].id);
 assert.equal(view.articles.length,1);
 assert.ok(view.articles[0].text.includes(target.nickname));
 assert.equal(view.articles[0].text.includes("Faussaire"),false);
 assert.throws(()=>useRolePower(game,journalist.id,"scoop",target.id),/rechargé/);
});
test("le Faussaire fait passer un innocent pour un méchant auprès du Détective",()=>{
 const game=createGame(room()),forger=game.players[0],innocent=game.players[1],detective=game.players[2];
 game.roles[forger.id]={role:"Faussaire",team:"evil"};
 game.roles[innocent.id]={role:"Équipier",team:"good"};
 game.roles[detective.id]={role:"Détective",team:"good"};
 forger.x=300;forger.y=300;innocent.x=330;innocent.y=300;detective.x=340;detective.y=300;
 const forged=useRolePower(game,forger.id,"forge",innocent.id);
 assert.equal(forged.type,"forge");assert.ok(innocent.framedUntil>Date.now());
 const inspection=useRolePower(game,detective.id,"inspect",innocent.id);
 assert.equal(inspection.team,"evil");
 assert.throws(()=>useRolePower(game,forger.id,"forge",innocent.id),/rechargé/);
});
test("les nouveaux rôles sont dans le catalogue et un gentil ne peut pas fausser",()=>{
 const game=createGame(room()),player=game.players[0],target=game.players[1];
 game.roles[player.id]={role:"Journaliste",team:"good"};
 player.x=300;player.y=300;target.x=320;target.y=300;
 assert.throws(()=>useRolePower(game,player.id,"forge",target.id),/ne possède pas/);
});

function inExpandedObstacle(x,y){return MAP_OBSTACLES.some(o=>x>o.x-14&&x<o.x+o.w+14&&y>o.y-14&&y<o.y+o.h+14);}
test("les obstacles bloquent le passage mais on peut les contourner",()=>{
 const game=createGame(room()),p=game.players[0];
 assert.equal(MAP_OBSTACLES.length,43); // 19 meubles + 24 murs de salles
 assert.ok(MAP_OBSTACLES.some(o=>o.label==="Fontaine"));
 assert.equal(publicGame(game,p.id).obstacles.length,43);
 // Bureau de la pièce haut-gauche : impossible de traverser, on s'arrête au bord.
 p.x=163;p.y=70;p.lastMoveAt=0;
 movePlayer(game,p.id,163,150);
 assert.ok(p.y>70&&p.y<110,"arrêt doux au bord du bureau, y="+p.y);
 assert.equal(inExpandedObstacle(p.x,p.y),false);
 // Contournement par la droite de la rangée de bureaux.
 p.lastMoveAt=0;movePlayer(game,p.id,260,70);
 p.lastMoveAt=0;movePlayer(game,p.id,260,160);
 p.lastMoveAt=0;movePlayer(game,p.id,163,160);
 assert.equal(p.x,163);assert.equal(p.y,160);
 // Fontaine centrale : arrêt doux au bord, jamais dedans.
 p.x=400;p.y=350;p.lastMoveAt=0;
 movePlayer(game,p.id,500,350);
 assert.ok(p.x>400&&p.x<500,"arrêt doux au bord de la fontaine, x="+p.x);
 assert.equal(inExpandedObstacle(p.x,p.y),false);
});
test("les spawns et la destination du passage technique sont hors obstacle",()=>{
 for(let i=0;i<20;i++){
  const game=createGame(room());
  for(const p of game.players)assert.equal(inExpandedObstacle(p.x,p.y),false);
 }
 const game=createGame(room()),engineer=game.players[0];
 game.roles[engineer.id]={role:"Ingénieur",team:"good"};
 engineer.x=500;engineer.y=180;
 useRolePower(game,engineer.id,"vent");
 assert.equal(inExpandedObstacle(engineer.x,engineer.y),false);
});
test("une tâche trop loin est refusée, sur place elle est acceptée",()=>{
 const game=createGame(room());
 const good=game.players.find(p=>game.roles[p.id].team==="good");
 for(const p of game.players)for(const task of game.tasks[p.id]||[]){
  assert.ok(Number.isFinite(task.x)&&Number.isFinite(task.y));
  assert.equal(inExpandedObstacle(task.x,task.y),false);
 }
 const task=game.tasks[good.id][0];
 good.x=task.x<500?900:100;good.y=task.y<350?640:60;
 assert.throws(()=>completeTask(game,good.id,task.id),new RegExp(task.room));
 assert.equal(task.completed,false);
 good.x=task.x;good.y=task.y;
 assert.equal(completeWithMiniGame(game,good,task).task.completed,true);
 // La vue publique expose le point de la tâche.
 const viewTask=publicGame(game,good.id).yourTasks.find(t=>t.id===task.id);
 assert.equal(viewTask.x,task.x);assert.equal(viewTask.y,task.y);
});
test("un bot gentil progresse vers sa tâche sans la terminer de loin",()=>{
 const game=createGame(room()),bot=game.players[4];
 game.players[5].alive=false;
 game.roles[game.players[0].id]={role:"Tueur classique",team:"evil"};
 game.players[0].x=900;game.players[0].y=650;
 for(const p of game.players.slice(1,4)){game.roles[p.id]={role:"Équipier",team:"good"};p.x=900;p.y=100;}
 game.roles[bot.id]={role:"Équipier",team:"good"};
 game.tasks[bot.id]=[{id:"classer-livres",name:"Classer les livres",room:"Bibliothèque",reward:1,x:163,y:185,completed:false}];
 bot.x=400;bot.y=185;
 const before=Math.hypot(bot.x-163,bot.y-185);
 botTurn(game);
 const after=Math.hypot(bot.x-163,bot.y-185);
 assert.ok(after<before);
 assert.equal(game.tasks[bot.id][0].completed,false);
});
test("un bot signale un corps proche et ouvre la réunion",()=>{
 const game=createGame(room()),bot=game.players[4],victim=game.players[1];
 game.players[5].alive=false;
 game.roles[game.players[0].id]={role:"Tueur classique",team:"evil"};
 game.players[0].x=900;game.players[0].y=650;
 game.roles[bot.id]={role:"Équipier",team:"good"};
 game.roles[victim.id]={role:"Équipier",team:"good"};
 victim.alive=false;victim.x=330;victim.y=300;
 bot.x=300;bot.y=300;
 game.bodies.push({id:"body-bot",playerId:victim.id,reported:false,x:330,y:300,createdAt:Date.now()});
 botTurn(game);
 assert.equal(game.bodies[0].reported,true);
 assert.ok(game.meeting);
});
test("les bots votent pendant la réunion",()=>{
 const game=createGame(room());
 game.roles[game.players[4].id]={role:"Équipier",team:"good"};
 game.roles[game.players[5].id]={role:"Tueur classique",team:"evil"};
 game.meeting={id:"meeting-bots",startedAt:Date.now()-40000,endsAt:Date.now()+5000,votes:{},skip:[]};
 botTurn(game);
 assert.ok(game.meeting);
 assert.ok(game.meeting.votes[game.players[4].id]);
 assert.ok(game.meeting.votes[game.players[5].id]);
});
test("un bot méchant n'élimine pas hors de portée mais se rapproche",()=>{
 const game=createGame(room()),bot=game.players[4],target=game.players[1];
 game.players[5].alive=false;
 game.roles[bot.id]={role:"Tueur classique",team:"evil"};
 bot.difficulty="difficile";
 bot.x=300;bot.y=180;
 for(const p of game.players){if(p.id!==bot.id&&p.id!==target.id&&p.alive){game.roles[p.id]={role:"Équipier",team:"good"};p.x=100;p.y=650;}}
 game.roles[target.id]={role:"Équipier",team:"good"};
 target.x=600;target.y=180;
 const before=Math.hypot(bot.x-target.x,bot.y-target.y);
 botTurn(game);
 assert.equal(target.alive,true);
 assert.equal(game.bodies.length,0);
 assert.ok(Math.hypot(bot.x-target.x,bot.y-target.y)<before);
});

test("la victoire par les tâches reste possible après la mort d'un gentil",()=>{
 const game=createGame(room());
 const goods=game.players.filter(p=>game.roles[p.id].team==="good");
 assert.ok(goods.length>=2);
 // Un gentil meurt avec toutes ses tâches non faites : il devient fantôme actif.
 goods[0].alive=false;
 // Les gentils en vie terminent leurs tâches, puis le fantôme termine les siennes.
 for(const good of goods){
   for(const task of game.tasks[good.id]){
     good.x=task.x;good.y=task.y;
     while(game.status==="playing"&&!task.completed)completeWithMiniGame(game,good,task); // tâche longue = 2 étapes
   }
 }
 assert.equal(game.status,"finished");
 assert.equal(game.winner,"good");
});

test("fantôme actif : tâches comptées, murs traversés, invisible pour les vivants",()=>{
 const game=createGame(room());
 const good=game.players.find(p=>game.roles[p.id].team==="good");
 const living=game.players.find(p=>p.id!==good.id&&p.alive);
 good.alive=false;
 // Invisible pour un vivant, visible pour lui-même et pour un spectateur.
 assert.equal(publicGame(game,living.id).players.some(p=>p.id===good.id),false);
 const ownView=publicGame(game,good.id);
 assert.equal(ownView.youAreGhost,true);
 assert.equal(ownView.players.find(p=>p.id===good.id).ghost,true);
 assert.equal(publicGame(game,"spectateur-1").players.some(p=>p.id===good.id),true);
 // Il traverse les obstacles : ligne droite à travers la carte acceptée.
 good.x=100;good.y=100;good.lastMoveAt=0;
 movePlayer(game,good.id,180,160);
 assert.equal(good.x,180);
 // Sa tâche terminée en fantôme compte dans la progression.
 const task=game.tasks[good.id][0];
 good.x=task.x;good.y=task.y;
 const before=game.taskProgress;
 const result=completeWithMiniGame(game,good,task);
 assert.equal(result.task.completed,true);
 assert.equal(game.taskProgress,before+1);
 assert.equal(result.totalTasks,game.players.filter(p=>game.roles[p.id].team==="good").length*6);
});

test("fantôme : ni vote, ni signalement, ni pouvoir, chat séparé des vivants",()=>{
 const game=createGame(room());
 for(const pl of game.players)game.roles[pl.id]={role:"Équipier",team:"good"};
 game.roles[game.players[4].id]={role:"Tueur classique",team:"evil"};
 const ghost=game.players[0],living=game.players[1];
 ghost.alive=false;
 game.bodies.push({id:"body-ghost",reported:false,x:300,y:300});
 assert.throws(()=>reportBody(game,ghost.id,"body-ghost"),/Signalement impossible/);
 assert.throws(()=>callEmergencyMeeting(game,ghost.id),/impossible/);
 assert.throws(()=>useRolePower(game,ghost.id,"protect",living.id),/indisponible/);
 assert.throws(()=>eliminatePlayer(game,ghost.id,living.id),/indisponible/);
 assert.throws(()=>startSabotage(game,ghost.id,"electricite"),/indisponible/);
 callEmergencyMeeting(game,living.id);
 const ghostMsg=sendMeetingMessage(game,ghost.id,"Je sais qui c'est !");
 assert.equal(ghostMsg.ghost,true);
 sendMeetingMessage(game,living.id,"Qui a vu quelque chose ?");
 // Le vivant ne voit pas le message du fantôme ; le fantôme voit les deux.
 const livingView=publicGame(game,living.id);
 assert.equal(livingView.meeting.messages.length,1);
 assert.equal(livingView.meeting.messages[0].ghost,false);
 assert.equal(publicGame(game,ghost.id).meeting.messages.length,2);
 game.meeting.discussionEndsAt=Date.now()-1;
 assert.throws(()=>vote(game,ghost.id,"skip"),/Vote indisponible/);
});

test("bot fantôme gentil : il flotte vers sa tâche et la termine",()=>{
 const game=createGame(room());
 const bot=game.players.find(p=>p.isBot);
 game.roles[bot.id]={role:"Équipier",team:"good"};
 if(!game.tasks[bot.id])game.tasks[bot.id]=[{id:"t-ghost",name:"Tester",room:"Cour",x:500,y:350,completed:false}];
 const task=game.tasks[bot.id].find(t=>!t.completed);
 // Une seule tâche restante : le bot fantôme vise forcément celle-ci.
 for(const t of game.tasks[bot.id])if(t!==task)t.completed=true;
 bot.alive=false;bot.x=task.x-40;bot.y=task.y;
 const before=game.taskProgress;
 for(let i=0;i<40&&!task.completed;i++)botTurn(game);
 assert.equal(task.completed,true);
 // L'autre bot peut aussi terminer une tâche pendant le même tour.
 assert.ok(game.taskProgress>=before+1);
});

test("les skins équipés suivent le joueur jusqu'à la partie",()=>{
 const r=room();
 r.players[0].cosmetics={skinId:"dragon-jade",petId:"pet-lapin-neige",accessoryId:"accessoire-chapeau-melon",decorationId:"deco-tapis-royal"};
 const game=createGame(r);
 const view=publicGame(game,"p0");
 const me=view.players.find(p=>p.id==="p0");
 assert.deepEqual(me.cosmetics,{skinId:"dragon-jade",petId:"pet-lapin-neige",accessoryId:"accessoire-chapeau-melon",decorationId:"deco-tapis-royal"});
 // Sans équipement : valeurs nulles propres, pas d'erreur.
 const other=view.players.find(p=>p.id==="p1");
 assert.deepEqual(other.cosmetics,{skinId:null,petId:null,accessoryId:null,decorationId:null});
});

// ---- Les bots parlent pendant les réunions ----
function room10(){
  const names=["Moustache","Pistache","Pixel","Biscotte","Nuage","Caramel","Pompom","Réglisse","Chaussette"];
  return {code:"ABC234",map:"École abandonnée",players:[
    {id:"h",nickname:"Heaven",isBot:false,ready:true},
    ...names.map((nickname,i)=>({id:"b"+i,nickname,isBot:true,ready:true,difficulty:"normal"}))
  ]};
}
// Avance l'horloge de la réunion d'un tour de bots (environ 2,5 s).
function advanceMeeting(game,ms=2500){
  if(!game.meeting)return;
  game.meeting.startedAt-=ms;game.meeting.discussionEndsAt-=ms;game.meeting.endsAt-=ms;
  if(game.meeting.botChat)for(const entry of game.meeting.botChat.plan)entry.dueAt-=ms;
}
function meetingWithBody(){
  const game=createGame(room10());
  for(const p of game.players)game.roles[p.id]={role:"Équipier",team:"good"};
  const evil=game.players.find(p=>p.nickname==="Nuage");
  game.roles[evil.id]={role:"Tueur classique",team:"evil"};
  const victim=game.players.find(p=>p.nickname==="Moustache");
  victim.alive=false;victim.x=330;victim.y=300;
  evil.x=345;evil.y=300; // le méchant est resté près du corps : indice public
  game.bodies.push({id:"body-chat",playerId:victim.id,reported:false,x:330,y:300,createdAt:Date.now()});
  const reporter=game.players.find(p=>p.nickname==="Pistache");
  reporter.x=360;reporter.y=300; // le signaleur est près du corps
  reportBody(game,reporter.id,"body-chat");
  return {game,evil,victim,reporter};
}
test("bots qui parlent : discussion étalée, variée, sans spam",()=>{
  const {game,reporter}=meetingWithBody();
  const perTick=[];
  for(let tick=0;tick<7&&game.meeting;tick++){
    const before=game.meeting.messages.length;
    botTurn(game);
    perTick.push(game.meeting?game.meeting.messages.length-before:0);
    advanceMeeting(game);
  }
  const messages=game.meeting?game.meeting.messages:[];
  const botMessages=messages.filter(m=>m.isBot&&!m.ghost);
  assert.ok(botMessages.length>=4,"les bots doivent parler, reçu "+botMessages.length);
  assert.ok(new Set(botMessages.map(m=>m.playerId)).size>=3,"plusieurs bots différents parlent");
  assert.ok(perTick.every(count=>count<=3),"jamais tout le monde d'un coup : "+perTick.join(","));
  assert.equal(new Set(botMessages.map(m=>m.text)).size,botMessages.length,"pas de message répété");
  assert.ok(botMessages.some(m=>m.playerId===reporter.id),"le bot qui signale parle en premier");
  // Le plan de parole des bots ne fuit jamais vers les joueurs.
  const view=publicGame(game,"h");
  assert.equal(JSON.stringify(view.meeting).includes("botChat"),false);
  assert.ok(view.meeting.messages.every(m=>typeof m.isBot==="boolean"));
});
test("bot méchant : il ment, accuse un innocent et ne se révèle pas",()=>{
  const {game,evil}=meetingWithBody();
  botTurn(game); // crée le plan de discussion
  game.meeting.botChat.plan=[{botId:evil.id,kind:"accuse",dueAt:Date.now()-1}];
  const before=game.meeting.messages.length;
  botTurn(game);
  const said=game.meeting.messages.slice(before).find(m=>m.playerId===evil.id);
  assert.ok(said,"le méchant doit prendre la parole");
  const innocents=game.players.filter(p=>p.alive&&p.id!==evil.id).map(p=>p.nickname);
  assert.ok(innocents.some(name=>said.text.includes(name)),"il accuse un innocent : "+said.text);
  assert.doesNotMatch(said.text,/je suis (le|un) (méchant|tueur|traître)/i);
  // Faux alibi : il prétend être dans une salle avec une tâche.
  for(const m of game.meeting.messages)if(m.playerId===evil.id)m.at-=2000; // tour suivant
  game.meeting.botChat.plan=[{botId:evil.id,kind:"alibi",dueAt:Date.now()-1}];
  const before2=game.meeting.messages.length;
  botTurn(game);
  const alibi=game.meeting.messages.slice(before2).find(m=>m.playerId===evil.id);
  assert.ok(alibi&&/Bibliothèque|Couloir|Cantine|Cour|Salle|Réserve/.test(alibi.text),"faux alibi crédible : "+(alibi&&alibi.text));
});
test("bot accusé par un joueur : il se défend dans le chat",()=>{
  const {game}=meetingWithBody();
  const biscotte=game.players.find(p=>p.nickname==="Biscotte");
  sendMeetingMessage(game,"h","Biscotte est suspect, je l'ai vu près du corps");
  // Délai humain de réponse : on avance le temps pour le test.
  for(const message of game.meeting.messages)message.at-=2500;
  botTurn(game);
  const defense=game.meeting.messages.find(m=>m.playerId===biscotte.id);
  assert.ok(defense,"Biscotte doit répondre à l'accusation");
  assert.ok(defense.text.length>3);
});
test("bot fantôme : il parle dans le canal des morts, invisible pour les vivants",()=>{
  const {game,victim}=meetingWithBody();
  botTurn(game);
  game.meeting.botChat.plan=[{botId:victim.id,kind:"ghost",dueAt:Date.now()-1}];
  botTurn(game);
  const ghostMessages=game.meeting.messages.filter(m=>m.ghost);
  assert.ok(ghostMessages.some(m=>m.playerId===victim.id),"le fantôme bot parle");
  const livingView=publicGame(game,"h");
  assert.equal(livingView.meeting.messages.some(m=>m.ghost),false);
  const ghostView=publicGame(game,victim.id);
  assert.ok(ghostView.meeting.messages.some(m=>m.ghost&&m.playerId===victim.id));
});

test("réglages du créateur : durées et rôles désactivés jamais attribués",()=>{
  assert.equal(ALL_ROLES.length,22);assert.equal(CLASSIC_ROLES.length,16);
  assert.throws(()=>normalizeRoomSettings({enabledRoles:["Équipier","Détective"]}),/au moins un rôle Méchant/);
  const forced=normalizeRoomSettings({enabledRoles:["Ninja"]});
  assert.ok(forced.enabledRoles.includes("Équipier"));
  const r=room();r.settings={discussionSeconds:30,voteSeconds:90,enabledRoles:["Équipier","Ninja"]};
  for(let i=0;i<12;i++){const g=createGame(r);for(const pl of g.players)assert.ok(["Équipier","Ninja"].includes(g.roles[pl.id].role),g.roles[pl.id].role);}
  const game=createGame(r);
  const reporter=game.players.find(pl=>pl.alive);
  const meeting=callEmergencyMeeting(game,reporter.id);
  assert.equal(meeting.discussionEndsAt-meeting.startedAt,30000);
  assert.equal(meeting.endsAt-meeting.discussionEndsAt,90000);
  // Bloqué sur le chat : ni déplacement, ni tâche, ni pouvoir, ni sabotage.
  assert.throws(()=>movePlayer(game,reporter.id,reporter.x+10,reporter.y),/bloqué sur le chat/);
  const good=game.players.find(pl=>game.roles[pl.id].team==="good");
  assert.throws(()=>completeTask(game,good.id,game.tasks[good.id][0].id),/Réunion en cours/);
  assert.throws(()=>vote(game,reporter.id,"skip"),/Discussion en cours/);
  assert.ok(sendMeetingMessage(game,reporter.id,"on discute d'abord"));
});
test("durées par défaut inchangées sans réglage du créateur",()=>{
  const game=createGame(room());
  const meeting=callEmergencyMeeting(game,game.players[0].id);
  assert.equal(meeting.discussionEndsAt-meeting.startedAt,12000);
  assert.equal(meeting.endsAt-meeting.startedAt,60000);
});
