import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import test from "node:test";
async function getFreePort(){const server=createServer();server.listen(0,"127.0.0.1");await once(server,"listening");const {port}=server.address();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
test("le serveur sert l'accueil et gère les premiers salons",async t=>{
const port=await getFreePort(),child=spawn(process.execPath,["server/index.js"],{env:{...process.env,PORT:String(port)},stdio:["ignore","pipe","pipe"]});let output="";child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");child.stdout.on("data",chunk=>output+=chunk);child.stderr.on("data",chunk=>output+=chunk);t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
let response;for(let attempt=0;attempt<30;attempt++){if(child.exitCode!==null)assert.fail("Le serveur s'est arrêté au démarrage : "+output);try{response=await fetch("http://127.0.0.1:"+port+"/health");break;}catch{await new Promise(resolve=>setTimeout(resolve,100));}}
assert.ok(response,"Le serveur n'a pas répondu : "+output);assert.equal(response.status,200);assert.deepEqual(await response.json(),{status:"ok",project:"CAT KILLEUR",stage:"premiers-salons",gameplayReady:false});
const home=await fetch("http://127.0.0.1:"+port+"/");assert.equal(home.status,200);assert.match(await home.text(),/CAT KILLEUR/);
const invalid=await fetch("http://127.0.0.1:"+port+"/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nickname:"Test",maxPlayers:2,map:"École abandonnée"})});assert.equal(invalid.status,400);
const created=await fetch("http://127.0.0.1:"+port+"/api/rooms",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nickname:"Hôte",maxPlayers:4,map:"École abandonnée",visibility:"public"})});assert.equal(created.status,201);const createdData=await created.json();assert.match(createdData.room.code,/^[A-Z0-9]{6}$/);assert.equal(createdData.room.playerCount,1);assert.equal(createdData.room.players[0].isHost,true);
const joined=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code+"/join",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({nickname:"Invité"})});assert.equal(joined.status,200);const joinedData=await joined.json();assert.equal(joinedData.room.playerCount,2);assert.equal(joinedData.room.players[1].nickname,"Invité");
const listed=await fetch("http://127.0.0.1:"+port+"/api/rooms");const listedData=await listed.json();assert.equal(listedData.rooms.length,1);assert.equal(listedData.rooms[0].code,createdData.room.code);
const detail=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code);assert.equal(detail.status,200);assert.equal((await detail.json()).room.playerCount,2);
const left=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code+"/leave",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({playerId:createdData.playerId})});assert.equal(left.status,200);const leftData=await left.json();assert.equal(leftData.room.playerCount,1);assert.equal(leftData.room.players[0].nickname,"Invité");assert.equal(leftData.room.players[0].isHost,true);
const invalidLeave=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code+"/leave",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({playerId:"unknown"})});assert.equal(invalidLeave.status,404);
const finalLeave=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code+"/leave",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({playerId:joinedData.playerId})});assert.equal(finalLeave.status,200);assert.equal((await finalLeave.json()).roomDeleted,true);
const deletedRoom=await fetch("http://127.0.0.1:"+port+"/api/rooms/"+createdData.room.code);assert.equal(deletedRoom.status,404);

});
