import assert from "node:assert/strict";
import test from "node:test";
import {createGame,publicGame,movePlayer,completeTask,eliminatePlayer,useRolePower,startSabotage,repairSabotage,reportBody,vote,botTurn} from "../server/game-engine.js";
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
 movePlayer(game,p.id,p.x+20,p.y+10);
 const good=game.players.find(x=>game.roles[x.id].team==="good");
 if(good){const task=game.tasks[good.id][0];assert.equal(completeTask(game,good.id,task.id).task.completed,true);assert.throws(()=>completeTask(game,good.id,task.id),/déjà terminée/);}
});
test("un méchant peut éliminer une cible proche avec un délai",()=>{
 const game=createGame(room());
 const attacker=game.players.find(p=>game.roles[p.id].team==="evil");
 const target=game.players.find(p=>p.id!==attacker.id&&game.roles[p.id].team!=="evil");
 attacker.x=300;attacker.y=300;target.x=330;target.y=300;
 const result=eliminatePlayer(game,attacker.id,target.id);
 assert.equal(game.players.find(p=>p.id===target.id).alive,false);
 assert.ok(game.bodies.some(body=>body.id===result.bodyId));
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
 doctor.x=300;doctor.y=300;target.x=320;target.y=300;attacker.x=330;attacker.y=300;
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
 startSabotage(game,evil.id,"electricite");assert.ok(game.sabotage);
 repairSabotage(game,good.id);assert.equal(game.sabotage,null);
});
test("signalement et vote terminent la réunion",()=>{
 const game=createGame(room()),players=game.players;
 game.bodies.push({id:"body-1",reported:false});
 reportBody(game,players[0].id,"body-1");
 for(const p of players)if(p.alive)vote(game,p.id,"skip");
 assert.equal(game.meeting,null);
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
 sheriff.x=300;sheriff.y=300;evil.x=320;evil.y=300;innocent.x=310;innocent.y=320;
 const result=eliminatePlayer(game,sheriff.id,evil.id);
 assert.equal(result.sheriffMistake,undefined);
 assert.equal(evil.alive,false);
 const second=createGame(room()),wrong=second.players[0],target=second.players[1];
 second.roles[wrong.id]={role:"Shérif",team:"good"};
 second.roles[target.id]={role:"Équipier",team:"good"};
 wrong.x=300;wrong.y=300;target.x=320;target.y=300;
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
 killer.x=300;killer.y=300;pelican.x=320;pelican.y=300;
 const first=eliminatePlayer(game,killer.id,pelican.id);
 assert.equal(first.pelicanLife,true);assert.equal(pelican.alive,true);assert.equal(pelican.lives,1);
});
test("le Death Note impose une recharge de 90 secondes",()=>{
 const game=createGame(room()),note=game.players[0],target=game.players[1];
 game.roles[note.id]={role:"Death Note",team:"neutral"};note.x=300;note.y=300;target.x=320;target.y=300;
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
 pelican.x=300;pelican.y=300;target.x=320;target.y=300;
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
