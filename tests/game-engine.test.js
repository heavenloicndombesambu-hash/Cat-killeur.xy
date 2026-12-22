import assert from "node:assert/strict";
import test from "node:test";
import {createGame,publicGame,movePlayer,completeTask,startSabotage,repairSabotage,reportBody,vote,botTurn} from "../server/game-engine.js";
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
