import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import test from "node:test";

async function getFreePort(){
  const server=createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port}=server.address();
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  return port;
}

// Démarre le serveur SANS base de données (DATABASE_URL vide), comme sur Render
// avant le raccordement PostgreSQL : le multijoueur invité doit fonctionner.
async function startServer(t,extraEnv={}){
  const port=await getFreePort();
  const child=spawn(process.execPath,["server/index.js"],{
    env:{...process.env,PORT:String(port),DATABASE_URL:"",...extraEnv},
    stdio:["ignore","pipe","pipe"]
  });
  let output="";
  child.stdout.setEncoding("utf8");child.stderr.setEncoding("utf8");
  child.stdout.on("data",chunk=>output+=chunk);
  child.stderr.on("data",chunk=>output+=chunk);
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();});

  let health;
  for(let attempt=0;attempt<40;attempt++){
    if(child.exitCode!==null)assert.fail("Le serveur s'est arrêté : "+output);
    try{health=await fetch("http://127.0.0.1:"+port+"/health");break;}
    catch{await new Promise(resolve=>setTimeout(resolve,100));}
  }
  assert.ok(health,"Le serveur n'a pas répondu : "+output);
  return {port,health,base:"http://127.0.0.1:"+port};
}

// Le client envoie toujours cet en-tête sur les requêtes mutantes (protection CSRF).
const CLIENT_HEADERS={"Content-Type":"application/json","X-CK-Client":"1"};
async function postJson(base,path,body,headers=CLIENT_HEADERS){
  const response=await fetch(base+path,{method:"POST",headers,body:JSON.stringify(body??{})});
  return {status:response.status,headers:response.headers,data:await response.json()};
}
// Les bots du salon répondent avec un délai humain varié : on attend leur
// message en relisant le salon, comme le fait le client en direct.
async function waitForRoom(base,code,predicate,timeoutMs=5000){
  const started=Date.now();
  let room=null;
  while(Date.now()-started<timeoutMs){
    room=(await (await fetch(base+"/api/rooms/"+code)).json()).room;
    if(predicate(room))return room;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  return room;
}

test("sans base : santé, client statique et erreurs propres des routes compte",async t=>{
  const {base,health}=await startServer(t);
  assert.equal(health.status,200);
  assert.equal(health.headers.get("x-content-type-options"),"nosniff");
  assert.equal(health.headers.get("x-frame-options"),"DENY");
  assert.ok(health.headers.get("referrer-policy"));
  assert.deepEqual(await health.json(),{
    status:"ok",project:"CAT KILLEUR",stage:"jeu-en-developpement",
    database:false,gameplayReady:true,guestMode:true
  });

  const home=await fetch(base+"/");
  assert.equal(home.status,200);
  assert.match(await home.text(),/CAT KILLEUR/);

  const client=await fetch(base+"/app.js");
  assert.equal(client.status,200);
  assert.match(await client.text(),/function drawGameMap/);

  // CSRF : une mutation sans en-tête X-CK-Client est refusée AVANT le 503 base.
  const registerNoHeader=await postJson(base,"/api/account/register",
    {username:"Testeur",password:"motdepasse123"},{"Content-Type":"application/json"});
  assert.equal(registerNoHeader.status,403);
  assert.match(registerNoHeader.data.error,/CSRF|X-CK-Client/);

  // Avec l'en-tête, les comptes restent indisponibles sans base : 503 propre.
  const register=await postJson(base,"/api/account/register",
    {username:"Testeur",password:"motdepasse123"});
  assert.equal(register.status,503);
  assert.match(register.data.error,/PostgreSQL|DATABASE_URL|base de données/i);

  // Classement public, passe réclamable, invitations : 503 propre sans base.
  const leaderboard=await fetch(base+"/api/leaderboard");
  assert.equal(leaderboard.status,503);
  assert.match((await leaderboard.json()).error,/PostgreSQL|DATABASE_URL|base de données/i);

  const claim=await postJson(base,"/api/pass/claim",{level:1,track:"free"});
  assert.equal(claim.status,503);

  const invitations=await fetch(base+"/api/invitations");
  assert.equal(invitations.status,503);
});

test("multijoueur invité complet sans base : salon, join par code, partie, spectateur",async t=>{
  const {base}=await startServer(t);

  // CSRF aussi sur la création de salon.
  const createNoHeader=await postJson(base,"/api/rooms",
    {nickname:"HôteChat",maxPlayers:6,botCount:2,map:"École abandonnée"},
    {"Content-Type":"application/json"});
  assert.equal(createNoHeader.status,403);

  // Invité sans pseudo (ou pseudo trop court) : refus clair, plus de 401.
  const createNoNickname=await postJson(base,"/api/rooms",
    {maxPlayers:6,botCount:2,map:"École abandonnée"});
  assert.equal(createNoNickname.status,400);
  assert.match(createNoNickname.data.error,/pseudo invité/i);

  const createShortNickname=await postJson(base,"/api/rooms",
    {nickname:"Al",maxPlayers:6,botCount:2,map:"École abandonnée"});
  assert.equal(createShortNickname.status,400);

  // Hôte invité + 2 bots.
  const created=await postJson(base,"/api/rooms",
    {nickname:"HôteChat",maxPlayers:6,botCount:2,map:"École abandonnée"});
  assert.equal(created.status,201);
  assert.equal(created.data.isGuest,true);
  assert.equal(created.data.room.spectatorCount,0);
  const code=created.data.room.code;
  const host={playerId:created.data.playerId,playerToken:created.data.playerToken};
  const hostInRoom=created.data.room.players.find(player=>player.id===host.playerId);
  assert.equal(hostInRoom.isGuest,true);
  assert.equal(hostInRoom.isHost,true);
  assert.equal(created.data.room.players.filter(player=>player.isBot).length,2);
  assert.ok(created.data.room.players.filter(player=>player.isBot).every(player=>player.isGuest===false));

  // Deuxième client invité : pseudo déjà pris refusé, puis join par code.
  const duplicate=await postJson(base,"/api/rooms/"+code+"/join",{nickname:"hôtechat"});
  assert.equal(duplicate.status,409);

  const joined=await postJson(base,"/api/rooms/"+code+"/join",{nickname:"CopainChat"});
  assert.equal(joined.status,200);
  assert.equal(joined.data.isGuest,true);
  assert.equal(joined.data.room.playerCount,4);
  const guest={playerId:joined.data.playerId,playerToken:joined.data.playerToken};
  assert.notEqual(guest.playerId,host.playerId);

  // Spectateur dès le salon en attente.
  const spectated=await postJson(base,"/api/rooms/"+code+"/spectate",{nickname:"Regardeur"});
  assert.equal(spectated.status,201);
  assert.equal(spectated.data.game,null);
  assert.equal(spectated.data.room.spectatorCount,1);
  const spectator={spectatorId:spectated.data.spectatorId,spectatorToken:spectated.data.spectatorToken};

  // Invitation entre amis sans base : erreur claire, le code reste le moyen invité.
  const invite=await postJson(base,"/api/rooms/"+code+"/invite",{...host,username:"CopainChat"});
  assert.equal(invite.status,503);
  assert.match(invite.data.error,new RegExp(code));

  // Prêts des deux humains, puis lancement par l'hôte (sans base !).
  for(const player of [host,guest]){
    const ready=await postJson(base,"/api/rooms/"+code+"/ready",{...player,ready:true});
    assert.equal(ready.status,200);
    assert.equal(ready.data.ready,true);
  }
  const started=await postJson(base,"/api/rooms/"+code+"/start",host);
  assert.equal(started.status,201);
  assert.ok(started.data.game.yourRole,"l'hôte doit recevoir son rôle secret");

  // Chaque joueur voit SON rôle, jamais ceux des autres.
  const gameUrl=player=>base+"/api/rooms/"+code+"/game?playerId="+player.playerId+"&playerToken="+player.playerToken;
  const hostGame=await (await fetch(gameUrl(host))).json();
  const guestGame=await (await fetch(gameUrl(guest))).json();
  assert.ok(hostGame.game.yourRole);
  assert.ok(guestGame.game.yourRole);
  for(const view of [hostGame.game,guestGame.game]){
    assert.equal(view.aliveCount,4);
    assert.ok(view.players.length>=1&&view.players.length<=4,"vision limitée : seuls les joueurs visibles sont transmis");
    assert.ok(view.players.every(player=>!("role" in player)),"aucun rôle exposé dans la liste des joueurs");
    assert.ok(!JSON.stringify(view).includes('"roles"'),"la table des rôles ne doit jamais fuiter");
  }

  // Spectateur en partie : lecture seule, aucun rôle, aucune tâche.
  const spectatorGameResponse=await fetch(base+"/api/rooms/"+code+"/game?spectatorId="+spectator.spectatorId+"&spectatorToken="+spectator.spectatorToken);
  assert.equal(spectatorGameResponse.status,200);
  const spectatorGame=await spectatorGameResponse.json();
  assert.equal(spectatorGame.spectator,true);
  assert.equal(spectatorGame.game.yourRole,null);
  assert.deepEqual(spectatorGame.game.yourTasks,[]);

  const spectatorMove=await postJson(base,"/api/rooms/"+code+"/game/move",
    {...spectator,x:100,y:100});
  assert.equal(spectatorMove.status,403);
  assert.match(spectatorMove.data.error,/lecture seule/);

  // Stream accessible au spectateur (premier événement puis on coupe).
  const controller=new AbortController();
  const stream=await fetch(base+"/api/rooms/"+code+"/stream?spectatorId="+spectator.spectatorId+"&spectatorToken="+spectator.spectatorToken,
    {signal:controller.signal});
  assert.equal(stream.status,200);
  const reader=stream.body.getReader();
  const firstChunk=await reader.read();
  assert.match(new TextDecoder().decode(firstChunk.value),/event: room/);
  controller.abort();
  await reader.cancel().catch(()=>{});

  // Déplacement valide de l'hôte invité.
  const me=hostGame.game.players.find(player=>player.id===host.playerId);
  // Une direction peut être bloquée par un décor : on essaie les quatre.
  let moved=null;
  for(const [dx,dy] of [[40,0],[-40,0],[0,40],[0,-40]]){
    const attempt=await postJson(base,"/api/rooms/"+code+"/game/move",{...host,x:me.x+dx,y:me.y+dy});
    if(attempt.status===200){moved=attempt;break;}
    assert.equal(attempt.status,400);
    await new Promise(resolve=>setTimeout(resolve,90));
  }
  assert.ok(moved,"au moins une direction de déplacement doit passer");
  const movedMe=moved.data.game.players.find(player=>player.id===host.playerId);
  assert.ok(movedMe.x!==me.x||movedMe.y!==me.y);

  // Plafond de spectateurs : 1 déjà présent, on remplit jusqu'à 20, le 21e est refusé.
  for(let i=0;i<19;i++){
    const extra=await postJson(base,"/api/rooms/"+code+"/spectate",{});
    assert.equal(extra.status,201);
  }
  const tooMany=await postJson(base,"/api/rooms/"+code+"/spectate",{});
  assert.equal(tooMany.status,409);
});

test("limitation de débit : login bloqué en 429 après la limite (env de test)",async t=>{
  const {base}=await startServer(t,{CK_RATE_LIMIT_AUTH:"3"});
  const statuses=[];
  let last;
  for(let i=0;i<5;i++){
    last=await postJson(base,"/api/account/login",{username:"Testeur",password:"motdepasse123"});
    statuses.push(last.status);
  }
  // Sans base les 3 premières tentatives donnent 503, ensuite 429.
  assert.deepEqual(statuses,[503,503,503,429,429]);
  assert.match(last.data.error,/Trop de requêtes/);
  assert.ok(last.headers.get("retry-after"));
});

test("déplacement client : un seul gestionnaire tactile, envois sérialisés, clavier en ligne",async()=>{
  const {readFile}=await import("node:fs/promises");
  const app=await readFile(new URL("../client/app.js",import.meta.url),"utf8");
  const css=await readFile(new URL("../client/styles.css",import.meta.url),"utf8");
  // Régression 27/12 : deux handlers pointerdown envoyaient chaque déplacement
  // en double et le serveur refusait la moitié (« trop rapide »).
  assert.equal((app.match(/closest\("\.arrow-pad \[data-game-move\]"\)/g)||[]).length,1);
  assert.match(app,/gameMoveInFlight/);
  assert.match(app,/Clavier en partie en ligne/);
  assert.match(css,/\.live-controls button\{touch-action:none/);
  assert.match(css,/orientation:portrait\)\{\.live-controls\{position:sticky/);
});

test("réglages du salon : seul le créateur modifie durées et rôles",async t=>{
  const {base}=await startServer(t);
  const created=await postJson(base,"/api/rooms",{nickname:"Createur",maxPlayers:10,botCount:5,botDifficulty:"normal",map:"École abandonnée",visibility:"private"});
  assert.equal(created.status,201);
  const code=created.data.room.code;
  assert.equal(created.data.room.settings.discussionSeconds,12);
  assert.equal(created.data.room.settings.enabledRoles.length,22);
  const joined=await postJson(base,"/api/rooms/"+code+"/join",{nickname:"Invite"});
  assert.equal(joined.status,200);
  assert.equal(joined.data.room.settings.voteSeconds,48);
  // Un invité ne peut pas toucher aux réglages.
  const refused=await postJson(base,"/api/rooms/"+code+"/settings",{playerId:joined.data.playerId,playerToken:joined.data.playerToken,settings:{discussionSeconds:60}});
  assert.equal(refused.status,403);
  // Le créateur oui, et tout le monde voit les nouveaux réglages.
  const host={playerId:created.data.playerId,playerToken:created.data.playerToken};
  const updated=await postJson(base,"/api/rooms/"+code+"/settings",{...host,settings:{discussionSeconds:30,voteSeconds:90,enabledRoles:["Équipier","Ninja","Dodo"]}});
  assert.equal(updated.status,200);
  assert.equal(updated.data.room.settings.discussionSeconds,30);
  assert.deepEqual(updated.data.room.settings.enabledRoles,["Équipier","Ninja","Dodo"]);
  const seen=await (await fetch(base+"/api/rooms/"+code)).json();
  assert.equal(seen.room.settings.voteSeconds,90);
  // Garde-fou : aucun rôle Méchant = refus clair.
  const invalid=await postJson(base,"/api/rooms/"+code+"/settings",{...host,settings:{enabledRoles:["Équipier"]}});
  assert.equal(invalid.status,400);assert.match(invalid.data.error,/Méchant/);
});

test("chat de salon réel : bots prêts, message joueur, réponse bot, spectateur muet",async t=>{
  const {base}=await startServer(t);
  const created=await postJson(base,"/api/rooms",
    {nickname:"HôteChat",maxPlayers:6,botCount:3,map:"École abandonnée"});
  assert.equal(created.status,201);
  const code=created.data.room.code;
  const host={playerId:created.data.playerId,playerToken:created.data.playerToken};
  // Les bots disent « Prêt ! » dès la création, marqués comme bots.
  const seeded=created.data.room.chatMessages||[];
  assert.ok(seeded.length>=1&&seeded.every(m=>m.isBot),"messages bots du salon manquants");
  assert.match(seeded.map(m=>m.text).join(" " ),/Prêt|prêt|Présent/);

  // Message du joueur + réponse d'un bot.
  const sent=await postJson(base,"/api/rooms/"+code+"/chat",
    {...host,text:"Vous êtes prêts ? On lance la partie !"});
  assert.equal(sent.status,201);
  const texts=sent.data.room.chatMessages.map(m=>m.text);
  assert.ok(texts.some(text=>text.includes("Vous êtes prêts")));
  // Anti-spam : deux messages collés sont refusés proprement.
  const spam=await postJson(base,"/api/rooms/"+code+"/chat",{...host,text:"encore"});
  assert.equal(spam.status,400);

  const afterReply=await waitForRoom(base,code,room=>room.chatMessages.filter(m=>m.isBot).length>seeded.length);
  assert.ok(afterReply.chatMessages.some(m=>m.isBot&&/ready|Prêt|prêt|lance|start|Allez/.test(m.text)),
    "aucune réponse de bot dans le chat du salon");

  // Un spectateur ne peut pas parler dans le salon.
  const spectate=await postJson(base,"/api/rooms/"+code+"/spectate",{nickname:"Regardeur"});
  assert.equal(spectate.status,201);
  const spectatorChat=await postJson(base,"/api/rooms/"+code+"/chat",
    {playerId:spectate.data.spectatorId,playerToken:spectate.data.spectatorToken,
     spectatorId:spectate.data.spectatorId,spectatorToken:spectate.data.spectatorToken,text:"coucou"});
  assert.equal(spectatorChat.status,403);

  // Session invalide refusée, message vide refusé.
  const badSession=await postJson(base,"/api/rooms/"+code+"/chat",
    {playerId:host.playerId,playerToken:"faux",text:"coucou"});
  assert.equal(badSession.status,403);
});

test("chat de salon intelligent : les bots répondent aux questions sur le jeu",async t=>{
  const {base}=await startServer(t);
  const created=await postJson(base,"/api/rooms",
    {nickname:"HôteCurieux",maxPlayers:6,botCount:3,map:"Station spatiale chat"});
  assert.equal(created.status,201);
  const code=created.data.room.code;
  const host={playerId:created.data.playerId,playerToken:created.data.playerToken};
  const botName=created.data.room.players.find(p=>p.isBot).nickname;
  // Question directe à un bot par son pseudo : il répond sur le rôle demandé.
  const asked=await postJson(base,"/api/rooms/"+code+"/chat",
    {...host,text:botName+" que fait le detective ?"});
  assert.equal(asked.status,201);
  const askedRoom=await waitForRoom(base,code,room=>room.chatMessages.some(m=>m.isBot&&m.nickname===botName&&/inspecter/i.test(m.text)));
  const botReplies=askedRoom.chatMessages.filter(m=>m.isBot&&m.nickname===botName);
  assert.ok(botReplies.some(m=>/inspecter/i.test(m.text)),
    "le bot cité n'a pas expliqué le Détective : "+JSON.stringify(botReplies));
  // Question au groupe : un bot répond sur la carte du salon.
  await new Promise(resolve=>setTimeout(resolve,750));
  const mapAsked=await postJson(base,"/api/rooms/"+code+"/chat",
    {...host,text:"on est sur quelle carte ?"});
  assert.equal(mapAsked.status,201);
  const mapRoom=await waitForRoom(base,code,room=>room.chatMessages.some(m=>m.isBot&&/Station spatiale chat/.test(m.text)));
  assert.ok(mapRoom.chatMessages.some(m=>m.isBot&&/Station spatiale chat/.test(m.text)),
    "aucun bot n'a répondu sur la carte");
});
