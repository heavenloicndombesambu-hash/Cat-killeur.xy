import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function getFreePort(){
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port}=server.address();
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}
async function startServer(t){
  const port=await getFreePort();
  const child=spawn(process.execPath,["server/index.js"],{
    env:{...process.env,PORT:String(port),DATABASE_URL:""},
    stdio:["ignore","pipe","pipe"]
  });
  let output="";
  child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>output+=chunk);
  child.stderr.on("data",chunk=>output+=chunk);
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});
  const base="http://127.0.0.1:"+port;
  for(let attempt=0;attempt<40;attempt++){
    if(child.exitCode!==null)assert.fail("Le serveur s'est arrêté : "+output);
    try{await fetch(base+"/health");return base;}
    catch{await new Promise(resolve=>setTimeout(resolve,100));}
  }
  assert.fail("Le serveur n'a pas répondu : "+output);
}
const HEADERS={"Content-Type":"application/json","X-CK-Client":"1"};
async function postJson(base,path,body){
  const response=await fetch(base+path,{method:"POST",headers:HEADERS,body:JSON.stringify(body??{})});
  return {status:response.status,data:await response.json()};
}
// Ouvre le flux temps réel d'un client et collecte ses événements (comme EventSource).
function openStream(base,code,player){
  const controller=new AbortController();
  const events=[];
  const ready=(async()=>{
    const response=await fetch(base+"/api/rooms/"+code+"/stream?playerId="+player.playerId+"&playerToken="+player.playerToken,{signal:controller.signal});
    assert.equal(response.status,200);
    const reader=response.body.getReader(),decoder=new TextDecoder();
    let buffer="";
    try{
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        buffer+=decoder.decode(value,{stream:true});
        let index;
        while((index=buffer.indexOf("\n\n"))>=0){
          const chunk=buffer.slice(0,index);buffer=buffer.slice(index+2);
          const event=/event: (\w+)/.exec(chunk)?.[1];
          if(event)events.push({event,data:JSON.parse(/data: (.*)/s.exec(chunk)[1])});
        }
      }
    }catch{/* coupure volontaire */}
  })();
  return {events,close:async()=>{controller.abort();await ready.catch(()=>{});}};
}
async function waitFor(check,label){
  for(let attempt=0;attempt<50;attempt++){
    if(check())return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.fail("Délai dépassé : "+label);
}
async function moveOnce(base,code,player,game){
  const me=game.players.find(item=>item.id===player.playerId);
  assert.ok(me,"le joueur doit se voir dans la partie");
  for(const [dx,dy] of [[40,0],[-40,0],[0,40],[0,-40]]){
    const attempt=await postJson(base,"/api/rooms/"+code+"/game/move",{...player,x:me.x+dx,y:me.y+dy});
    if(attempt.status===200){
      const moved=attempt.data.game.players.find(item=>item.id===player.playerId);
      assert.ok(moved.x!==me.x||moved.y!==me.y,"la position doit changer");
      return;
    }
    assert.equal(attempt.status,400);
    await new Promise(resolve=>setTimeout(resolve,90));
  }
  assert.fail("aucune direction de déplacement acceptée");
}

test("deux humains + bots : l'invité entre en partie avec le chef au lancement",async t=>{
  const base=await startServer(t);
  const created=await postJson(base,"/api/rooms",
    {nickname:"ChefChat",maxPlayers:6,botCount:2,map:"École abandonnée",visibility:"private"});
  assert.equal(created.status,201);
  const code=created.data.room.code;
  const host={playerId:created.data.playerId,playerToken:created.data.playerToken};

  // Le copain rejoint par code, juste avant le lancement.
  const joined=await postJson(base,"/api/rooms/"+code+"/join",{nickname:"CopainChat"});
  assert.equal(joined.status,200);
  const guest={playerId:joined.data.playerId,playerToken:joined.data.playerToken};
  assert.equal(joined.data.room.players.filter(player=>player.isBot).length,2);

  // L'invité écoute le flux temps réel depuis le lobby, comme sur son téléphone.
  const guestStream=openStream(base,code,guest);
  t.after(()=>guestStream.close());
  await waitFor(()=>guestStream.events.some(item=>item.event==="room"),"premier événement salon");

  for(const player of [host,guest]){
    const ready=await postJson(base,"/api/rooms/"+code+"/ready",{...player,ready:true});
    assert.equal(ready.status,200);
  }
  const started=await postJson(base,"/api/rooms/"+code+"/start",host);
  assert.equal(started.status,201);
  assert.ok(started.data.game.yourRole,"le chef reçoit son rôle secret");

  // L'invité doit être prévenu : salon « playing » puis événement partie.
  await waitFor(()=>guestStream.events.some(item=>item.event==="room"&&item.data.room.status==="playing"),
    "l'invité doit recevoir le salon en partie");
  await waitFor(()=>guestStream.events.some(item=>item.event==="game"),
    "l'invité doit recevoir l'événement partie");

  // Chacun récupère SON rôle secret, distinct de l'autre client.
  const gameOf=async player=>(await (await fetch(base+"/api/rooms/"+code+"/game?playerId="+player.playerId+"&playerToken="+player.playerToken)).json()).game;
  const hostGame=await gameOf(host),guestGame=await gameOf(guest);
  assert.equal(hostGame.status,"playing");
  assert.equal(guestGame.status,"playing");
  assert.ok(hostGame.yourRole&&guestGame.yourRole);
  assert.equal(hostGame.id,guestGame.id,"même partie pour les deux humains");
  assert.ok(!JSON.stringify(guestGame).includes('"roles"'),"les rôles des autres ne fuient pas");

  // Les deux humains peuvent se déplacer dans la partie.
  await moveOnce(base,code,host,hostGame);
  await moveOnce(base,code,guest,guestGame);

  // Reconnexion en cours de partie : le flux renvoie tout de suite la partie.
  const reconnected=openStream(base,code,guest);
  t.after(()=>reconnected.close());
  await waitFor(()=>reconnected.events.some(item=>item.event==="game"),
    "la reconnexion doit recevoir l'événement partie");
  assert.ok(reconnected.events.some(item=>item.event==="room"&&item.data.room.status==="playing"));
});

test("client : bascule lobby → partie, prêts visibles, compte à rebours",async()=>{
  const app=await readFile(new URL("../client/app.js",import.meta.url),"utf8");
  const css=await readFile(new URL("../client/styles.css",import.meta.url),"utf8");
  // Régression 28/12 : loadLiveGame abandonnait si l'écran de partie
  // n'existait pas encore, donc l'invité restait bloqué dans le lobby.
  const load=app.slice(app.indexOf("async function loadLiveGame"),app.indexOf("/* Skins adaptés"));
  assert.doesNotMatch(load,/if\(!document\.querySelector\("#game-live"\)\)return/);
  assert.match(load,/renderOnlineGame\(data\.game\)/);
  // Le lobby bascule tout seul dès que le salon passe en partie,
  // par le flux temps réel comme par l'actualisation de secours.
  const lobby=app.slice(app.indexOf("function lobbyScreen"),app.indexOf("async function startOnlineGame"));
  assert.match(lobby,/room\.status==="playing"[\s\S]*loadLiveGame\(\)/);
  assert.match(lobby,/data\.room\.status==="playing"[\s\S]*loadLiveGame\(\)/);
  assert.match(lobby,/HUMAINS PRÊTS/);
  assert.match(lobby,/PAS PRÊT/);
  assert.match(lobby,/LE CHEF LANCERA LA PARTIE/);
  // Compte à rebours d'entrée pour tout le monde, une fois par partie.
  assert.match(app,/La partie commence !/);
  assert.match(app,/enteredGameId/);
  assert.match(css,/\.game-start-countdown\{/);
  assert.match(css,/\.ready-label\.is-waiting\{/);
});
