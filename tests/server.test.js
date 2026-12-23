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

test("le serveur démarre sans base et protège les routes de compte et de jeu",async t=>{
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

  let health;
  for(let attempt=0;attempt<40;attempt++){
    if(child.exitCode!==null)assert.fail("Le serveur s'est arrêté : "+output);
    try{health=await fetch("http://127.0.0.1:"+port+"/health");break;}
    catch{await new Promise(resolve=>setTimeout(resolve,100));}
  }
  assert.ok(health,"Le serveur n'a pas répondu : "+output);
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{
    status:"ok",project:"CAT KILLEUR",stage:"jeu-en-developpement",database:false,gameplayReady:false
  });

  const home=await fetch("http://127.0.0.1:"+port+"/");
  assert.equal(home.status,200);
  assert.match(await home.text(),/CAT KILLEUR/);

  const client=await fetch("http://127.0.0.1:"+port+"/app.js");
  assert.equal(client.status,200);
  assert.match(await client.text(),/function drawGameMap/);

  const register=await fetch("http://127.0.0.1:"+port+"/api/account/register",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({username:"Testeur",password:"motdepasse123"})
  });
  assert.equal(register.status,503);
  const registerError=(await register.json()).error;
  assert.match(registerError,/PostgreSQL|DATABASE_URL|base de données/i);

  const createRoom=await fetch("http://127.0.0.1:"+port+"/api/rooms",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({nickname:"Testeur",maxPlayers:4,map:"École abandonnée"})
  });
  assert.equal(createRoom.status,401);
  const roomError=(await createRoom.json()).error;
  assert.match(roomError,/Connecte-toi|PostgreSQL|base de données/i);
});
