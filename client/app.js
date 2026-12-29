const view=document.querySelector("#view"),title=document.querySelector("#panel-title"),eyebrow=document.querySelector("#panel-eyebrow"),toast=document.querySelector("#toast"),connectionLabel=document.querySelector("#connection-label");
const savedSettings=(()=>{try{return JSON.parse(localStorage.getItem("cat-killeur-settings")||"{}");}catch{return{};}})();
function clampVolume(value,fallback){const n=Number(value);return Number.isFinite(n)?Math.min(1,Math.max(0,n)):fallback;}
const state={nickname:localStorage.getItem("cat-killeur-nickname")||"Invité",room:null,playerId:sessionStorage.getItem("ck-player-id"),playerToken:sessionStorage.getItem("ck-player-token"),spectator:false,lobbyPoll:null,liveStream:null,game:null,account:null,settings:{sound:savedSettings.sound!==false,music:savedSettings.music!==false,vibration:savedSettings.vibration!==false,soundVolume:clampVolume(savedSettings.soundVolume,.8),musicVolume:clampVolume(savedSettings.musicVolume,.55),sensitivity:Number(savedSettings.sensitivity)||1,controls:savedSettings.controls==="arrows"?"arrows":"joystick"}};
let gameRenderCanvas=null,gameRenderContext=null,gameRenderFrame=0,gameCamera=null,introFrame=0;const gameVisualPlayers=new Map();
if(typeof CanvasRenderingContext2D!=="undefined"&&!CanvasRenderingContext2D.prototype.roundRect){CanvasRenderingContext2D.prototype.roundRect=function(x,y,w,h,r){r=Math.min(r,w/2,h/2);this.moveTo(x+r,y);this.arcTo(x+w,y,x+w,y+h,r);this.arcTo(x+w,y+h,x,y+h,r);this.arcTo(x,y+h,x,y,r);this.arcTo(x,y,x+w,y,r);this.closePath();return this;};}
function saveSettings(){localStorage.setItem("cat-killeur-settings",JSON.stringify(state.settings));applyAudioSettings();if(state.account)api("/api/account/settings",{method:"PUT",body:JSON.stringify({sound:state.settings.sound,music:state.settings.music,vibrations:state.settings.vibration,soundVolume:state.settings.soundVolume,musicVolume:state.settings.musicVolume,sensitivity:state.settings.sensitivity,controls:state.settings.controls})}).catch(()=>{});}
/* Audio CAT KILLEUR : 100 % synthétisé en code avec WebAudio.
   Aucun fichier audio, aucune musique reprise d'un autre jeu.
   Rien ne démarre avant le premier toucher/clavier (règle iOS), et tout
   échec audio est silencieux : le jeu ne doit jamais être bloqué. */
let audioCtx=null,audioUnlocked=false,sfxGain=null,musicGain=null,noiseBuffer=null;
let desiredMusicTrack="menu",currentMusic=null;
const lastSfxAt=new Map();
function ensureAudio(){
 if(!audioUnlocked)return null;
 try{
  if(!audioCtx){
   const AudioCtor=window.AudioContext||window.webkitAudioContext;
   if(!AudioCtor)return null;
   audioCtx=new AudioCtor();
   const master=audioCtx.createDynamicsCompressor();
   master.threshold.value=-18;master.knee.value=18;master.ratio.value=6;
   master.attack.value=.004;master.release.value=.18;master.connect(audioCtx.destination);
   sfxGain=audioCtx.createGain();musicGain=audioCtx.createGain();
   sfxGain.connect(master);musicGain.connect(master);
  }
  if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});
  return audioCtx;
 }catch{return null;}
}
function applyAudioGains(){
 try{
  if(audioCtx&&sfxGain&&musicGain){
   const t=audioCtx.currentTime;
   sfxGain.gain.cancelScheduledValues(t);
   musicGain.gain.cancelScheduledValues(t);
   sfxGain.gain.linearRampToValueAtTime(state.settings.sound?.9*clampVolume(state.settings.soundVolume,.8):0,t+.08);
   musicGain.gain.linearRampToValueAtTime(state.settings.music?.42*clampVolume(state.settings.musicVolume,.55):0,t+.12);
  }
 }catch{}
}
function applyAudioSettings(){
 applyAudioGains();
 if(!state.settings.music||clampVolume(state.settings.musicVolume,.55)<=0)stopMusicTrack();
 else if(audioUnlocked&&desiredMusicTrack&&currentMusic?.name!==desiredMusicTrack)startMusicTrack(desiredMusicTrack);
}
function unlockAudio(){
 audioUnlocked=true;
 if(ensureAudio())applyAudioSettings();
}
document.addEventListener("pointerdown",unlockAudio,{capture:true});
document.addEventListener("keydown",unlockAudio,{capture:true});
document.addEventListener("visibilitychange",()=>{
 try{
  if(!audioCtx)return;
  if(document.hidden)audioCtx.suspend().catch(()=>{});
  else if(audioUnlocked)audioCtx.resume().catch(()=>{});
 }catch{}
});
function vibrate(pattern){try{if(state.settings.vibration&&navigator.vibrate)navigator.vibrate(pattern);}catch{}}
function tone(freq=660,dur=.18,type="sine",vol=.06,slideTo=null,delay=0){
 if(!state.settings.sound)return;
 const ctx=ensureAudio();if(!ctx||!sfxGain)return;
 try{
  const t=ctx.currentTime+Math.max(0,delay),o=ctx.createOscillator(),g=ctx.createGain();
  o.type=type;o.frequency.setValueAtTime(Math.max(20,freq),t);
  if(slideTo)o.frequency.exponentialRampToValueAtTime(Math.max(20,slideTo),t+dur);
  g.gain.setValueAtTime(.0001,t);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),t+Math.min(.025,dur*.3));
  g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g);g.connect(sfxGain);o.start(t);o.stop(t+dur+.03);
 }catch{}
}
function noiseBurst(dur=.18,vol=.04,filterFreq=900,delay=0,slideTo=null){
 if(!state.settings.sound)return;
 const ctx=ensureAudio();if(!ctx||!sfxGain)return;
 try{
  if(!noiseBuffer){
   noiseBuffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
   const data=noiseBuffer.getChannelData(0);
   for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  }
  const t=ctx.currentTime+Math.max(0,delay),src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain();
  src.buffer=noiseBuffer;src.loop=true;filter.type="bandpass";filter.Q.value=.8;
  filter.frequency.setValueAtTime(filterFreq,t);
  if(slideTo)filter.frequency.exponentialRampToValueAtTime(Math.max(40,slideTo),t+dur);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),t+.015);
  g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  src.connect(filter);filter.connect(g);g.connect(sfxGain);src.start(t);src.stop(t+dur+.03);
 }catch{}
}
function noteSeq(notes,step=.11,type="sine",vol=.055,dur=.22){
 notes.forEach((freq,i)=>{if(freq)tone(freq,dur,type,vol,null,i*step);});
}
function beep(freq=660){tone(freq,.16,"sine",.045);}
function sfx(name){
 if(!state.settings.sound)return;
 const now=Date.now(),minGap=name==="step"||name==="ghost-step"?170:name==="click"?45:70;
 if(now-(lastSfxAt.get(name)||0)<minGap)return;
 lastSfxAt.set(name,now);
 switch(name){
  case "click":tone(760,.07,"triangle",.035,620);break;
  case "back":tone(520,.09,"triangle",.035,390);break;
  case "notify":tone(880,.12,"sine",.04);tone(1175,.16,"sine",.035,null,.09);break;
  case "chat":tone(660,.08,"sine",.03,880);break;
  case "ready":noteSeq([659,880],.09,"triangle",.05,.18);break;
  case "join":noteSeq([523,659,784],.08,"triangle",.045,.2);break;
  case "step":noiseBurst(.055,.012,420+Math.random()*180,0,220);tone(150+Math.random()*35,.055,"triangle",.012,105);break;
  case "ghost-step":tone(720+Math.random()*160,.22,"sine",.014,980);break;
  case "task-open":tone(740,.13,"sine",.045,990);noiseBurst(.08,.012,1800);break;
  case "task-progress":tone(660,.1,"triangle",.04,880);break;
  case "task-done":noteSeq([784,988,1319],.1,"sine",.055,.26);break;
  case "fail":tone(220,.26,"sawtooth",.03,135);break;
  case "kill":noiseBurst(.22,.055,2400,0,300);tone(340,.32,"sawtooth",.06,55);tone(92,.38,"triangle",.08,42,.03);break;
  case "death":tone(392,.5,"triangle",.055,98);noiseBurst(.45,.025,700,0,180);break;
  case "ghost":tone(520,.75,"sine",.045,1180);tone(780,.9,"sine",.025,1560,.12);break;
  case "vent":noiseBurst(.42,.04,500,0,1800);tone(300,.45,"sine",.045,920);break;
  case "sabotage":case "alarm":
   for(let i=0;i<3;i++){tone(740,.18,"square",.038,554,i*.34);tone(554,.18,"square",.038,740,i*.34+.17);}
   break;
  case "repair":noteSeq([587,740,880,1175],.1,"triangle",.05,.26);break;
  case "door":noiseBurst(.28,.045,260,0,110);tone(145,.32,"square",.045,68);break;
  case "start":noteSeq([587,880],.13,"triangle",.055,.24);break;
  case "countdown":tone(587,.16,"square",.045);break;
  case "countdown-go":tone(1047,.38,"triangle",.07,1319);noteSeq([523,659,784,1047],.07,"sine",.04,.3);break;
  case "report":
   for(let i=0;i<2;i++){tone(932,.17,"square",.05,932,i*.38);tone(622,.2,"square",.05,622,i*.38+.18);}
   noiseBurst(.5,.025,1600,0,500);break;
  case "emergency":
   for(let i=0;i<3;i++)tone(1047,.16,"square",.05,784,i*.24);
   break;
  case "vote-select":tone(698,.1,"triangle",.04,880);break;
  case "vote":noteSeq([523,784],.1,"triangle",.055,.24);noiseBurst(.12,.018,1200,.08);break;
  case "eject":noiseBurst(.85,.04,500,0,2600);tone(880,.9,"sine",.045,196);break;
  case "buy":noteSeq([988,1319,1568],.08,"triangle",.055,.24);sfx("cataris");break;
  case "cataris":
   [1568,2093,2637,2093].forEach((freq,i)=>tone(freq,.16,"sine",.032,null,i*.055));
   break;
  case "equip":noteSeq([659,988],.09,"triangle",.05,.22);break;
  case "claim":noteSeq([784,988,1175,1568],.1,"triangle",.055,.3);break;
  case "power":tone(440,.28,"sine",.045,1320);noiseBurst(.22,.018,1400,0,2400);break;
  case "victory":
   noteSeq([523,659,784,1047,784,1047,1319],.14,"triangle",.065,.34);
   setTimeout(()=>sfx("miaou"),520);break;
  case "defeat":noteSeq([392,370,349,311],.24,"triangle",.055,.42);setTimeout(()=>sfx("meuh"),620);break;
  case "combo":noteSeq([880,1175,1568,2093],.07,"triangle",.06,.24);break;
  case "heartbeat":tone(58,.16,"sine",.11,44);tone(52,.14,"sine",.085,40,.19);break;
  case "sprint":noiseBurst(.16,.02,900,0,1800);break;
  case "miaou":
   tone(620,.38,"sine",.07,980);tone(980,.24,"sine",.055,540,.16);break;
  case "meuh":tone(185,.52,"triangle",.075,118);tone(92,.5,"sine",.045,70,.03);break;
  default:tone(660,.12,"sine",.035);
 }
}
/* Musiques originales en boucle : accords, basse et mélodie générés par un
   petit séquenceur. Volumes bas, transitions fondues, aucune boucle audio. */
const MUSIC_TRACKS={
 menu:{tempo:82,root:261.63,level:.5,wave:"triangle",chords:[[0,4,7,11],[9,0,4,7],[5,9,0,4],[7,11,2,5]],melody:[12,null,16,null,19,null,16,null,21,null,19,16,12,null,null,null,17,null,21,null,19,null,16,null,14,null,11,14,12,null,null,null]},
 lobby:{tempo:96,root:293.66,level:.46,wave:"triangle",chords:[[0,4,7,11],[9,0,4,7],[5,9,0,4],[7,11,2,5]],melody:[12,null,16,19,null,16,null,12,21,null,19,16,null,14,null,null,17,null,21,19,null,16,14,null,11,null,14,16,12,null,null,null],hat:.012},
 game:{tempo:104,root:220,level:.34,wave:"sine",chords:[[0,3,7,10],[-4,0,3,7],[-2,2,5,9],[-5,-1,2,5]],melody:[12,null,null,15,null,null,14,null,10,null,null,12,null,null,null,null,13,null,null,17,null,null,15,null,8,null,10,12,null,null,null,null],hat:.008},
 meeting:{tempo:76,root:246.94,level:.36,wave:"triangle",chords:[[0,3,7,10],[-4,0,3,7],[3,7,10,14],[-2,2,5,9]],melody:[12,null,15,null,14,null,12,null,10,null,12,null,15,null,null,null,17,null,15,null,14,null,12,null,10,null,8,10,12,null,null,null]},
 shop:{tempo:112,root:329.63,level:.42,wave:"triangle",chords:[[0,4,7,11],[5,9,0,4],[9,0,4,7],[7,11,2,5]],melody:[12,16,19,16,21,19,16,12,17,21,24,21,19,16,14,null,12,16,19,24,21,19,16,19,14,11,14,16,12,null,null,null],hat:.016},
 victory:{tempo:126,root:261.63,level:.48,wave:"triangle",chords:[[0,4,7,12],[5,9,12,17],[7,11,14,19],[0,4,7,12]],melody:[12,null,16,null,19,null,24,null,21,null,19,16,17,null,null,null,19,null,23,null,26,null,24,19,16,null,19,null,12,null,null,null],hat:.014},
 defeat:{tempo:68,root:220,level:.38,wave:"sine",chords:[[0,3,7,10],[-4,0,3,7],[-5,-1,2,5],[-2,2,5,9]],melody:[12,null,null,10,null,null,8,null,7,null,null,10,null,null,null,null,8,null,null,7,null,null,5,null,3,null,5,7,8,null,null,null]}
};
function musicNote(freq,when,dur,type,vol,bus,slideTo=null){
 const ctx=audioCtx;if(!ctx||!bus)return;
 try{
  const o=ctx.createOscillator(),g=ctx.createGain();
  o.type=type;o.frequency.setValueAtTime(freq,when);
  if(slideTo)o.frequency.exponentialRampToValueAtTime(slideTo,when+dur);
  g.gain.setValueAtTime(.0001,when);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002,vol),when+Math.min(.06,dur*.25));
  g.gain.exponentialRampToValueAtTime(.0001,when+dur);
  o.connect(g);g.connect(bus);o.start(when);o.stop(when+dur+.03);
 }catch{}
}
function scheduleMusicStep(music){
 const ctx=audioCtx,track=music.track,stepDur=60/track.tempo/2;
 if(music.nextTime<ctx.currentTime-.12)music.nextTime=ctx.currentTime+.06;
 while(music.nextTime<ctx.currentTime+.28){
  const step=music.step%32,bar=Math.floor(step/8),chord=track.chords[bar%track.chords.length];
  const freq=semi=>track.root*Math.pow(2,semi/12);
  if(step%8===0)for(const semi of chord)musicNote(freq(semi),music.nextTime,stepDur*8.4,"sine",.018,music.bus);
  if(step%4===0)musicNote(freq(chord[0]-12),music.nextTime,stepDur*3.4,"triangle",.035,music.bus);
  const melody=track.melody[step];
  if(melody!==null&&melody!==undefined)musicNote(freq(melody),music.nextTime,stepDur*1.75,track.wave,.038,music.bus);
  if(track.hat&&step%2===1){
   try{
    if(!noiseBuffer){
     noiseBuffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
     const data=noiseBuffer.getChannelData(0);
     for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
    }
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain();
    src.buffer=noiseBuffer;src.loop=true;filter.type="highpass";filter.frequency.value=6500;
    g.gain.setValueAtTime(track.hat,music.nextTime);
    g.gain.exponentialRampToValueAtTime(.0001,music.nextTime+.045);
    src.connect(filter);filter.connect(g);g.connect(music.bus);
    src.start(music.nextTime);src.stop(music.nextTime+.06);
   }catch{}
  }
  music.step++;music.nextTime+=stepDur;
 }
}
function stopMusicTrack(){
 if(!currentMusic)return;
 const music=currentMusic;currentMusic=null;
 clearInterval(music.timer);
 try{
  const t=audioCtx?.currentTime||0;
  music.bus.gain.cancelScheduledValues(t);
  music.bus.gain.linearRampToValueAtTime(0,t+.45);
  setTimeout(()=>{try{music.bus.disconnect();}catch{}},550);
 }catch{}
}
function startMusicTrack(name){
 if(!state.settings.music||!audioUnlocked||!MUSIC_TRACKS[name])return;
 const ctx=ensureAudio();if(!ctx||!musicGain)return;
 if(currentMusic?.name===name)return;
 stopMusicTrack();applyAudioGains();
 try{
  const track=MUSIC_TRACKS[name],bus=ctx.createGain();
  bus.gain.setValueAtTime(.0001,ctx.currentTime);
  bus.gain.exponentialRampToValueAtTime(track.level,ctx.currentTime+.7);
  bus.connect(musicGain);
  currentMusic={name,track,bus,step:0,nextTime:ctx.currentTime+.06,timer:null};
  scheduleMusicStep(currentMusic);
  currentMusic.timer=setInterval(()=>{if(currentMusic&&!document.hidden)scheduleMusicStep(currentMusic);},110);
 }catch{currentMusic=null;}
}
function setMusicTrack(name){
 desiredMusicTrack=MUSIC_TRACKS[name]?name:null;
 if(!desiredMusicTrack){stopMusicTrack();return;}
 if(currentMusic?.name!==desiredMusicTrack)startMusicTrack(desiredMusicTrack);
}
/* Compatibilité avec l'ancien nom utilisé par l'écran de partie. */
function startAmbient(gameId){setMusicTrack(state.game?.meeting?"meeting":"game");}
function stopAmbient(){stopMusicTrack();}
document.querySelector("#profile-name").textContent=state.nickname;
document.addEventListener("click",event=>{
 const button=event.target.closest("button,.nav-button,[data-action]");
 const specific=button?.closest("[data-vote-select],[data-vote-confirm],[data-buy-id],[data-buy-index],[data-claim-level],[data-game-task],[data-vent-action],#test-sound,#test-music");
 if(button&&!button.disabled&&!specific)sfx("click");
},{capture:true});
function notify(message){const same=toast.classList.contains("show")&&toast.textContent===message;if(!same){const lastSound=Math.max(0,...lastSfxAt.values());if(Date.now()-lastSound>450)sfx("notify");vibrate(25);toast.textContent=message;toast.classList.add("show");}clearTimeout(notify.timer);notify.timer=setTimeout(()=>toast.classList.remove("show"),2800);}
async function api(url,options={}){const response=await fetch(url,{cache:"no-store",...options,headers:{"Content-Type":"application/json","X-CK-Client":"1",...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok){const error=new Error(data.error||"Une erreur est survenue.");error.data=data;throw error;}return data;}
function setScreen(name,heading,label,html){document.body.classList.remove("ck-in-game","ck-actions-open");if(name==="shop")setMusicTrack("shop");else if(name!=="play")setMusicTrack("menu");if(name!=="play"){closeTaskModal();clearInterval(state.gameClock);}if(introFrame){cancelAnimationFrame(introFrame);introFrame=0;}if(typeof releaseGameMove==="function")releaseGameMove();if(typeof gameRenderFrame!=="undefined"&&gameRenderFrame){cancelAnimationFrame(gameRenderFrame);gameRenderFrame=0;}gameRenderCanvas=null;if(state.lobbyPoll){clearInterval(state.lobbyPoll);state.lobbyPoll=null;}if(state.liveStream){state.liveStream.close();state.liveStream=null;}title.textContent=heading;eyebrow.textContent=label;view.innerHTML=html;document.querySelectorAll(".nav-button").forEach(button=>button.classList.toggle("active",button.dataset.action===name));}
function authScreen(){
 setScreen("profile","Bienvenue dans CAT KILLEUR","COMPTE OU INVITÉ");
 view.innerHTML='<div class="auth-welcome"><div class="auth-mascots" aria-hidden="true"><span class="auth-cat">🐱</span><span class="auth-cow">🐮</span><span class="auth-star">✦</span></div><span class="card-kicker">CAT AND COW · IDENTITÉ DU JOUEUR</span><h2>Ton aventure commence ici.</h2><p>Connecte-toi pour garder ta progression, tes skins et tes Cataris — ou joue tout de suite en invité, sans compte.</p><div class="form-actions" style="justify-content:center;margin:14px 0"><button class="action-button" type="button" data-action="guest-play">🎮 JOUER EN INVITÉ</button></div><div class="auth-columns"><form id="login-form" class="auth-form"><h3>J’ai déjà un compte</h3><div class="field"><label for="login-username">PSEUDO</label><input id="login-username" name="username" required autocomplete="username"></div><div class="field"><label for="login-password">MOT DE PASSE</label><input id="login-password" name="password" type="password" required autocomplete="current-password"></div><button class="action-button" type="submit">SE CONNECTER →</button></form><form id="register-form" class="auth-form"><h3>Nouveau joueur</h3><div class="field"><label for="register-username">CHOISIS TON PSEUDO</label><input id="register-username" name="username" maxlength="18" minlength="3" required autocomplete="username"></div><div class="field"><label for="register-password">MOT DE PASSE · 10 CARACTÈRES MINIMUM</label><input id="register-password" name="password" type="password" minlength="10" maxlength="128" required autocomplete="new-password"></div><button class="action-button" type="submit">CRÉER MON COMPTE →</button></form></div><p class="notice-box auth-note">En invité, tu peux créer et rejoindre de vraies parties multijoueur. Le compte sert à sauvegarder progression, boutique et amis.</p></div>';
}
function profileScreen(){setScreen("profile","Mon compte","PROFIL / IDENTITÉ");if(state.account){view.innerHTML="<div class='form-card'><p class='screen-intro'>Connecté en tant que <b>"+escapeHtml(state.account.username)+"</b></p><p class='notice-box'>Solde : "+(state.account.isAdmin?"∞ Cataris (infini, administrateur 👑)":Number(state.account.cataris||0).toLocaleString('fr-FR')+" Cataris")+" · Niveau "+state.account.level+(state.account.isAdmin?" · 👑 Administrateur":"")+"</p>"+(state.account.isAdmin?"<div class='form-actions'><button class='action-button' type='button' data-action='admin'>👑 PANNEAU D'ADMINISTRATION</button></div>":"")+"<form id='nickname-form'><div class='field'><label for='new-nickname'>NOUVEAU PSEUDO (3 À 18 CARACTÈRES)</label><input id='new-nickname' name='nickname' maxlength='18' minlength='3' required value='"+escapeHtml(state.account.username)+"'></div><div class='form-actions'><button class='action-button' type='submit'>ENREGISTRER LE PSEUDO</button><button class='action-button muted' type='button' data-action='logout'>SE DÉCONNECTER</button></div></form></div>";return;}view.innerHTML="<div class='form-card'><h2>Créer un compte</h2><form id='register-form'><div class='field'><label for='register-username'>PSEUDO (3 À 18 CARACTÈRES)</label><input id='register-username' name='username' maxlength='18' minlength='3' required autocomplete='username'></div><div class='field' style='margin-top:12px'><label for='register-password'>MOT DE PASSE (10 CARACTÈRES MINIMUM)</label><input id='register-password' name='password' type='password' minlength='10' maxlength='128' required autocomplete='new-password'></div><div class='form-actions'><button class='action-button' type='submit'>CRÉER MON COMPTE</button></div></form><hr style='border-color:#456160;margin:22px 0'><h2>Déjà inscrit ?</h2><form id='login-form'><div class='field'><label for='login-username'>PSEUDO</label><input id='login-username' name='username' required autocomplete='username'></div><div class='field' style='margin-top:12px'><label for='login-password'>MOT DE PASSE</label><input id='login-password' name='password' type='password' required autocomplete='current-password'></div><div class='form-actions'><button class='action-button muted' type='submit'>SE CONNECTER</button></div></form><p class='notice-box' style='margin-top:16px'>Connecte-toi pour retrouver ton profil et ta progression.</p></div>";}
let lastAnnouncementId=sessionStorage.getItem("ck-announcement-id")||"";
async function checkAnnouncement(){try{const data=await api("/api/announcement");const announcement=data.announcement;if(announcement&&announcement.id!==lastAnnouncementId){lastAnnouncementId=announcement.id;sessionStorage.setItem("ck-announcement-id",announcement.id);notify("📣 "+announcement.message);}}catch{}}
let lastModerationAlertId=sessionStorage.getItem("ck-moderation-alert-id")||"";
function showModerationAlerts(alerts){const latest=(alerts||[])[0];if(latest&&latest.id!==lastModerationAlertId){lastModerationAlertId=latest.id;sessionStorage.setItem("ck-moderation-alert-id",latest.id);notify("🚨 Signalement modération : "+latest.nickname+" ("+(latest.isAdmin?"admin, ":"")+"avertissement "+latest.strike+") dans le salon "+(latest.roomCode||"?")+". Ouvre le panneau admin pour le détail.");}}
async function checkModerationAlerts(){if(!state.account?.isAdmin)return;try{const data=await api("/api/account/me");showModerationAlerts(data.moderationAlerts);}catch{}}
setInterval(()=>{checkAnnouncement();checkModerationAlerts();},60000);
async function loadAccount(){try{const data=await api("/api/account/me");state.account=data.account;state.nickname=data.account.username;if(data.account.settings){state.settings={sound:data.account.settings.sound!==false,music:data.account.settings.music!==false,vibration:data.account.settings.vibrations!==false,soundVolume:clampVolume(data.account.settings.soundVolume,.8),musicVolume:clampVolume(data.account.settings.musicVolume,.55),sensitivity:Number(data.account.settings.sensitivity)||1,controls:data.account.settings.controls==="arrows"?"arrows":"joystick"};localStorage.setItem("cat-killeur-settings",JSON.stringify(state.settings));applyAudioSettings();}localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;if(data.warnings?.length){notify("⚠️ Avertissement : "+data.warnings.map(warning=>warning.message).join(" · "));api("/api/account/warnings/ack",{method:"POST",body:"{}"}).catch(()=>{});}showModerationAlerts(data.moderationAlerts);checkAnnouncement();}catch{state.account=null;checkAnnouncement();}}
function cellScreen(error){const until=error.data?.cellUntil?new Date(error.data.cellUntil):null;const end=until?until.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}):"";const remaining=until?Math.max(1,Math.ceil((until-Date.now())/60000)):120;const remainingText=remaining>=60?Math.floor(remaining/60)+" h "+String(remaining%60).padStart(2,"0"):remaining+" minutes";setScreen("profile","Cellule","🔒 CELLULE");view.innerHTML="<div class='form-card' style='text-align:center'><div style='font-size:64px' aria-hidden='true'>🔒</div><h2>Tu es en cellule</h2><p class='screen-intro'>Les 2 places d'administrateur avec le code 7A3 sont déjà prises. Ton compte est en cellule pendant 2 heures : tu ne peux pas te connecter ni jouer pendant ce temps.</p><p class='notice-box'>⏳ Temps restant : environ <b>"+remainingText+"</b>"+(end?" · sortie vers <b>"+end+"</b>":"")+"</p><p class='screen-intro'>Retirer 7A3 de ton pseudo ne raccourcit pas la cellule. Après la sortie, tu pourras te reconnecter normalement et changer de pseudo.</p><div class='form-actions' style='justify-content:center'><button class='action-button' type='button' data-action='home'>RETOUR À L'ACCUEIL</button></div></div>";}
async function submitAccountForm(form,endpoint){const values=Object.fromEntries(new FormData(form));try{const data=await api(endpoint,{method:"POST",body:JSON.stringify(values)});state.account=data.account;state.nickname=data.account.username;localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;homeScreen();notify("Compte connecté.");}catch(error){if(error.data?.code==="cell_7a3")cellScreen(error);else notify(error.message);}}
const shopSkins = [["Roi solaire","Légendaire",20000,"Armure ivoire et or, cape rouge profond et couronne solaire."],["Gardien des abysses","Épique",15000,"Combinaison bleu nuit, hublot lumineux et bulles."],["Dragon de jade","Légendaire",0,"Écailles vert jade, cornes sculptées et fumée légère."],["Astronaute nébuleuse","Épique",700000,"Combinaison violette et visière étoilée."],["Samouraï écarlate","Légendaire",1000000,"Armure rouge sombre et ruban animé."],["Sorcier des lucioles","Épique",207,"Cape bleu pétrole, chapeau et lucioles."],["Chevalier de cristal","Légendaire",25000,"Plastron translucide et reflets cyan."],["Ninja nocturne","Épique",200,"Tenue anthracite et foulard violet."],["Botaniste lunaire","Rare",500,"Salopette sauge et sac de graines."],["DJ néon","Épique",3000,"Casque audio et veste rose électrique."],["Explorateur jungle","Rare",1200,"Chapeau, sac d'expédition et foulard vert."],["Prince des marées","Épique",8000,"Cape turquoise et coquillage royal."],["Cyber samouraï","Légendaire",60000,"Armure graphite et lignes magenta."],["Détective vintage","Rare",900,"Manteau noisette, casquette et loupe."],["Champion des étoiles","Épique",5000,"Veste sportive bleue et médailles."],["Gardien des récoltes","Rare",700,"Cape automnale et couronne de glands."],["Alchimiste doré","Épique",12000,"Tablier brodé, fioles et gants dorés."],["Yéti des neiges","Épique",4000,"Fourrure blanche stylisée et écharpe cyan."],["Gardien du temple","Légendaire",10000,"Tunique sable et ornements turquoise."],["Pâtissier nuage","Rare",200,"Veste pastel et toque crème."],["Pharaon solaire","Légendaire",6000,"Coiffe lapis-lazuli et bijoux dorés."],["Esprit des aurores","Légendaire",18000,"Cape cyan-violet et couronne lumineuse."],["Capitaine pirate","Épique",4500,"Chapeau de pirate, cache-œil et trésor de Cataris."],["Vampire de minuit","Épique",6000,"Cape noire, col relevé et petites dents pointues."],["Ange gardien","Légendaire",15000,"Auréole dorée, ailes blanches et lumière douce."],["Démon gentil","Épique",5500,"Cornes rouges et sourire malicieux, costume de chat démon."],["Roi des glaces","Légendaire",18000,"Couronne de glace, cape givrée et flocons scintillants."],["Pompier héros","Rare",1500,"Casque rouge, veste de secours et courage de chat."],["Policier chat","Rare",1800,"Casquette bleue, badge doré et regard qui veille."],["Docteur Miaou","Rare",1600,"Blouse blanche, croix rouge et stéthoscope."],["Cow-boy du désert","Rare",1400,"Chapeau de cow-boy, foulard rouge et bottes de sable."],["Super Chat","Légendaire",25000,"Masque de héros, cape rouge et emblème patte."],["Citrouille d'Halloween","Épique",3500,"Chapeau citrouille, sourire lumineux et feuilles d'automne."],["Père Noël","Épique",4000,"Bonnet rouge, barbe blanche et hotte de cadeaux."],["Robot Cataris","Épique",8000,"Antenne lumineuse, yeux cyan et plaque métallique."],["Ninja doré","Légendaire",30000,"Tenue noire et or, bandeau royal et shuriken doré."],["Sirène du lagon","Épique",7000,"Diadème de perles, écailles turquoise et coquillages."],["Fantôme du brouillard","Rare",2200,"Voile translucide, yeux doux et brume légère."],["Licorne arc-en-ciel","Légendaire",22000,"Corne dorée, crinière arc-en-ciel et étoiles."],["Dino jurassique","Épique",6500,"Crête de dinosaure en costume et écailles vertes."],["Abeille miel","Rare",1100,"Antennes jaunes, rayures noires et ailes translucides."],["Renard de feu","Épique",5000,"Petites oreilles de renard en costume, pelage orange et flamme douce."],["Hadès","Divine",50000000,"Dieu des enfers : armure obsidienne gravée, flammes bleues et violettes, aura sombre."],["Zeus","Divine",700000000,"Dieu de la foudre : armure d'or céleste, éclairs dorés et aura divine."]];
/* Boutique du jour : sélection et promos calculées par le serveur à partir
   de la date, elle change toute seule à minuit (heure de Paris). */
let dailyShopTimer=null;
function renderDailyShop(daily){
 const section=document.querySelector('#daily-shop'),gridEl=document.querySelector('#daily-grid'),countdown=document.querySelector('#daily-countdown');
 if(!section||!gridEl)return;
 if(dailyShopTimer){clearInterval(dailyShopTimer);dailyShopTimer=null;}
 if(!daily||!Array.isArray(daily.items)||!daily.items.length){gridEl.innerHTML='<div class="empty-state">La sélection du jour arrive bientôt.</div>';return;}
 const categoryLabels={skin:'Skin',pet:'Animal',accessory:'Accessoire',decoration:'Décoration de lobby'};
 gridEl.innerHTML=daily.items.map(item=>'<article class="skin-card daily-card"><div class="skin-art"><canvas class="skin-preview" width="220" height="150" data-preview-'+escapeHtml(item.category||'skin')+'="'+escapeHtml(item.id)+'" role="img" aria-label="Aperçu du chat avec '+escapeHtml(item.name)+'"></canvas><span class="daily-badge">-'+Number(item.discountPercent)+'%</span>'+(item.isNew?'<span class="daily-new">NOUVEAU</span>':'')+'</div><div class="skin-copy"><span class="skin-rarity">'+escapeHtml(item.rarity)+' · '+escapeHtml(categoryLabels[item.category]||'Objet')+'</span><h3>'+escapeHtml(item.name)+'</h3><p>'+escapeHtml(item.description||'')+'</p><div class="skin-price"><s class="daily-old-price">'+Number(item.originalPrice).toLocaleString('fr-FR')+'</s> '+Number(item.promoPrice).toLocaleString('fr-FR')+' CATARIS</div><button class="action-button" type="button" data-buy-id="'+escapeHtml(item.id)+'" '+(item.owned?'disabled title="Déjà dans ton inventaire"':!state.account?'disabled title="Connecte-toi pour acheter"':'')+'>'+(item.owned?'DÉJÀ POSSÉDÉ ✓':'ACHETER EN PROMO')+'</button></div></article>').join('');
 paintSkinPreviews(gridEl);
 const endsAt=daily.endsAt?new Date(daily.endsAt).getTime():NaN;
 if(countdown&&Number.isFinite(endsAt)){
  const tick=()=>{if(!document.contains(countdown)){clearInterval(dailyShopTimer);dailyShopTimer=null;return;}const left=endsAt-Date.now();if(left<=0){clearInterval(dailyShopTimer);dailyShopTimer=null;shopScreen();return;}const totalSeconds=Math.floor(left/1000),hours=Math.floor(totalSeconds/3600),minutes=Math.floor(totalSeconds%3600/60),seconds=totalSeconds%60;countdown.textContent='⏳ Nouvelle sélection dans '+hours+' h '+String(minutes).padStart(2,'0')+' min '+String(seconds).padStart(2,'0')+' s';};
  tick();dailyShopTimer=setInterval(tick,1000);
 }
}
function shopScreen(){
setScreen('shop','Boutique','CATALOGUE / SKINS');
const icons=['👑','🌊','🐉','🚀','⚔️','✨','💎','🥷','🌿','🎧','🌴','🐚','🤖','🔎','⭐','🍂','🧪','❄️','🏛️','☁️','☀️','🌌'];
view.innerHTML='<p class="screen-intro">Skins, animaux, accessoires et décorations · Prix en Cataris · Objets cosmétiques.</p><section id="daily-shop" class="daily-shop" aria-label="Boutique du jour"><div class="daily-shop-head"><h2>⭐ Boutique du jour</h2><span id="daily-countdown" class="daily-countdown">Nouvelle sélection chaque jour à minuit</span></div><p class="daily-shop-note">Sélection automatique du jour : promos jusqu\'à -50 %, elle change toute seule à minuit.</p><div id="daily-grid" class="shop-grid"><div class="empty-state">Chargement de la sélection du jour…</div></div></section><h2 class="pass-section-title">Catalogue complet</h2><div class="shop-toolbar"><label for="skin-search">RECHERCHER</label><input id="skin-search" type="search" placeholder="Nom du skin..."><label for="skin-rarity">RARETÉ</label><select id="skin-rarity"><option value="all">Toutes</option><option>Rare</option><option>Épique</option><option>Légendaire</option><option>Divine</option></select></div><div id="skin-grid" class="shop-grid"></div><p class="notice-box">Les achats sont validés par le serveur et nécessitent un compte connecté et un solde suffisant.</p>';
const grid=document.querySelector('#skin-grid'),search=document.querySelector('#skin-search'),rarity=document.querySelector('#skin-rarity');
let ownedIds=new Set();
function render(){const term=search.value.trim().toLocaleLowerCase('fr');const selected=rarity.value;const filtered=shopSkins.filter(s=>(selected==='all'||s[1]===selected)&&s[0].toLocaleLowerCase('fr').includes(term));grid.innerHTML=filtered.length?filtered.map(s=>{const i=shopSkins.indexOf(s);return '<article class="skin-card'+(s[1]==='Divine'?' divine-card':'')+'"><div class="skin-art"><canvas class="skin-preview" width="220" height="150" data-preview-skin="'+SKIN_IDS[i]+'" role="img" aria-label="Aperçu du chat avec le skin '+escapeHtml(s[0])+'"></canvas></div><div class="skin-copy"><span class="skin-rarity">'+s[1]+'</span><h3>'+escapeHtml(s[0])+'</h3><p>'+escapeHtml(s[3])+'</p><div class="skin-price">'+(s[2]===0?'GRATUIT':s[2].toLocaleString('fr-FR')+' CATARIS')+'</div><button class="action-button" type="button" data-buy-index="' + i + '" ' + (ownedIds.has(SKIN_IDS[i]) ? 'disabled title="Déjà dans ton inventaire"' : !state.account ? 'disabled title="Connecte-toi pour acheter"' : '') + '>' + (ownedIds.has(SKIN_IDS[i]) ? 'DÉJÀ POSSÉDÉ ✓' : s[2]===0 ? 'RÉCUPÉRER' : 'ACHETER') + '</button></div></article>';}).join(''):'<div class="empty-state">Aucun skin ne correspond à ta recherche.</div>';}
const baseRender=render;render=function(){baseRender();paintSkinPreviews(grid);};search.addEventListener('input',render);rarity.addEventListener('change',render);render();
api('/api/shop/items').then(data=>{ownedIds=new Set((data.items||[]).filter(i=>i.owned).map(i=>i.id));render();renderDailyShop(data.daily);const items=(data.items||[]).filter(i=>i.category&&i.category!=='skin');if(!items.length)return;const extra=document.createElement('div');extra.innerHTML='<h2 class="pass-section-title">Animaux, accessoires et décorations</h2><div class="shop-grid">'+items.map(item=>'<article class="skin-card"><div class="skin-art"><canvas class="skin-preview" width="220" height="150" data-preview-'+item.category+'="'+escapeHtml(item.id)+'" role="img" aria-label="Aperçu du chat avec '+escapeHtml(item.name)+'"></canvas></div><div class="skin-copy"><span class="skin-rarity">'+escapeHtml(item.rarity)+' · '+escapeHtml({pet:'Animal',accessory:'Accessoire',decoration:'Décoration de lobby'}[item.category]||item.category)+'</span><h3>'+escapeHtml(item.name)+'</h3><p>'+escapeHtml(item.description)+'</p><div class="skin-price">'+(Number(item.price_cataris)===0?'GRATUIT':Number(item.price_cataris).toLocaleString('fr-FR')+' CATARIS')+'</div><button class="action-button" type="button" data-buy-id="'+escapeHtml(item.id)+'" '+(item.owned?'disabled title="Déjà dans ton inventaire"':!state.account?'disabled title="Connecte-toi pour acheter"':'')+'>'+(item.owned?'DÉJÀ POSSÉDÉ ✓':'ACHETER')+'</button></div></article>').join('')+'</div>';grid.after(extra);paintSkinPreviews(extra);}).catch(()=>{});
}
const shopItemIds=["roi-solaire","gardien-abysses","dragon-jade","astronaute-nebuleuse","samourai-ecarlate","sorcier-lucioles","chevalier-cristal","ninja-nocturne","botaniste-lunaire","dj-neon","explorateur-jungle","prince-marees","cyber-samourai","detective-vintage","champion-etoiles","gardien-recoltes","alchimiste-dore","yeti-neiges","gardien-temple","patissier-nuage","pharaon-solaire","esprit-aurores","capitaine-pirate","vampire-minuit","ange-gardien","demon-gentil","roi-glaces","pompier-hero","policier-chat","docteur-miaou","cowboy-desert","super-chat","citrouille-halloween","pere-noel","robot-cataris","ninja-dore","sirene-lagon","fantome-brouillard","licorne-arc-en-ciel","dino-jurassique","abeille-miel","renard-feu","hades","zeus"];
async function inventoryScreen(){setScreen("inventory","Mon inventaire","OBJETS / SKINS");if(!state.account){view.innerHTML="<div class='empty-state'>Connecte-toi pour consulter ton inventaire.</div>";return;}try{const data=await api("/api/inventory");view.innerHTML=data.items.length?'<div class="shop-grid">'+data.items.map(item=>'<article class="skin-card"><div class="skin-art"><canvas class="skin-preview" width="220" height="150" data-preview-'+(item.category||'skin')+'="'+escapeHtml(item.id)+'" role="img" aria-label="Aperçu du chat avec '+escapeHtml(item.name)+'"></canvas></div><div class="skin-copy"><span class="skin-rarity">'+escapeHtml(item.rarity)+' · '+escapeHtml({skin:'Skin',pet:'Animal',accessory:'Accessoire',decoration:'Décoration de lobby'}[item.category]||'Objet')+'</span><h3>'+escapeHtml(item.name)+'</h3><p>'+escapeHtml(item.description)+'</p><button class="action-button" data-equip="'+escapeHtml(item.id)+'">ÉQUIPER</button></div></article>').join("")+'</div>':'<div class="empty-state">Ton inventaire est vide. Le Dragon de jade est gratuit dans la boutique.</div>';paintSkinPreviews(view);}catch(error){view.innerHTML='<div class="empty-state">'+escapeHtml(error.message)+'</div>';}}

async function friendsScreen(){
 setScreen("friends","Mes amis","COMMUNAUTÉ / AMIS");
 if(!state.account){view.innerHTML='<div class="empty-state">Connecte-toi pour gérer tes amis.</div>';return;}
 view.innerHTML='<div class="form-card"><h2>Ajouter un ami</h2><form id="friend-request-form"><div class="field"><label for="friend-username">PSEUDO EXACT</label><input id="friend-username" name="username" minlength="3" maxlength="18" required placeholder="Pseudo du joueur"></div><div class="form-actions"><button class="action-button" type="submit">ENVOYER UNE DEMANDE</button><button class="action-button muted" type="button" data-action="refresh-friends">ACTUALISER</button></div></form></div><div class="friends-columns"><section class="form-card"><h2>Invitations à des salons</h2><div id="invitations-list" class="friend-list">Chargement…</div><h2 style="margin-top:20px">Mes amis</h2><div id="friends-list" class="friend-list">Chargement…</div></section><section class="form-card"><h2>Demandes reçues</h2><div id="incoming-list" class="friend-list">Chargement…</div><h2 style="margin-top:20px">Demandes envoyées</h2><div id="outgoing-list" class="friend-list">Chargement…</div></section></div>';
 await refreshFriends();
}
async function refreshFriends(){
 try{
  const data=await api("/api/friends");
  const friends=document.querySelector("#friends-list"),incoming=document.querySelector("#incoming-list"),outgoing=document.querySelector("#outgoing-list");try{const inv=await api("/api/invitations");const box=document.querySelector("#invitations-list");if(box){const list=inv.invitations||[];box.innerHTML=list.length?list.map(item=>'<div class="friend-row"><span class="friend-avatar">🎮</span><strong>Salon '+escapeHtml(item.roomCode||item.code)+'</strong><span>'+escapeHtml(item.fromUsername||item.from||'')+'</span><button class="action-button" data-join-code="'+escapeHtml(item.roomCode||item.code)+'">REJOINDRE</button></div>').join(''):'<div class="empty-state">Aucune invitation pour le moment.</div>';}}catch{}
  if(!friends)return;
  friends.innerHTML=data.friends.length?data.friends.map(item=>'<div class="friend-row"><span class="friend-avatar">🐾</span><strong>'+escapeHtml(item.username)+'</strong><span class="friend-state">AMI</span></div>').join(""):'<div class="empty-state">Tu n’as pas encore d’amis.</div>';
  incoming.innerHTML=data.incoming.length?data.incoming.map(item=>'<div class="friend-row"><span class="friend-avatar">🐱</span><strong>'+escapeHtml(item.username)+'</strong><button class="action-button" data-friend-id="'+escapeHtml(item.id)+'" data-friend-status="accepted">ACCEPTER</button><button class="action-button muted" data-friend-id="'+escapeHtml(item.id)+'" data-friend-status="rejected">REFUSER</button></div>').join(""):'<div class="empty-state">Aucune demande reçue.</div>';
  outgoing.innerHTML=data.outgoing.length?data.outgoing.map(item=>'<div class="friend-row"><span class="friend-avatar">🐮</span><strong>'+escapeHtml(item.username)+'</strong><span class="friend-state">EN ATTENTE</span></div>').join(""):'<div class="empty-state">Aucune demande envoyée.</div>';
 }catch(error){const list=document.querySelector("#friends-list");if(list)list.innerHTML='<div class="empty-state">'+escapeHtml(error.message)+'</div>';}
}

async function passScreen(){
 setScreen("pass","Passe de combat","SAISONS / PROGRESSION");
 if(!state.account){view.innerHTML='<div class="empty-state">Connecte-toi pour consulter ta progression du passe.</div>';return;}
 view.innerHTML='<div class="empty-state">Chargement de ta saison…</div>';
 try{
  const data=await api("/api/pass");
  if(!data.active){view.innerHTML='<div class="form-card"><span class="card-kicker">ÉVÉNEMENT SPÉCIAL</span><h2>'+escapeHtml(data.season.name)+'</h2><p>'+escapeHtml(data.message)+'</p></div>';return;}
  const p=data.progress,percent=Math.min(100,Math.round(p.xpInLevel/p.xpPerLevel*100));
  view.innerHTML='<div class="pass-hero"><span class="card-kicker">SAISON '+data.season.number+' · CAT AND COW</span><h2>'+escapeHtml(data.season.name)+'</h2><div class="pass-level">NIVEAU '+p.level+' <span>'+p.xp.toLocaleString("fr-FR")+' XP</span></div><div class="pass-progress"><span style="width:'+percent+'%"></span></div><p class="pass-hint">'+(p.level===27?"Niveau maximum atteint":(p.xpPerLevel-p.xpInLevel)+' XP avant le niveau suivant')+'</p><div class="pass-tracks"><span>PISTE GRATUITE · ACTIVE</span><span>PISTE PREMIUM · '+(p.premiumUnlocked?'ACTIVE':'VERROUILLÉE')+'</span></div></div><h2 class="pass-section-title">Les 27 niveaux</h2><div class="pass-level-grid">'+data.rewards.free.map((reward,index)=>'<article class="pass-reward '+(reward.level<=p.level?'unlocked':'locked')+'"><div class="pass-reward-top"><b>NIV. '+reward.level+'</b><span>'+(reward.level<=p.level?'DÉBLOQUÉ':'VERROUILLÉ')+'</span></div><div class="pass-reward-icon">'+(reward.level===5?'🐰':reward.level===27?'👑':reward.level%3===0?'🪙':'🎖️')+'</div><strong>'+escapeHtml(reward.label)+'</strong><small>Gratuit</small></article>').join("")+'</div>'+claimSection(p,data)+'<p class="notice-box">La progression est sauvegardée sur ton compte. Aucun avantage de gameplay ne sera vendu : que du cosmétique et des Cataris.</p>';
 }catch(error){view.innerHTML='<div class="empty-state">'+escapeHtml(error.message)+'</div>';}
}
function claimSection(p,data){
 const claimedFree=p.claimedFreeLevels||[],claimedPremium=p.claimedPremiumLevels||[];
 const btn=(level,track,claimed,unlocked)=>claimed?'<span class="friend-state">RÉCUPÉRÉ ✓</span>':unlocked?'<button class="action-button" data-claim-level="'+level+'" data-claim-track="'+track+'">RÉCUPÉRER</button>':'<span class="friend-state">VERROUILLÉ</span>';
 let html='<h2 class="pass-section-title">Récupérer mes récompenses</h2><div class="friend-list">';
 for(const r of data.rewards.free){if(r.level<=p.level||claimedFree.includes(r.level))html+='<div class="friend-row"><span>🎁 Niveau '+r.level+' · '+escapeHtml(r.label)+' (gratuit)</span>'+btn(r.level,'free',claimedFree.includes(r.level),r.level<=p.level)+'</div>';}
 for(const r of data.rewards.premium){if(r.level<=p.level||claimedPremium.includes(r.level))html+='<div class="friend-row"><span>👑 Niveau '+r.level+' · '+escapeHtml(r.label)+' (premium)</span>'+btn(r.level,'premium',claimedPremium.includes(r.level),r.level<=p.level&&p.premiumUnlocked)+'</div>';}
 return html+'</div>';
}
function homeScreen(){state.room=null;setMusicTrack("menu");setScreen("play","Prêt à jouer ?","CAT AND COW PRÉSENTE",`
<div class="welcome-grid"><article class="welcome-card feature-card"><div class="feature-art intro-art">
<canvas id="intro-stage" width="640" height="440" role="img" aria-label="Un chat et une vache arrivent en marchant : le chat dit Miaou, la vache répond Meuh"></canvas>
<span class="intro-bubble intro-bubble-cat" id="intro-bubble-cat" hidden>Miaou&nbsp;!</span>
<span class="intro-bubble intro-bubble-cow" id="intro-bubble-cow" hidden>Meuh&nbsp;!</span>
<span class="intro-logo" id="intro-logo">CAT <b>KILLEUR</b></span>
<button class="intro-skip" type="button" data-action="play">Passer&nbsp;›</button>
</div><div class="feature-copy"><span class="card-kicker">DÉDUCTION · BLUFF · CHATS</span><h2>Qui est le traître&nbsp;?</h2><p>Fais tes tâches, surveille les autres chats… et démasque les méchants avant qu'il ne soit trop tard.</p><button class="primary-button" data-action="play">JOUER <span>→</span></button></div></article><article class="welcome-card quick-card"><span class="quick-icon">✦</span><span class="card-kicker">PARTIES EN LIGNE</span><h3>Retrouve tes amis</h3><p>Crée ton salon, partage le code et lance la partie. Sans compte, en invité.</p><button class="outline-button" data-action="online">OUVRIR LES SALONS <span>→</span></button></article></div><div class="bottom-strip"><span><i class="pulse"></i> SERVEUR <b id="server-state">VÉRIFICATION</b></span><span>4 À 20 JOUEURS · 22 RÔLES · 9 CARTES</span></div>`);
startIntro();}

/* Intro CAT AND COW : un chat et une vache arrivent en marchant, le chat dit
   « Miaou ! », la vache répond « Meuh ! », le logo tombe en rebondissant.
   Toucher la scène passe à la pose finale ; reduced-motion = pose finale. */
function playVoice(kind){
 if(!state.settings.sound)return;
 sfx(kind==="miaou"?"miaou":"meuh");
}
function startIntro(){
 const canvas=document.querySelector("#intro-stage");if(!canvas)return;
 const ctx=canvas.getContext("2d"),W=canvas.width,H=canvas.height;
 const bubbleCat=document.querySelector("#intro-bubble-cat"),bubbleCow=document.querySelector("#intro-bubble-cow"),logo=document.querySelector("#intro-logo");
 const reduced=typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches;
 let start=null,skipped=reduced,voiced=false;
 const ease=t=>1-Math.pow(1-t,3);
 function draw(now){
  if(!canvas.isConnected){introFrame=0;return;}
  if(start===null)start=now;
  const t=skipped?4000:now-start;
  // Fond : nuit étoilée bleu/violet, sol de cour éclairé.
  const sky=ctx.createLinearGradient(0,0,0,H);sky.addColorStop(0,"#1a237e");sky.addColorStop(.62,"#311b92");sky.addColorStop(1,"#12082e");
  ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
  for(let i=0;i<70;i++){const x=(i*97)%W,y=(i*61)%(H*.62),tw=.35+.65*Math.abs(Math.sin(now/700+i));ctx.fillStyle="rgba(255,255,255,"+(.25*tw)+")";ctx.beginPath();ctx.arc(x,y,i%5===0?2.2:1.3,0,Math.PI*2);ctx.fill();}
  ctx.fillStyle="#283593";ctx.beginPath();ctx.ellipse(W/2,H+40,W*.72,150,0,Math.PI,Math.PI*2);ctx.fill();
  ctx.fillStyle="#3949ab";ctx.beginPath();ctx.ellipse(W/2,H+52,W*.6,128,0,Math.PI,Math.PI*2);ctx.fill();
  const spot=ctx.createRadialGradient(W/2,H*.78,10,W/2,H*.78,W*.42);spot.addColorStop(0,"rgba(128,222,234,.34)");spot.addColorStop(1,"rgba(128,222,234,0)");
  ctx.fillStyle=spot;ctx.fillRect(0,0,W,H);
  // Entrées : le chat vient de la gauche, la vache de la droite, en marchant.
  const catIn=ease(Math.min(1,t/1150)),cowIn=ease(Math.min(1,Math.max(0,(t-260)/1150)));
  const groundY=H*.76;
  const catX=-70+(W*.38+70)*catIn,catWalk=catIn<1?now/95:now/620;
  const cowX=W+80-(W*.38+80)*cowIn,cowWalk=cowIn<1?now/130:now/780;
  ctx.save();ctx.translate(catX,groundY);ctx.scale(2.15,2.15);ctx.translate(-catX,-groundY);
  drawCat(ctx,catX,groundY,"#00e5ff","#e0f7fa",catWalk,true,null,{moving:catIn<1,dirX:1,dirY:0,time:now});
  ctx.restore();
  ctx.save();ctx.translate(cowX,groundY+6);ctx.scale(2.15,2.15);ctx.translate(-cowX,-(groundY+6));
  drawCow(ctx,cowX,groundY+6,"#f5e6c8",cowWalk,false,{moving:cowIn<1,dirX:-1,time:now});
  ctx.restore();
  if(bubbleCat)bubbleCat.hidden=t<1250;
  if(bubbleCow)bubbleCow.hidden=t<1900;
  if(logo)logo.classList.toggle("landed",t>=2350);
  introFrame=requestAnimationFrame(draw);
 }
 canvas.addEventListener("pointerdown",()=>{
  if(!voiced){voiced=true;playVoice("miaou");setTimeout(()=>playVoice("meuh"),650);}
  skipped=true;
 },{once:false});
 introFrame=requestAnimationFrame(draw);
}
function playScreen(){setMusicTrack("menu");setScreen("play","Choisis ton mode","JOUER");view.innerHTML=`<p class="screen-intro">En ligne avec tes amis, ou en entraînement pour prendre le joystick en main.</p><div class="action-grid"><button class="action-card" data-action="online"><span class="big-icon">◎</span><strong>EN LIGNE</strong><small>Crée un salon ou rejoins d'autres joueurs.</small></button><button class="action-card" data-action="create"><span class="big-icon">✚</span><strong>CRÉER UNE PARTIE</strong><small>Configure ton propre salon et invite ton équipe.</small></button><button class="action-card" data-action="join"><span class="big-icon">⌑</span><strong>ENTRER UN CODE</strong><small>Rejoins directement un salon privé.</small></button><button class="action-card" data-action="training"><span class="big-icon">✦</span><strong>ENTRAÎNEMENT</strong><small>Teste les déplacements dans la cour de l’école.</small></button></div>`;}
async function onlineScreen(){setMusicTrack("menu");setScreen("play","Salons en ligne","JOUER / EN LIGNE");view.innerHTML=`<p class="screen-intro">Les salons publics disponibles sur le serveur.</p><div class="form-actions"><button class="action-button" data-action="create">＋ CRÉER UN SALON</button><button class="action-button muted" data-action="join">ENTRER UN CODE</button><button class="action-button muted" data-action="refresh">↻ ACTUALISER</button></div><div class="rooms-card" style="margin-top:16px"><div id="room-list" class="room-list"><div class="empty-state">Chargement des salons…</div></div></div>`;await refreshRooms();}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
async function refreshRooms(){const list=document.querySelector("#room-list");if(!list)return;try{const data=await api("/api/rooms");if(!data.rooms.length){list.innerHTML=`<div class="empty-state">Aucun salon public pour le moment.<br>Tu peux en créer un !</div>`;return;}list.innerHTML=data.rooms.map(room=>`<div class="room-row"><span class="room-map">⌂</span><div class="room-info"><strong>Salon ${room.code}</strong><small>${escapeHtml(room.map)}</small></div><span class="room-count">${room.playerCount}/${room.maxPlayers}</span><button class="action-button" data-join-code="${room.code}">REJOINDRE</button><button class="action-button muted" data-spectate-code="${room.code}">REGARDER</button></div>`).join("");}catch(error){list.innerHTML=`<div class="empty-state">${escapeHtml(error.message)}</div>`;}}
const MAP_OPTIONS=[["École abandonnée","Couloirs poussiéreux et fontaine centrale"],["Hôtel cinq étoiles","Suites royales et jardin intérieur"],["Monde sous-marin","Dômes de corail et bulles lumineuses"],["Station spatiale chat","Réacteur, sas et serre en orbite"],["Château hanté","Salle du trône, crypte et bougies"],["Plage et port","Phare, cabanes et marché aux poissons"],["Forêt enchantée","Cabane, clairière et grotte aux lucioles"],["Centre commercial","Boutiques, food court et cinéma"],["Laboratoire secret","Expériences, chambres froides et serre"]];
const BOT_LEVEL_LABELS={facile:"Facile",normal:"Normal",difficile:"Difficile",impossible:"Impossible",demon:"Démon",hacker:"💻 HACKER (codes de triche)",divin:"👑 DIVIN (plus puissant que tout le monde)"};
function createScreen(){setMusicTrack("menu");setScreen("play","Créer une partie","JOUER / EN LIGNE / CRÉATION");view.innerHTML='<p class="screen-intro">Configure ton salon. Les bots peuvent compléter les places que tu leur réserves.</p><form class="form-card" id="create-form"><div class="form-grid"><div class="field"><label for="nickname">TON PSEUDO</label><input id="nickname" name="nickname" maxlength="18" required value="'+escapeHtml(state.nickname==="Invité"?"":state.nickname)+'" placeholder="Ton pseudo"></div><div class="field"><label for="capacity">CAPACITÉ TOTALE</label><select id="capacity" name="maxPlayers">'+[4,6,8,10,12,15,20].map(n=>'<option value="'+n+'"'+(n===10?" selected":"")+'>'+n+' joueurs</option>').join("")+'</select></div><div class="field"><label for="bot-count">NOMBRE DE BOTS</label><select id="bot-count" name="botCount">'+Array.from({length:20},(_,n)=>'<option value="'+n+'"'+(n===2?" selected":"")+'>'+n+' bot'+(n===1?"":"s")+'</option>').join("")+'</select><small>Les bots occupent les places choisies dès la création.</small></div><div class="field"><label for="bot-difficulty">DIFFICULTÉ DES BOTS</label><select id="bot-difficulty" name="botDifficulty"><option value="facile">Facile</option><option value="normal" selected>Normal</option><option value="difficile">Difficile</option><option value="impossible">Impossible</option><option value="demon">Démon</option><option value="hacker">💻 Hacker — codes de triche, détectable</option><option value="divin">👑 Divin — plus puissant que tout le monde</option></select><small>Hacker : vitesse, vision et recharges de triche, mais trace visible. Divin : niveau extrême assumé.</small></div><div class="field full"><label for="map">CARTE</label><select id="map" name="map">'+MAP_OPTIONS.map(([name,tagline])=>'<option value="'+name+'">'+name+' — '+tagline+'</option>').join("")+'</select></div><div class="field full"><label for="visibility">CONFIDENTIALITÉ</label><select id="visibility" name="visibility"><option value="public">Public — visible dans la liste</option><option value="private">Privé — accès avec code</option></select></div></div><div class="form-actions"><button class="action-button" type="submit">CRÉER LE SALON →</button><button class="action-button muted" type="button" data-action="online">RETOUR</button></div></form>';const capacity=document.querySelector("#capacity"),botCount=document.querySelector("#bot-count");function updateBotOptions(){const max=Number(capacity.value)-1,current=Number(botCount.value);botCount.value=String(Math.min(current,max));for(const option of botCount.options)option.disabled=Number(option.value)>max;}capacity.addEventListener("change",updateBotOptions);updateBotOptions();}
function joinScreen(){setMusicTrack("menu");setScreen("play","Rejoindre un salon","JOUER / EN LIGNE / CODE");view.innerHTML=`<p class="screen-intro">Entre le code à six caractères transmis par l'hôte.</p><form class="form-card" id="join-form"><div class="form-grid"><div class="field full"><label for="nickname">TON PSEUDO</label><input id="nickname" name="nickname" maxlength="18" required placeholder="Ton pseudo" value="${escapeHtml(state.nickname==="Invité"?"":state.nickname)}"></div><div class="field full"><label for="room-code">CODE DU SALON</label><input id="room-code" name="code" maxlength="6" minlength="6" required autocomplete="off" placeholder="ABC123" style="text-transform:uppercase;text-align:center;letter-spacing:.2em;font-size:22px"></div></div><div class="form-actions"><button class="action-button" type="submit">REJOINDRE →</button><button class="action-button muted" type="button" data-action="online">RETOUR</button></div></form>`;}

/* Réglages du salon : durées de réunion et rôles, modifiables par le créateur. */
function roomSettingsHtml(room){
  const settings=room.settings||{discussionSeconds:12,voteSeconds:48,enabledRoles:[]};
  const catalog=room.roleCatalog||{good:[],evil:[],neutral:[]};
  const isHost=room.players.find(player=>player.id===state.playerId)?.isHost&&!state.spectator;
  const enabled=new Set(settings.enabledRoles||[]);
  const groups=[["good","Gentils","#35e0c8"],["evil","Méchants","#ff5d73"],["neutral","Neutres","#ffd166"]];
  const roleGroup=([team,label,color])=>'<div class="role-group"><h4 style="color:'+color+'">'+label+' · '+catalog[team].filter(r=>enabled.has(r)).length+'/'+catalog[team].length+'</h4><div class="role-toggles">'+catalog[team].map(role=>'<label class="role-toggle'+(enabled.has(role)?" on":"")+'"><input type="checkbox" data-room-role="'+escapeHtml(role)+'" '+(enabled.has(role)?"checked":"")+' '+(!isHost||role==="Équipier"?"disabled":"")+'> '+escapeHtml(role)+(role==="Équipier"?' <small>(toujours)</small>':"")+'</label>').join("")+'</div></div>';
  const options=(values,current)=>values.map(v=>'<option value="'+v+'"'+(v===current?" selected":"")+'>'+(v===0?"Aucune (vote direct)":v+" secondes")+'</option>').join("");
  const select=(id,key,label,values,current,format)=>'<div class="field"><label for="'+id+'">'+label+'</label><select id="'+id+'" data-room-setting="'+key+'" '+(!isHost?"disabled":"")+'>'+values.map(v=>'<option value="'+v+'"'+(v===current?" selected":"")+'>'+format(v)+'</option>').join("")+'</select></div>';
  const maps=room.maps&&room.maps.length?room.maps:MAP_OPTIONS.map(([name,tagline])=>({name,tagline}));
  return '<section class="room-settings"><h3>RÉGLAGES DE LA PARTIE</h3>'
    +'<p class="notice-box">'+(isHost?"Tu es le créateur : tu choisis la carte, les durées et les rôles.":"Réglages choisis par le créateur du salon.")
    +' Dès qu\u2019un corps est signalé, tout le monde est bloqué sur le chat pendant la discussion, puis le vote s\u2019ouvre.</p>'
    +'<div class="form-grid"><div class="field full"><label for="room-map">CARTE ('+maps.length+' CARTES)</label><select id="room-map" data-room-map="1" '+(!isHost?"disabled":"")+'>'+maps.map(m=>'<option value="'+escapeHtml(m.name)+'"'+(m.name===room.map?" selected":"")+'>'+escapeHtml(m.name)+' — '+escapeHtml(m.tagline||"")+'</option>').join("")+'</select></div><div class="field"><label for="discussion-seconds">DISCUSSION (CHAT BLOQUÉ)</label><select id="discussion-seconds" data-room-setting="discussionSeconds" '+(!isHost?"disabled":"")+'>'+options(room.discussionOptions||[0,12,15,30,45,60],settings.discussionSeconds)+'</select></div>'
    +'<div class="field"><label for="vote-seconds">DURÉE DU VOTE</label><select id="vote-seconds" data-room-setting="voteSeconds" '+(!isHost?"disabled":"")+'>'+options(room.voteOptions||[30,48,60,90],settings.voteSeconds)+'</select></div>'
    +select("player-speed","playerSpeed","VITESSE DES JOUEURS",room.playerSpeedOptions||[0.75,1,1.25,1.5],settings.playerSpeed??1,v=>v===0.75?"Lente":v===1?"Normale":v===1.25?"Rapide":"Très rapide")
    +select("vision-radius","visionRadius","VISION",room.visionOptions||[180,260,340,460],settings.visionRadius??340,v=>v<=180?"Très réduite":v<=260?"Réduite":v<=340?"Normale":"Large")
    +select("kill-cooldown","killCooldownSeconds","RECHARGE ÉLIMINATION",room.killCooldownOptions||[15,25,35,45],settings.killCooldownSeconds??25,v=>v+" secondes")
    +select("task-count","taskCount","TÂCHES PAR GENTIL",room.taskCountOptions||[4,5,6,7,8],settings.taskCount??6,v=>v+" tâches")
    +select("emergency-count","emergencyCount","RÉUNIONS D'URGENCE",room.emergencyOptions||[0,1,2],settings.emergencyCount??1,v=>v===0?"Désactivées":v+" par joueur")
    +select("confirm-eject","confirmEject","CONFIRMER L'ÉJECTION",[1,0],settings.confirmEject===false?0:1,v=>v?"Oui, on sait si c'était un Méchant":"Non, mystère total")
    +'</div>'
    +'<div class="form-actions"><button class="action-button muted" type="button" data-room-preset="all" '+(!isHost?"disabled":"")+'>TOUT ACTIVER (22 RÔLES)</button>'
    +'<button class="action-button muted" type="button" data-room-preset="classic" '+(!isHost?"disabled":"")+'>CLASSIQUE (16 RÔLES)</button>'
    +'<span class="room-count">'+enabled.size+' RÔLES ACTIVÉS</span></div>'
    +groups.map(roleGroup).join("")+'</section>';
}
async function updateRoomSettings(patch){
  if(!state.room||!state.playerId)return;
  try{const data=await api("/api/rooms/"+state.room.code+"/settings",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,settings:patch})});lobbyScreen(data.room);}
  catch(error){notify(error.message);try{const data=await api("/api/rooms/"+state.room.code);lobbyScreen(data.room);}catch{}}
}
document.addEventListener("change",event=>{
  const mapSelect=event.target.closest("[data-room-map]");
  if(mapSelect){updateRoomSettings({map:mapSelect.value});return;}
  const select=event.target.closest("[data-room-setting]");
  if(select){updateRoomSettings({[select.dataset.roomSetting]:Number(select.value)});return;}
  const toggle=event.target.closest("[data-room-role]");
  if(toggle&&state.room){const enabled=new Set(state.room.settings?.enabledRoles||[]);if(toggle.checked)enabled.add(toggle.dataset.roomRole);else enabled.delete(toggle.dataset.roomRole);updateRoomSettings({enabledRoles:[...enabled]});}
});
document.addEventListener("click",event=>{
  const preset=event.target.closest("[data-room-preset]");if(!preset||!state.room)return;
  const catalog=state.room.roleCatalog||{good:[],evil:[],neutral:[]};
  const roles=preset.dataset.roomPreset==="classic"?(state.room.classicRoles||[]):[...catalog.good,...catalog.evil,...catalog.neutral];
  updateRoomSettings({enabledRoles:roles});
});

/* Style vidéo CAT KILLEUR : décor sombre métallique original, nos chats et
   nos skins. Aucun dessin ni nom repris d'un autre jeu. */
function catCanvasHtml(player,index,className="lobby-cat"){
 const cosmetics=player.cosmetics||{};
 const base=player.id===state.playerId?PLAYER_COLORS[0]:PLAYER_COLORS[(index+1)%PLAYER_COLORS.length];
 const palette=skinStyle(cosmetics.skinId,base);
 return '<canvas class="skin-preview '+className+'" width="120" height="104" data-preview-transparent="1"'
  +' data-preview-skin="'+escapeHtml(cosmetics.skinId||"")+'" data-preview-pet="'+escapeHtml(cosmetics.petId||"")+'"'
  +' data-preview-accessory="'+escapeHtml(cosmetics.accessoryId||"")+'" data-preview-decoration="'+escapeHtml(cosmetics.decorationId||"")+'"'
  +' data-preview-color="'+palette[0]+'" data-preview-accent="'+palette[1]+'" role="img" aria-label="Chat de '+escapeHtml(player.nickname)+'"></canvas>';
}
function lobbySceneHtml(room){
 const humans=room.players.filter(player=>!player.isBot);
 const readyHumans=humans.filter(player=>player.ready).length;
 const allReady=room.players.length>=4&&room.players.every(player=>player.isBot||player.ready);
 const lastByPlayer={};
 for(const m of room.chatMessages||[])lastByPlayer[m.playerId]=m;
 const spots=[[50,62],[30,58],[70,58],[18,72],[82,72],[40,76],[60,76],[24,44],[76,44],[50,42],[12,56],[88,56],[35,34],[65,34],[15,84],[85,84],[42,88],[58,88],[28,88],[72,88]];
 const cats=room.players.map((player,index)=>{
  const spot=spots[index%spots.length],msg=lastByPlayer[player.id];
  const bubble=msg&&Date.now()-msg.at<45000?'<span class="lobby-bubble">'+escapeHtml(String(msg.text).slice(0,42))+'</span>':"";
  return '<div class="lobby-cat-wrap'+(player.id===state.playerId?" is-self":"")+'" style="left:'+spot[0]+'%;top:'+spot[1]+'%;z-index:'+(20+Math.round(spot[1]))+'">'
   +bubble+catCanvasHtml(player,index)
   +'<b>'+escapeHtml(player.nickname)+(player.id===state.playerId?" (toi)":"")+'</b>'
   +'<small>'+(player.isHost?"★ HÔTE · ":"")+(player.isBot?"BOT · ":"")+((player.isBot||player.ready)?"✓ PRÊT":"⏳ PAS PRÊT")+'</small></div>';
 }).join("");
 return '<section class="lobby-scene'+(room.players.length>10?" many":"")+'" aria-label="Salon des chats">'
  +'<div class="lobby-wall-panel lobby-wall-left" aria-hidden="true"><i></i><i></i><i></i></div>'
  +'<div class="lobby-wall-panel lobby-wall-right" aria-hidden="true"><i></i><i></i><i></i></div>'
  +'<div class="lobby-seats" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>'
  +'<div class="lobby-crates" aria-hidden="true"><span></span><span></span><span></span></div>'
  +'<div class="lobby-info-panel"><span>CODE</span><b>'+escapeHtml(room.code)+'</b>'
  +'<small>'+room.playerCount+' / '+room.maxPlayers+' chats · '+(room.visibility==="private"?"Privé":"Public")+'</small>'
  +'<small>'+escapeHtml(room.map)+'</small></div>'
  +'<div class="lobby-status-panel"><b>'+(allReady?"PRÊT À DÉMARRER !":"EN ATTENTE DES CHATS…")+'</b>'
  +'<small>'+readyHumans+'/'+humans.length+' humains prêts</small></div>'
  +'<div class="lobby-countdown" id="lobby-countdown" hidden><span>DÉMARRAGE DANS</span><b id="lobby-countdown-number">3</b></div>'
  +cats+'</section>';
}
function lobbyChatHtml(room){
 const messages=room.chatMessages||[];
 return '<section class="lobby-chat" aria-label="Chat du salon"><h3>💬 CHAT DU SALON</h3>'
  +'<div class="chat-messages lobby-messages" id="lobby-messages">'
  +(messages.length?messages.map(m=>chatMessageHtml(m)).join(""):'<p class="chat-empty">💬 Dis bonjour à ton équipe !</p>')+'</div>'
  +(state.spectator?'<p class="notice-box">👀 Les spectateurs regardent sans parler.</p>'
   :'<div class="quick-chat lobby-quick"><button type="button" data-lobby-quick="Prêt ! 🐾">Prêt ! 🐾</button><button type="button" data-lobby-quick="Salut tout le monde ! 👋">Salut ! 👋</button><button type="button" data-lobby-quick="On lance la partie ? 🎮">On lance ? 🎮</button></div>'
    +'<form id="lobby-chat-form" class="chat-form"><input id="lobby-chat-input" maxlength="160" autocomplete="off" enterkeyhint="send" placeholder="Écris au salon…" value="'+escapeHtml(state.lobbyDraft||"")+'"><button class="action-button" type="submit">ENVOYER</button></form>')
  +'</section>';
}
async function sendLobbyChat(text){
 if(!state.room||!state.playerToken||!text)return;
 try{const data=await api("/api/rooms/"+state.room.code+"/chat",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,text})});
  state.lobbyDraft="";lobbyScreen(data.room);
  const input=document.querySelector("#lobby-chat-input");if(input)input.focus();}
 catch(error){notify(error.message);}
}
function lobbyScreen(room){
 /* Partie déjà lancée (événement temps réel, actualisation ou reconnexion) :
    on entre en partie automatiquement, on ne reste jamais bloqué au lobby. */
 if(room.status==="playing"||room.status==="finished"){state.room=room;loadLiveGame();return;}
 const lobbyInput=document.querySelector("#lobby-chat-input");const lobbyWasFocused=document.activeElement===lobbyInput;if(lobbyInput)state.lobbyDraft=lobbyInput.value;state.room=room;setScreen("play","Salon "+room.code,"EN LIGNE / SALON");setMusicTrack("lobby");view.innerHTML=`<div class="lobby-card video-lobby">${lobbySceneHtml(room)}<div class="card-kicker" style="text-align:center">CODE DU SALON · PARTAGE-LE AVEC TON ÉQUIPE</div><div class="code-display">${room.code}</div><div class="form-actions" style="justify-content:center"><button class="action-button muted" data-action="copy-code">COPIER LE CODE</button><span class="room-count">${room.playerCount}/${room.maxPlayers} JOUEURS</span></div>${lobbyChatHtml(room)}<div class="notice-box" style="margin-top:18px">Carte : <b>${escapeHtml(room.map)}</b> · Salon ${room.visibility==="private"?"privé":"public"}. Les joueurs présents sont synchronisés avec le serveur lors de l'actualisation.</div><p class="notice-box">Bots configurés : <b>${room.botCount??0}</b> · Niveau des bots : <b>${escapeHtml(BOT_LEVEL_LABELS[room.botDifficulty]||room.botDifficulty||"Normal")}</b>${room.spectatorCount?` · ${room.spectatorCount} spectateur(s)`:""}</p>${state.account&&!state.spectator?`<form id="invite-form" class="form-actions"><input name="username" maxlength="18" required placeholder="Pseudo de l'ami à inviter" style="flex:1"><button class="action-button muted" type="submit">INVITER</button></form>`:""}${roomSettingsHtml(room)}<h3>JOUEURS DANS LE SALON · ${room.players.filter(player=>!player.isBot&&player.ready).length}/${room.players.filter(player=>!player.isBot).length} HUMAINS PRÊTS</h3><div class="player-grid">${room.players.map(player=>`<div class="player-tile"><span>${player.isHost?"★":player.isBot?"◆":"●"}</span>${escapeHtml(player.nickname)}${player.id===state.playerId?" (toi)":""}${player.isHost?"<small>HÔTE</small>":player.isBot?"<small>BOT · "+escapeHtml(BOT_LEVEL_LABELS[player.difficulty]||player.difficulty)+"</small>":""}<small class="ready-label ${player.isBot||player.ready?"is-ready":"is-waiting"}">${player.isBot||player.ready?"✓ PRÊT":"⏳ PAS PRÊT"}</small>${room.players.find(item=>item.id===state.playerId)?.isHost&&!player.isHost?`<button class="kick-button" data-kick="${player.id}" type="button">RETIRER</button>`:""}</div>`).join("")}</div><div class="form-actions"><button class="action-button" data-action="toggle-ready">${room.players.find(player=>player.id===state.playerId)?.ready?"ANNULER PRÊT":"JE SUIS PRÊT"}</button>${room.players.find(player=>player.id===state.playerId)?.isHost?`<button class="action-button" data-action="start-game" ${room.players.length>=4&&room.players.every(player=>player.isBot||player.ready)?"":"disabled"}>${room.players.length<4?"IL FAUT 4 JOUEURS":room.players.every(player=>player.isBot||player.ready)?"🚀 LANCER LA PARTIE":"EN ATTENTE DES PRÊTS…"}</button>`:`<button class="action-button" type="button" disabled>⏳ LE CHEF LANCERA LA PARTIE</button>`}<button class="action-button muted" data-action="refresh-lobby">↻ ACTUALISER</button><button class="action-button muted" data-action="leave-room">QUITTER LE SALON</button></div><p class="screen-intro" style="margin-top:15px">Le salon est synchronisé en direct. L’hôte lance la partie lorsque tous les joueurs humains sont prêts.</p></div>`;paintSkinPreviews(view);if(state.playerToken&&state.playerId){const url="/api/rooms/"+room.code+"/stream?playerId="+encodeURIComponent(state.playerId)+"&playerToken="+encodeURIComponent(state.playerToken);state.liveStream=new EventSource(url);state.liveStream.addEventListener("room",event=>{const data=JSON.parse(event.data);if(!data.room||state.room?.code!==data.room.code)return;if(data.room.status==="playing"||data.room.status==="finished"){state.room=data.room;loadLiveGame();return;}if(JSON.stringify(data.room)!==JSON.stringify(state.room))lobbyScreen(data.room);});state.liveStream.addEventListener("game",()=>loadLiveGame());state.liveStream.onerror=()=>{};}const lobbyBox=document.querySelector("#lobby-messages");if(lobbyBox)lobbyBox.scrollTop=lobbyBox.scrollHeight;if(lobbyWasFocused){const input=document.querySelector("#lobby-chat-input");if(input){input.focus();input.setSelectionRange(input.value.length,input.value.length);}}state.lobbyPoll=setInterval(async()=>{if(!state.room||document.querySelector("#game-live"))return;try{const data=await api("/api/rooms/"+state.room.code);if(data.room.status==="playing"||data.room.status==="finished"){state.room=data.room;loadLiveGame();return;}if(JSON.stringify(data.room)!==JSON.stringify(state.room))lobbyScreen(data.room);}catch(error){notify(error.message);clearInterval(state.lobbyPoll);state.lobbyPoll=null;}},3000);}


async function startOnlineGame(){if(!state.room||!state.playerToken||state.startingGame)return;state.startingGame=true;
 const box=document.querySelector("#lobby-countdown"),num=document.querySelector("#lobby-countdown-number");
 if(box&&num&&!reducedMotion){box.hidden=false;
  for(const n of [3,2,1]){num.textContent=String(n);sfx("countdown");vibrate(35);await new Promise(resolve=>setTimeout(resolve,550));}
 }
 try{const data=await api("/api/rooms/"+state.room.code+"/start",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken})});state.game=data.game;renderOnlineGame(data.game);return data;}catch(error){if(/déjà lancée|déjà en cours/.test(error.message)){await loadLiveGame();return;}notify(error.message);}finally{state.startingGame=false;const b=document.querySelector("#lobby-countdown");if(b)b.hidden=true;}}
function liveGameSignature(game){const me=game.players.find(pl=>pl.id===state.playerId);const near=me?game.players.filter(pl=>pl.alive&&pl.id!==state.playerId&&Math.hypot(pl.x-me.x,pl.y-me.y)<=125).map(pl=>pl.id).sort().join(","):"";return JSON.stringify([game.id,game.status,game.winner,game.meeting?.id||null,game.lastMeetingResult?.id||null,game.taskProgress,game.totalTasks,game.players.map(pl=>pl.id+":"+(pl.alive?1:0)+":"+pl.nickname+":"+(pl.cosmetics?.skinId||"")),game.yourRole,game.yourLives,game.yourGuessesUsed,game.yourGuessMistakes,game.yourStolenRole,(game.yourTasks||[]).map(t=>t.id+":"+(t.completed?1:0)+":"+(t.stage||0)),game.yourConsole?.kind||null,(game.cameras||[]).some(c=>c.active)?1:0,(game.consoles||[]).map(c=>c.kind).join(","),(game.bodies||[]).filter(b=>!b.reported).map(b=>b.id),game.sabotage?[game.sabotage.type,(game.sabotage.points||[]).map(pt=>pt.id+":"+(pt.active?1:0)).join(",")]:null,game.yourVent?.ventId||null,game.emergencyLeft,game.tasksHidden,game.aliveCount,game.tension?.level||0,game.yourCombo||0,game.endStats?1:0,(game.articles||[]).map(a=>a.id),dockHtml(game,game.yourRole||{role:"Inconnu",team:"unknown"}),near]);}
function objectiveTarget(game){
 const me=game.players.find(pl=>pl.id===state.playerId);
 if(!me||game.status!=="playing"||game.meeting)return null;
 const dist=o=>Math.hypot(o.x-me.x,o.y-me.y);
 if(game.sabotage&&game.yourRole?.team!=="evil"&&game.sabotage.type!=="portes"){
  const pt=(game.sabotage.points||[]).filter(q=>typeof q.x==="number").sort((a,b)=>dist(a)-dist(b))[0];
  if(pt)return {x:pt.x,y:pt.y,icon:"🔧",label:"Répare : "+(pt.label||game.sabotage.label||"sabotage"),dist:Math.round(dist(pt)),urgent:true};
 }
 if(game.tasksHidden)return null;
 const task=(game.yourTasks||[]).filter(t=>!t.completed&&typeof t.x==="number").sort((a,b)=>dist(a)-dist(b))[0];
 if(task)return {x:task.x,y:task.y,icon:"🎯",label:task.name+(task.room?" · "+task.room:""),dist:Math.round(dist(task)),urgent:false};
 return null;
}
function tensionHtml(game){
 const t=game.tension;
 if(!t||!t.level||game.status!=="playing")return "";
 return '<div class="tension-banner level-'+t.level+'" id="tension-banner">'+escapeHtml(t.label)+'</div>';
}
function staminaHtml(){
 if(state.spectator)return "";
 return '<div class="stamina-bar" id="stamina-bar" aria-label="Endurance sprint"><span>⚡ SPRINT</span><i id="stamina-fill"></i></div>';
}
function objectiveHtml(game){
 const o=objectiveTarget(game);
 if(!o)return "";
 return '<div class="objective-pill'+(o.urgent?" urgent":"")+'" id="objective-pill">'+o.icon+' <b>'+escapeHtml(o.label)+'</b><span>'+o.dist+'m</span></div>';
}
function refreshLiveHud(game){const bar=document.querySelector(".live-progress .task-bar i");if(bar)bar.style.width=(game.totalTasks?Math.round(game.taskProgress/game.totalTasks*100):0)+"%";const label=document.querySelector(".live-progress b");if(label)label.textContent=game.taskProgress+" / "+game.totalTasks;const count=document.querySelector(".live-player-count");if(count)count.textContent=(game.aliveCount??game.players.filter(pl=>pl.alive).length)+" JOUEURS EN VIE";const roomLabel=document.querySelector("#live-room-label");if(roomLabel)roomLabel.textContent=currentRoomName(game);
 document.querySelectorAll("[data-hud-task]").forEach(li=>{const t=(game.yourTasks||[]).find(x=>x.id===li.dataset.hudTask);if(t){li.classList.toggle("done",!!t.completed);li.textContent=(t.completed?"✅ ":"⬜ ")+(t.room||"Tâche")+" : "+t.name;}});
 const tb=document.querySelector("#tension-banner");if(tb&&game.tension){tb.className="tension-banner level-"+game.tension.level;tb.textContent=game.tension.label;tb.style.display=game.tension.level?"":"none";}
 const pill=document.querySelector("#objective-pill");const obj=objectiveTarget(game);if(pill&&obj){pill.className="objective-pill"+(obj.urgent?" urgent":"");pill.innerHTML=obj.icon+" <b>"+escapeHtml(obj.label)+"</b><span>"+obj.dist+"m</span>";}else if(pill&&!obj)pill.remove();const me=game.players.find(pl=>pl.id===state.playerId);document.querySelectorAll("[data-game-task]").forEach(btn=>{const t=(game.yourTasks||[]).find(x=>x.id===btn.dataset.gameTask);if(t&&me&&typeof t.x==="number"&&!t.completed&&btn.closest(".live-actions")){const d=Math.round(Math.hypot(t.x-me.x,t.y-me.y));btn.textContent=d<=190?"OUVRIR LE MINI-JEU ✓":"VA À LA TÂCHE ("+d+"m)";btn.disabled=d>190;}});}
let liveGameLoading=false,liveGameQueued=false;
async function loadLiveGame(){
 if(!state.room||!state.playerToken)return;
 if(liveGameLoading){liveGameQueued=true;return;}
 liveGameLoading=true;
 const code=state.room.code;
 try{
  const data=await api("/api/rooms/"+code+"/game?playerId="+encodeURIComponent(state.playerId)+"&playerToken="+encodeURIComponent(state.playerToken));
  if(state.room?.code!==code)return;
  noteGameEffects(state.game,data.game);state.game=data.game;
  const signature=liveGameSignature(data.game);
  /* Déjà en partie et rien de visible n'a changé : mise à jour en place.
     Sinon (notamment depuis le lobby) : on entre en partie pour de vrai. */
  if(document.querySelector("#game-live")&&signature===state.liveSignature){refreshLiveHud(data.game);refreshMeeting(data.game);return;}
  state.liveSignature=signature;renderOnlineGame(data.game);
 }catch(error){if(!document.querySelector("#game-live"))notify(error.message);}
 finally{liveGameLoading=false;if(liveGameQueued){liveGameQueued=false;loadLiveGame();}}
}
/* Skins adaptés au chat : chaque skin de la boutique a ses couleurs et son accessoire dessiné sur le personnage. */
const SKIN_IDS=["roi-solaire","gardien-abysses","dragon-jade","astronaute-nebuleuse","samourai-ecarlate","sorcier-lucioles","chevalier-cristal","ninja-nocturne","botaniste-lunaire","dj-neon","explorateur-jungle","prince-marees","cyber-samourai","detective-vintage","champion-etoiles","gardien-recoltes","alchimiste-dore","yeti-neiges","gardien-temple","patissier-nuage","pharaon-solaire","esprit-aurores","capitaine-pirate","vampire-minuit","ange-gardien","demon-gentil","roi-glaces","pompier-hero","policier-chat","docteur-miaou","cowboy-desert","super-chat","citrouille-halloween","pere-noel","robot-cataris","ninja-dore","sirene-lagon","fantome-brouillard","licorne-arc-en-ciel","dino-jurassique","abeille-miel","renard-feu","hades","zeus"];
const SKIN_STYLES={
 "roi-solaire":["#b69f77","#b88d2a","crown"],"gardien-abysses":["#252b5b","#43a1d4","helmet"],"dragon-jade":["#1c6455","#8cceab","horns"],
 "astronaute-nebuleuse":["#584788","#a59bcb","helmet"],"samourai-ecarlate":["#6b2e38","#d799a9","headband"],"sorcier-lucioles":["#16404c","#7dd7cd","wizard"],
 "chevalier-cristal":["#5eacc0","#c9cbd6","crystal"],"ninja-nocturne":["#2f3946","#8e6adf","mask"],"botaniste-lunaire":["#548a62","#bfcebe","leaf"],
 "dj-neon":["#983562","#d3abc4","headphones"],"explorateur-jungle":["#5c5258","#ada5ab","explorer"],"prince-marees":["#1e677a","#a7cedd","shell"],
 "cyber-samourai":["#252c39","#cd3a77","visor"],"detective-vintage":["#493e44","#bfbcc3","cap"],"champion-etoiles":["#2f5f90","#d8ceb0","medal"],
 "gardien-recoltes":["#85512f","#d5b791","leaf"],"alchimiste-dore":["#5a3072","#cdb144","flask"],"yeti-neiges":["#929eae","#43abc2","scarf"],
 "gardien-temple":["#91858a","#318184","gem"],"patissier-nuage":["#bb628c","#c9cbd6","toque"],"pharaon-solaire":["#2e3667","#cdb144","pharaoh"],
 "esprit-aurores":["#1e6f6f","#bf66dc","crown"],"capitaine-pirate":["#40373d","#cdb144","pirate"],"vampire-minuit":["#29223c","#cf4650","vampire"],"ange-gardien":["#caa778","#cdb144","halo"],"demon-gentil":["#6b2e38","#d69f98","devil"],"roi-glaces":["#2f87b7","#a5c9e3","icecrown"],"pompier-hero":["#7b4037","#d5c492","firehelmet"],"policier-chat":["#2e3667","#8cb4de","policecap"],"docteur-miaou":["#929eae","#c14951","medic"],"cowboy-desert":["#6b6065","#d5c492","cowboy"],"super-chat":["#284c7c","#cf4650","hero"],"citrouille-halloween":["#85512f","#d5b791","pumpkin"],"pere-noel":["#74353f","#c9cbd6","santa"],"robot-cataris":["#556474","#1eabc5","antenna"],"ninja-dore":["#20232d","#cdb144","goldninja"],"sirene-lagon":["#2f666b","#8cb8be","tiara"],"fantome-brouillard":["#8291a1","#c9cbd6","ghosthood"],"licorne-arc-en-ciel":["#bb628c","#bf66dc","unicorn"],"dino-jurassique":["#40593d","#b0c4a7","dino"],"abeille-miel":["#a59136","#252832","bee"],"renard-feu":["#80452e","#d5b791","fox"],"hades":["#18192a","#445cdb","hades"],"zeus":["#20263c","#cdb144","zeus"]};
function skinStyle(skinId,fallback){if(!skinId)return fallback;if(SKIN_STYLES[skinId])return SKIN_STYLES[skinId];const m=/^pass-(?:free|premium)-(\d+)$/.exec(skinId);if(m){const hue=(Number(m[1])*47)%360;return["hsl("+hue+",75%,55%)","hsl("+hue+",90%,88%)",Number(m[1])===27?"crown":"star"];}return fallback;}
function drawCatExtra(ctx,extra,accent){
 ctx.save();ctx.fillStyle=accent;ctx.strokeStyle="#10201d";ctx.lineWidth=1.6;
 if(extra==="crown"){ctx.fillStyle="#ffd740";ctx.beginPath();ctx.moveTo(-10,-18);ctx.lineTo(-10,-29);ctx.lineTo(-5,-22);ctx.lineTo(0,-31);ctx.lineTo(5,-22);ctx.lineTo(10,-29);ctx.lineTo(10,-18);ctx.closePath();ctx.fill();ctx.stroke();}
 else if(extra==="horns"){ctx.fillStyle="#e8f5e9";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*5,-19);ctx.quadraticCurveTo(d*13,-29,d*9,-35);ctx.quadraticCurveTo(d*6,-26,d*2,-20);ctx.closePath();ctx.fill();ctx.stroke();}}
 else if(extra==="helmet"){ctx.globalAlpha=.45;ctx.fillStyle="#b3e5fc";ctx.beginPath();ctx.arc(0,-6,20,Math.PI,0);ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle="#e1f5fe";ctx.beginPath();ctx.arc(0,-6,20,Math.PI,0);ctx.stroke();}
 else if(extra==="wizard"){ctx.fillStyle="#311b92";ctx.beginPath();ctx.moveTo(-11,-16);ctx.lineTo(2,-41);ctx.lineTo(11,-15);ctx.closePath();ctx.fill();ctx.stroke();ctx.beginPath();ctx.ellipse(0,-15,15,4,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(2,-29,2.4,0,Math.PI*2);ctx.fill();}
 else if(extra==="headphones"){ctx.strokeStyle="#212121";ctx.lineWidth=4;ctx.beginPath();ctx.arc(0,-8,15,Math.PI*1.05,Math.PI*1.95);ctx.stroke();ctx.fillStyle="#212121";ctx.beginPath();ctx.roundRect(-19,-11,7,12,3);ctx.roundRect(12,-11,7,12,3);ctx.fill();}
 else if(extra==="explorer"||extra==="cap"){ctx.fillStyle=extra==="cap"?"#4e342e":"#a1887f";ctx.beginPath();ctx.ellipse(0,-17,15,6,0,Math.PI,0);ctx.fill();ctx.stroke();ctx.beginPath();ctx.ellipse(0,-15,19,4.5,0,0,Math.PI*2);ctx.fill();}
 else if(extra==="toque"){ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(-6,-26,7,0,Math.PI*2);ctx.arc(1,-30,8,0,Math.PI*2);ctx.arc(8,-25,6,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillRect(-11,-21,22,5);}
 else if(extra==="pharaoh"){ctx.fillStyle="#1a237e";ctx.beginPath();ctx.moveTo(-13,-8);ctx.lineTo(-10,-26);ctx.lineTo(10,-26);ctx.lineTo(13,-8);ctx.lineTo(8,-8);ctx.lineTo(6,-19);ctx.lineTo(-6,-19);ctx.lineTo(-8,-8);ctx.closePath();ctx.fill();ctx.stroke();ctx.fillStyle="#ffd740";ctx.fillRect(-10,-26,20,4);}
 else if(extra==="mask"){ctx.fillStyle="#263238";ctx.beginPath();ctx.roundRect(-12,3,24,8,4);ctx.fill();ctx.stroke();}
 else if(extra==="visor"){ctx.fillStyle="#ff4081";ctx.beginPath();ctx.roundRect(-13,-8,26,8,4);ctx.fill();ctx.stroke();}
 else if(extra==="scarf"||extra==="headband"){ctx.fillStyle=extra==="scarf"?"#00acc1":"#ff5252";ctx.beginPath();ctx.roundRect(extra==="scarf"?-12:-14,extra==="scarf"?10:-16,extra==="scarf"?24:28,6,3);ctx.fill();ctx.stroke();}
 else if(extra==="leaf"){ctx.fillStyle="#43a047";ctx.beginPath();ctx.ellipse(8,-24,8,4,-.6,0,Math.PI*2);ctx.fill();ctx.stroke();}
 else if(extra==="crystal"||extra==="gem"||extra==="shell"){ctx.strokeStyle="#5d4037";ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,-8,12,Math.PI*1.12,Math.PI*1.88);ctx.stroke();ctx.fillStyle=accent;ctx.strokeStyle="#10201d";ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(0,-14,4.6,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(-1.4,-15.4,1.5,0,Math.PI*2);ctx.fill();}
 else if(extra==="star"||extra==="medal"||extra==="flask"){ctx.beginPath();ctx.arc(0,12,5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(-1.5,10.5,1.6,0,Math.PI*2);ctx.fill();}

 else if(extra==="pirate"){ctx.fillStyle="#263238";ctx.beginPath();ctx.ellipse(0,-19,16,7,0,Math.PI,0);ctx.fill();ctx.stroke();ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(0,-23,3.6,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#263238";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-13,-14);ctx.lineTo(7,-4);ctx.stroke();ctx.fillStyle="#212121";ctx.beginPath();ctx.arc(7,-3,4.5,0,Math.PI*2);ctx.fill();}
 else if(extra==="vampire"){ctx.fillStyle="#4a148c";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*9,4);ctx.lineTo(d*18,-15);ctx.lineTo(d*14,10);ctx.closePath();ctx.fill();ctx.stroke();}ctx.fillStyle="#ffffff";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*3,7);ctx.lineTo(d*5,7);ctx.lineTo(d*4,12);ctx.closePath();ctx.fill();}}
 else if(extra==="halo"){ctx.strokeStyle="#ffd740";ctx.lineWidth=3.4;ctx.beginPath();ctx.ellipse(0,-31,11,4,0,0,Math.PI*2);ctx.stroke();ctx.fillStyle="#ffffff";for(const d of[-1,1]){ctx.beginPath();ctx.ellipse(d*20,-7,8,4.6,d*.7,0,Math.PI*2);ctx.fill();ctx.stroke();}}
 else if(extra==="devil"){ctx.fillStyle="#d32f2f";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*5,-19);ctx.quadraticCurveTo(d*13,-28,d*9,-34);ctx.quadraticCurveTo(d*6,-26,d*2,-20);ctx.closePath();ctx.fill();ctx.stroke();}}
 else if(extra==="icecrown"){ctx.fillStyle="#b3e5fc";ctx.beginPath();ctx.moveTo(-11,-18);ctx.lineTo(-11,-33);ctx.lineTo(-5,-23);ctx.lineTo(0,-37);ctx.lineTo(5,-23);ctx.lineTo(11,-33);ctx.lineTo(11,-18);ctx.closePath();ctx.fill();ctx.stroke();}
 else if(extra==="firehelmet"){ctx.fillStyle="#c62828";ctx.beginPath();ctx.arc(0,-15,13.5,Math.PI,0);ctx.fill();ctx.stroke();ctx.beginPath();ctx.ellipse(0,-14,18,5,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(0,-24,4,0,Math.PI*2);ctx.fill();}
 else if(extra==="policecap"){ctx.fillStyle="#1a237e";ctx.beginPath();ctx.ellipse(0,-18,15,7,0,Math.PI,0);ctx.fill();ctx.stroke();ctx.fillStyle="#0d1442";ctx.beginPath();ctx.ellipse(0,-15,17,4,0,0,Math.PI);ctx.fill();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(0,-21,3.4,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(8,11,3.2,0,Math.PI*2);ctx.fill();ctx.stroke();}
 else if(extra==="medic"){ctx.fillStyle="#ffffff";ctx.beginPath();ctx.roundRect(-12,-27,24,10,4);ctx.fill();ctx.stroke();ctx.fillStyle="#e53935";ctx.fillRect(-2,-25,4,6);ctx.fillRect(-4,-23,8,3);ctx.fillRect(6,8,3,7);ctx.fillRect(4,10,7,3);}
 else if(extra==="cowboy"){ctx.fillStyle="#8d6e63";ctx.beginPath();ctx.ellipse(0,-16,21,6,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.ellipse(0,-20,11,7,0,Math.PI,0);ctx.fill();ctx.stroke();ctx.fillStyle="#5d4037";ctx.fillRect(-11,-19,22,3);}
 else if(extra==="hero"){ctx.fillStyle="#c62828";ctx.beginPath();ctx.roundRect(-14,-8,28,9,5);ctx.fill();ctx.stroke();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(0,12,5,0,Math.PI*2);ctx.fill();ctx.stroke();}
 else if(extra==="pumpkin"){ctx.fillStyle="#ef6c00";ctx.beginPath();ctx.ellipse(0,-23,11.5,9,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.strokeStyle="#2e7d32";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(0,-31);ctx.quadraticCurveTo(3,-36,7,-35);ctx.stroke();ctx.fillStyle="#ffe082";ctx.beginPath();ctx.arc(-5,-23,2,0,Math.PI*2);ctx.arc(5,-23,2,0,Math.PI*2);ctx.fill();}
 else if(extra==="santa"){ctx.fillStyle="#c62828";ctx.beginPath();ctx.moveTo(-12,-16);ctx.quadraticCurveTo(-7,-33,7,-33);ctx.quadraticCurveTo(18,-32,16,-22);ctx.lineTo(9,-17);ctx.closePath();ctx.fill();ctx.stroke();ctx.fillStyle="#ffffff";ctx.beginPath();ctx.roundRect(-12,-18,24,6,3);ctx.fill();ctx.beginPath();ctx.arc(16,-21,4.5,0,Math.PI*2);ctx.fill();for(const d of[-1,1]){ctx.beginPath();ctx.ellipse(d*9,11,4.6,6.4,d*.25,0,Math.PI*2);ctx.fill();ctx.stroke();}}
 else if(extra==="antenna"){ctx.strokeStyle="#455a64";ctx.lineWidth=2.6;ctx.beginPath();ctx.moveTo(0,-18);ctx.lineTo(0,-33);ctx.stroke();ctx.fillStyle="#00e5ff";ctx.beginPath();ctx.arc(0,-36,4.5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#37474f";for(const d of[-1,1]){ctx.beginPath();ctx.roundRect(d*15-3,-9,6,10,2);ctx.fill();}}
 else if(extra==="goldninja"){ctx.fillStyle="#212121";ctx.beginPath();ctx.roundRect(-12,3,24,8,4);ctx.fill();ctx.stroke();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.roundRect(-14,-19,28,6,3);ctx.fill();ctx.stroke();ctx.beginPath();ctx.arc(0,-16,3,0,Math.PI*2);ctx.fillStyle="#b71c1c";ctx.fill();}
 else if(extra==="tiara"){ctx.strokeStyle="#ffd740";ctx.lineWidth=2.6;ctx.beginPath();ctx.arc(0,-14,13,Math.PI*1.15,Math.PI*1.85);ctx.stroke();ctx.fillStyle="#ffffff";for(const x of[-9,0,9]){ctx.beginPath();ctx.arc(x,-24-(x===0?4:0),3,0,Math.PI*2);ctx.fill();ctx.stroke();}}
 else if(extra==="ghosthood"){ctx.globalAlpha=.55;ctx.fillStyle="#eceff1";ctx.beginPath();ctx.arc(0,-10,18,Math.PI,0);ctx.quadraticCurveTo(19,10,11,7);ctx.quadraticCurveTo(6,12,0,7);ctx.quadraticCurveTo(-6,12,-11,7);ctx.quadraticCurveTo(-19,10,-18,-10);ctx.closePath();ctx.ellipse(0,-2,11.5,10.5,0,0,Math.PI*2);ctx.fill("evenodd");ctx.stroke();ctx.globalAlpha=1;}
 else if(extra==="unicorn"){ctx.fillStyle="#ffd740";ctx.beginPath();ctx.moveTo(-4,-17);ctx.lineTo(0,-38);ctx.lineTo(4,-17);ctx.closePath();ctx.fill();ctx.stroke();for(let i=0;i<3;i++){ctx.fillStyle=["#ff4081","#40c4ff","#69f0ae"][i];ctx.beginPath();ctx.ellipse(15,-16+i*7,4.4,7,.4,0,Math.PI*2);ctx.fill();}}
 else if(extra==="dino"){ctx.fillStyle="#33691e";for(let i=0;i<4;i++){const x=-8+i*4.4;ctx.beginPath();ctx.moveTo(x,-19);ctx.lineTo(x+2.2,-29-(i===1||i===2?4:0));ctx.lineTo(x+4.4,-19);ctx.closePath();ctx.fill();ctx.stroke();}}
 else if(extra==="bee"){ctx.strokeStyle="#212121";ctx.lineWidth=2.2;for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*5,-18);ctx.quadraticCurveTo(d*11,-29,d*15,-30);ctx.stroke();ctx.fillStyle="#fdd835";ctx.beginPath();ctx.arc(d*15,-30,3.4,0,Math.PI*2);ctx.fill();}ctx.fillStyle="#ffffffaa";for(const d of[-1,1]){ctx.beginPath();ctx.ellipse(d*19,-9,7.5,4.2,d*.8,0,Math.PI*2);ctx.fill();}ctx.fillStyle="#212121";ctx.beginPath();ctx.roundRect(-9,10,18,3,1.5);ctx.roundRect(-7,15,14,3,1.5);ctx.fill();}
 else if(extra==="fox"){ctx.strokeStyle="#5d4037";ctx.lineWidth=2.4;ctx.beginPath();ctx.arc(0,-9,12,Math.PI*1.1,Math.PI*1.9);ctx.stroke();ctx.lineWidth=1.6;ctx.strokeStyle="#10201d";for(const d of[-1,1]){ctx.fillStyle="#e65100";ctx.beginPath();ctx.moveTo(d*3,-19);ctx.lineTo(d*7,-32);ctx.lineTo(d*10,-18);ctx.closePath();ctx.fill();ctx.stroke();ctx.fillStyle="#fff3e0";ctx.beginPath();ctx.moveTo(d*5,-21);ctx.lineTo(d*7,-28);ctx.lineTo(d*8.4,-20);ctx.closePath();ctx.fill();}ctx.fillStyle="#ff9100";ctx.beginPath();ctx.moveTo(0,7);ctx.quadraticCurveTo(5,12,0,17);ctx.quadraticCurveTo(-5,12,0,7);ctx.fill();ctx.fillStyle="#ffd740";ctx.beginPath();ctx.moveTo(0,10);ctx.quadraticCurveTo(2.6,13,0,16);ctx.quadraticCurveTo(-2.6,13,0,10);ctx.fill();}
 else if(extra==="hades"){ctx.fillStyle="#0d0a18";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*6,-17);ctx.quadraticCurveTo(d*17,-24,d*15,-38);ctx.quadraticCurveTo(d*10,-28,d*3,-20);ctx.closePath();ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(d*10,2);ctx.lineTo(d*24,-12);ctx.lineTo(d*20,14);ctx.closePath();ctx.fill();ctx.stroke();}
  ctx.fillStyle="#1b1430";ctx.beginPath();ctx.moveTo(-11,-17);ctx.lineTo(-11,-27);ctx.lineTo(-5,-20);ctx.lineTo(0,-30);ctx.lineTo(5,-20);ctx.lineTo(11,-27);ctx.lineTo(11,-17);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle="#536dfe";ctx.beginPath();ctx.arc(0,-21,3,0,Math.PI*2);ctx.fill();
  for(const [fx,fy,fc] of [[-16,10,"#536dfe"],[16,8,"#7c4dff"],[-11,12,"#40c4ff"],[11,12,"#536dfe"]]){ctx.fillStyle=fc;ctx.beginPath();ctx.moveTo(fx,fy-9);ctx.quadraticCurveTo(fx+5,fy,fx,fy+6);ctx.quadraticCurveTo(fx-5,fy,fx,fy-9);ctx.fill();}}
 else if(extra==="zeus"){ctx.strokeStyle="#c49000";ctx.lineWidth=3;ctx.beginPath();ctx.arc(0,-13,14,Math.PI*1.08,Math.PI*1.92);ctx.stroke();
  ctx.fillStyle="#ffd740";for(let i=0;i<7;i++){const a=Math.PI*(1.12+i*.13);ctx.beginPath();ctx.ellipse(Math.cos(a)*14,-13+Math.sin(a)*14,4.6,2.4,a,0,Math.PI*2);ctx.fill();ctx.stroke();}
  ctx.fillStyle="#f5f0e1";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*8,5);ctx.quadraticCurveTo(d*15,12,d*9,19);ctx.quadraticCurveTo(d*5,12,d*5,7);ctx.closePath();ctx.fill();ctx.stroke();}
  ctx.fillStyle="#ffd740";ctx.strokeStyle="#8d6e00";ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(3,5);ctx.lineTo(-3,14);ctx.lineTo(1,14);ctx.lineTo(-3,20);ctx.lineTo(6,11);ctx.lineTo(2,11);ctx.closePath();ctx.fill();ctx.stroke();}
 ctx.restore();
}
/* Identité du chat : pointes d'oreilles, yeux, museau et moustaches restent toujours
   visibles par-dessus le costume, pour que chaque skin reste un chat reconnaissable. */
function drawCatIdentity(ctx,color,accent,extra,gazeX,gazeY,blink){
 ctx.save();
 ctx.globalAlpha=extra==="helmet"?.55:1;
 ctx.fillStyle=color;ctx.strokeStyle="#20242e";ctx.lineWidth=2.2;
 for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*15,-17);ctx.lineTo(d*16.5,-25);ctx.quadraticCurveTo(d*16,-28,d*11.5,-24.5);ctx.lineTo(d*7,-18.5);ctx.quadraticCurveTo(d*11,-16.5,d*15,-17);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle="#f8bbd0";ctx.beginPath();ctx.moveTo(d*13.6,-19.5);ctx.lineTo(d*14.6,-23.6);ctx.lineTo(d*11,-21);ctx.closePath();ctx.fill();ctx.fillStyle=color;}
 ctx.globalAlpha=1;
 ctx.fillStyle="#f5fffb";ctx.beginPath();
 if(extra!=="pirate")ctx.ellipse(5+gazeX,-1+gazeY,2.4,3.2*blink,0,0,Math.PI*2);
 ctx.ellipse(-5+gazeX,-1+gazeY,2.4,3.2*blink,0,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#153a38";ctx.beginPath();
 if(extra!=="pirate")ctx.arc(5+gazeX*1.5,-1+gazeY,1.1,0,Math.PI*2);
 ctx.arc(-5+gazeX*1.5,-1+gazeY,1.1,0,Math.PI*2);ctx.fill();
 if(extra!=="mask"&&extra!=="goldninja"){
  ctx.fillStyle="#f48fb1";ctx.beginPath();ctx.ellipse(0,4.6,1.9,1.3,0,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle="#183a36";ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(-1.6,5.6,1.7,.1*Math.PI,.9*Math.PI);ctx.arc(1.6,5.6,1.7,.1*Math.PI,.9*Math.PI);ctx.stroke();
  ctx.strokeStyle="#f4fff8";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-4,7);ctx.lineTo(-11.5,8.6);ctx.moveTo(-4,8.6);ctx.lineTo(-11,11);ctx.moveTo(4,7);ctx.lineTo(11.5,8.6);ctx.moveTo(4,8.6);ctx.lineTo(11,11);ctx.stroke();}
 ctx.restore();
}

function drawCatAccessory(ctx,accessoryId){
 if(!accessoryId)return;ctx.save();
 if(accessoryId==="accessoire-chapeau-melon"){ctx.fillStyle="#263238";ctx.beginPath();ctx.ellipse(0,-18,17,5,0,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(0,-18,10.5,Math.PI,0);ctx.fill();ctx.fillStyle="#8e24aa";ctx.fillRect(-10.5,-20,21,4);}
 else if(accessoryId==="accessoire-lunettes-etoile"){ctx.fillStyle="#ffd740";ctx.strokeStyle="#5d4037";for(const d of[-1,1]){ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?3.4:7;const x=d*7+Math.cos(a)*r,y=-2+Math.sin(a)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y);}ctx.closePath();ctx.fill();ctx.stroke();}}
 else if(accessoryId==="accessoire-couronne-papier"||accessoryId==="pass-premium-27"||accessoryId==="pass-free-27"){drawCatExtra(ctx,"crown","#ffd740");}
 else{ctx.fillStyle="#ffd740";ctx.strokeStyle="#5d4037";ctx.beginPath();ctx.arc(0,12,4.5,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(-1.3,10.7,1.4,0,Math.PI*2);ctx.fill();}
 ctx.restore();
}
function drawCatPet(ctx,x,y,petId,phase){
 if(!petId)return;const px=x+30,py=y+16+Math.sin(phase*1.7)*2;ctx.save();ctx.translate(px,py);
 ctx.fillStyle="#0007";ctx.beginPath();ctx.ellipse(0,8,11,3.5,0,0,Math.PI*2);ctx.fill();
 if(petId.includes("lapin")){ctx.fillStyle="#fafafa";ctx.strokeStyle="#b0bec5";ctx.beginPath();ctx.ellipse(-4,-13,3.4,9,-.2,0,Math.PI*2);ctx.ellipse(4,-13,3.4,9,.2,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.beginPath();ctx.arc(0,0,9,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#263238";ctx.beginPath();ctx.arc(-3,-1,1.3,0,Math.PI*2);ctx.arc(3,-1,1.3,0,Math.PI*2);ctx.fill();}
 else if(petId.includes("dragon")){ctx.fillStyle="#00a86b";ctx.beginPath();ctx.ellipse(0,0,10,8,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#69f0ae";for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*6,-4);ctx.lineTo(d*17,-13);ctx.lineTo(d*15,-1);ctx.closePath();ctx.fill();}ctx.fillStyle="#10201d";ctx.beginPath();ctx.arc(-3,-2,1.4,0,Math.PI*2);ctx.arc(3,-2,1.4,0,Math.PI*2);ctx.fill();}
 else if(petId.includes("robot")){ctx.fillStyle="#90a4ae";ctx.strokeStyle="#37474f";ctx.beginPath();ctx.roundRect(-9,-9,18,17,5);ctx.fill();ctx.stroke();ctx.fillStyle="#00e5ff";ctx.beginPath();ctx.arc(-4,-2,2,0,Math.PI*2);ctx.arc(4,-2,2,0,Math.PI*2);ctx.fill();}
 else{ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(0,0,8,0,Math.PI*2);ctx.fill();}
 ctx.restore();
}
function drawCatDecoration(ctx,x,y,decorationId,time){
 if(!decorationId)return;ctx.save();
 if(decorationId==="deco-tapis-royal"){ctx.fillStyle="#b71c1ccc";ctx.beginPath();ctx.ellipse(x,y+18,34,11,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#ffd740";ctx.lineWidth=2;ctx.stroke();}
 else if(decorationId==="deco-guirlande-lumineuse"){for(let i=0;i<10;i++){const a=i/10*Math.PI*2+time/900;ctx.fillStyle=["#ffd740","#ff4081","#40c4ff","#69f0ae"][i%4];ctx.beginPath();ctx.arc(x+Math.cos(a)*32,y+Math.sin(a)*22,3,0,Math.PI*2);ctx.fill();}}
 else if(decorationId==="deco-fontaine-cataris"){ctx.strokeStyle="#4fc3f7aa";ctx.lineWidth=2;for(let i=0;i<6;i++){const a=i/6*Math.PI*2;ctx.beginPath();ctx.arc(x+Math.cos(a)*28,y+14+Math.sin(time/300+i)*3,3.5,0,Math.PI*2);ctx.stroke();}}
 else{ctx.strokeStyle="#ffd74088";ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(x,y+18,30,10,0,0,Math.PI*2);ctx.stroke();}
 ctx.restore();
}

function paintSkinPreviews(root){
 (root||document).querySelectorAll("canvas.skin-preview").forEach(canvas=>{
  const ctx=canvas.getContext("2d"),W=canvas.width,H=canvas.height;
  ctx.clearRect(0,0,W,H);
  if(canvas.dataset.previewTransparent!=="1"){
   const grad=ctx.createRadialGradient(W/2,H*.42,10,W/2,H*.5,W*.62);grad.addColorStop(0,"#232a3d");grad.addColorStop(.55,"#12172a");grad.addColorStop(1,"#05070f");
   ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
   ctx.fillStyle="#ffffff14";for(let i=0;i<14;i++){ctx.beginPath();ctx.arc((i*53)%W,(i*37)%H,1.6,0,Math.PI*2);ctx.fill();}
  }
  ctx.fillStyle="#00000055";ctx.beginPath();ctx.ellipse(W/2,H-24,52,10,0,0,Math.PI*2);ctx.fill();
  const cosmetics={skinId:canvas.dataset.previewSkin||null,petId:canvas.dataset.previewPet||null,accessoryId:canvas.dataset.previewAccessory||null,decorationId:canvas.dataset.previewDecoration||null};
  const palette=skinStyle(cosmetics.skinId,[canvas.dataset.previewColor||"#00e5ff",canvas.dataset.previewAccent||"#e0f7fa"]);
  ctx.save();ctx.translate(W/2,H/2+16);ctx.scale(1.9,1.9);ctx.translate(-W/2,-(H/2+16));
  drawCatDecoration(ctx,W/2,H/2+16,cosmetics.decorationId,0);
  drawCat(ctx,W/2,H/2+16,palette[0],palette[1],0.6,false,cosmetics);
  drawCatPet(ctx,W/2,H/2+16,cosmetics.petId,0.6);
  ctx.restore();
 });
}
function drawCat(ctx,x,y,color="#31d8bd",accent="#eafff8",phase=0,isSelf=false,cosmetics=null,anim=null){
 const moving=!!anim?.moving,bob=moving?Math.abs(Math.sin(phase))*3.2:Math.sin(phase*.45)*1.1;
 ctx.save();ctx.translate(x,y-bob);if(moving)ctx.rotate((anim?.dirX||0)*.10+Math.sin(phase)*.045);else ctx.scale(1,1+Math.sin(phase*.45)*.018);
 ctx.fillStyle="#0007";ctx.beginPath();ctx.ellipse(0,20+bob,20-bob*1.4,7-bob*.7,0,0,Math.PI*2);ctx.fill();
 const pawSwing=moving?Math.sin(phase)*6:0;
 ctx.fillStyle=color;ctx.strokeStyle="#11141d";ctx.lineWidth=2.6;
 for(const [px,off] of [[-11,pawSwing],[11,-pawSwing],[-5,-pawSwing],[5,pawSwing]]){
  ctx.beginPath();ctx.ellipse(px,17+Math.abs(off)*.35,4.6,3.4,0,0,Math.PI*2);ctx.fill();ctx.stroke();}
 ctx.save();ctx.rotate(Math.sin(phase*.65)*.22);ctx.strokeStyle=color;ctx.lineWidth=7;ctx.lineCap="round";ctx.shadowColor=color;ctx.shadowBlur=isSelf?12:4;ctx.beginPath();ctx.moveTo(12,9);ctx.quadraticCurveTo(29,13,25,-5);ctx.stroke();ctx.restore();
 const divineSkin=cosmetics?.skinId==="hades"||cosmetics?.skinId==="zeus";
 if(divineSkin){const aura=ctx.createRadialGradient(0,-2,4,0,-2,40);const ac=cosmetics.skinId==="zeus"?"255,215,64":"83,109,254";aura.addColorStop(0,"rgba("+ac+",.42)");aura.addColorStop(.65,"rgba("+ac+",.16)");aura.addColorStop(1,"rgba("+ac+",0)");ctx.fillStyle=aura;ctx.beginPath();ctx.arc(0,-2,40,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="rgba("+ac+",.9)";for(let i=0;i<8;i++){const a=phase*.7+i*Math.PI/4;ctx.beginPath();ctx.arc(Math.cos(a)*29,-2+Math.sin(a)*25,1.7,0,Math.PI*2);ctx.fill();}}
 ctx.shadowColor=isSelf?"rgba(0,229,255,.65)":"rgba(8,10,18,.55)";ctx.shadowBlur=isSelf?14:8;ctx.fillStyle=color;ctx.strokeStyle="#0b0e16";ctx.lineWidth=2.4;ctx.lineJoin="round";
 ctx.beginPath();ctx.moveTo(-14,-9);ctx.lineTo(-17,-24);ctx.quadraticCurveTo(-16,-28,-11,-24);ctx.lineTo(-4,-17);ctx.quadraticCurveTo(0,-19,4,-17);ctx.lineTo(11,-24);ctx.quadraticCurveTo(16,-28,17,-24);ctx.lineTo(14,-8);ctx.quadraticCurveTo(19,1,13,13);ctx.quadraticCurveTo(0,20,-13,13);ctx.quadraticCurveTo(-19,1,-14,-9);ctx.closePath();ctx.fill();
 // Ombrage semi-realiste : degrade, ombre laterale, texture de fourrure, reflet.
 ctx.save();ctx.clip();
 const shade=ctx.createLinearGradient(-18,-26,18,20);shade.addColorStop(0,"rgba(255,255,255,.20)");shade.addColorStop(.45,"rgba(255,255,255,0)");shade.addColorStop(1,"rgba(0,0,0,.38)");ctx.fillStyle=shade;ctx.fillRect(-20,-30,40,52);
 ctx.fillStyle="rgba(0,0,0,.20)";ctx.beginPath();ctx.ellipse(11,4,9,17,.25,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="rgba(0,0,0,.22)";ctx.lineWidth=.8;ctx.beginPath();
 for(let i=0;i<9;i++){const fy=-13+i*3.4;ctx.moveTo(-13+((i*7)%5),fy);ctx.quadraticCurveTo(-7,fy+2,-2,fy+1);ctx.moveTo(13-((i*5)%5),fy+1);ctx.quadraticCurveTo(7,fy+3,2,fy+2);}
 ctx.stroke();
 ctx.strokeStyle="rgba(255,255,255,.16)";ctx.beginPath();
 for(let i=0;i<6;i++){const fy=-16+i*4;ctx.moveTo(-11,fy);ctx.quadraticCurveTo(-5,fy+2,0,fy+1);}
 ctx.stroke();ctx.restore();
 ctx.beginPath();ctx.moveTo(-14,-9);ctx.lineTo(-17,-24);ctx.quadraticCurveTo(-16,-28,-11,-24);ctx.lineTo(-4,-17);ctx.quadraticCurveTo(0,-19,4,-17);ctx.lineTo(11,-24);ctx.quadraticCurveTo(16,-28,17,-24);ctx.lineTo(14,-8);ctx.quadraticCurveTo(19,1,13,13);ctx.quadraticCurveTo(0,20,-13,13);ctx.quadraticCurveTo(-19,1,-14,-9);ctx.closePath();ctx.stroke();
 ctx.strokeStyle="rgba(255,255,255,.35)";ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(0,-2,16.5,Math.PI*1.12,Math.PI*1.55);ctx.stroke();
 ctx.shadowBlur=0;
 // Ventre clair, intérieur d'oreilles rose, museau propre.
 ctx.fillStyle=accent;ctx.globalAlpha=.5;ctx.beginPath();ctx.ellipse(0,11,8.5,6.8,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle="rgba(0,0,0,.28)";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-8,7);ctx.quadraticCurveTo(0,10,8,7);ctx.moveTo(-7,12);ctx.quadraticCurveTo(0,15,7,12);ctx.stroke();
 ctx.fillStyle="#f8bbd0";
 for(const d of[-1,1]){ctx.beginPath();ctx.moveTo(d*13.4,-18.6);ctx.lineTo(d*14.4,-23.4);ctx.lineTo(d*10.6,-20.4);ctx.closePath();ctx.fill();}
 ctx.fillStyle="rgba(235,232,225,.55)";ctx.beginPath();ctx.ellipse(0,3.5,9.5,7,0,0,Math.PI*2);ctx.fill();
 const gazeX=(anim?.dirX||0)*2.2,gazeY=(anim?.dirY||0)*1.4,blink=(anim?.time&&Math.floor(anim.time/2600+phase)%7===0&&(anim.time%2600)<130)?.25:1;
 ctx.fillStyle="#10131c";ctx.beginPath();ctx.ellipse(-5+gazeX,-1+gazeY,2.5,3.4*blink,0,0,Math.PI*2);ctx.ellipse(5+gazeX,-1+gazeY,2.5,3.4*blink,0,0,Math.PI*2);ctx.fill();ctx.fillStyle=accent;ctx.globalAlpha=.85;ctx.beginPath();ctx.arc(-5+gazeX,-1+gazeY,1.15,0,Math.PI*2);ctx.arc(5+gazeX,-1+gazeY,1.15,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;ctx.fillStyle="#0a0c12";ctx.beginPath();ctx.ellipse(-5+gazeX,-1+gazeY,.55,1.5*blink,0,0,Math.PI*2);ctx.ellipse(5+gazeX,-1+gazeY,.55,1.5*blink,0,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(-5.8+gazeX*1.5,-2.2+gazeY,.9,0,Math.PI*2);ctx.arc(4.2+gazeX*1.5,-2.2+gazeY,.9,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="#20242e";ctx.lineWidth=1.4;const earWiggle=Math.sin(phase*(moving?1.4:.5))*.9;
 ctx.beginPath();ctx.moveTo(-13,-18);ctx.lineTo(-14+earWiggle,-23);ctx.moveTo(13,-18);ctx.lineTo(14-earWiggle,-23);ctx.stroke();
 ctx.fillStyle="#f48fb1";ctx.beginPath();ctx.ellipse(0,4.4,2,1.4,0,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="#20242e";ctx.lineWidth=1.2;ctx.beginPath();ctx.arc(-1.7,5.4,1.8,.1*Math.PI,.9*Math.PI);ctx.arc(1.7,5.4,1.8,.1*Math.PI,.9*Math.PI);ctx.stroke();
 ctx.strokeStyle="rgba(32,36,46,.75)";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(-4,7);ctx.lineTo(-11.5,8.6);ctx.moveTo(-4,8.6);ctx.lineTo(-11,11);ctx.moveTo(4,7);ctx.lineTo(11.5,8.6);ctx.moveTo(4,8.6);ctx.lineTo(11,11);ctx.stroke();
 const style=cosmetics?skinStyle(cosmetics.skinId,null):null;if(style){drawCatExtra(ctx,style[2],style[1]);drawCatIdentity(ctx,color,accent,style[2],gazeX,gazeY,blink);}
 if(cosmetics)drawCatAccessory(ctx,cosmetics.accessoryId);
 ctx.restore();
}
function drawCow(ctx,x,y,color="#f5e6c8",phase=0,isSelf=false,anim=null){
 const moving=!!anim?.moving,bob=moving?Math.abs(Math.sin(phase))*2.6:Math.sin(phase*.5)*.9;
 ctx.save();ctx.translate(x,y-bob);
 ctx.fillStyle="#0007";ctx.beginPath();ctx.ellipse(0,21+bob,20-bob,6.5,0,0,Math.PI*2);ctx.fill();
 const swing=moving?Math.sin(phase)*5:0;
 ctx.fillStyle="#e8d9b8";ctx.strokeStyle="#fff8e1";ctx.lineWidth=1.4;
 for(const [px,off] of [[-11,swing],[11,-swing],[-4,-swing],[4,swing]]){
  ctx.beginPath();ctx.ellipse(px,18+Math.abs(off)*.3,4.4,3.4,0,0,Math.PI*2);ctx.fill();ctx.stroke();}
 ctx.save();ctx.rotate(Math.sin(phase*.7)*.3);ctx.strokeStyle="#e8d9b8";ctx.lineWidth=4;ctx.lineCap="round";
 ctx.beginPath();ctx.moveTo(16,4);ctx.quadraticCurveTo(26,10,23,20);ctx.stroke();
 ctx.fillStyle="#6d4c41";ctx.beginPath();ctx.arc(23,21,3.4,0,Math.PI*2);ctx.fill();ctx.restore();
 ctx.fillStyle="#f3d9b8";ctx.strokeStyle="#fff8e1";
 for(const side of [-1,1]){ctx.save();ctx.translate(side*17,-8);ctx.rotate(side*(.5+Math.sin(phase*.8)*.08));
  ctx.beginPath();ctx.ellipse(side*5,0,7,3.6,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();}
 ctx.shadowColor=isSelf?"#ffe082":"#12082e";ctx.shadowBlur=isSelf?16:7;
 ctx.strokeStyle="#fff8e1";ctx.lineWidth=2.5;ctx.fillStyle=color;
 ctx.beginPath();ctx.roundRect(-17,-18,34,36,13);ctx.fill();ctx.stroke();ctx.shadowBlur=0;
 ctx.fillStyle="#6d4c41";ctx.beginPath();ctx.ellipse(-9,-8,5.4,7.4,-.5,0,Math.PI*2);ctx.ellipse(11,3,5.6,4.6,.3,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#f8bbd0";ctx.beginPath();ctx.ellipse(0,9,12,8.6,0,0,Math.PI*2);ctx.fill();ctx.stroke();
 ctx.fillStyle="#880e4f";ctx.beginPath();ctx.arc(-4.4,9,1.8,0,Math.PI*2);ctx.arc(4.4,9,1.8,0,Math.PI*2);ctx.fill();
 ctx.strokeStyle="#880e4f";ctx.lineWidth=1.3;ctx.beginPath();ctx.arc(0,11,4.6,.15*Math.PI,.85*Math.PI);ctx.stroke();
 const blink=(anim?.time&&Math.floor(anim.time/2800+phase)%7===0&&(anim.time%2800)<130)?.25:1;
 ctx.fillStyle="#263238";ctx.beginPath();ctx.ellipse(-6,-4,2.1,2.8*blink,0,0,Math.PI*2);ctx.ellipse(6,-4,2.1,2.8*blink,0,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#fff8e1";ctx.beginPath();ctx.arc(-5.3,-5,0.8,0,Math.PI*2);ctx.arc(6.7,-5,0.8,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#ffe082";ctx.strokeStyle="#ff8f00";ctx.lineWidth=1.4;
 for(const side of [-1,1]){ctx.beginPath();ctx.moveTo(side*10,-15);ctx.quadraticCurveTo(side*17,-24,side*19,-19);ctx.quadraticCurveTo(side*14,-16,side*11,-11);ctx.closePath();ctx.fill();ctx.stroke();}
 ctx.fillStyle="#8d6e63";ctx.beginPath();ctx.ellipse(0,-17,7,4,0,0,Math.PI*2);ctx.fill();
 ctx.restore();
}
function drawMapRoom(ctx,r){
 ctx.fillStyle="#252b38";ctx.fillRect(r.x,r.y,r.w,r.h);
 ctx.fillStyle=r.floor;ctx.fillRect(r.x+7,r.y+7,r.w-14,r.h-14);
 ctx.fillStyle="#e8ecf3";ctx.fillRect(r.x+17,r.y+17,r.w-34,r.h-34);
 ctx.strokeStyle=r.trim||"#b5d1b7";ctx.lineWidth=3;ctx.strokeRect(r.x+17,r.y+17,r.w-34,r.h-34);
 ctx.fillStyle="#232936";ctx.font="900 12px system-ui";ctx.textAlign="center";ctx.fillText(r.name,r.x+r.w/2,r.y+38);
 ctx.fillStyle="#ffffff24";ctx.fillRect(r.x+25,r.y+47,r.w-50,3);
}
function drawFurniture(ctx,x,y,w=54,h=27,color="#9b7955"){
 ctx.fillStyle="#10221f88";ctx.fillRect(x+4,y+5,w,h);
 ctx.fillStyle=color;ctx.fillRect(x,y,w,h);ctx.fillStyle="#e5c99b";ctx.fillRect(x+3,y+3,w-6,4);
 ctx.fillStyle="#3b5148";ctx.fillRect(x+6,y+h-3,6,8);ctx.fillRect(x+w-12,y+h-3,6,8);
}
/* Carte pré-dessinée une seule fois : extérieur noir étoilé, murs gris
   détaillés, sols carrelés damier, couloirs métalliques, salles fermées
   avec portes. Identité CAT KILLEUR originale, dessins en code. */
let mapLayerCache={key:null,canvas:null};
function seededRand(seed){let x=seed*9301+49297;return()=>{x=(x*9301+49297)%233280;return x/233280;};}
function hexRgb(hex){const n=parseInt(String(hex||"#888888").replace("#",""),16);return [n>>16&255,n>>8&255,n&255];}
function mixColor(a,b,t){const A=hexRgb(a),B=hexRgb(b);return "rgb("+A.map((v,i)=>Math.round(v+(B[i]-v)*t)).join(",")+")";}
function tint(hex,t){return mixColor(hex,"#ffffff",t);}
function shade(hex,t){return mixColor(hex,"#10131f",t);}
function buildMapLayer(data){
 const W=1000,H=700;
 const palettes=data?.palette||{floor:"#283593",tile1:"#303f9f",tile2:"#26327e",path:"#5e6fd6",accent:"#80deea",roomColors:["#3949ab","#00838f","#6a1b9a","#1565c0"]};
 const rooms=(data?.rooms||[]).map((r,i)=>({...r,n:r.name,color:r.color||palettes.roomColors[i%palettes.roomColors.length]}));
 const center=data?.center||{x:385,y:255,w:230,h:190,label:"CAT AND COW",color:"#4a9eb0"};
 const layer=document.createElement("canvas");layer.width=W;layer.height=H;
 const ctx=layer.getContext("2d");
 const rand=seededRand((data?.name||"cat").split("").reduce((a,c)=>a+c.charCodeAt(0),17));
 // Extérieur noir étoilé, coque sombre détaillée.
 ctx.fillStyle="#02040a";ctx.fillRect(0,0,W,H);
 for(let i=0;i<180;i++){const x=rand()*W,y=rand()*H,r=rand()<.08?1.8:.9;
  ctx.fillStyle=rand()<.25?"rgba(179,229,252,.9)":"rgba(255,255,255,.75)";
  ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
 const hull=ctx.createLinearGradient(0,0,W,H);
 hull.addColorStop(0,"#3a4252");hull.addColorStop(.5,"#232936");hull.addColorStop(1,"#171c28");
 ctx.fillStyle=hull;ctx.beginPath();ctx.roundRect(3,3,W-6,H-6,24);ctx.fill();
 ctx.strokeStyle="#05070d";ctx.lineWidth=7;ctx.stroke();
 ctx.strokeStyle="rgba(207,216,220,.35)";ctx.lineWidth=2;
 ctx.beginPath();ctx.roundRect(10,10,W-20,H-20,19);ctx.stroke();
 // Sol métallique des couloirs : damier gris, panneaux, rivets.
 ctx.save();ctx.beginPath();ctx.roundRect(14,14,W-28,H-28,17);ctx.clip();
 for(let gx=14;gx<W-14;gx+=42)for(let gy=14;gy<H-14;gy+=42){
  const even=((gx-14)/42+(gy-14)/42)%2===0;
  ctx.fillStyle=even?"#596273":"#454e5f";ctx.fillRect(gx,gy,42,42);
  ctx.fillStyle="rgba(255,255,255,.07)";ctx.fillRect(gx,gy,42,5);
  ctx.fillStyle="rgba(0,0,0,.16)";ctx.fillRect(gx,gy+37,42,5);
 }
 ctx.strokeStyle="rgba(13,17,27,.55)";ctx.lineWidth=2;
 for(let gx=14;gx<=W-14;gx+=42){ctx.beginPath();ctx.moveTo(gx,14);ctx.lineTo(gx,H-14);ctx.stroke();}
 for(let gy=14;gy<=H-14;gy+=42){ctx.beginPath();ctx.moveTo(14,gy);ctx.lineTo(W-14,gy);ctx.stroke();}
 ctx.fillStyle="rgba(236,239,241,.5)";
 for(let gx=35;gx<W;gx+=84)for(let gy=35;gy<H;gy+=84){
  for(const[dx,dy]of[[-14,-14],[14,-14],[-14,14],[14,14]]){
   ctx.beginPath();ctx.arc(gx+dx,gy+dy,1.7,0,Math.PI*2);ctx.fill();}}
 // Bandes de guidage et câbles des couloirs principaux.
 ctx.fillStyle="rgba(255,213,79,.72)";ctx.fillRect(14,342,W-28,5);ctx.fillRect(14,353,W-28,5);
 ctx.fillRect(492,14,5,H-28);ctx.fillRect(503,14,5,H-28);
 ctx.strokeStyle="rgba(20,26,38,.65)";ctx.lineWidth=7;
 ctx.beginPath();ctx.moveTo(20,326);ctx.lineTo(W-20,326);ctx.moveTo(20,374);ctx.lineTo(W-20,374);ctx.stroke();
 ctx.strokeStyle=tint(palettes.accent,.15);ctx.lineWidth=2;ctx.globalAlpha=.55;
 ctx.beginPath();ctx.moveTo(20,326);ctx.lineTo(W-20,326);ctx.moveTo(20,374);ctx.lineTo(W-20,374);ctx.stroke();
 ctx.globalAlpha=1;
 // Place centrale : plaque métallique, anneaux, grande table ronde bleue.
 ctx.fillStyle="#333c4d";ctx.beginPath();ctx.roundRect(center.x,center.y,center.w,center.h,16);ctx.fill();
 ctx.save();ctx.beginPath();ctx.roundRect(center.x,center.y,center.w,center.h,16);ctx.clip();
 for(let gx=center.x;gx<center.x+center.w;gx+=34)for(let gy=center.y;gy<center.y+center.h;gy+=34){
  if(((gx-center.x)/34+(gy-center.y)/34)%2===0){ctx.fillStyle="rgba(255,255,255,.08)";ctx.fillRect(gx,gy,34,34);}}
 const ccx=center.x+center.w/2,ccy=center.y+center.h/2;
 ctx.fillStyle="rgba(0,0,0,.35)";ctx.beginPath();ctx.ellipse(ccx+5,ccy+18,Math.min(88,center.w*.36),Math.min(48,center.h*.28),0,0,Math.PI*2);ctx.fill();
 const tableGrad=ctx.createRadialGradient(ccx-24,ccy-18,8,ccx,ccy,92);
 tableGrad.addColorStop(0,"#7fb7d9");tableGrad.addColorStop(.65,"#386b8c");tableGrad.addColorStop(1,"#1d3d55");
 ctx.fillStyle=tableGrad;ctx.strokeStyle="#0d1420";ctx.lineWidth=5;
 ctx.beginPath();ctx.ellipse(ccx,ccy,Math.min(88,center.w*.36),Math.min(50,center.h*.29),0,0,Math.PI*2);ctx.fill();ctx.stroke();
 ctx.strokeStyle="rgba(224,247,250,.55)";ctx.lineWidth=3;
 ctx.beginPath();ctx.ellipse(ccx,ccy,Math.min(66,center.w*.27),Math.min(36,center.h*.21),0,0,Math.PI*2);ctx.stroke();
 ctx.fillStyle="rgba(255,255,255,.8)";ctx.font="900 22px system-ui";ctx.textAlign="center";ctx.fillText("🐾",ccx,ccy+8);
 ctx.restore();
 ctx.strokeStyle="#111722";ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(center.x,center.y,center.w,center.h,16);ctx.stroke();
 ctx.fillStyle="rgba(10,14,24,.82)";ctx.beginPath();ctx.roundRect(ccx-104,center.y+10,208,24,7);ctx.fill();
 ctx.strokeStyle="rgba(207,216,220,.4)";ctx.lineWidth=1.5;ctx.stroke();
 ctx.fillStyle="#eceff1";ctx.font="900 11px system-ui";ctx.textAlign="center";
 ctx.fillText(center.label,ccx,center.y+26);
 // Salles : damier gris teinté, ombre intérieure, plaque de nom, détails muraux.
 rooms.forEach((r,i)=>{
  ctx.fillStyle="#3d4658";ctx.fillRect(r.x,r.y,r.w,r.h);
  ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();
  for(let gx=r.x;gx<r.x+r.w;gx+=34)for(let gy=r.y;gy<r.y+r.h;gy+=34){
   const even=((gx-r.x)/34+(gy-r.y)/34)%2===0;
   ctx.fillStyle=even?"#626c7f":"#4b5468";ctx.fillRect(gx,gy,34,34);
   ctx.fillStyle=mixColor(r.color,"#596273",.78);ctx.globalAlpha=.28;ctx.fillRect(gx,gy,34,34);ctx.globalAlpha=1;
   ctx.fillStyle="rgba(255,255,255,.06)";ctx.fillRect(gx,gy,34,4);
  }
  ctx.strokeStyle="rgba(10,14,24,.5)";ctx.lineWidth=1.6;
  for(let gx=r.x;gx<=r.x+r.w;gx+=34){ctx.beginPath();ctx.moveTo(gx,r.y);ctx.lineTo(gx,r.y+r.h);ctx.stroke();}
  for(let gy=r.y;gy<=r.y+r.h;gy+=34){ctx.beginPath();ctx.moveTo(r.x,gy);ctx.lineTo(r.x+r.w,gy);ctx.stroke();}
  // Tapis/zone centrale sombre aux couleurs de la salle.
  ctx.fillStyle=shade(r.color,.38);ctx.globalAlpha=.5;
  ctx.beginPath();ctx.ellipse(r.x+r.w/2,r.y+r.h/2+18,r.w*.31,r.h*.27,0,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;
  ctx.strokeStyle=tint(r.color,.25);ctx.lineWidth=3;ctx.stroke();
  // Panneaux et voyants sur les murs du haut.
  for(let px=r.x+28;px<r.x+r.w-34;px+=58){
   ctx.fillStyle="#252d3d";ctx.strokeStyle="#0d1420";ctx.lineWidth=2;
   ctx.beginPath();ctx.roundRect(px,r.y+18,42,24,4);ctx.fill();ctx.stroke();
   ctx.fillStyle=i%2?"#69f0ae":"#4dd0e1";ctx.beginPath();ctx.arc(px+10,r.y+30,3,0,Math.PI*2);ctx.fill();
   ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(px+21,r.y+30,3,0,Math.PI*2);ctx.fill();
   ctx.fillStyle="rgba(236,239,241,.55)";ctx.fillRect(px+29,r.y+25,8,3);ctx.fillRect(px+29,r.y+32,8,3);
  }
  // Halo de lumière douce.
  const glow=ctx.createRadialGradient(r.x+r.w/2,r.y+r.h/2,8,r.x+r.w/2,r.y+r.h/2,Math.max(r.w,r.h)*.62);
  glow.addColorStop(0,"rgba(255,248,220,.13)");glow.addColorStop(1,"rgba(255,248,220,0)");
  ctx.fillStyle=glow;ctx.fillRect(r.x,r.y,r.w,r.h);
  // Ombre intérieure sous les murs (vue légèrement inclinée).
  ctx.fillStyle="rgba(0,0,0,.28)";ctx.fillRect(r.x,r.y,r.w,18);ctx.fillRect(r.x,r.y,14,r.h);
  ctx.fillStyle="rgba(255,255,255,.05)";ctx.fillRect(r.x,r.y+r.h-12,r.w,12);
  ctx.restore();
  // Plaque du nom de salle.
  ctx.font="900 12px system-ui";const label=r.n.toUpperCase(),lw=Math.min(r.w-28,ctx.measureText(label).width+34);
  ctx.fillStyle="rgba(10,14,24,.86)";ctx.beginPath();ctx.roundRect(r.x+18,r.y+46,lw,24,7);ctx.fill();
  ctx.strokeStyle="rgba(207,216,220,.42)";ctx.lineWidth=1.5;ctx.stroke();
  ctx.fillStyle=r.color;ctx.beginPath();ctx.roundRect(r.x+25,r.y+52,7,12,3);ctx.fill();
  ctx.fillStyle="#ffffff";ctx.textAlign="left";ctx.fillText(label,r.x+39,r.y+62);
 });
 ctx.restore();
 // Seuils de portes métalliques avec bandes jaunes/noires.
 (data?.doors||[]).forEach(d=>{
  ctx.save();ctx.translate(d.x,d.y);
  const horizontal=d.side==="top"||d.side==="bottom";
  if(!horizontal)ctx.rotate(Math.PI/2);
  ctx.fillStyle="#202836";ctx.fillRect(-62,-13,124,26);
  ctx.fillStyle="#39445a";ctx.fillRect(-58,-9,116,18);
  ctx.strokeStyle="rgba(207,216,220,.35)";ctx.lineWidth=1.5;ctx.strokeRect(-58,-9,116,18);
  for(const sx of[-62,48]){ctx.save();ctx.beginPath();ctx.rect(sx,-13,14,26);ctx.clip();
   for(let k=-2;k<5;k++){ctx.fillStyle=k%2?"#111722":"#ffd740";ctx.save();ctx.translate(sx+7,-13+k*8);ctx.rotate(-.65);ctx.fillRect(-12,-3,24,6);ctx.restore();}
   ctx.restore();}
  ctx.fillStyle="#111722";ctx.fillRect(-68,-16,10,32);ctx.fillRect(58,-16,10,32);
  ctx.fillStyle="#8d99ae";ctx.fillRect(-68,-16,10,5);ctx.fillRect(58,-16,10,5);
  ctx.fillStyle="#69f0ae";ctx.beginPath();ctx.arc(-63,0,2.6,0,Math.PI*2);ctx.arc(63,0,2.6,0,Math.PI*2);ctx.fill();
  ctx.restore();
 });
 // Murs épais gris sombre : face avant, dessus clair, panneaux et rivets.
 const walls=data?.walls||[];
 ctx.fillStyle="rgba(0,0,0,.5)";
 walls.forEach(w=>ctx.fillRect(w.x+5,w.y+9,w.w,w.h));
 walls.forEach(w=>{
  const grad=w.w>=w.h?ctx.createLinearGradient(w.x,w.y,w.x,w.y+w.h):ctx.createLinearGradient(w.x,w.y,w.x+w.w,w.y);
  grad.addColorStop(0,"#5a6579");grad.addColorStop(.38,"#39445a");grad.addColorStop(1,"#1d2535");
  ctx.fillStyle=grad;ctx.fillRect(w.x,w.y,w.w,w.h);
  ctx.strokeStyle="#070b13";ctx.lineWidth=2.4;ctx.strokeRect(w.x,w.y,w.w,w.h);
  ctx.fillStyle="rgba(236,239,241,.5)";
  if(w.w>=w.h)ctx.fillRect(w.x,w.y,w.w,3);else ctx.fillRect(w.x,w.y,3,w.h);
  ctx.fillStyle="rgba(0,0,0,.38)";
  if(w.w>=w.h)ctx.fillRect(w.x,w.y+w.h-4,w.w,4);else ctx.fillRect(w.x+w.w-4,w.y,4,w.h);
  ctx.strokeStyle="rgba(10,14,24,.55)";ctx.lineWidth=1.6;
  if(w.w>=w.h){for(let px=w.x+34;px<w.x+w.w-8;px+=42){ctx.beginPath();ctx.moveTo(px,w.y+2);ctx.lineTo(px,w.y+w.h-2);ctx.stroke();}}
  else{for(let py=w.y+34;py<w.y+w.h-8;py+=42){ctx.beginPath();ctx.moveTo(w.x+2,py);ctx.lineTo(w.x+w.w-2,py);ctx.stroke();}}
  ctx.fillStyle="rgba(236,239,241,.62)";
  const steps=Math.max(1,Math.floor(Math.max(w.w,w.h)/42));
  for(let k=0;k<=steps;k++){
   const px=w.w>=w.h?w.x+8+(w.w-16)*k/steps:w.x+w.w/2;
   const py=w.w>=w.h?w.y+w.h/2:w.y+8+(w.h-16)*k/steps;
   ctx.beginPath();ctx.arc(px,py,1.7,0,Math.PI*2);ctx.fill();}
 });
 return layer;
}
function drawGameMap(ctx,time){
 const data=state.game?.mapData,W=1000,H=700;
 const key=(data?.name||"")+"|"+(data?.palette?.floor||"")+"|video-metal-1";
 if(mapLayerCache.key!==key||!mapLayerCache.canvas){
   try{mapLayerCache={key,canvas:buildMapLayer(data)};}catch{mapLayerCache={key,canvas:null};}
 }
 if(mapLayerCache.canvas)ctx.drawImage(mapLayerCache.canvas,0,0,W,H);
 else{ctx.fillStyle="#232936";ctx.fillRect(0,0,W,H);}
 if(reducedMotion)return;
 const center=data?.center;
 if(center){
  for(let k=0;k<2;k++){const rr=((time/18)+k*30)%60;ctx.strokeStyle="rgba(255,255,255,"+(0.35-rr/220)+")";ctx.lineWidth=2;
   ctx.beginPath();ctx.ellipse(center.x+center.w/2,center.y+center.h/2,rr,rr*.7,0,0,Math.PI*2);ctx.stroke();}
 }
 const decor=data?.decor||"dust";
 for(let i=0;i<16;i++){
  const drift=decor==="leaves"?Math.sin(time/800+i)*20:0;
  const x=(i*97+time*(decor==="bubbles"?.016:.006)+drift+1000)%1000,y=(i*53+time*(decor==="bubbles"?.011:.005))%700;
  if(decor==="bubbles"){ctx.strokeStyle="rgba(20,120,160,.4)";ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(x,y,3+i%4,0,Math.PI*2);ctx.stroke();}
  else if(decor==="stars"){ctx.fillStyle="rgba(90,110,190,"+(.25+.35*Math.abs(Math.sin(time/600+i)))+")";ctx.beginPath();ctx.arc(x,y,i%5===0?2.2:1.3,0,Math.PI*2);ctx.fill();}
  else if(decor==="leaves"){ctx.fillStyle=i%2?"rgba(70,150,70,.5)":"rgba(50,130,60,.5)";ctx.save();ctx.translate(x,y);ctx.rotate(time/900+i);ctx.fillRect(-4,-2,8,4);ctx.restore();}
  else{ctx.fillStyle="rgba(90,100,130,.35)";ctx.beginPath();ctx.arc(x,y,1.5,0,Math.PI*2);ctx.fill();}
 }
}
/* Meubles reconnaissables, dessinés proprement, sans étiquette texte. */
function drawFurnitureShape(ctx,o,time=0){
 const label=o.label||"",base=o.color||"#8d6e63",x=o.x,y=o.y,w=o.w,h=o.h,cx=x+w/2,cy=y+h/2;
 ctx.save();
 ctx.fillStyle="rgba(0,0,0,.42)";ctx.beginPath();ctx.roundRect(x+4,y+10,w,h,8);ctx.fill();
 ctx.fillStyle=shade(base,.52);ctx.strokeStyle="#0d1420";ctx.lineWidth=2.2;
 ctx.beginPath();ctx.roundRect(x+2,y+7,w-4,h-2,7);ctx.fill();ctx.stroke();
 const body=(fill,stroke="#252b38",lw=2.4)=>{ctx.fillStyle=fill;ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.beginPath();ctx.roundRect(x,y,w,h,7);ctx.fill();ctx.stroke();};
 const top=()=>{ctx.fillStyle="rgba(255,255,255,.35)";ctx.beginPath();ctx.roundRect(x+3,y+3,Math.max(0,w-6),Math.min(8,h*.3),4);ctx.fill();};
 if(["Fontaine","Cuve","Noyau"].includes(label)){
  body(shade(base,.25));ctx.fillStyle=tint(base,.35);ctx.beginPath();ctx.ellipse(cx,cy,w*.38,h*.36,0,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle="#ffffff";ctx.lineWidth=2.4;ctx.stroke();
  ctx.strokeStyle="rgba(255,255,255,.75)";ctx.lineWidth=2;
  for(let k=0;k<3;k++){const rr=((time/22)+k*14)%42;ctx.globalAlpha=.7-rr/70;ctx.beginPath();ctx.ellipse(cx,cy,8+rr,(8+rr)*.72,0,0,Math.PI*2);ctx.stroke();}
  ctx.globalAlpha=1;ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(cx,cy-4,5,0,Math.PI*2);ctx.fill();
 }else if(["Statue","Grand chêne","Parasol géant"].includes(label)){
  body(tint(base,.55));
  if(label==="Grand chêne"){ctx.fillStyle="#6d4c41";ctx.fillRect(cx-7,cy-6,14,h*.34);
   for(const[dx,dy,r]of[[-24,-18,26],[24,-18,26],[0,-34,32],[-12,2,22],[14,2,22]]){ctx.fillStyle=shade(base,.12);ctx.beginPath();ctx.arc(cx+dx,cy+dy,r,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#252b38";ctx.lineWidth=2;ctx.stroke();}
   ctx.fillStyle="rgba(255,255,255,.35)";ctx.beginPath();ctx.arc(cx-12,cy-38,10,0,Math.PI*2);ctx.fill();
  }else if(label==="Parasol géant"){
   for(let k=0;k<8;k++){ctx.fillStyle=k%2?"#ffffff":base;ctx.beginPath();ctx.moveTo(cx,cy-8);ctx.arc(cx,cy-8,Math.min(w,h)*.44,k*Math.PI/4,(k+1)*Math.PI/4);ctx.closePath();ctx.fill();ctx.strokeStyle="#252b38";ctx.lineWidth=1.6;ctx.stroke();}
   ctx.strokeStyle="#6d4c41";ctx.lineWidth=4;ctx.beginPath();ctx.moveTo(cx,cy-8);ctx.lineTo(cx,cy+h*.32);ctx.stroke();
  }else{
   ctx.fillStyle=shade(base,.1);ctx.strokeStyle="#252b38";ctx.lineWidth=2.4;
   ctx.beginPath();ctx.moveTo(cx-16,cy+h*.3);ctx.lineTo(cx-11,cy-6);ctx.lineTo(cx-20,cy-h*.28);ctx.lineTo(cx-7,cy-h*.2);ctx.lineTo(cx,cy-h*.36);ctx.lineTo(cx+7,cy-h*.2);ctx.lineTo(cx+20,cy-h*.28);ctx.lineTo(cx+11,cy-6);ctx.lineTo(cx+16,cy+h*.3);ctx.closePath();ctx.fill();ctx.stroke();
   ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(cx-6,cy-8,2.6,0,Math.PI*2);ctx.arc(cx+6,cy-8,2.6,0,Math.PI*2);ctx.fill();
  }
 }else if(["Arbre","Palmier","Plante","Buisson","Racine"].includes(label)){
  ctx.fillStyle="#8d6e63";ctx.strokeStyle="#252b38";ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(cx-8,y+h-12,16,11,3);ctx.fill();ctx.stroke();
  for(const[dx,dy,r]of[[-11,-4,13],[11,-4,13],[0,-14,16]]){ctx.fillStyle=base;ctx.beginPath();ctx.arc(cx+dx,cy+dy,r,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#252b38";ctx.lineWidth=2;ctx.stroke();}
  ctx.fillStyle="rgba(255,255,255,.4)";ctx.beginPath();ctx.arc(cx-6,cy-18,5,0,Math.PI*2);ctx.fill();
 }else if(label==="Champignon"){
  ctx.fillStyle="#fff3e0";ctx.strokeStyle="#252b38";ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(cx-6,cy,12,h*.36,4);ctx.fill();ctx.stroke();
  ctx.fillStyle=base;ctx.beginPath();ctx.arc(cx,cy+2,w*.42,Math.PI,0);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle="#ffffff";for(const[dx,dy]of[[-9,-7],[6,-11],[12,-3]]){ctx.beginPath();ctx.arc(cx+dx,cy+dy,3,0,Math.PI*2);ctx.fill();}
 }else if(["Console","Écran","Serveur","Borne","Lampe"].includes(label)){
  body("#2e3548");ctx.fillStyle="#0e2233";ctx.beginPath();ctx.roundRect(x+5,y+4,w-10,h-13,4);ctx.fill();
  ctx.strokeStyle="#4dd0e1";ctx.lineWidth=2;ctx.beginPath();
  ctx.moveTo(x+9,cy+2);ctx.lineTo(x+w*.35,cy-5);ctx.lineTo(x+w*.55,cy+3);ctx.lineTo(x+w-10,cy-6);ctx.stroke();
  ctx.fillStyle="#69f0ae";ctx.beginPath();ctx.arc(x+10,y+h-5,2.4,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#ffd740";ctx.beginPath();ctx.arc(x+19,y+h-5,2.4,0,Math.PI*2);ctx.fill();
 }else if(["Étagère","Rayon"].includes(label)){
  body(shade(base,.15));
  const cols=["#ef5350","#42a5f5","#66bb6a","#ffd740","#ab47bc","#26c6da"];
  for(let i=0;i<Math.floor((w-12)/9);i++){ctx.fillStyle=cols[i%cols.length];ctx.fillRect(x+7+i*9,y+6,6,h-12);}
  ctx.strokeStyle="rgba(37,43,56,.6)";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x+4,cy);ctx.lineTo(x+w-4,cy);ctx.stroke();
 }else if(label==="Siège"){
  body("#2e6f5e");ctx.fillStyle="#173f36";ctx.beginPath();ctx.roundRect(x+5,y+3,w-10,10,5);ctx.fill();ctx.strokeStyle="#0d1420";ctx.lineWidth=2;ctx.stroke();
  ctx.fillStyle="#3f9b7d";ctx.beginPath();ctx.roundRect(x+7,y+13,w-14,h-16,5);ctx.fill();ctx.stroke();
  ctx.fillStyle="rgba(255,255,255,.35)";ctx.fillRect(x+10,y+15,w-20,3);
 }else if(["Lit","Hamac"].includes(label)){
  body(tint(base,.45));ctx.fillStyle="#ffffff";ctx.beginPath();ctx.roundRect(x+5,y+5,w*.34,h-10,5);ctx.fill();ctx.strokeStyle="#252b38";ctx.lineWidth=1.8;ctx.stroke();
  ctx.fillStyle=base;ctx.beginPath();ctx.roundRect(x+w*.42,y+5,w*.53,h-10,5);ctx.fill();ctx.stroke();
 }else if(label==="Voiture"){
  body(base);ctx.fillStyle="#b3e5fc";ctx.strokeStyle="#252b38";ctx.lineWidth=2;
  ctx.beginPath();ctx.roundRect(x+w*.24,y+5,w*.5,h-10,6);ctx.fill();ctx.stroke();
  ctx.fillStyle="#252b38";for(const[dx,dy]of[[10,4],[w-10,4],[10,h-4],[w-10,h-4]]){ctx.beginPath();ctx.arc(x+dx,y+dy,5,0,Math.PI*2);ctx.fill();}
  ctx.fillStyle="#fff9c4";ctx.beginPath();ctx.arc(x+w-5,cy-6,3,0,Math.PI*2);ctx.arc(x+w-5,cy+6,3,0,Math.PI*2);ctx.fill();
 }else if(label==="Tente"){
  ctx.fillStyle=base;ctx.strokeStyle="#252b38";ctx.lineWidth=2.4;
  ctx.beginPath();ctx.moveTo(cx,y+3);ctx.lineTo(x+w-4,y+h-3);ctx.lineTo(x+4,y+h-3);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle="#252b38";ctx.beginPath();ctx.moveTo(cx,cy-2);ctx.lineTo(cx+11,y+h-3);ctx.lineTo(cx-11,y+h-3);ctx.closePath();ctx.fill();
 }else if(label==="Bateau"){
  ctx.fillStyle=base;ctx.strokeStyle="#252b38";ctx.lineWidth=2.4;
  ctx.beginPath();ctx.moveTo(x+4,y+h*.45);ctx.lineTo(x+w-4,y+h*.45);ctx.lineTo(x+w-13,y+h-4);ctx.lineTo(x+13,y+h-4);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.strokeStyle="#6d4c41";ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx,y+h*.45);ctx.lineTo(cx,y+4);ctx.stroke();
  ctx.fillStyle="#ffffff";ctx.beginPath();ctx.moveTo(cx,y+5);ctx.lineTo(cx+16,y+h*.42);ctx.lineTo(cx,y+h*.42);ctx.closePath();ctx.fill();ctx.strokeStyle="#252b38";ctx.lineWidth=1.6;ctx.stroke();
 }else if(label==="Trône"){
  body(shade(base,.2));ctx.fillStyle="#ffd740";ctx.strokeStyle="#252b38";ctx.lineWidth=2;
  ctx.beginPath();ctx.roundRect(cx-13,y+4,26,h-14,6);ctx.fill();ctx.stroke();
  ctx.fillStyle="#c62828";ctx.beginPath();ctx.roundRect(cx-9,cy-2,18,h*.34,4);ctx.fill();ctx.stroke();
 }else if(label==="Tombeau"){
  body("#90a4ae");ctx.strokeStyle="#455a64";ctx.lineWidth=3;
  ctx.beginPath();ctx.moveTo(cx,cy-8);ctx.lineTo(cx,cy+8);ctx.moveTo(cx-6,cy-3);ctx.lineTo(cx+6,cy-3);ctx.stroke();
 }else if(label==="Marmite"){
  ctx.fillStyle="#37474f";ctx.strokeStyle="#252b38";ctx.lineWidth=2.4;
  ctx.beginPath();ctx.ellipse(cx,cy+3,w*.4,h*.42,0,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle="#a5d6a7";ctx.beginPath();ctx.ellipse(cx,cy-4,w*.34,h*.2,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="rgba(255,255,255,.8)";for(const[dx,dy,r]of[[-10,-6,3],[4,-9,4],[13,-4,2.6]]){ctx.beginPath();ctx.arc(cx+dx,cy+dy,r,0,Math.PI*2);ctx.fill();}
 }else if(label==="Cristal"){
  ctx.fillStyle=tint(base,.3);ctx.strokeStyle="#252b38";ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(cx,y+3);ctx.lineTo(x+w-7,cy);ctx.lineTo(cx,y+h-3);ctx.lineTo(x+7,cy);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.fillStyle="rgba(255,255,255,.65)";ctx.beginPath();ctx.moveTo(cx,y+6);ctx.lineTo(cx+7,cy);ctx.lineTo(cx,cy+4);ctx.closePath();ctx.fill();
 }else if(label==="Robot"){
  body("#90a4ae");ctx.fillStyle="#263238";ctx.beginPath();ctx.roundRect(x+6,y+6,w-12,13,5);ctx.fill();
  ctx.fillStyle="#69f0ae";ctx.beginPath();ctx.arc(cx-6,y+12,3,0,Math.PI*2);ctx.arc(cx+6,y+12,3,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle="#252b38";ctx.lineWidth=2.4;ctx.beginPath();ctx.moveTo(cx,y+6);ctx.lineTo(cx,y-3);ctx.stroke();
  ctx.fillStyle="#ff5252";ctx.beginPath();ctx.arc(cx,y-4,3.4,0,Math.PI*2);ctx.fill();
 }else if(label==="Bougie"){
  ctx.fillStyle="#fff8e1";ctx.strokeStyle="#252b38";ctx.lineWidth=2;
  ctx.beginPath();ctx.roundRect(cx-7,cy-2,14,h*.42,3);ctx.fill();ctx.stroke();
  ctx.fillStyle="#ffb300";ctx.beginPath();ctx.ellipse(cx,cy-10,5,9,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle="#fff59d";ctx.beginPath();ctx.ellipse(cx,cy-8,2.4,5,0,0,Math.PI*2);ctx.fill();
 }else if(label==="Pont"){
  body(base);ctx.strokeStyle="rgba(37,43,56,.55)";ctx.lineWidth=2;
  for(let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(x+w*i/5,y+3);ctx.lineTo(x+w*i/5,y+h-3);ctx.stroke();}
 }else if(["Caisse","Congélateur","Panier"].includes(label)){
  body(label==="Caisse"?"#2e7d5b":tint(base,.25));
  ctx.fillStyle="rgba(255,255,255,.28)";ctx.fillRect(x+4,y+4,w-8,5);
  ctx.fillStyle="#173f36";ctx.beginPath();ctx.roundRect(cx-10,cy-4,20,8,4);ctx.fill();ctx.strokeStyle="rgba(37,43,56,.65)";ctx.lineWidth=2.2;
  ctx.beginPath();ctx.moveTo(x+4,y+4);ctx.lineTo(x+w-4,y+h-4);ctx.moveTo(x+w-4,y+4);ctx.lineTo(x+4,y+h-4);ctx.stroke();top();
 }else{
  // Table ronde bleue, bureau, paillasse, étal : dessus, bord et face avant.
  ctx.fillStyle="#16283a";ctx.strokeStyle="#0d1420";ctx.lineWidth=2.4;
  ctx.beginPath();ctx.ellipse(cx,cy+7,w*.48,h*.48,0,0,Math.PI*2);ctx.fill();ctx.stroke();
  const topGrad=ctx.createRadialGradient(cx-w*.18,cy-h*.22,4,cx,cy,w*.55);
  topGrad.addColorStop(0,"#8fc3e2");topGrad.addColorStop(.65,"#3d7296");topGrad.addColorStop(1,"#21445e");
  ctx.fillStyle=topGrad;ctx.beginPath();ctx.ellipse(cx,cy,w*.48,h*.48,0,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.strokeStyle="rgba(224,247,250,.5)";ctx.lineWidth=2;
  ctx.beginPath();ctx.ellipse(cx,cy,w*.34,h*.32,0,0,Math.PI*2);ctx.stroke();
  ctx.fillStyle="#ffffff";ctx.strokeStyle="rgba(13,20,32,.65)";ctx.lineWidth=1.4;
  ctx.beginPath();ctx.roundRect(x+9,y+7,15,10,2);ctx.fill();ctx.stroke();
  ctx.fillStyle=base;ctx.beginPath();ctx.arc(x+w-14,cy,5,0,Math.PI*2);ctx.fill();ctx.stroke();
 }
 ctx.restore();
}
const PLAYER_COLORS=[["#00e5ff","#e0f7fa"],["#ff4081","#fce4ec"],["#ffd740","#fff8e1"],["#69f0ae","#e8f5e9"],["#b388ff","#ede7f6"],["#ff9100","#fff3e0"],["#40c4ff","#e1f5fe"],["#ea80fc","#f3e5f5"],["#ccff90","#f1f8e9"],["#ff8a80","#ffebee"]];
function drawMinimap(game,me,time=0){
 const c=document.querySelector("#game-minimap");if(!c)return;
 const x=c.getContext("2d"),W=c.width,H=c.height,sx=W/1000,sy=H/700,data=game.mapData;
 const palette=data?.palette||{path:"#5e6fd6",accent:"#80deea",roomColors:["#3949ab","#00838f","#6a1b9a","#1565c0"]};
 x.clearRect(0,0,W,H);
 x.fillStyle="#232936";x.fillRect(0,0,W,H);
 (data?.rooms||[]).forEach((r,i)=>{x.fillStyle=mixColor(r.color||palette.roomColors[i%palette.roomColors.length],"#596273",.62);x.fillRect(r.x*sx,r.y*sy,r.w*sx,r.h*sy);});
 if(data?.center){x.fillStyle="#386b8c";x.fillRect(data.center.x*sx,data.center.y*sy,data.center.w*sx,data.center.h*sy);}
 x.fillStyle="#0d1420";
 (data?.walls||[]).forEach(w=>x.fillRect(w.x*sx,w.y*sy,Math.max(1.6,w.w*sx),Math.max(1.6,w.h*sy)));
 (game.yourTasks||[]).filter(t=>!t.completed&&typeof t.x==="number").forEach(t=>{
  x.fillStyle="#ffb300";x.strokeStyle="#252b38";x.lineWidth=1.4;
  x.beginPath();x.arc(t.x*sx,t.y*sy,3.6+Math.sin(time/260)*.9,0,Math.PI*2);x.fill();x.stroke();});
 (game.sabotage?.points||[]).forEach(pt=>{x.fillStyle=pt.active?"#00c853":"#ff1744";x.beginPath();x.arc(pt.x*sx,pt.y*sy,4.6,0,Math.PI*2);x.fill();x.strokeStyle="#fff";x.lineWidth=1.6;x.stroke();});
 game.players.filter(pl=>pl.id===state.playerId).forEach(pl=>{
  x.fillStyle="#ffffff";x.strokeStyle="#00acc1";x.lineWidth=2.4;
  x.beginPath();x.arc(pl.x*sx,pl.y*sy,5,0,Math.PI*2);x.fill();x.stroke();
  x.strokeStyle="rgba(0,172,193,.55)";x.lineWidth=1.6;
  x.beginPath();x.arc(pl.x*sx,pl.y*sy,8+Math.sin(time/200)*1.6,0,Math.PI*2);x.stroke();});
}
function drawOnlineWorld(time){
 gameRenderFrame=requestAnimationFrame(drawOnlineWorld);
 if(!gameRenderCanvas||!state.game)return;
 try{
 const canvas=gameRenderCanvas,ctx=gameRenderContext,game=state.game;
 const dt=Math.min(50,Math.max(1,time-(state.lastFrameAt||time)));state.lastFrameAt=time;
 const lerpAlpha=1-Math.exp(-dt/85);
 const cssW=canvas.clientWidth||760,cssH=canvas.clientHeight||520,dpr=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(cssW*dpr)||canvas.height!==Math.round(cssH*dpr)){canvas.width=Math.round(cssW*dpr);canvas.height=Math.round(cssH*dpr);}
 const aspect=cssW/cssH,viewW=aspect<0.9?430:aspect<1.3?560:680,viewH=viewW/aspect,scale=cssW/viewW;
 const me=game.players.find(pl=>pl.id===state.playerId);
 const meVisual=me?gameVisualPlayers.get(me.id):null;
 const lookX=meVisual?.moving?(meVisual.dirX||0)*26:0,lookY=meVisual?.moving?(meVisual.dirY||0)*26:0;
 const focusX=meVisual&&Number.isFinite(meVisual.x)?meVisual.x+lookX:(me?.x??500),focusY=meVisual&&Number.isFinite(meVisual.y)?meVisual.y+lookY:(me?.y??350);
 const targetCamX=Math.max(0,Math.min(Math.max(0,1000-viewW),focusX-viewW/2)),targetCamY=Math.max(0,Math.min(Math.max(0,700-viewH),focusY-viewH/2));
 if(!gameCamera||Math.hypot(targetCamX-gameCamera.x,targetCamY-gameCamera.y)>260)gameCamera={x:targetCamX,y:targetCamY};
 gameCamera.x+=(targetCamX-gameCamera.x)*Math.min(1,lerpAlpha*1.6);gameCamera.y+=(targetCamY-gameCamera.y)*Math.min(1,lerpAlpha*1.6);
 const camX=gameCamera.x,camY=gameCamera.y; // caméra douce (anciennement .18 par image, maintenant selon le temps réel)
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle="#02040a";ctx.fillRect(0,0,cssW,cssH);
 for(let i=0;i<90;i++){const sx=(i*97.3)%cssW,sy=(i*57.7)%cssH;ctx.fillStyle=i%5?"rgba(255,255,255,.65)":"rgba(179,229,252,.9)";ctx.beginPath();ctx.arc(sx,sy,i%11?1:1.7,0,Math.PI*2);ctx.fill();}
 ctx.save();ctx.scale(scale,scale);ctx.translate(-camX,-camY);
 drawGameMap(ctx,time);
 (game.obstacles||[]).filter(o=>o.kind!=="wall"&&o.x+o.w>camX-40&&o.x<camX+viewW+40&&o.y+o.h>camY-40&&o.y<camY+viewH+40).forEach(o=>drawFurnitureShape(ctx,o,time));
 (game.vents||[]).forEach(v=>{const me2=game.players.find(pl=>pl.id===state.playerId);const near=me2&&Math.hypot(v.x-me2.x,v.y-me2.y)<=95;ctx.save();ctx.fillStyle="#263238";ctx.strokeStyle=near?"#ffd740":"#90a4ae";ctx.lineWidth=near?3.5:2.5;ctx.shadowColor=near?"#ffd740":"transparent";ctx.shadowBlur=near?16:0;ctx.beginPath();ctx.roundRect(v.x-24,v.y-15,48,30,7);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle="#cfd8dc";ctx.lineWidth=3;for(let i=-1;i<=1;i++){ctx.beginPath();ctx.moveTo(v.x-16,v.y+i*8);ctx.lineTo(v.x+16,v.y+i*8);ctx.stroke();}ctx.fillStyle="#eceff1";ctx.font="900 8px system-ui";ctx.textAlign="center";ctx.fillText("PASSAGE",v.x,v.y+27);ctx.restore();});
 (game.sabotage?.doors||[]).forEach(d=>{ctx.save();ctx.strokeStyle="#ff1744";ctx.lineWidth=9;ctx.lineCap="round";ctx.shadowColor="#ff1744";ctx.shadowBlur=14;ctx.beginPath();ctx.moveTo(d.x1,d.y1);ctx.lineTo(d.x2,d.y2);ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle="#ffcdd2";ctx.lineWidth=3;ctx.setLineDash([8,7]);ctx.beginPath();ctx.moveTo(d.x1,d.y1);ctx.lineTo(d.x2,d.y2);ctx.stroke();ctx.setLineDash([]);ctx.font="18px system-ui";ctx.textAlign="center";ctx.fillText("🚪",(d.x1+d.x2)/2,(d.y1+d.y2)/2+6);ctx.restore();});
 (game.sabotage?.points||[]).forEach(pt=>{ctx.save();const pulse=17+Math.sin(time/240)*3;ctx.strokeStyle=pt.active?"#69f0ae":"#ff1744";ctx.lineWidth=3.5;ctx.shadowColor=pt.active?"#69f0ae":"#ff1744";ctx.shadowBlur=16;ctx.beginPath();ctx.arc(pt.x,pt.y,pulse,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.font="22px system-ui";ctx.textAlign="center";ctx.fillText(game.sabotage.icon||"⚠️",pt.x,pt.y+7);ctx.font="900 9px system-ui";ctx.fillStyle="#ffffff";ctx.strokeStyle="#000000aa";ctx.lineWidth=3;const lbl=(pt.label||"RÉPARER").toUpperCase();ctx.strokeText(lbl,pt.x,pt.y-26);ctx.fillText(lbl,pt.x,pt.y-26);ctx.restore();});
 (game.yourTasks||[]).filter(t=>!t.completed&&typeof t.x==="number").forEach(t=>{const pulse=13+Math.sin(time/280)*3;ctx.save();ctx.strokeStyle="#ffd740";ctx.lineWidth=3;ctx.globalAlpha=.85;ctx.beginPath();ctx.arc(t.x,t.y,pulse,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1;ctx.fillStyle="#ffd740";ctx.shadowColor="#ffd740";ctx.shadowBlur=16;ctx.beginPath();ctx.arc(t.x,t.y,11,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;ctx.fillStyle="#4e342e";ctx.font="900 14px system-ui";ctx.textAlign="center";ctx.fillText("!",t.x,t.y+5+Math.sin(time/240)*2.5);ctx.font="800 9px system-ui";ctx.fillStyle="#fff8e1";ctx.strokeStyle="#000000aa";ctx.lineWidth=3;ctx.strokeText(t.room||"TÂCHE",t.x,t.y-20);ctx.fillText(t.room||"TÂCHE",t.x,t.y-20);ctx.restore();});
 (game.bodies||[]).filter(b=>!b.reported&&typeof b.x==="number").forEach(b=>{const dead=game.players.find(pl=>pl.id===b.playerId);const pal=dead?playerPalette(game,dead):["#90a4ae","#eceff1"];ctx.save();ctx.strokeStyle="#ff1744";ctx.lineWidth=3;ctx.shadowColor="#ff1744";ctx.shadowBlur=12;ctx.beginPath();ctx.arc(b.x,b.y,26+Math.sin(time/300)*3,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;ctx.translate(b.x,b.y+8);ctx.rotate(-Math.PI/2.15);ctx.globalAlpha=.92;drawCat(ctx,0,0,pal[0],pal[1],0,false,dead?.cosmetics||null,{moving:false,time});ctx.restore();ctx.save();ctx.font="900 9px system-ui";ctx.textAlign="center";ctx.fillStyle="#ffcdd2";ctx.strokeStyle="#000000aa";ctx.lineWidth=3;ctx.strokeText("SIGNALER",b.x,b.y-34);ctx.fillText("SIGNALER",b.x,b.y-34);ctx.restore();});
 (game.consoles||[]).forEach(c=>{ctx.save();ctx.fillStyle="#102a43";ctx.strokeStyle=c.kind==="cameras"?"#4fc3f7":"#ffd54f";ctx.lineWidth=3;ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=12;ctx.beginPath();ctx.roundRect(c.x-34,c.y-24,68,48,10);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.font="20px system-ui";ctx.textAlign="center";ctx.fillText(c.kind==="cameras"?"📹":"🗺️",c.x,c.y+2);ctx.font="900 9px system-ui";ctx.fillStyle="#e3f2fd";ctx.fillText(c.kind==="cameras"?"CAMÉRAS":"PLAN ADMIN",c.x,c.y+17);ctx.restore();});
  (game.cameras||[]).forEach(c=>{ctx.save();ctx.fillStyle="#263238";ctx.strokeStyle="#90a4ae";ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(c.x-15,c.y-10,30,20,6);ctx.fill();ctx.stroke();ctx.fillStyle=c.active&&(Math.floor(time/350)%2===0)?"#ff1744":"#546e7a";ctx.shadowColor="#ff1744";ctx.shadowBlur=c.active?14:0;ctx.beginPath();ctx.arc(c.x+8,c.y-4,4.5,0,Math.PI*2);ctx.fill();ctx.restore();});
  if(game.emergencyButton){const b=game.emergencyButton;ctx.save();ctx.fillStyle="#37474f";ctx.strokeStyle="#eceff1";ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(b.x,b.y+16,42,14,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#d32f2f";ctx.shadowColor="#ff1744";ctx.shadowBlur=16;ctx.beginPath();ctx.ellipse(b.x,b.y,30,16,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;ctx.font="900 10px system-ui";ctx.textAlign="center";ctx.fillStyle="#fff";ctx.strokeStyle="#000a";ctx.lineWidth=3;ctx.strokeText("URGENCE",b.x,b.y-26);ctx.fillText("URGENCE",b.x,b.y-26);ctx.restore();}
  game.players.forEach((pl,index)=>{let visual=gameVisualPlayers.get(pl.id);if(!visual||!Number.isFinite(visual.x)){visual={x:pl.x,y:pl.y,phase:0};gameVisualPlayers.set(pl.id,visual);}const moved=Math.hypot(pl.x-visual.x,pl.y-visual.y);visual.moving=moved>1.4;if(visual.moving){visual.dirX=(pl.x-visual.x)/(moved||1);visual.dirY=(pl.y-visual.y)/(moved||1);}visual.phase=(visual.phase||0)+(visual.moving?Math.min(1.2,moved/14):.035);if(moved>150){visual.x=pl.x;visual.y=pl.y;}else{const a=pl.id===state.playerId?1-Math.exp(-dt/45):lerpAlpha;visual.x+=(pl.x-visual.x)*a;visual.y+=(pl.y-visual.y)*a;}const ghost=!pl.alive;const basePalette=pl.id===state.playerId?PLAYER_COLORS[0]:PLAYER_COLORS[(index+1)%PLAYER_COLORS.length],palette=skinStyle(pl.cosmetics?.skinId,basePalette),walkPhase=visual.phase*2.2+(pl.id.length%7);
  const floatY=ghost?Math.sin(time/420+index)*5-6:0;
  ctx.save();if(ghost){ctx.globalAlpha=.58;const halo=ctx.createRadialGradient(visual.x,visual.y+floatY,4,visual.x,visual.y+floatY,42);halo.addColorStop(0,"rgba(179,229,252,.5)");halo.addColorStop(1,"rgba(179,229,252,0)");ctx.fillStyle=halo;ctx.beginPath();ctx.arc(visual.x,visual.y+floatY,42,0,Math.PI*2);ctx.fill();}
  ctx.save();ctx.fillStyle="#00000055";ctx.beginPath();ctx.ellipse(visual.x,visual.y+24,20,7,0,0,Math.PI*2);ctx.fill();ctx.restore();
  if(!ghost)drawCatDecoration(ctx,visual.x,visual.y,pl.cosmetics?.decorationId,time);
  ctx.save();ctx.translate(visual.x,visual.y+floatY);ctx.scale(1.18,1.18);ctx.translate(-visual.x,-(visual.y+floatY));
  drawCat(ctx,visual.x,visual.y+floatY,ghost?"#b3e5fc":palette[0],ghost?"#e1f5fe":palette[1],walkPhase,pl.id===state.playerId,ghost?null:(pl.cosmetics||null),{moving:visual.moving,dirX:visual.dirX||0,dirY:visual.dirY||0,time});
  ctx.restore();
  if(!ghost)drawCatPet(ctx,visual.x,visual.y,pl.cosmetics?.petId,walkPhase);
  ctx.restore();
  ctx.save();ctx.font="950 13px system-ui";ctx.textAlign="center";const label=(ghost?"👻 ":"")+pl.nickname+(pl.id===state.playerId?" (toi)":"");ctx.globalAlpha=ghost?.8:1;ctx.lineJoin="round";ctx.strokeStyle="rgba(16,19,31,.92)";ctx.lineWidth=4;ctx.strokeText(label,visual.x,visual.y+floatY-44);ctx.fillStyle=ghost?"#b3e5fc":pl.id===state.playerId?"#a7ffeb":"#ffffff";ctx.fillText(label,visual.x,visual.y+floatY-44);ctx.restore();
  if(pl.cheatTrace&&!ghost){ctx.save();ctx.strokeStyle=pl.botLevel==="divin"?"#ffd740":"#69f0ae";ctx.setLineDash([6,5]);ctx.lineWidth=3;ctx.shadowColor=ctx.strokeStyle;ctx.shadowBlur=14;ctx.beginPath();ctx.arc(visual.x,visual.y,38+Math.sin(time/150)*3,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.font="900 9px system-ui";ctx.textAlign="center";ctx.fillStyle=ctx.strokeStyle;ctx.strokeStyle="#000c";ctx.lineWidth=3;const tl=pl.botLevel==="divin"?"👑 DIVIN":"💻 TRACE HACKER";ctx.strokeText(tl,visual.x,visual.y+52);ctx.fillText(tl,visual.x,visual.y+52);ctx.restore();}
  if(pl.visualTask&&!ghost){ctx.save();ctx.strokeStyle="#69f0ae";ctx.lineWidth=3.5;ctx.shadowColor="#69f0ae";ctx.shadowBlur=14;ctx.beginPath();ctx.arc(visual.x,visual.y,34+Math.sin(time/180)*3,0,Math.PI*2);ctx.stroke();ctx.font="16px system-ui";ctx.textAlign="center";ctx.fillText("✨",visual.x+30,visual.y-30);ctx.restore();}
  if(pl.id===state.playerId){ctx.save();ctx.strokeStyle="#00e5ff";ctx.lineWidth=2.5;ctx.globalAlpha=.8;ctx.beginPath();ctx.arc(visual.x,visual.y,28+Math.sin(time/160)*2,0,Math.PI*2);ctx.stroke();ctx.restore();}});
 (game.holograms||[]).filter(h=>h.expiresAt>Date.now()).forEach(h=>{const points=h.path||[{x:h.x,y:h.y}],elapsed=Math.max(0,Math.min(1,(Date.now()-h.createdAt)/9000)),segment=elapsed*(points.length-1),index=Math.min(points.length-2,Math.floor(segment)),fraction=segment-index,a=points[index]||points[0],b=points[index+1]||a,x=a.x+(b.x-a.x)*fraction,y=a.y+(b.y-a.y)*fraction;ctx.save();ctx.globalAlpha=.6;ctx.fillStyle="#84ffff";ctx.strokeStyle="#e0f7fa";ctx.lineWidth=3;ctx.shadowColor="#00e5ff";ctx.shadowBlur=22;ctx.beginPath();ctx.ellipse(x,y,18,24,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();});
 drawDeathAnims(ctx,time);
 drawParticles(ctx);
 drawFloatingTexts(ctx,time);
 ctx.restore();
 const dark=game.sabotage?.type==="electricite";
 const meScreenX=(focusX-camX)*scale,meScreenY=(focusY-camY)*scale;
 const visionPx=game.yourVisionRadius?game.yourVisionRadius*scale:Math.max(cssW,cssH)*.78;
 const flicker=dark&&!reducedMotion?Math.sin(time/90)*.03:0;
 const vig=ctx.createRadialGradient(meScreenX,meScreenY,visionPx*.45,meScreenX,meScreenY,visionPx);
 vig.addColorStop(0,"rgba(8,3,32,0)");
 vig.addColorStop(.72,"rgba(3,5,12,"+(dark?.55+flicker:.16)+")");
 vig.addColorStop(1,"rgba(2,4,10,"+(dark?.97:.68)+")");
 ctx.fillStyle=vig;ctx.fillRect(0,0,cssW,cssH);
 if(game.sabotage?.type==="reacteur"&&!reducedMotion){
   ctx.fillStyle="rgba(255,23,68,"+(.05+.05*Math.sin(time/180))+")";ctx.fillRect(0,0,cssW,cssH);
 }
 drawObjectiveArrow(game,me,camX,camY,scale,cssW,cssH,time);
 drawMinimap(game,me,time);
 }catch(error){console.error("Rendu du jeu:",error);}
}

function drawObjectiveArrow(game,me,camX,camY,scale,cssW,cssH,time){
 const o=objectiveTarget(game);if(!o||!me)return;
 const sx=(o.x-camX)*scale,sy=(o.y-camY)*scale,margin=54;
 if(sx>margin&&sx<cssW-margin&&sy>margin&&sy<cssH-margin)return;
 const cx=Math.max(margin,Math.min(cssW-margin,sx)),cy=Math.max(margin+30,Math.min(cssH-margin,sy));
 const angle=Math.atan2(sy-cy,sx-cx),bounce=reducedMotion?0:Math.sin(time/220)*4;
 const ctx=gameRenderContext;ctx.save();
 ctx.translate(cx+Math.cos(angle)*bounce,cy+Math.sin(angle)*bounce);
 ctx.fillStyle=o.urgent?"#ff1744":"#ffd740";ctx.strokeStyle="#12082e";ctx.lineWidth=2.5;
 ctx.shadowColor=o.urgent?"#ff1744":"#ffd740";ctx.shadowBlur=14;
 ctx.beginPath();ctx.arc(0,0,21,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.shadowBlur=0;
 ctx.save();ctx.rotate(angle);ctx.fillStyle="#12082e";
 ctx.beginPath();ctx.moveTo(11,0);ctx.lineTo(-4,-7);ctx.lineTo(-1,0);ctx.lineTo(-4,7);ctx.closePath();ctx.fill();ctx.restore();
 ctx.font="900 10px system-ui";ctx.textAlign="center";
 const label=o.icon+" "+o.dist+"m",lw=ctx.measureText(label).width+14;
 ctx.fillStyle="#12082ee6";ctx.beginPath();ctx.roundRect(-lw/2,24,lw,18,9);ctx.fill();
 ctx.strokeStyle=o.urgent?"#ff8a80":"#ffd740";ctx.lineWidth=1.6;ctx.stroke();
 ctx.fillStyle="#ffffff";ctx.fillText(label,0,37);
 ctx.restore();
}
function dockHtml(game,role){
 const me=game.players.find(pl=>pl.id===state.playerId);if(!me||game.status!=="playing"||game.meeting)return"";
 const dist=o=>Math.hypot(o.x-me.x,o.y-me.y);let h="";
 if(!me.alive){
  const taskG=(game.yourTasks||[]).filter(t=>!t.completed&&typeof t.x==="number"&&dist(t)<=190).sort((a,b)=>dist(a)-dist(b))[0];
  return '<div class="action-dock"><button class="dock-btn report" type="button" disabled>🚨 SIGNALER</button>'
   +(taskG?'<button class="dock-btn use ghost-use" data-game-task="'+escapeHtml(taskG.id)+'">✋ UTILISER<small>'+escapeHtml(taskG.name)+'</small></button>'
    :'<button class="dock-btn use" type="button" disabled>✋ UTILISER</button>')+'</div>';
 }
 if(game.yourVent)return"";
 const task=(game.yourTasks||[]).filter(t=>!t.completed&&typeof t.x==="number"&&dist(t)<=190).sort((a,b)=>dist(a)-dist(b))[0];
 const body=(game.bodies||[]).filter(b=>!b.reported&&typeof b.x==="number"&&dist(b)<=260).sort((a,b)=>dist(a)-dist(b))[0];
 h+=(body?'<button class="dock-btn report" data-game-report="'+escapeHtml(body.id)+'">🚨 SIGNALER</button>'
   :'<button class="dock-btn report" type="button" disabled>🚨 SIGNALER</button>');
 h+=(task?'<button class="dock-btn use" data-game-task="'+escapeHtml(task.id)+'">✋ UTILISER<small>'+escapeHtml(task.name)+'</small></button>'
   :'<button class="dock-btn use" type="button" disabled>✋ UTILISER</button>');
 const canKill=role.team==="evil"||role.role==="Shérif"||["Pélican","Death Note"].includes(role.role)||(role.role==="Voleur"&&game.yourStolenRole);
 if(canKill){const range=["Sniper","Pélican","Death Note"].includes(role.role)?300:125;const target=game.players.filter(pl=>pl.alive&&pl.id!==state.playerId&&dist(pl)<=range).sort((a,b)=>dist(a)-dist(b))[0];
  if(target){const cd=game.killCooldownEndsAt||0;const cooling=cd>Date.now();
   h+='<button class="dock-btn kill'+(cooling?" cooling":"")+'" data-game-kill="'+escapeHtml(target.id)+'" data-cooldown-ends="'+cd+'" data-cooldown-total="'+(((game.settings?.killCooldownSeconds??25)*1000))+'" '+(cooling?"disabled":"")+'>🐾 '+(role.role==="Shérif"?"TIRER":role.role==="Pélican"?"AVALER":"ÉLIMINER")+'<small data-cooldown-label>'+(cooling?"Recharge…":escapeHtml(target.nickname))+'</small></button>';}}
 const vent=(game.vents||[]).filter(v=>dist(v)<=95).sort((a,b)=>dist(a)-dist(b))[0];
 if(vent)h+='<button class="dock-btn vent" data-vent-action="enter">🕳️ PASSAGE<small>Entrer dans le passage secret</small></button>';
 if(game.sabotage&&role.team!=="evil"){
   const point=(game.sabotage.points||[]).filter(pt=>dist(pt)<=190).sort((a,b)=>dist(a)-dist(b))[0];
   if(point)h+='<button class="dock-btn use" data-game-repair="'+escapeHtml(point.id)+'">🔧 RÉPARER<small>'+escapeHtml(point.label)+'</small></button>';
 }
 const consoleNear=(game.consoles||[]).filter(c=>dist(c)<=190).sort((a,b)=>dist(a)-dist(b))[0];
 if(consoleNear)h+='<button class="dock-btn console" data-game-console="'+escapeHtml(consoleNear.kind)+'">'+escapeHtml(consoleNear.label)+'<small>Regarder</small></button>';
 const emergencyLeft=game.emergencyLeft??1;
 const btnDist=game.emergencyButton?Math.round(dist(game.emergencyButton)):0;
 const btnNear=btnDist<=280;
 h+='<button class="dock-btn emergency" data-game-emergency="1" '+(emergencyLeft<=0||!btnNear?"disabled":"")+'>🚨 URGENCE<small>'+(emergencyLeft<=0?"Désactivée":btnNear?emergencyLeft+" restante"+(emergencyLeft>1?"s":""):"Bouton central "+btnDist+"m")+'</small></button>';
 return h?'<div class="action-dock">'+h+'</div>':"";
}
function sabotageBannerHtml(game){
 if(!game.sabotage||game.meeting)return"";
 const s=game.sabotage;
 const hint=s.type==="electricite"?"Vision réduite — répare le tableau électrique !"
  :s.type==="reacteur"?"Active les 2 consoles en même temps, vite !"
  :s.type==="portes"?"Les portes se rouvrent toutes seules…"
  :s.type==="communications"?"Tes tâches sont cachées — répare l'antenne !":s.type==="oxygene"?"Active les 2 valves O2 en même temps, vite !"
  :"Répare avant la fin du compte à rebours !";
 return '<div class="sabotage-banner" role="alert"><b>'+escapeHtml(s.icon||"⚠️")+' '+escapeHtml(s.label||"Sabotage")+'</b><span>'+hint+'</span><strong data-sabotage-countdown="'+s.endsAt+'">--</strong></div>';
}
function consolePanelHtml(game){
 if(!game.yourConsole||game.meeting)return"";
 const c=game.yourConsole;
 if(c.kind==="cameras"){
  const feeds=(c.feed||[]).map(cam=>'<div class="cam-feed"><b><i class="cam-dot"></i>'+escapeHtml(cam.label)+'</b>'
   +(cam.players.length?cam.players.map(pl=>'<span class="cam-player">🐱 '+escapeHtml(pl.nickname)+(pl.isBot?" · BOT":"")+'</span>').join(""):'<span class="cam-empty">Personne</span>')
   +(cam.bodies.length?'<span class="cam-body">💀 Corps !</span>':"")+'</div>').join("");
  return '<div class="console-panel" role="dialog" aria-label="Caméras de sécurité"><b>📹 CAMÉRAS DE SÉCURITÉ</b><p>En direct. Le voyant rouge des caméras est allumé : les autres savent que quelqu\u2019un regarde. Bouge pour fermer.</p><div class="cam-grid">'+feeds+'</div></div>';
 }
 const rows=(c.counts||[]).map(r=>'<div class="admin-row"><span>'+escapeHtml(r.name)+'</span><b>'+r.alive+' 🐱</b>'+(r.bodies?'<em>💀 '+r.bodies+'</em>':"")+'</div>').join("");
 return '<div class="console-panel" role="dialog" aria-label="Plan admin"><b>🗺️ PLAN ADMIN</b><p>Combien de chats par salle, sans les pseudos. Bouge pour fermer.</p><div class="admin-grid">'+rows+'</div></div>';
}
function ventPanelHtml(game){
 if(!game.yourVent)return"";
 const current=(game.vents||[]).find(v=>v.id===game.yourVent.ventId);
 const links=(current?.links||[]).map(id=>{
   const v=(game.vents||[]).find(x=>x.id===id);
   const zone=v?(v.y<350?"nord":"sud")+"-"+(v.x<500?"ouest":"est"):"";
   return '<button type="button" class="vent-dest" data-vent-action="travel" data-vent-target="'+escapeHtml(id)+'">🕳️ Passage '+escapeHtml(zone)+'</button>';
 }).join("");
 return '<div class="vent-panel" role="dialog" aria-label="Passage secret"><b>🕳️ PASSAGE SECRET</b><p>Personne ne te voit ici. Choisis une sortie ou ressors.</p><div class="vent-actions">'+links+'<button type="button" class="vent-exit" data-vent-action="exit">SORTIR ICI</button></div></div>';
}
function startGameClock(){
 clearInterval(state.gameClock);
 const tick=()=>{
   document.querySelectorAll("[data-cooldown-ends]").forEach(btn=>{
     const ends=Number(btn.dataset.cooldownEnds||0),left=Math.ceil((ends-Date.now())/1000);
     const label=btn.querySelector("[data-cooldown-label]");
     if(left>0){btn.disabled=true;btn.classList.add("cooling");const total=Number(btn.dataset.cooldownTotal||25000);btn.style.setProperty("--cd",Math.max(0,Math.min(100,100-(ends-Date.now())/total*100))+"%");if(label)label.textContent="Recharge "+left+" s";}
     else if(btn.disabled){btn.disabled=false;btn.classList.remove("cooling");btn.style.removeProperty("--cd");if(label)label.textContent="Prêt !";}
   });
   state.sprintStamina=Math.min(100,(state.sprintStamina??100)+((state.game?.sabotage?.critical||(state.game?.tension?.level||0)>=2)?4.6:2.2));
   const sf=document.querySelector("#stamina-fill");if(sf){sf.style.width=Math.round(state.sprintStamina)+"%";sf.parentElement.classList.toggle("low",state.sprintStamina<25);}
   if(state.game?.status==="playing"&&!state.game?.meeting&&(state.game.tension?.level||0)>=2&&Date.now()-(state.lastHeartbeatAt||0)>950){state.lastHeartbeatAt=Date.now();sfx("heartbeat");}
   document.querySelectorAll("[data-sabotage-countdown]").forEach(el=>{
     const left=Math.max(0,Math.ceil((Number(el.dataset.sabotageCountdown)-Date.now())/1000));
     el.textContent=left+" s";el.classList.toggle("urgent",left<=10);
   });
 };
 tick();state.gameClock=setInterval(tick,250);
}
const ROLE_PHRASES={
 "Équipier":"Fais tes tâches et démasque les méchants.","Détective":"Inspecte un joueur pour connaître son équipe.",
 "Shérif":"Tire sur un méchant, mais attention aux innocents.","Protecteur":"Protège un joueur des éliminations.",
 "Inspecteur":"Vérifie les tâches réellement terminées.","Journaliste":"Publie des scoops sur les zones aperçues.",
 "Infirmier":"Consulte les événements récents d'un joueur.","Juge":"Ton vote compte double, une fois par partie.",
 "Médecin":"Protège un joueur pendant 20 secondes.","Ingénieur":"Utilise les passages techniques.",
 "Scientifique":"Suis la dernière trace d'un joueur proche.","Tueur classique":"Élimine sans te faire repérer.",
 "Métamorphe":"Prends l'apparence d'un autre joueur.","Ninja":"Deviens invisible quelques secondes.",
 "Faussaire":"Pose une fausse preuve sur un innocent.","Hologramme":"Crée un double qui attire les regards.",
 "Sniper":"Une cible t'est désignée de loin.","Pélican":"Sois le dernier survivant.",
 "Mentaliste":"Devine les rôles, sans te tromper deux fois.","Death Note":"Élimine à distance, avec patience.",
 "Voleur":"Copie le pouvoir d'un joueur proche.","Dodo":"Gagne si les autres t'éliminent au vote."};
function roleRevealHtml(game,role){
 if(!game.yourRole||game.status!=="playing")return"";
 const key="ck-role-seen-"+game.id;try{if(sessionStorage.getItem(key))return"";sessionStorage.setItem(key,"1");}catch{}
 const teamTitle=role.team==="good"?"COÉQUIPIER":role.team==="evil"?"MÉCHANT":"NEUTRE";
 const evilCount=game.evilCount??1;
 const lineup=(game.roleRevealPlayers||game.players||[]).map((player,index)=>
  '<div class="role-lineup-cat'+(player.id===state.playerId?" is-self":"")+'">'+catCanvasHtml(player,index,"role-cat")
  +'<b>'+escapeHtml(player.nickname)+(player.id===state.playerId?" (toi)":"")+'</b>'
  +(player.isBot?'<small>BOT</small>':"")+'</div>').join("");
 return '<div class="role-reveal team-'+escapeHtml(role.team)+'" id="role-reveal">'
  +'<span>TON RÔLE SECRET</span><h2>'+teamTitle+'</h2>'
  +'<p class="role-evil-count">Il y a '+evilCount+' méchant'+(evilCount>1?"s":"")+' parmi nous</p>'
  +'<div class="role-lineup">'+lineup+'</div>'
  +'<p class="role-name">Ton rôle est : <b>'+escapeHtml(role.role)+'</b></p>'
  +'<p class="role-phrase">'+escapeHtml(ROLE_PHRASES[role.role]||"Remplis ton objectif secret.")+'</p>'
  +'<button class="primary-button" data-action="close-role">C\'EST PARTI !</button></div>';
}
/* ---- Réunions, votes et effets vivants ---- */
const reducedMotion=typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches;
const gameParticles=[];
function spawnParticles(x,y,color,count=14,kind="spark"){
 if(reducedMotion||!Number.isFinite(x))return;
 for(let i=0;i<count&&gameParticles.length<140;i++){
  const a=Math.random()*Math.PI*2,sp=kind==="ghost"?.4:1+Math.random()*2.2;
  gameParticles.push({x,y,vx:Math.cos(a)*sp,vy:kind==="ghost"?-.8-Math.random():Math.sin(a)*sp-1,life:1,decay:.012+Math.random()*.02,color,kind,r:2+Math.random()*3});
 }
}
const floatingTexts=[];
function spawnFloatingText(x,y,text,color="#ffd740"){
 if(reducedMotion||!Number.isFinite(x))return;
 floatingTexts.push({x,y,text,color,start:performance.now()});
 if(floatingTexts.length>10)floatingTexts.shift();
}
function drawFloatingTexts(ctx,time){
 for(let i=floatingTexts.length-1;i>=0;i--){const f=floatingTexts[i],t=(time-f.start)/1400;
  if(t>=1){floatingTexts.splice(i,1);continue;}
  ctx.save();ctx.globalAlpha=1-t*t;ctx.font="950 17px system-ui";ctx.textAlign="center";
  ctx.strokeStyle="#12082e";ctx.lineWidth=4;ctx.shadowColor=f.color;ctx.shadowBlur=10;
  const yy=f.y-44-t*46;ctx.strokeText(f.text,f.x,yy);ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,yy);ctx.restore();}
}
function drawParticles(ctx){
 for(let i=gameParticles.length-1;i>=0;i--){const p=gameParticles[i];p.x+=p.vx;p.y+=p.vy;p.vy+=p.kind==="ghost"?-.01:.05;p.life-=p.decay;
  if(p.life<=0){gameParticles.splice(i,1);continue;}
  ctx.save();ctx.globalAlpha=Math.max(0,p.life);ctx.fillStyle=p.color;ctx.shadowColor=p.color;ctx.shadowBlur=8;
  if(p.kind==="ghost"){ctx.font="20px system-ui";ctx.textAlign="center";ctx.fillText("👻",p.x,p.y);}
  else{ctx.beginPath();ctx.arc(p.x,p.y,p.r*p.life,0,Math.PI*2);ctx.fill();}
  ctx.restore();}
}
/* Animation de mort : le chat tombe, un flash rouge éclate, puis son
   fantôme sort du corps et monte en flottant (identité originale). */
const deathAnims=[];
function spawnDeathAnim(game,player){
 if(reducedMotion)return;
 const palette=playerPalette(game,player);
 deathAnims.push({x:player.x,y:player.y,start:performance.now(),color:palette[0],accent:palette[1],cosmetics:player.cosmetics||null,nickname:player.nickname});
 if(deathAnims.length>8)deathAnims.shift();
}
function drawDeathAnims(ctx,time){
 for(let i=deathAnims.length-1;i>=0;i--){
  const a=deathAnims[i],t=(time-a.start)/1700;
  if(t>=1){deathAnims.splice(i,1);continue;}
  const fall=Math.min(1,t*2.6),ease=1-Math.pow(1-fall,3);
  ctx.save();
  if(t<.35){ctx.globalAlpha=.55*(1-t/.35);ctx.fillStyle="#ff1744";ctx.beginPath();ctx.arc(a.x,a.y,18+t*130,0,Math.PI*2);ctx.fill();}
  ctx.globalAlpha=1;
  ctx.translate(a.x,a.y+ease*9);ctx.rotate(-ease*Math.PI/2.15);
  drawCat(ctx,0,0,a.color,a.accent,0,false,a.cosmetics,{moving:false,time});
  ctx.restore();
  if(t>.22){
   const gt=Math.min(1,(t-.22)/.78),rise=gt*64,wobble=Math.sin(time/160)*5;
   ctx.save();ctx.globalAlpha=.85*(1-gt*.55);
   const halo=ctx.createRadialGradient(a.x+wobble,a.y-14-rise,4,a.x+wobble,a.y-14-rise,44);
   halo.addColorStop(0,"rgba(179,229,252,.65)");halo.addColorStop(1,"rgba(179,229,252,0)");
   ctx.fillStyle=halo;ctx.beginPath();ctx.arc(a.x+wobble,a.y-14-rise,44,0,Math.PI*2);ctx.fill();
   drawCat(ctx,a.x+wobble,a.y-14-rise,"#b3e5fc","#e1f5fe",time/300,false,null,{moving:false,time});
   ctx.font="800 11px system-ui";ctx.textAlign="center";ctx.fillStyle="#e1f5fe";
   ctx.strokeStyle="#000000aa";ctx.lineWidth=3;
   ctx.strokeText("👻 "+a.nickname,a.x+wobble,a.y-58-rise);ctx.fillText("👻 "+a.nickname,a.x+wobble,a.y-58-rise);
   ctx.restore();
  }
 }
}
// Effets déclenchés par les changements d'état reçus du serveur (tâche, mort, sabotage...).
function noteGameEffects(prev,next){
 if(!prev||!next||prev.id!==next.id)return;
 const me=next.players.find(pl=>pl.id===state.playerId);
 const myDoneBefore=(prev.yourTasks||[]).filter(t=>t.completed).length,myDoneNow=(next.yourTasks||[]).filter(t=>t.completed).length;
 if(myDoneNow>myDoneBefore&&me){spawnParticles(me.x,me.y,"#ffd740",22);const combo=next.yourCombo||1;state.sprintStamina=Math.min(100,(state.sprintStamina??100)+35);spawnFloatingText(me.x,me.y,combo>=2?"🔥 COMBO x"+combo+" !":"✅ Tâche terminée !",combo>=2?"#ff9100":"#ffd740");sfx(combo>=2?"combo":"task-done");if(state.settings.vibration&&navigator.vibrate)navigator.vibrate(combo>=2?[35,30,60]:35);}
 else if(next.taskProgress>prev.taskProgress)sfx("task-progress");
 for(const pl of next.players){const before=prev.players.find(q=>q.id===pl.id);
  if(before?.alive&&!pl.alive){spawnDeathAnim(next,pl);spawnParticles(pl.x,pl.y,"#b39ddb",6,"ghost");spawnParticles(pl.x,pl.y,"#ff5252",22);spawnFloatingText(pl.x,pl.y,"💀 "+pl.nickname,"#ff8a80");if(pl.id===state.playerId){sfx("death");setTimeout(()=>sfx("ghost"),420);vibrate([80,40,120]);}else sfx("kill");}}
 if(!prev.sabotage&&next.sabotage){vibrate([60,40,60]);sfx(next.sabotage.type==="portes"?"door":"sabotage");}
 if(prev.sabotage&&!next.sabotage&&me){spawnParticles(me.x,me.y,"#69f0ae",20);spawnFloatingText(me.x,me.y,"🔧 Réparé !","#69f0ae");sfx("repair");}
 if(!prev.meeting&&next.meeting){sfx(next.meeting.kind==="emergency"?"emergency":"report");setMusicTrack("meeting");closeTaskModal();vibrate([90,50,90]);}
 if(next.status==="finished"&&prev.status!=="finished"){
  const role=next.yourRole,won=role&&((next.winner==="good"&&role.team==="good")||(next.winner==="evil"&&role.team==="evil")||(next.winner==="neutral"&&role.team==="neutral"));
  setMusicTrack(state.spectator||!role?"victory":won?"victory":"defeat");
  sfx(state.spectator||!role?"victory":won?"victory":"defeat");vibrate(won?[70,40,70,40,140]:[120,60,180]);
  if(me){for(const c of ["#00e5ff","#ffd740","#69f0ae","#ff4081"])spawnParticles(me.x+(Math.random()*160-80),me.y+(Math.random()*80-40),c,26);spawnFloatingText(me.x,me.y,next.winner==="good"?"🏆 Victoire des gentils !":next.winner==="neutral"?"🏆 Victoire neutre !":"😈 Victoire des méchants !","#ffffff");}
 }
 if(prev.meeting&&!next.meeting&&next.status==="playing"){
  setMusicTrack("game");
  const result=next.lastMeetingResult;
  if(result&&result.id!==prev.lastMeetingResult?.id)sfx(result.eliminatedId&&!result.eliminatedAlive?"eject":"vote");
 }
}
const QUICK_CHAT=["Je l'ai vu près du corps 👀","J'étais à une tâche 🔧","Je n'ai rien vu 🤷","Qui était où ?","Je le trouve suspect…","Faites-moi confiance, je suis gentil !"];
function playerPalette(game,player){
 const index=game.players.findIndex(pl=>pl.id===player.id);
 const base=player.id===state.playerId?PLAYER_COLORS[0]:PLAYER_COLORS[(index+1)%PLAYER_COLORS.length];
 return skinStyle(player.cosmetics?.skinId,base);
}
function voteCardHtml(game,player,index){
 const meeting=game.meeting,voted=(meeting.votedIds||[]).includes(player.id);
 const mine=meeting.yourVote===player.id,palette=playerPalette(game,player);
 const canVote=player.alive&&!meeting.yourVote&&game.players.find(pl=>pl.id===state.playerId)?.alive&&!state.spectator;
 return '<button type="button" class="vote-card'+(player.alive?"":" dead")+(mine?" mine":"")+'" style="animation-delay:'+(index*60)+'ms" data-vote-select="'+escapeHtml(player.id)+'" '+(canVote?"":"disabled")+'>'
  +'<canvas class="skin-preview vote-cat" width="120" height="92" data-preview-skin="'+escapeHtml(player.cosmetics?.skinId||"")+'" data-preview-pet="'+escapeHtml(player.cosmetics?.petId||"")+'" data-preview-accessory="'+escapeHtml(player.cosmetics?.accessoryId||"")+'" data-preview-decoration="'+escapeHtml(player.cosmetics?.decorationId||"")+'" data-preview-color="'+palette[0]+'" data-preview-accent="'+palette[1]+'" role="img" aria-label="Chat de '+escapeHtml(player.nickname)+'"></canvas>'
  +'<b>'+escapeHtml(player.nickname)+(player.id===state.playerId?" (toi)":"")+'</b>'
  +'<span class="vote-status" data-vote-status="'+escapeHtml(player.id)+'">'+(!player.alive?"👻 MORT":voted?"A VOTÉ ✓":"EN VIE")+'</span>'
  +(mine?'<span class="vote-mine">TON VOTE</span>':"")+'</button>';
}
function meetingHtml(game){
 const meeting=game.meeting;if(!meeting)return"";
 const meAlive=game.players.find(pl=>pl.id===state.playerId)?.alive;
 const title=meeting.kind==="emergency"?"🚨 RÉUNION D'URGENCE":"🚨 CORPS SIGNALÉ";
 const discussing=Date.now()<meeting.discussionEndsAt;
 if(state.meetingTabFor!==meeting.id){state.meetingTabFor=meeting.id;state.meetingTab=discussing?"chat":"vote";state.meetingTabManual=false;}
 const tab=state.meetingTab||"chat";
 return '<section class="meeting-panel" id="meeting-panel" aria-label="Réunion et vote">'
  +'<div class="meeting-head"><div><h3>'+title+'</h3><p>Signalé par <b>'+escapeHtml(meeting.reporterNickname||"?")+'</b> · Discutez, puis votez !</p></div>'
  +'<div class="meeting-clock"><span data-meeting-phase>'+(discussing?"💬 DISCUSSION":"🗳️ VOTE")+'</span><b data-meeting-timer>--</b><span class="meeting-count" data-meeting-count>'+meeting.submitted+' / '+meeting.aliveCount+' votes</span></div></div>'
  +'<div class="meeting-timer-bar"><i data-meeting-bar></i></div>'
  +'<div class="meeting-tabs" role="tablist"><button type="button" role="tab" data-meeting-tab="chat" class="'+(tab==="chat"?"active":"")+'" aria-selected="'+(tab==="chat")+'">💬 DISCUSSION <span class="tab-badge" data-chat-badge hidden></span></button>'
  +'<button type="button" role="tab" data-meeting-tab="vote" class="'+(tab==="vote"?"active":"")+'" aria-selected="'+(tab==="vote")+'">🗳️ VOTE</button></div>'
  +'<div class="meeting-pane meeting-pane-chat" data-meeting-pane="chat"'+(tab==="chat"?"":" hidden")+'>'
  +'<div class="meeting-chat"><div class="chat-messages" id="chat-messages" data-last-id="">'
  +((meeting.messages||[]).length?(meeting.messages||[]).map(m=>chatMessageHtml(m)).join(""):'<p class="chat-empty">💬 La discussion commence… écris un message ou attends les autres chats !</p>')+'</div>'
  +(!state.spectator?'<div class="quick-chat">'+QUICK_CHAT.map(q=>'<button type="button" data-quick-chat="'+escapeHtml(q)+'">'+escapeHtml(q)+'</button>').join("")+'</div>'
   +'<form id="meeting-chat-form" class="chat-form"><input id="meeting-chat-input" maxlength="160" autocomplete="off" enterkeyhint="send" placeholder="'+(meAlive?"Écris ton message…":"Message aux fantômes…")+'" value="'+escapeHtml(state.meetingDraft||"")+'"><button class="action-button" type="submit">ENVOYER</button></form>'
   +(meAlive?"":'<p class="notice-box ghost-note">👻 Chat des fantômes : les vivants ne voient pas ces messages, et tu ne peux pas voter.</p>')
   :'<p class="notice-box">👀 Les spectateurs regardent la réunion sans parler.</p>')
  +'</div></div>'
  +'<div class="meeting-pane meeting-pane-vote" data-meeting-pane="vote"'+(tab==="vote"?"":" hidden")+'>'
  +(discussing?'<p class="notice-box vote-wait">⏳ Le vote s\'ouvre après la discussion. En attendant, parle dans l\'onglet 💬 DISCUSSION !</p>':"")
  +'<div class="vote-grid">'+game.players.map((pl,i)=>voteCardHtml(game,pl,i)).join("")
  +'<button type="button" class="vote-card skip'+(meeting.yourVote==="skip"?" mine":"")+'" style="animation-delay:'+(game.players.length*60)+'ms" data-vote-select="skip" '+(!meeting.yourVote&&meAlive&&!state.spectator?"":"disabled")+'><span class="skip-icon">⏭️</span><b>Passer</b><span class="vote-status">SKIP</span>'+(meeting.yourVote==="skip"?'<span class="vote-mine">TON VOTE</span>':"")+'</button></div>'
  +'<div class="vote-confirm" id="vote-confirm" hidden></div></div></section>';
}
function setMeetingTab(tab,manual){
 state.meetingTab=tab;if(manual)state.meetingTabManual=true;
 const panel=document.querySelector("#meeting-panel");if(!panel)return;
 panel.querySelectorAll("[data-meeting-tab]").forEach(btn=>{const on=btn.dataset.meetingTab===tab;btn.classList.toggle("active",on);btn.setAttribute("aria-selected",String(on));});
 panel.querySelectorAll("[data-meeting-pane]").forEach(pane=>{pane.hidden=pane.dataset.meetingPane!==tab;});
 if(tab==="chat"){const box=panel.querySelector("#chat-messages");if(box)box.scrollTop=box.scrollHeight;
  const badge=panel.querySelector("[data-chat-badge]");if(badge)badge.hidden=true;}
}
function chatMessageHtml(m){
 return '<p class="chat-message'+(m.playerId===state.playerId?" mine":"")+(m.ghost?" ghost-msg":"")+'" data-chat-id="'+escapeHtml(m.id)+'"><b>'+(m.ghost?"👻 ":"")+escapeHtml(m.nickname)+'</b>'+(m.isBot?' <span class="chat-bot-tag">BOT</span>':"")+' '+escapeHtml(m.text)+'</p>';
}
// Mise à jour en place pendant la réunion : minuteur, compteur, badges, chat.
// On ne reconstruit jamais l'écran ici, pour ne pas casser la saisie ni le joystick.
function refreshMeeting(game){
 const panel=document.querySelector("#meeting-panel");if(!panel||!game?.meeting)return;
 const meeting=game.meeting,nowMs=Date.now();
 const discussing=nowMs<meeting.discussionEndsAt;
 const phase=panel.querySelector("[data-meeting-phase]"),timer=panel.querySelector("[data-meeting-timer]"),bar=panel.querySelector("[data-meeting-bar]"),count=panel.querySelector("[data-meeting-count]");
 const remaining=Math.max(0,Math.ceil(((discussing?meeting.discussionEndsAt:meeting.endsAt)-nowMs)/1000));
 if(phase)phase.textContent=discussing?"💬 DISCUSSION":"🗳️ VOTE";
 if(timer)timer.textContent=remaining+"s";
 if(bar){const total=discussing?Math.max(1,meeting.discussionEndsAt-meeting.startedAt):Math.max(1,meeting.endsAt-meeting.discussionEndsAt);
  const left=discussing?meeting.discussionEndsAt-nowMs:meeting.endsAt-nowMs;
  bar.style.width=Math.max(0,Math.min(100,left/total*100))+"%";bar.classList.toggle("urgent",!discussing&&remaining<=10);}
 if(count)count.textContent=meeting.submitted+" / "+meeting.aliveCount+" votes";
 panel.querySelectorAll("[data-vote-status]").forEach(el=>{
  const player=game.players.find(pl=>pl.id===el.dataset.voteStatus);
  if(player&&player.alive)el.textContent=(meeting.votedIds||[]).includes(player.id)?"A VOTÉ ✓":"EN VIE";});
 if(meeting.yourVote){panel.querySelectorAll("[data-vote-select]").forEach(btn=>{
   btn.disabled=true;btn.classList.toggle("mine",btn.dataset.voteSelect===meeting.yourVote);});
  const confirmBox=panel.querySelector("#vote-confirm");if(confirmBox)confirmBox.hidden=true;}
 // Le vote s'ouvre : on bascule sur l'onglet Vote, sauf si le joueur a choisi son onglet.
 if(!discussing&&state.meetingTab==="chat"&&!state.meetingTabManual&&document.activeElement?.id!=="meeting-chat-input")setMeetingTab("vote");
 const box=panel.querySelector("#chat-messages");
 if(box){const known=new Set([...box.querySelectorAll("[data-chat-id]")].map(el=>el.dataset.chatId));
  let added=0;
  for(const m of meeting.messages||[])if(!known.has(m.id)){const empty=box.querySelector(".chat-empty");if(empty)empty.remove();box.insertAdjacentHTML("beforeend",chatMessageHtml(m));added++;}
  if(added){box.scrollTop=box.scrollHeight;
   if(state.meetingTab!=="chat"){const badge=panel.querySelector("[data-chat-badge]");if(badge){badge.textContent=String((Number(badge.textContent)||0)+added);badge.hidden=false;}}}}
}
/* Clavier iPhone : le panneau suit la zone vraiment visible (visualViewport),
   pour que la saisie du chat ne passe jamais sous le clavier. */
function fitMeetingPanel(){
 const panel=document.querySelector("#meeting-panel");if(!panel)return;
 const vv=window.visualViewport;
 if(vv){panel.style.top=(vv.offsetTop+8)+"px";panel.style.height=Math.max(280,vv.height-16)+"px";panel.style.bottom="auto";}
 const box=panel.querySelector("#chat-messages");if(box&&state.meetingTab==="chat")box.scrollTop=box.scrollHeight;
}
if(window.visualViewport){window.visualViewport.addEventListener("resize",fitMeetingPanel);window.visualViewport.addEventListener("scroll",fitMeetingPanel);}
function startMeetingClock(){
 clearInterval(state.meetingClock);
 state.meetingClock=setInterval(()=>{
  if(!document.querySelector("#meeting-panel")||!state.game?.meeting){clearInterval(state.meetingClock);state.meetingClock=null;return;}
  refreshMeeting(state.game);
 },250);
}
function meetingAlertHtml(game){
 const meeting=game.meeting;if(!meeting||state.alertedMeetingId===meeting.id)return"";
 state.alertedMeetingId=meeting.id;
 const emergency=meeting.kind==="emergency";
 const reporter=(game.roleRevealPlayers||game.players||[]).find(pl=>pl.id===meeting.reportedBy)
  ||{id:meeting.reportedBy,nickname:meeting.reporterNickname||"?",cosmetics:null};
 const reporterIndex=Math.max(0,(game.roleRevealPlayers||game.players||[]).findIndex(pl=>pl.id===meeting.reportedBy));
 return '<div class="meeting-alert'+(emergency?" emergency":"")+'" id="meeting-alert" role="alert">'
  +'<div class="hazard-band" aria-hidden="true"></div>'
  +(emergency?'<span class="meeting-alert-icon">🚨</span>'
    :'<div class="alert-fallen-cat">'+catCanvasHtml(reporter,reporterIndex,"alert-cat")+'</div>')
  +'<b>'+(emergency?"RÉUNION D'URGENCE !":"CORPS SIGNALÉ !")+'</b>'
  +'<p>'+escapeHtml(meeting.reporterNickname||"?")+(emergency?" a appuyé sur le bouton d'urgence !":" a signalé un corps !")+'</p>'
  +'<div class="hazard-band bottom" aria-hidden="true"></div></div>';
}
function meetingResultHtml(game){
 const result=game.lastMeetingResult;
 if(!result||game.meeting||state.seenResultId===result.id||Date.now()-result.at>90000)return"";
 const eliminated=game.players.find(pl=>pl.id===result.eliminatedId);
 const palette=eliminated?playerPalette(game,eliminated):["#00e5ff","#e0f7fa"];
 let headline,detail;
 if(result.eliminatedId&&result.eliminatedAlive){headline=result.eliminatedNickname+" survit !";detail="Il lui restait une vie…";}
 else if(result.eliminatedId){headline=result.eliminatedNickname+" est éliminé !";
  detail=result.wasEvil===null||result.wasEvil===undefined?"❓ On ne saura pas si c'était un Méchant…":result.wasEvil?"😈 C'était un MÉCHANT ! Bien joué !":"😿 Ce n'était pas un Méchant…";}
 else if(result.tie){headline="Égalité !";detail="Personne n'est éliminé.";}
 else{headline="Personne n'est éliminé";detail="Le vote a été passé.";}
 const votes=(result.votes||[]).map(v=>'<li><b>'+escapeHtml(v.voterNickname)+'</b> → '+escapeHtml(v.targetNickname)+(v.weight>1?' <span class="judge-weight">⚖️ ×2</span>':"")+'</li>').join("");
 return '<div class="meeting-result" id="meeting-result" role="alert">'
  +(result.eliminatedId?'<canvas class="skin-preview result-cat'+(result.eliminatedId&&!result.eliminatedAlive?' ejecting':'')+'" width="170" height="130" data-preview-skin="'+escapeHtml(result.eliminatedCosmetics?.skinId||"")+'" data-preview-pet="'+escapeHtml(result.eliminatedCosmetics?.petId||"")+'" data-preview-accessory="'+escapeHtml(result.eliminatedCosmetics?.accessoryId||"")+'" data-preview-decoration="'+escapeHtml(result.eliminatedCosmetics?.decorationId||"")+'" data-preview-color="'+palette[0]+'" data-preview-accent="'+palette[1]+'" role="img" aria-label="Chat de '+escapeHtml(result.eliminatedNickname||"")+'"></canvas>':"")
  +'<b>'+escapeHtml(headline)+'</b><p>'+escapeHtml(detail)+'</p>'
  +(votes?'<ul class="result-votes">'+votes+'</ul>':"")
  +'<button class="primary-button" data-action="close-result">CONTINUER</button></div>';
}
function finishedHtml(game,role){
 if(game.status!=="finished")return"";
 const won=role&&((game.winner==="good"&&role.team==="good")||(game.winner==="evil"&&role.team==="evil")||(game.winner==="neutral"&&role.team==="neutral"));
 const label=game.winner==="good"?"Victoire des GENTILS 🎉":game.winner==="neutral"?"Victoire NEUTRE 🌟":"Victoire des MÉCHANTS 😈";
 const confetti=reducedMotion?"":Array.from({length:26},(_,i)=>'<span class="confetti" style="left:'+(i*37%100)+'%;animation-delay:'+(i%9*.18)+'s;background:'+PLAYER_COLORS[i%PLAYER_COLORS.length][0]+'"></span>').join("");
 const stats=game.endStats;
 let board="";
 if(stats&&stats.players?.length){
  const mine=stats.players.find(r=>r.id===state.playerId);
  board='<div class="end-board"><h3>⭐ MVP : '+escapeHtml(stats.players[0].nickname)+' ('+stats.players[0].score+' pts)</h3>'
   +stats.players.slice(0,6).map((r,i)=>'<div class="end-row'+(r.id===state.playerId?" mine":"")+'"><span>'+(i+1)+'. '+escapeHtml(r.nickname)+(r.isBot?" · BOT":"")+' — '+escapeHtml(r.role)+'</span><small>🎯'+r.tasks+(r.comboBest>=2?" 🔥x"+r.comboBest:"")+' 🔪'+r.kills+' 🔧'+r.repairs+' 🗳️'+r.correctVotes+' · <b>'+r.score+' pts</b></small></div>').join("")
   +(mine?'<p class="end-reward">🎁 Ta récompense : +'+mine.cataris+' CATARIS · +'+mine.xp+' XP</p>':"")
   +'</div>';
 }
 return '<div class="finished-overlay" role="alert">'+confetti+'<span class="finished-icon">'+(won?"🏆":"🐾")+'</span><b>'+(state.spectator||!role?label:won?"VICTOIRE !":"DÉFAITE")+'</b><p>'+label+'</p>'+board+'</div>';
}

/* Contrôles de déplacement au choix : joystick ou flèches (paramètres). */
function controlsHtml(){
 if(state.spectator)return "";
 if(state.settings.controls==="arrows")return '<div class="arrow-pad" aria-label="Flèches de déplacement"><button type="button" class="arrow-btn arrow-up" data-game-move="up" aria-label="Monter">⬆️</button><button type="button" class="arrow-btn arrow-left" data-game-move="left" aria-label="Gauche">⬅️</button><button type="button" class="arrow-btn arrow-down" data-game-move="down" aria-label="Descendre">⬇️</button><button type="button" class="arrow-btn arrow-right" data-game-move="right" aria-label="Droite">➡️</button></div>';
 return '<div id="joystick" aria-label="Joystick de déplacement"><div id="joystick-knob"></div></div>';
}
function controlChoiceHtml(){
 const mode=state.settings.controls;
 return '<div class="control-choice" role="group" aria-label="Choix des contrôles"><button type="button" data-action="control-mode" data-control-mode="joystick" class="'+(mode==="joystick"?"selected":"")+'" aria-pressed="'+(mode==="joystick")+'">🕹️ Joystick</button><button type="button" data-action="control-mode" data-control-mode="arrows" class="'+(mode==="arrows"?"selected":"")+'" aria-pressed="'+(mode==="arrows")+'">⬆️ Flèches</button></div>';
}
function applyControlMode(){
 stopJoystick();releaseGameMove();
 const stage=document.querySelector(".live-stage");
 if(stage){stage.querySelector("#joystick")?.remove();stage.querySelector(".arrow-pad")?.remove();stage.insertAdjacentHTML("beforeend",controlsHtml());}
 document.querySelectorAll("[data-control-mode]").forEach(btn=>{const on=btn.dataset.controlMode===state.settings.controls;btn.classList.toggle("selected",on);btn.setAttribute("aria-pressed",String(on));});
}
function setControlMode(mode){
 state.settings.controls=mode==="arrows"?"arrows":"joystick";
 saveSettings();applyControlMode();
 notify(state.settings.controls==="arrows"?"Contrôles : flèches ⬆️":"Contrôles : joystick 🕹️");
}

function currentRoomName(game){
 const me=game.players.find(pl=>pl.id===state.playerId),data=game.mapData;
 if(me&&data){
  const room=(data.rooms||[]).find(r=>me.x>=r.x&&me.x<=r.x+r.w&&me.y>=r.y&&me.y<=r.y+r.h);
  if(room)return room.name.charAt(0)+room.name.slice(1).toLocaleLowerCase("fr");
  const c=data.center;
  if(c&&me.x>=c.x&&me.x<=c.x+c.w&&me.y>=c.y&&me.y<=c.y+c.h)return c.label.charAt(0)+c.label.slice(1).toLocaleLowerCase("fr");
 }
 return game.map;
}
function taskHudHtml(game,role,teamLabel){
 const tasks=game.tasksHidden
  ?'<li class="hud-task hidden-tasks">📡 Communications brouillées</li>'
  :(game.yourTasks||[]).length
   ?game.yourTasks.map(t=>'<li class="hud-task'+(t.completed?" done":"")+'" data-hud-task="'+escapeHtml(t.id)+'">'
     +(t.completed?"✅ ":"⬜ ")+escapeHtml(t.room||"Tâche")+' : '+escapeHtml(t.name)+(t.kind==="longue"?" (longue "+(t.stage||0)+"/"+(t.stages||2)+")":t.kind==="visuelle"?" (visuelle 👀)":t.kind==="courte"?" (courte)":"")+'</li>').join("")
   :'<li class="hud-task">Aucune tâche : surveille les autres chats 👀</li>';
 return '<div class="live-hud video-hud"><div class="hud-tasks-box">'
  +'<div class="live-progress"><span>TOTAL DES TÂCHES</span><span class="task-bar"><i style="width:'
  +(game.totalTasks?Math.round(game.taskProgress/game.totalTasks*100):0)+'%"></i></span><b>'
  +game.taskProgress+' / '+game.totalTasks+'</b></div>'
  +'<ul class="hud-task-list">'+tasks+'</ul>'
  +'<div class="live-role-chip"><b>TON RÔLE : '+escapeHtml(role.role)+'</b>'
  +'<span class="team-pill '+escapeHtml(role.team)+'">'+teamLabel+'</span></div>'
  +'</div><span class="ck-version-badge">'+escapeHtml(window.__CK_VERSION__||"")+'</span></div>';
}
function hudIconsHtml(game){
 return '<div class="hud-icons">'
  +'<button class="hud-icon-btn" data-action="toggle-actions" type="button" aria-label="Tâches, pouvoirs et réglages">📋</button>'
  +'<button class="hud-icon-btn" data-action="toggle-minimap" type="button" aria-label="Carte">🗺️</button>'
  +'<button class="hud-icon-btn stage-fullscreen" data-action="fullscreen" type="button" aria-label="Plein écran">⛶</button>'
  +'</div>';
}
function renderOnlineGame(game){state.game=game;setScreen("play","CAT KILLEUR · PARTIE","PARTIE EN LIGNE / "+game.map);document.body.classList.add("ck-in-game");const role=game.yourRole||{role:"Inconnu",team:"unknown"},teamLabel=role.team==="good"?"GENTILS":role.team==="evil"?"MÉCHANTS":"NEUTRE";view.innerHTML='<div id="game-live" class="live-game'+(game.meeting?' meeting-locked':'')+'">'+taskHudHtml(game,role,teamLabel)+'<div class="live-stage'+(game.sabotage?' sabotage-alarm':'')+'"><canvas id="game-world" width="760" height="520" aria-label="Carte de jeu vue de dessus avec personnages animés"></canvas><canvas id="game-minimap" width="150" height="105" aria-label="Mini-carte"></canvas><div class="live-map-label" id="live-room-label">'+escapeHtml(currentRoomName(game))+'</div>'+objectiveHtml(game)+tensionHtml(game)+staminaHtml()+'<div class="live-player-count">'+(game.aliveCount??game.players.filter(p=>p.alive).length)+' JOUEURS EN VIE</div>'+hudIconsHtml(game)+''+sabotageBannerHtml(game)+ventPanelHtml(game)+consolePanelHtml(game)+(game.meeting?'<div class="meeting-banner">🔒 RÉUNION ! Tu es bloqué sur le chat : discute, puis vote</div>':"")+meetingAlertHtml(game)+meetingResultHtml(game)+finishedHtml(game,role)+controlsHtml()+dockHtml(game,role)+roleRevealHtml(game,role)+(state.enteredGameId!==game.id&&game.status==="playing"?'<div class="game-start-countdown" id="game-start-countdown" role="alert"><b>🎮 La partie commence !</b><span id="game-start-count">3</span></div>':"")+'</div>'+meetingHtml(game)+'<div class="live-controls"><button data-game-move="up" aria-label="Monter">▲</button><div><button data-game-move="left" aria-label="Gauche">◀</button><button data-game-move="down" aria-label="Descendre">▼</button><button data-game-move="right" aria-label="Droite">▶</button></div><span>MAINTIENS POUR MARCHER</span></div><div class="live-actions"><h3>🎮 CONTRÔLES</h3>'+controlChoiceHtml()+(game.status==="finished"?'<h2>Partie terminée : '+(game.winner==="good"?"Victoire des gentils":game.winner==="neutral"?"Victoire neutre":"Victoire des méchants")+'</h2>':'')+((role.role==="Dodo")?'<p class="notice-box">Ton objectif : être éliminé pendant un vote pour gagner.</p>':role.role==="Pélican"?'<p class="notice-box">Vies restantes : '+(game.yourLives??2)+' · Tu gagnes si tu es le dernier survivant.</p>':role.role==="Mentaliste"?'<p class="notice-box">Essais utilisés : '+(game.yourGuessesUsed??0)+' · Erreurs : '+(game.yourGuessMistakes??0)+' / 2. Deux erreurs te font perdre.</p>':'')+(game.tasksHidden?'<h3>TES OBJECTIFS</h3><p class="notice-box">📡 Communications brouillées : tes tâches sont cachées. Répare l’antenne !</p>':game.yourTasks.length?'<h3>TES OBJECTIFS</h3>'+game.yourTasks.map(t=>'<div class="friend-row"><span>'+escapeHtml(t.name)+' · '+escapeHtml(t.room)+' · <small>'+escapeHtml({fils:"🔌 fils",jauge:"⏳ jauge",code:"🔢 code",tri:"🧺 tri",nettoyage:"🧹 nettoyage",interrupteurs:"💡 interrupteurs",memoire:"🐾 mémoire",scan:"🖐️ scan",antenne:"📡 antenne"}[t.miniGame]||"mini-jeu")+'</small></span><button class="action-button" data-game-task="'+escapeHtml(t.id)+'" '+(t.completed?'disabled':'')+'>'+(t.completed?'TERMINÉE ✓':'OUVRIR')+'</button></div>').join(''):'')+((["Médecin","Protecteur","Détective","Infirmier"].includes(role.role)&&game.status==="playing")?'<h3>POUVOIR DE RÔLE</h3><p class="notice-box">'+(role.role==="Détective"?"Inspecte un joueur proche pour connaître son équipe.":role.role==="Infirmier"?"Diagnostic : vérifie les événements récents d’un joueur, sans connaître son rôle.":"Protège un joueur proche pendant 20 secondes.")+'</p>'+game.players.filter(p=>p.alive&&(p.id===state.playerId||Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=220)).map(p=>'<button class="action-button muted" data-game-power="'+(role.role==="Détective"?"inspect":role.role==="Infirmier"?"diagnostic":"protect")+'" data-game-target="'+escapeHtml(p.id)+'">'+(role.role==="Détective"?"INSPECTER · ":role.role==="Infirmier"?"DIAGNOSTIC · ":"PROTÉGER · ")+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Inspecteur"&&game.status==="playing"?'<h3>AUDIT DE L\'INSPECTEUR</h3><p class="notice-box">Vérifie les tâches réellement terminées par un joueur proche. Recharge : 45 secondes.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=220).map(p=>'<button class="action-button muted" data-game-power="audit" data-game-target="'+escapeHtml(p.id)+'">AUDITER · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Journaliste"&&game.status==="playing"?'<h3>SCOOP DU JOURNALISTE</h3><p class="notice-box">Publie un article visible par tous : la zone où un joueur proche a été aperçu. Recharge : 60 secondes.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=300).map(p=>'<button class="action-button muted" data-game-power="scoop" data-game-target="'+escapeHtml(p.id)+'">SCOOP · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Faussaire"&&game.status==="playing"?'<h3>FAUSSE PREUVE</h3><p class="notice-box">Pendant 30 secondes, le Détective verra ce joueur comme un méchant. Recharge : 60 secondes.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=220).map(p=>'<button class="action-button danger" data-game-power="forge" data-game-target="'+escapeHtml(p.id)+'">FAUSSER · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Ingénieur"&&game.status==="playing"?'<h3>POUVOIR INGÉNIEUR</h3><p class="notice-box">Utilise les passages secrets comme les méchants : approche-toi d’une bouche et appuie sur PASSAGE.</p><button class="action-button muted" data-game-power="vent">PASSAGE TECHNIQUE</button>':'')+(role.role==="Scientifique"&&game.status==="playing"?'<h3>TRACES SCIENTIFIQUES</h3><p class="notice-box">Consulte la dernière position connue d’un joueur proche.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=350).map(p=>'<button class="action-button muted" data-game-power="trace" data-game-target="'+escapeHtml(p.id)+'">SUIVRE · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Métamorphe"&&game.status==="playing"?'<h3>MÉTAMORPHOSE</h3><p class="notice-box">Prends l’apparence du pseudo d’un autre joueur pendant 15 secondes.</p><button class="action-button muted" data-game-power="disguise">SE DÉGUISER</button>':'')+(role.role==="Ninja"&&game.status==="playing"?'<h3>DISPARITION</h3><p class="notice-box">Deviens invisible aux autres pendant 8 secondes.</p><button class="action-button muted" data-game-power="vanish">DEVENIR INVISIBLE</button>':'')+(role.role==="Sniper"&&game.status==="playing"?'<h3>FLÈCHE DU SNIPER</h3><p class="notice-box">Une cible aléatoire est désignée. Tu choisis ensuite de tirer ou non.</p><button class="action-button danger" data-game-power="arrow">LANCER LA FLÈCHE</button>':'')+(role.role==="Mentaliste"&&game.status==="playing"?'<h3>DEVINER UN RÔLE</h3><p class="notice-box">Choisis un joueur proche et propose son rôle. Deux erreurs t’éliminent. Trois essais au total, sans recharge.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=250).map(p=>'<button class="action-button muted" data-game-power="guess" data-game-target="'+escapeHtml(p.id)+'">DEVINER · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Voleur"&&game.status==="playing"?'<h3>VOLER UN POUVOIR</h3><p class="notice-box">Copie le pouvoir d’un joueur proche pendant 30 secondes. Aucun délai entre les vols.</p>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=180).map(p=>'<button class="action-button muted" data-game-power="steal" data-game-target="'+escapeHtml(p.id)+'">VOLER · '+escapeHtml(p.nickname)+'</button>').join(''):'')+(role.role==="Hologramme"&&game.status==="playing"?'<h3>POUVOIR DE RÔLE</h3><p class="notice-box">Crée un double holographique qui suit un court trajet pendant 9 secondes. Recharge : 60 secondes.</p><button class="action-button muted" data-game-power="hologram">CRÉER UNE PROJECTION</button>':'')+((role.team==="evil"||role.role==="Shérif"||["Pélican","Death Note"].includes(role.role)||role.role==="Voleur"&&game.yourStolenRole)&&game.status==="playing"?'<h3>JOUEURS À PORTÉE</h3>'+game.players.filter(p=>p.alive&&p.id!==state.playerId&&(role.team!=="evil"||p.id!==state.playerId)&&Math.hypot(p.x-(game.players.find(me=>me.id===state.playerId)?.x||0),p.y-(game.players.find(me=>me.id===state.playerId)?.y||0))<=(["Sniper","Pélican","Death Note"].includes(role.role)?300:125)).map(p=>'<button class="action-button danger" data-game-kill="'+escapeHtml(p.id)+'">'+(role.role==="Shérif"?"TIRER · ":role.role==="Pélican"?"AVALER · ":role.role==="Death Note"?"DEATH NOTE · ":"ÉLIMINER · ")+escapeHtml(p.nickname)+'</button>').join('')+'<p class="notice-box">'+(role.role==="Shérif"?"Attention : si tu vises un innocent, le Shérif est éliminé.":role.role==="Pélican"?"Deux vies. Délai de 20 secondes entre deux actions.":"Délai : "+(role.role==="Death Note"?"90 secondes.":(game.settings?.killCooldownSeconds??25)+" secondes."))+'</p>':'')+(role.team==="evil"&&game.status==="playing"?'<h3>💥 SABOTAGES</h3>'+[["electricite","⚡ Panne électrique"],["reacteur","☢️ Réacteur critique"],["portes","🚪 Verrouiller les portes"],["communications","📡 Brouiller les communications"],["cantine","🍽️ Saboter la cantine"],["oxygene","🫧 Couper l'oxygène"]].map(([type,label])=>'<button class="action-button danger" data-game-sabotage="'+type+'" '+(game.sabotage||(game.sabotageCooldownEndsAt||0)>Date.now()?"disabled":"")+'>'+label+'</button>').join("")+((game.sabotageCooldownEndsAt||0)>Date.now()?'<p class="notice-box">Sabotage en recharge…</p>':""):'')+(game.sabotage&&role.team!=="evil"?'<h3>🔧 RÉPARATION</h3>'+(game.sabotage.type==="portes"?'<p class="notice-box">🚪 Les portes se rouvrent toutes seules.</p>':(game.sabotage.points||[]).map(pt=>{const me3=game.players.find(pl=>pl.id===state.playerId);const d=me3?Math.round(Math.hypot(pt.x-me3.x,pt.y-me3.y)):999;return '<button class="action-button" data-game-repair="'+escapeHtml(pt.id)+'" '+(d>190?"disabled":"")+'>'+(pt.active?"✅ ":"🔧 ")+escapeHtml(pt.label)+(d>190?" ("+d+"m)":"")+'</button>';}).join("")+(["reacteur","oxygene"].includes(game.sabotage.type)?'<p class="notice-box">⚠️ Il faut activer les 2 points presque en même temps, à deux joueurs ou avec un bot.</p>':"")):'')+((game.articles&&game.articles.length)?'<h3>DERNIERS SCOOPS</h3>'+game.articles.map(a=>'<p class="notice-box">📰 '+escapeHtml(a.text)+'</p>').join(''):'')+(game.bodies.length?'<h3>ALERTES</h3>'+game.bodies.filter(b=>!b.reported).map(b=>'<button class="action-button muted" data-game-report="'+escapeHtml(b.id)+'">SIGNALER UN CORPS</button>').join(''):'')+'<p class="notice-box">'+(state.settings.controls==="arrows"?"Flèches pour bouger":"Joystick pour bouger")+' · ✋ pour les tâches · 🚨 pour signaler un corps.</p><button class="action-button muted" data-action="leave-room">QUITTER LA PARTIE</button></div></div>';const meGhost=game.players.find(pl=>pl.id===state.playerId);
 if(meGhost&&!meGhost.alive&&game.status==="playing"){
  const stage=document.querySelector('.live-stage');
  if(stage&&!stage.querySelector('.ghost-banner'))stage.insertAdjacentHTML('beforeend','<div class="ghost-banner">👻 TU ES UN FANTÔME — termine tes tâches pour aider ton équipe. Les vivants ne te voient pas.</div>');
  document.querySelectorAll('.live-actions [data-game-power],[data-game-kill],[data-game-sabotage],[data-game-repair],[data-game-report],[data-game-emergency]').forEach(b=>b.remove());
  const hudRole=document.querySelector('.live-role-chip b');if(hudRole)hudRole.textContent='👻 FANTÔME · '+role.role;
 }
 if(state.spectator||!game.yourRole){const c=document.querySelector('.live-controls');if(c)c.innerHTML='<span>👀 MODE SPECTATEUR — lecture seule</span>';document.querySelectorAll('.live-actions button:not([data-action="leave-room"])').forEach(b=>b.remove());const roleEl=document.querySelector('.live-role-chip b');if(roleEl)roleEl.textContent='TU REGARDES LA PARTIE';}
 const meNow=game.players.find(pl=>pl.id===state.playerId);document.querySelectorAll('[data-game-task]').forEach(btn=>{const t=(game.yourTasks||[]).find(x=>x.id===btn.dataset.gameTask);if(t&&meNow&&typeof t.x==='number'&&!t.completed){const d=Math.round(Math.hypot(t.x-meNow.x,t.y-meNow.y));btn.textContent=d<=190?'TERMINER ✓':'VA À LA TÂCHE ('+d+'m)';btn.disabled=d>190;}});
 gameRenderCanvas=document.querySelector("#game-world");gameRenderContext=gameRenderCanvas.getContext("2d");if(state.renderedGameId!==game.id){gameVisualPlayers.clear();state.renderedGameId=game.id;gameCamera=null;}state.liveSignature=liveGameSignature(game);if(state.enteredGameId!==game.id){state.enteredGameId=game.id;let count=3;const countEl=document.querySelector("#game-start-count"),boxEl=document.querySelector("#game-start-countdown");if(boxEl){sfx("countdown");vibrate(35);const tick=setInterval(()=>{count--;if(!boxEl.isConnected){clearInterval(tick);return;}if(count<=0){clearInterval(tick);sfx("countdown-go");vibrate([45,35,90]);boxEl.remove();return;}if(countEl)countEl.textContent=String(count);sfx("countdown");vibrate(35);},700);}}paintSkinPreviews(view);refreshMeeting(game);startMeetingClock();startGameClock();setMusicTrack(game.status==="finished"?(game.yourRole&&((game.winner==="good"&&game.yourRole.team==="good")||(game.winner==="evil"&&game.yourRole.team==="evil")||(game.winner==="neutral"&&game.yourRole.team==="neutral"))?"victory":state.spectator||!game.yourRole?"victory":"defeat"):game.meeting?"meeting":"game");fitMeetingPanel();const chatBox=document.querySelector('#chat-messages');if(chatBox)chatBox.scrollTop=chatBox.scrollHeight;const alertBox=document.querySelector("#meeting-alert");if(alertBox)setTimeout(()=>alertBox.remove(),3200);const resultBox=document.querySelector("#meeting-result");if(resultBox)setTimeout(()=>{if(resultBox.isConnected){state.seenResultId=game.lastMeetingResult?.id;resultBox.remove();}},14000);restoreJoystickKnob();refreshArrowButtons();if(gameRenderFrame)cancelAnimationFrame(gameRenderFrame);gameRenderFrame=requestAnimationFrame(drawOnlineWorld);if(state.room&&state.playerToken){const url="/api/rooms/"+state.room.code+"/stream?playerId="+encodeURIComponent(state.playerId)+"&playerToken="+encodeURIComponent(state.playerToken);state.liveStream=new EventSource(url);state.liveStream.addEventListener("game",()=>loadLiveGame());state.liveStream.addEventListener("room",event=>{try{const data=JSON.parse(event.data);if(data.room&&state.room?.code===data.room.code&&data.room.status==="waiting"){state.game=null;state.enteredGameId=null;lobbyScreen(data.room);}}catch{}});}}
let gameMoveInFlight=false,gameMovePending=null;
async function gameMoveVector(dx,dy,speedScale=1){if(state.game?.meeting)return;/* Réunion : bloqué sur le chat, aucun déplacement. */
 if(gameMoveInFlight){gameMovePending=[dx,dy,speedScale];return;}
 const pl=state.game?.players.find(item=>item.id===state.playerId);if(!pl)return;
 const sprinting=speedScale>0.92&&pl.alive&&(state.sprintStamina??100)>4;
 if(sprinting){state.sprintStamina=Math.max(0,(state.sprintStamina??100)-7);if(Date.now()-(state.lastSprintSoundAt||0)>700){state.lastSprintSoundAt=Date.now();sfx("sprint");}}
 const step=Math.max(6,Math.round(16*(state.settings.sensitivity||1)*(state.game?.settings?.playerSpeed||1)*Math.min(1,Math.max(.3,speedScale))*(sprinting?1.55:1))),len=Math.hypot(dx,dy)||1;
 const nowStep=Date.now();if(nowStep-(state.lastStepSoundAt||0)>300){state.lastStepSoundAt=nowStep;sfx(pl.alive?"step":"ghost-step");}
 gameMoveInFlight=true;
 try{await gameAction("move",{x:Math.max(0,Math.min(1000,Math.round(pl.x+dx/len*step))),y:Math.max(0,Math.min(700,Math.round(pl.y+dy/len*step)))});}
 finally{gameMoveInFlight=false;if(gameMovePending){const next=gameMovePending;gameMovePending=null;gameMoveVector(next[0],next[1],next[2]);}}
}
function gameMove(direction){const delta={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]}[direction];if(delta)gameMoveVector(delta[0],delta[1]);}
/* Joystick virtuel tactile (en plus des flèches et du clavier). */
let joystickVector=null,joystickTimer=null,joystickPointer=null,joystickCenter=null,joystickKnobOffset=null;
function restoreJoystickKnob(){const knob=document.querySelector("#joystick-knob");if(knob&&joystickKnobOffset)knob.style.transform="translate(calc(-50% + "+joystickKnobOffset[0]+"px),calc(-50% + "+joystickKnobOffset[1]+"px))";}
function stopJoystick(){joystickVector=null;joystickPointer=null;joystickCenter=null;joystickKnobOffset=null;gameMovePending=null;clearInterval(joystickTimer);joystickTimer=null;const knob=document.querySelector("#joystick-knob");if(knob)knob.style.transform="translate(-50%,-50%)";}
function updateJoystick(e){if(!joystickCenter)return;let dx=e.clientX-joystickCenter.x,dy=e.clientY-joystickCenter.y;const len=Math.hypot(dx,dy),max=joystickCenter.max;if(len>max){dx=dx/len*max;dy=dy/len*max;}joystickKnobOffset=[dx,dy];restoreJoystickKnob();joystickVector=len>10?[dx,dy,Math.min(1,len/max)]:null;}
document.addEventListener("pointerdown",event=>{
 const joy=event.target.closest("#joystick");if(!joy||state.spectator)return;
 event.preventDefault();joystickPointer=event.pointerId;const r=joy.getBoundingClientRect();joystickCenter={x:r.left+r.width/2,y:r.top+r.height/2,max:r.width/2-8};
 updateJoystick(event);clearInterval(joystickTimer);
 joystickTimer=setInterval(()=>{if(joystickVector)gameMoveVector(joystickVector[0],joystickVector[1],joystickVector[2]);},100);
 if(joystickVector)gameMoveVector(joystickVector[0],joystickVector[1],joystickVector[2]);
});
document.addEventListener("pointermove",event=>{if(joystickPointer!==null&&event.pointerId===joystickPointer)updateJoystick(event);});
document.addEventListener("pointerup",event=>{if(event.pointerId===joystickPointer)stopJoystick();});
document.addEventListener("pointercancel",event=>{if(event.pointerId===joystickPointer)stopJoystick();});
window.addEventListener("blur",stopJoystick);
/* Plein écran + fermeture de l'écran de rôle. */
async function toggleFullscreen(){
 try{
  if(document.fullscreenElement){await document.exitFullscreen();return;}
  const el=document.querySelector(".game-shell")||document.documentElement;
  if(el.requestFullscreen){await el.requestFullscreen();notify("Plein écran activé !");}
  else notify("Sur iPhone : Partager → « Sur l'écran d'accueil », puis ouvre le jeu depuis l'icône pour le vrai plein écran sans la barre du lien.");
 }catch{notify("Sur iPhone : Partager → « Sur l'écran d'accueil », puis ouvre le jeu depuis l'icône pour le vrai plein écran sans la barre du lien.");}
}
document.addEventListener("click",event=>{
 if(event.target.closest('[data-action="toggle-actions"]')){document.body.classList.toggle("ck-actions-open");return;}
 if(event.target.closest('[data-action="toggle-minimap"]')){document.body.classList.toggle("ck-map-open");return;}
 if(event.target.closest('[data-action="fullscreen"]')){toggleFullscreen();return;}
 if(event.target.closest('[data-action="close-role"]')){document.querySelector("#role-reveal")?.remove();return;}
 if(event.target.closest('[data-action="close-result"]')){state.seenResultId=state.game?.lastMeetingResult?.id;document.querySelector("#meeting-result")?.remove();return;}
 const ventBtn=event.target.closest("[data-vent-action]");
 if(ventBtn){sfx("vent");gameAction("vent",{action:ventBtn.dataset.ventAction,targetVentId:ventBtn.dataset.ventTarget||undefined});return;}
 const consoleBtn=event.target.closest("[data-game-console]");
  if(consoleBtn){sfx("power");gameAction("console",{kind:consoleBtn.dataset.gameConsole});return;}
  const emergencyBtn=event.target.closest("[data-game-emergency]");
 if(emergencyBtn){if(confirm("Appeler une réunion d’urgence ?"))gameAction("emergency");return;}
 const quickBtn=event.target.closest("[data-quick-chat]");
 if(quickBtn){gameAction("chat",{text:quickBtn.dataset.quickChat});return;}
 const selectBtn=event.target.closest("[data-vote-select]");
 if(selectBtn&&!selectBtn.disabled){
  state.pendingVote=selectBtn.dataset.voteSelect;sfx("vote-select");
  document.querySelectorAll("[data-vote-select]").forEach(b=>b.classList.toggle("selected",b===selectBtn));
  const box=document.querySelector("#vote-confirm");
  const name=state.pendingVote==="skip"?"passer ton vote":("voter contre "+(state.game?.players.find(pl=>pl.id===state.pendingVote)?.nickname||"?"));
  if(box){box.hidden=false;box.innerHTML='<span>Tu veux '+escapeHtml(name)+' ?</span><button type="button" class="action-button danger" data-vote-confirm="1">🗳️ CONFIRMER</button><button type="button" class="action-button muted" data-vote-cancel="1">ANNULER</button>';}
  return;}
 if(event.target.closest("[data-vote-cancel]")){state.pendingVote=null;
  document.querySelectorAll("[data-vote-select]").forEach(b=>b.classList.remove("selected"));
  const box=document.querySelector("#vote-confirm");if(box)box.hidden=true;return;}
 if(event.target.closest("[data-vote-confirm]")&&state.pendingVote){
  const target=state.pendingVote;state.pendingVote=null;sfx("vote");vibrate(35);gameAction("vote",{targetId:target});return;}
});
document.addEventListener("input",event=>{
 if(event.target.id==="meeting-chat-input")state.meetingDraft=event.target.value;if(event.target.id==="lobby-chat-input")state.lobbyDraft=event.target.value;
});
async function gameAction(action,payload={}){if(!state.room||!state.playerToken)return;try{const data=await api("/api/rooms/"+state.room.code+"/game/"+action,{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,...payload})});noteGameEffects(state.game,data.game);
 if(action==="kill")sfx("kill");else if(action==="report")sfx("report");else if(action==="emergency")sfx("emergency");
 else if(action==="sabotage")sfx(payload.type==="portes"?"door":"sabotage");else if(action==="repair")sfx("repair");
 else if(action==="vent")sfx("vent");else if(action==="power")sfx("power");
 if(action==="move"){state.game=data.game;return data;}if(action==="chat"){state.game=data.game;state.meetingDraft="";const input=document.querySelector("#meeting-chat-input");if(input)input.value="";refreshMeeting(data.game);return;}if(action==="kill"&&data.result?.sheriffMistake){notify("Tu as visé un innocent : le Shérif est éliminé.");}else if(action==="power"&&data.result?.type==="inspect"){notify("Résultat : "+data.result.target+" appartient à "+(data.result.team==="good"?"l’équipe des gentils":data.result.team==="evil"?"l’équipe des méchants":"l’équipe neutre")+".");}else if(action==="power"&&data.result?.type==="protect"){notify(data.result.target+" est protégé pendant 20 secondes.");}else if(action==="power"&&data.result?.type==="diagnostic"){notify("Diagnostic de "+data.result.target+" : "+data.result.activity.join(", ")+".");}else if(action==="power"&&data.result?.type==="hologram"){notify("Projection holographique créée !");}else if(action==="power"&&data.result?.type==="arrow"){if(confirm("La flèche désigne "+data.result.target+". Veux-tu tirer ?")){await gameAction("kill",{targetId:data.result.targetId});return;}notify("Tu as choisi de ne pas tirer.");}else if(action==="power"&&data.result?.type==="vent"){notify("Passage technique utilisé.");}else if(action==="power"&&data.result?.type==="trace"){notify("Dernière trace de "+data.result.target+" : "+Math.round(data.result.lastPosition.x)+", "+Math.round(data.result.lastPosition.y)+".");}else if(action==="power"&&data.result?.type==="disguise"){notify("Métamorphose activée pour 15 secondes.");}else if(action==="power"&&data.result?.type==="vanish"){notify("Tu es invisible pendant 8 secondes.");}else if(action==="power"&&data.result?.type==="guess"){notify(data.result.correct?"Bonne réponse ! La cible est éliminée.":"Mauvaise réponse. Erreurs restantes : "+data.result.remainingMistakes+".");}else if(action==="power"&&data.result?.type==="audit"){notify("Audit de "+data.result.target+" : "+data.result.tasksCompleted+" / "+data.result.tasksTotal+" tâches terminées"+(data.result.recentTask?", dont une à l’instant.":"."));}else if(action==="power"&&data.result?.type==="scoop"){notify(data.result.article);}else if(action==="power"&&data.result?.type==="forge"){notify("Fausse preuve posée sur "+data.result.target+" pour 30 secondes.");}else if(action==="power"&&data.result?.type==="steal"){notify("Pouvoir copié : "+data.result.stolenRole+" pendant 30 secondes.");}else if(action==="kill"&&data.result?.pelicanLife){notify("Le Pélican a perdu une vie.");}renderOnlineGame(data.game);}catch(error){if(action==="move"&&/trop rapide/.test(error.message))return;if(action==="move"&&/obstacle/.test(error.message)){const t=Date.now();if(t-(gameAction.lastObstacleToast||0)<6000)return;gameAction.lastObstacleToast=t;}notify(error.message);return null;}}


/* ---- Mini-jeux de tâches : la tâche ne se valide que si le mini-jeu est réussi ---- */
let taskModalState=null;
function closeTaskModal(){
 const el=document.querySelector("#task-modal");if(el)el.remove();
 if(taskModalState?.timer)clearInterval(taskModalState.timer);
 taskModalState=null;
}
async function submitTaskProof(proof){
 if(!taskModalState)return;
 const {taskId,attemptId}=taskModalState;
 const data=await gameAction("task",{taskId,proof:{...proof,attemptId}});
 if(data){closeTaskModal();notify(data.result?.partial?"🔧 Étape "+data.result.stage+"/"+data.result.stages+" faite ! Encore une fois au même endroit.":"✅ Tâche terminée !");}
 else sfx("fail");
}
async function openTaskMiniGame(taskId){
 if(taskModalState||!state.room||!state.playerToken)return;
 let started;
 try{
  const data=await api("/api/rooms/"+state.room.code+"/game/task-start",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,taskId})});
  started=data.result;
 }catch(error){notify(error.message);return;}
 sfx("task-open");stopJoystick();releaseGameMove();
 const ch=started.challenge;
 taskModalState={taskId,attemptId:started.attemptId,challenge:ch,progress:[],placements:{},cleaned:{},states:ch.states?[...ch.states]:null,codeInput:"",memoShown:ch.type==="memoire"};
 const overlay=document.createElement("div");
 overlay.id="task-modal";overlay.className="task-modal";overlay.setAttribute("role","dialog");overlay.setAttribute("aria-label",ch.title);
 overlay.innerHTML='<div class="task-card"><div class="task-head"><div><span class="task-kicker">'+escapeHtml(started.room||"TÂCHE")+'</span><h3>'+escapeHtml(ch.title)+'</h3><p>'+escapeHtml(ch.instruction)+'</p></div>'
  +'<button type="button" class="task-close" data-task-close aria-label="Fermer">✕</button></div>'
  +'<div class="task-body" id="task-body"></div>'
  +'<div class="task-progress"><i id="task-progress-bar"></i></div><p class="task-feedback" id="task-feedback"></p></div>';
 document.body.appendChild(overlay);
 overlay.addEventListener("click",event=>{if(event.target===overlay||event.target.closest("[data-task-close]"))closeTaskModal();});
 renderTaskMiniGame();
}
function taskFeedback(text,ok){
 const el=document.querySelector("#task-feedback");if(el){el.textContent=text;el.className="task-feedback "+(ok?"ok":"ko");}
}
function setTaskProgress(ratio){
 const bar=document.querySelector("#task-progress-bar");if(bar)bar.style.width=Math.round(Math.min(1,ratio)*100)+"%";
}
function renderTaskMiniGame(){
 const body=document.querySelector("#task-body");if(!body||!taskModalState)return;
 const ch=taskModalState.challenge;
 if(ch.type==="fils"){
  const colors={rouge:"#e53935",bleu:"#1e88e5",jaune:"#fdd835",vert:"#43a047"};
  body.innerHTML='<div class="wire-order">'+ch.sequence.map((c,i)=>'<span class="wire-chip'+(taskModalState.progress.length>i?" done":"")+'" style="background:'+colors[c]+'">'+c+'</span>').join('<span class="wire-arrow">→</span>')+'</div>'
   +'<div class="wire-grid">'+ch.options.map(c=>'<button type="button" class="wire-btn" data-wire="'+c+'" style="background:'+colors[c]+'">🔌 '+c+'</button>').join("")+'</div>';
  body.querySelectorAll("[data-wire]").forEach(btn=>btn.addEventListener("click",()=>{
    const expected=ch.sequence[taskModalState.progress.length];
    if(btn.dataset.wire!==expected){taskModalState.progress=[];sfx("fail");taskFeedback("Mauvais fil ! On recommence.",false);renderTaskMiniGame();setTaskProgress(0);return;}
    taskModalState.progress.push(btn.dataset.wire);tone(660+taskModalState.progress.length*120,.12);
    setTaskProgress(taskModalState.progress.length/ch.sequence.length);renderTaskMiniGame();
    if(taskModalState.progress.length===ch.sequence.length)submitTaskProof({sequence:[...taskModalState.progress]});
  }));
 }
 else if(ch.type==="jauge"){
  body.innerHTML='<div class="gauge-track"><div class="gauge-zone"></div><div class="gauge-fill" id="gauge-fill"></div></div>'
   +'<button type="button" class="gauge-btn" id="gauge-btn">MAINTIENS…</button><p class="task-hint">Relâche quand la jauge est dans la zone verte.</p>';
  const btn=body.querySelector("#gauge-btn"),fill=body.querySelector("#gauge-fill");
  let startAt=0,raf=0;
  const update=()=>{const held=Date.now()-startAt;fill.style.width=Math.min(100,held/32)+"%";if(held<3400)raf=requestAnimationFrame(update);};
  btn.addEventListener("pointerdown",event=>{event.preventDefault();btn.setPointerCapture?.(event.pointerId);startAt=Date.now();btn.textContent="…RELÂCHE DANS LE VERT !";raf=requestAnimationFrame(update);});
  const release=()=>{if(!startAt)return;cancelAnimationFrame(raf);const heldMs=Date.now()-startAt;startAt=0;btn.textContent="MAINTIENS…";
    if(heldMs>=1500&&heldMs<=3200){setTaskProgress(1);submitTaskProof({heldMs});}
    else{sfx("fail");taskFeedback(heldMs<1500?"Trop tôt ! Maintiens plus longtemps.":"Trop tard ! Relâche plus tôt.",false);fill.style.width="0%";}};
  btn.addEventListener("pointerup",release);btn.addEventListener("pointercancel",release);
 }
 else if(ch.type==="code"){
  body.innerHTML='<div class="code-display" id="code-display">'+escapeHtml(ch.code)+'</div>'
   +'<div class="code-input" id="code-input">'+(taskModalState.codeInput.padEnd(4,"•"))+'</div>'
   +'<div class="code-pad">'+[1,2,3,4,5,6,7,8,9,"⌫",0,"✓"].map(k=>'<button type="button" data-code-key="'+k+'">'+k+'</button>').join("")+'</div>';
  setTimeout(()=>{const d=document.querySelector("#code-display");if(d)d.textContent="••••";},2600);
  body.querySelectorAll("[data-code-key]").forEach(btn=>btn.addEventListener("click",()=>{
    const key=btn.dataset.codeKey;
    if(key==="⌫")taskModalState.codeInput=taskModalState.codeInput.slice(0,-1);
    else if(key==="✓"){submitTaskProof({code:taskModalState.codeInput});return;}
    else if(taskModalState.codeInput.length<4)taskModalState.codeInput+=key;
    tone(520+Number(key||0)*30,.08);
    const input=document.querySelector("#code-input");if(input)input.textContent=taskModalState.codeInput.padEnd(4,"•");
    setTaskProgress(taskModalState.codeInput.length/4);
    if(taskModalState.codeInput.length===4)submitTaskProof({code:taskModalState.codeInput});
  }));
 }
 else if(ch.type==="tri"){
  const binLabel={nourriture:"🍽️ Nourriture",outils:"🧰 Outils"};
  body.innerHTML=ch.items.map(item=>{
    const placed=taskModalState.placements[item.id];
    return '<div class="sort-row"><span>'+escapeHtml(item.label)+'</span><div>'+ch.bins.map(bin=>'<button type="button" class="sort-bin'+(placed===bin?" selected":"")+'" data-sort-item="'+item.id+'" data-sort-bin="'+bin+'">'+binLabel[bin]+'</button>').join("")+'</div></div>';
  }).join("");
  body.querySelectorAll("[data-sort-item]").forEach(btn=>btn.addEventListener("click",()=>{
    taskModalState.placements[btn.dataset.sortItem]=btn.dataset.sortBin;tone(700,.1);
    const done=Object.keys(taskModalState.placements).length;
    setTaskProgress(done/ch.items.length);renderTaskMiniGame();
    if(done===ch.items.length)submitTaskProof({placements:{...taskModalState.placements}});
  }));
 }
 else if(ch.type==="nettoyage"){
  const positions=[[12,18],[68,10],[38,42],[80,58],[18,74]];
  body.innerHTML='<div class="clean-area">'+ch.spots.map((id,i)=>{
    const rubs=taskModalState.cleaned[id]||0;
    return '<button type="button" class="clean-spot" data-clean="'+id+'" style="left:'+positions[i%positions.length][0]+'%;top:'+positions[i%positions.length][1]+'%;opacity:'+(1-rubs*.45)+'">🐾</button>';
  }).join("")+'</div><p class="task-hint">Frotte chaque trace 2 fois.</p>';
  body.querySelectorAll("[data-clean]").forEach(btn=>btn.addEventListener("click",()=>{
    const id=btn.dataset.clean;taskModalState.cleaned[id]=(taskModalState.cleaned[id]||0)+1;tone(480+Math.random()*200,.08,"triangle",.04);
    const done=ch.spots.filter(spot=>(taskModalState.cleaned[spot]||0)>=2);
    setTaskProgress(done.length/ch.spots.length);renderTaskMiniGame();
    if(done.length===ch.spots.length)submitTaskProof({cleaned:done});
  }));
 }
 else if(ch.type==="memoire"){
  const colors={rouge:"#e53935",bleu:"#1e88e5",jaune:"#fdd835",vert:"#43a047",violet:"#8e24aa"};
  const shown=taskModalState.memoShown;
  body.innerHTML='<div class="wire-order">'+ch.sequence.map((c,i)=>'<span class="wire-chip'+(taskModalState.progress.length>i?" done":"")+'" style="background:'+(shown?colors[c]:"#37474f")+'">'+(shown?"🐾":"?")+'</span>').join('<span class="wire-arrow">→</span>')+'</div>'
   +(shown?'<p class="task-hint">Mémorise la suite…</p>':'<div class="wire-grid">'+ch.options.map(c=>'<button type="button" class="wire-btn" data-memo="'+c+'" style="background:'+colors[c]+'">🐾 '+c+'</button>').join("")+'</div>');
  if(shown){setTimeout(()=>{if(taskModalState&&taskModalState.challenge.type==="memoire"){taskModalState.memoShown=false;renderTaskMiniGame();}},2600);return;}
  body.querySelectorAll("[data-memo]").forEach(btn=>btn.addEventListener("click",()=>{
    const expected=ch.sequence[taskModalState.progress.length];
    if(btn.dataset.memo!==expected){taskModalState.progress=[];taskModalState.memoShown=true;sfx("fail");taskFeedback("Raté ! Regarde encore la suite.",false);renderTaskMiniGame();setTaskProgress(0);return;}
    taskModalState.progress.push(btn.dataset.memo);tone(600+taskModalState.progress.length*110,.12);
    setTaskProgress(taskModalState.progress.length/ch.sequence.length);renderTaskMiniGame();
    if(taskModalState.progress.length===ch.sequence.length)submitTaskProof({sequence:[...taskModalState.progress]});
  }));
 }
 else if(ch.type==="scan"){
  body.innerHTML='<div class="scan-pad" id="scan-pad">🐾<span id="scan-label">MAINTIENS TA PATTE ICI</span></div><div class="gauge-track"><div class="gauge-fill scan-fill" id="scan-fill"></div></div>';
  const pad=body.querySelector("#scan-pad"),fill=body.querySelector("#scan-fill"),label=body.querySelector("#scan-label");
  let startAt=0,raf=0;
  const update=()=>{const held=Date.now()-startAt;fill.style.width=Math.min(100,held/24)+"%";label.textContent="SCAN EN COURS… "+Math.min(100,Math.round(held/24))+"%";if(held<4400)raf=requestAnimationFrame(update);};
  pad.addEventListener("pointerdown",event=>{event.preventDefault();pad.setPointerCapture?.(event.pointerId);pad.classList.add("scanning");startAt=Date.now();raf=requestAnimationFrame(update);});
  const release=()=>{if(!startAt)return;cancelAnimationFrame(raf);pad.classList.remove("scanning");const heldMs=Date.now()-startAt;startAt=0;
    if(heldMs>=2100&&heldMs<=4200){setTaskProgress(1);submitTaskProof({heldMs});}
    else{sfx("fail");taskFeedback(heldMs<2100?"Scan interrompu trop tôt !":"Scan trop long, relâche à la fin !",false);fill.style.width="0%";label.textContent="MAINTIENS TA PATTE ICI";}};
  pad.addEventListener("pointerup",release);pad.addEventListener("pointercancel",release);
 }
 else if(ch.type==="antenne"){
  body.innerHTML='<div class="antenna-track"><div class="antenna-zone" style="left:'+Math.max(0,ch.target-9)+'%;width:18%"></div><div class="antenna-needle" id="antenna-needle"></div></div>'
   +'<button type="button" class="gauge-btn" id="antenna-stop">STOP !</button><p class="task-hint">Arrête l\'aiguille dans la zone verte.</p>';
  const needle=body.querySelector("#antenna-needle");
  let pos=0,dir=1,raf=0;const startedAt=Date.now();
  const swing=()=>{pos+=dir*1.7;if(pos>=100){pos=100;dir=-1;}if(pos<=0){pos=0;dir=1;}needle.style.left=pos+"%";raf=requestAnimationFrame(swing);};
  raf=requestAnimationFrame(swing);
  body.querySelector("#antenna-stop").addEventListener("click",()=>{
    cancelAnimationFrame(raf);const value=Math.round(pos);
    if(Math.abs(value-ch.target)<=9){setTaskProgress(1);tone(1047,.25);submitTaskProof({value});}
    else{sfx("fail");taskFeedback("À côté ! L'aiguille repart…",false);pos=0;dir=1;raf=requestAnimationFrame(swing);}
  });
 }
 else{ // interrupteurs
  body.innerHTML='<div class="switch-grid">'+taskModalState.states.map((on,i)=>
    '<button type="button" class="switch-btn'+(on?" on":"")+'" data-switch="'+i+'" aria-pressed="'+on+'"><span class="switch-track"><span class="switch-knob"></span></span>'+(on?"💡 ALLUMÉ":"🌑 ÉTEINT")+'</button>').join("")+'</div>';
  body.querySelectorAll("[data-switch]").forEach(btn=>btn.addEventListener("click",()=>{
    const i=Number(btn.dataset.switch);taskModalState.states[i]=!taskModalState.states[i];
    tone(taskModalState.states[i]?880:440,.1);
    setTaskProgress(taskModalState.states.filter(Boolean).length/taskModalState.states.length);
    renderTaskMiniGame();
    if(taskModalState.states.every(Boolean))submitTaskProof({states:[...taskModalState.states]});
  }));
 }
}

/* Flèches tactiles multi-touch (diagonales) + clavier, même déplacement serveur. */
let heldGameTimer=null,lastGamePointerMove=0;
const heldArrowPointers=new Map(),heldGameKeys=new Set();
function heldMoveVector(){
 let dx=0,dy=0;
 const dirs=new Set([...heldArrowPointers.values(),...heldGameKeys]);
 if(dirs.has("left"))dx-=1;if(dirs.has("right"))dx+=1;
 if(dirs.has("up"))dy-=1;if(dirs.has("down"))dy+=1;
 return [dx,dy];
}
function refreshArrowButtons(){
 const dirs=new Set(heldArrowPointers.values());
 document.querySelectorAll(".arrow-btn").forEach(btn=>btn.classList.toggle("active",dirs.has(btn.dataset.gameMove)));
}
function updateHeldMove(){
 const [dx,dy]=heldMoveVector();
 clearInterval(heldGameTimer);heldGameTimer=null;
 if(!dx&&!dy){gameMovePending=null;return;}
 lastGamePointerMove=Date.now();gameMoveVector(dx,dy);
 heldGameTimer=setInterval(()=>{const [vx,vy]=heldMoveVector();if(vx||vy){lastGamePointerMove=Date.now();gameMoveVector(vx,vy);}},110);
}
function releaseGameMove(){heldArrowPointers.clear();heldGameKeys.clear();gameMovePending=null;clearInterval(heldGameTimer);heldGameTimer=null;refreshArrowButtons();}
document.addEventListener("pointerdown",event=>{const button=event.target.closest(".arrow-pad [data-game-move]");if(!button||!gameRenderCanvas||state.spectator)return;event.preventDefault();try{button.setPointerCapture(event.pointerId);}catch{}heldArrowPointers.set(event.pointerId,button.dataset.gameMove);refreshArrowButtons();updateHeldMove();});
function releaseArrowPointer(event){if(!heldArrowPointers.has(event.pointerId))return;heldArrowPointers.delete(event.pointerId);refreshArrowButtons();updateHeldMove();}
document.addEventListener("pointerup",releaseArrowPointer);document.addEventListener("pointercancel",releaseArrowPointer);window.addEventListener("blur",releaseGameMove);

const TRAINING_WORLD={width:1800,height:1200};
const trainingObstacles=[{x:110,y:100,w:420,h:250,label:"BÂTIMENT A"},{x:1270,y:100,w:420,h:250,label:"BÂTIMENT B"},{x:110,y:850,w:420,h:250,label:"BÂTIMENT C"},{x:1270,y:850,w:420,h:250,label:"BÂTIMENT D"},{x:790,y:450,w:220,h:150,label:"FONT AINE"}];
let trainingCanvas=null,trainingCtx=null,trainingFrame=0,trainingKeys=new Set(),trainingPlayer={x:900,y:600},trainingTime=0;
const trainingTasks=[{id:"cour",name:"Ramasser les feuilles",x:600,y:600,done:false},{id:"fontaine",name:"Réparer la fontaine",x:1180,y:600,done:false},{id:"panneau",name:"Inspecter le panneau",x:900,y:300,done:false}];
function trainingScreen(){setMusicTrack("game");setScreen("play","Entraînement","CAT KILLEUR / COUR DE L'ÉCOLE");view.innerHTML=`<div class="training-shell"><div class="training-hud"><b>ZONE TEST · ÉCOLE ABANDONNÉE</b><span id="training-coords">X 900 · Y 600</span><span id="training-speed">MARCHE</span><span id="training-task-count">OBJECTIFS 0/3</span></div><canvas id="training-canvas" width="1000" height="620" aria-label="Cour de l'école vue de dessus"></canvas><div class="training-controls"><button data-move="up">▲</button><div><button data-move="left">◀</button><button data-move="down">▼</button><button data-move="right">▶</button></div><button data-action="interact-training" class="action-button">INTERAGIR · E</button><button data-action="stop-training" class="action-button muted">QUITTER</button></div><p id="training-nearby" class="training-help">Approche-toi d’un objectif et appuie sur E ou INTERAGIR. Flèches ou ZQSD pour bouger.</p></div>`;trainingCanvas=document.querySelector("#training-canvas");trainingCtx=trainingCanvas.getContext("2d");trainingKeys.clear();trainingTasks.forEach(task=>task.done=false);trainingTime=0;trainingFrame=requestAnimationFrame(drawTraining);}
function blocked(x,y){const r=18;return x-r<28||y-r<28||x+r>1772||y+r>1172||trainingObstacles.some(o=>x+r>o.x&&x-r<o.x+o.w&&y+r>o.y&&y-r<o.y+o.h);}
function drawTraining(t){if(!trainingCanvas)return;const ctx=trainingCtx,dt=Math.min((t-trainingTime)/16.67||1,2);trainingTime=t;const running=trainingKeys.has("run"),speed=(running?5:3)*dt;let dx=0,dy=0;if(trainingKeys.has("up"))dy-=speed;if(trainingKeys.has("down"))dy+=speed;if(trainingKeys.has("left"))dx-=speed;if(trainingKeys.has("right"))dx+=speed;if(dx&&dy){dx*=.707;dy*=.707;}if(!blocked(trainingPlayer.x+dx,trainingPlayer.y))trainingPlayer.x+=dx;if(!blocked(trainingPlayer.x,trainingPlayer.y+dy))trainingPlayer.y+=dy;
const cw=trainingCanvas.width,ch=trainingCanvas.height,cameraX=Math.max(0,Math.min(1800-cw,trainingPlayer.x-cw/2)),cameraY=Math.max(0,Math.min(1200-ch,trainingPlayer.y-ch/2));ctx.clearRect(0,0,cw,ch);ctx.save();ctx.translate(-cameraX,-cameraY);
ctx.fillStyle="#315b4b";ctx.fillRect(0,0,1800,1200);ctx.fillStyle="#3c7057";for(let x=45;x<1800;x+=90)for(let y=45;y<1200;y+=90){ctx.beginPath();ctx.arc(x,y,2,0,Math.PI*2);ctx.fill();}
ctx.fillStyle="#b6a17c";ctx.fillRect(0,535,1800,130);ctx.fillRect(835,0,130,1200);ctx.fillStyle="#c8b58f";ctx.fillRect(0,585,1800,30);ctx.fillRect(885,0,30,1200);
for(const o of trainingObstacles){if(o.label==="FONT AINE"){ctx.fillStyle="#8b9b8c";ctx.fillRect(o.x,o.y,o.w,o.h);ctx.fillStyle="#4a9eb0";ctx.beginPath();ctx.ellipse(o.x+o.w/2,o.y+o.h/2,o.w*.38,o.h*.35,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#d4e9e9";ctx.beginPath();ctx.arc(o.x+o.w/2,o.y+o.h/2,18,0,Math.PI*2);ctx.fill();}else{ctx.fillStyle="#203b37";ctx.fillRect(o.x,o.y,o.w,o.h);ctx.fillStyle="#718f7e";ctx.fillRect(o.x+13,o.y+13,o.w-26,o.h-26);ctx.fillStyle="#18312e";ctx.fillRect(o.x+27,o.y+27,o.w-54,o.h-54);ctx.fillStyle="#d9e8dd";ctx.font="bold 18px system-ui";ctx.textAlign="center";ctx.fillText(o.label,o.x+o.w/2,o.y+o.h/2);}}
ctx.fillStyle="#4a9eb0";ctx.beginPath();ctx.ellipse(900,525,75,48,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#d4e9e9";ctx.beginPath();ctx.arc(900,525,15,0,Math.PI*2);ctx.fill();
ctx.fillStyle="#6f9c73";for(const [x,y] of [[620,420],[1160,420],[620,760],[1160,760],[720,190],[1080,190],[720,1010],[1080,1010],[350,700],[1450,700]]){ctx.beginPath();ctx.arc(x,y,22,0,Math.PI*2);ctx.fill();ctx.fillStyle="#8ab47e";ctx.beginPath();ctx.arc(x-5,y-7,8,0,Math.PI*2);ctx.fill();ctx.fillStyle="#6f9c73";}
for(const task of trainingTasks){ctx.save();ctx.globalAlpha=task.done?.35:1;ctx.fillStyle=task.done?"#a8b7ae":"#f2c66d";ctx.strokeStyle="#173a32";ctx.lineWidth=5;ctx.beginPath();ctx.arc(task.x,task.y,22,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#173a32";ctx.font="bold 18px system-ui";ctx.textAlign="center";ctx.fillText(task.done?"✓":"!",task.x,task.y+6);ctx.restore();}
ctx.fillStyle="#e5d5ad";ctx.font="bold 16px system-ui";ctx.textAlign="center";ctx.fillText("COUR CENTRALE",900,500);ctx.fillText("CAT AND COW · CAMPUS",900,710);
ctx.save();ctx.translate(trainingPlayer.x,trainingPlayer.y);ctx.fillStyle="#0008";ctx.beginPath();ctx.ellipse(0,20,24,9,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#26cbb2";ctx.strokeStyle="#d9fff4";ctx.lineWidth=4;ctx.beginPath();ctx.roundRect(-17,-18,34,40,13);ctx.fill();ctx.stroke();ctx.fillStyle="#163b38";ctx.beginPath();ctx.roundRect(-12,-10,24,12,6);ctx.fill();ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(-5,-5,2.4,0,Math.PI*2);ctx.arc(5,-5,2.4,0,Math.PI*2);ctx.fill();ctx.restore();ctx.restore();
const label=document.querySelector("#training-coords"),speedLabel=document.querySelector("#training-speed"),countLabel=document.querySelector("#training-task-count"),nearbyLabel=document.querySelector("#training-nearby");if(label)label.textContent="X "+Math.round(trainingPlayer.x)+" · Y "+Math.round(trainingPlayer.y);if(speedLabel)speedLabel.textContent=running?"COURSE":"MARCHE";const done=trainingTasks.filter(task=>task.done).length;if(countLabel)countLabel.textContent="OBJECTIFS "+done+"/3";const nearby=trainingTasks.find(task=>!task.done&&Math.hypot(task.x-trainingPlayer.x,task.y-trainingPlayer.y)<78);if(nearbyLabel)nearbyLabel.textContent=nearby?"Objectif proche : "+nearby.name+" — appuie sur E.":done===3?"Tous les objectifs de démonstration sont terminés !":"Cherche les marqueurs dorés dans la cour.";trainingFrame=requestAnimationFrame(drawTraining);}
function interactTraining(){if(!trainingCanvas)return;const task=trainingTasks.find(item=>!item.done&&Math.hypot(item.x-trainingPlayer.x,item.y-trainingPlayer.y)<78);if(!task){notify("Approche-toi d’un marqueur doré.");return;}task.done=true;notify("Objectif terminé : "+task.name);}
function stopTraining(){cancelAnimationFrame(trainingFrame);trainingFrame=0;trainingCanvas=null;trainingCtx=null;trainingKeys.clear();playScreen();}
const movementMap={"arrowup":"up","z":"up","w":"up","arrowdown":"down","s":"down","arrowleft":"left","q":"left","a":"left","arrowright":"right","d":"right"};
document.addEventListener("keydown",e=>{const key=e.key.toLowerCase(),direction=movementMap[key];if((direction||key===" "||key==="e")&&trainingCanvas){e.preventDefault();if(key==="e"){interactTraining();return;}trainingKeys.add(direction||"run");}});
document.addEventListener("keyup",e=>{const key=e.key.toLowerCase(),direction=movementMap[key];if(direction||key===" ")trainingKeys.delete(direction||"run");});
document.addEventListener("pointerdown",e=>{const button=e.target.closest("[data-move]");if(button&&trainingCanvas){trainingKeys.add(button.dataset.move);button.setPointerCapture(e.pointerId);}});
function releaseTrainingPointer(e){const button=e.target.closest?.("[data-move]");if(button)trainingKeys.delete(button.dataset.move);else trainingKeys.clear();}document.addEventListener("pointerup",releaseTrainingPointer);document.addEventListener("pointercancel",releaseTrainingPointer);window.addEventListener("blur",()=>trainingKeys.clear());
async function createRoom(form){const values=Object.fromEntries(new FormData(form));try{const data=await api("/api/rooms",{method:"POST",body:JSON.stringify(values)});state.nickname=values.nickname.trim();state.playerId=data.playerId;state.playerToken=data.playerToken;sessionStorage.setItem("ck-player-id",state.playerId);sessionStorage.setItem("ck-player-token",state.playerToken);sessionStorage.setItem("ck-room-code",data.room.code);localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;lobbyScreen(data.room);}catch(error){notify(error.message);}}
async function joinRoom(form){const values=Object.fromEntries(new FormData(form)),code=String(values.code||"").trim().toUpperCase();try{const data=await api("/api/rooms/"+encodeURIComponent(code)+"/join",{method:"POST",body:JSON.stringify({nickname:values.nickname})});state.nickname=values.nickname.trim();state.playerId=data.playerId;state.playerToken=data.playerToken;sessionStorage.setItem("ck-player-id",state.playerId);sessionStorage.setItem("ck-player-token",state.playerToken);sessionStorage.setItem("ck-room-code",data.room.code);localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;lobbyScreen(data.room);}catch(error){notify(error.message);}}
async function leaveRoom(){if(!state.room||!state.playerId){await onlineScreen();return;}const code=state.room.code;try{await api("/api/rooms/"+code+"/leave",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken})});state.room=null;state.game=null;state.enteredGameId=null;state.liveSignature=null;state.spectator=false;state.playerId=null;state.playerToken=null;sessionStorage.removeItem("ck-player-id");sessionStorage.removeItem("ck-player-token");sessionStorage.removeItem("ck-room-code");await onlineScreen();notify("Tu as quitté le salon.");}catch(error){notify(error.message);}}
async function toggleReady(){if(!state.room||!state.playerId)return;try{const current=state.room.players.find(player=>player.id===state.playerId);const data=await api("/api/rooms/"+state.room.code+"/ready",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,ready:!current?.ready})});lobbyScreen(data.room);}catch(error){notify(error.message);}}
async function refreshLobby(){if(!state.room)return;try{const data=await api("/api/rooms/"+state.room.code);lobbyScreen(data.room);}catch(error){notify(error.message);}}
async function checkServer(){try{const data=await api("/health");connectionLabel.textContent="SERVEUR CONNECTÉ";if(document.querySelector("#server-state"))document.querySelector("#server-state").textContent="CONNECTÉ";if(data.project!=="CAT KILLEUR")throw new Error("Serveur inattendu");}catch{connectionLabel.textContent="HORS LIGNE";if(document.querySelector("#server-state"))document.querySelector("#server-state").textContent="INDISPONIBLE";}}
// Clavier en partie en ligne (flèches / ZQSD), en plus des boutons tactiles.
document.addEventListener("keydown",e=>{if(!state.game||!document.querySelector("#game-live")||e.target.closest("input,textarea,select"))return;const direction=movementMap[e.key.toLowerCase()];if(!direction)return;e.preventDefault();if(heldGameKeys.has(direction))return;heldGameKeys.add(direction);updateHeldMove();});
document.addEventListener("keyup",e=>{const direction=movementMap[e.key.toLowerCase()];if(!direction)return;heldGameKeys.delete(direction);updateHeldMove();});
document.addEventListener("click",async event=>{const buyIdButton=event.target.closest("[data-buy-id]");if(buyIdButton){try{const data=await api("/api/shop/purchase/"+buyIdButton.dataset.buyId,{method:"POST",body:"{}"});if(state.account)state.account.cataris=data.cataris;sfx("buy");vibrate([35,30,70]);notify("Objet ajouté à ton inventaire !");shopScreen();}catch(error){sfx("fail");notify(error.message);}return;}
const spectateButton=event.target.closest("[data-spectate-code]");if(spectateButton){await spectateRoom(spectateButton.dataset.spectateCode);return;}const claimButton=event.target.closest("[data-claim-level]");if(claimButton){try{const data=await api("/api/pass/claim",{method:"POST",body:JSON.stringify({level:Number(claimButton.dataset.claimLevel),track:claimButton.dataset.claimTrack})});sfx("claim");vibrate([35,30,70]);notify(data.message||"Récompense récupérée !");await passScreen();}catch(error){notify(error.message);}return;}const actionButton=event.target.closest("[data-action],[data-buy-index],[data-equip],[data-kick],[data-game-task],[data-game-power],[data-game-target],[data-game-kill],[data-game-sabotage],[data-game-repair],[data-game-report],[data-game-vote]"),joinButton=event.target.closest("[data-join-code]");if(joinButton){const code=joinButton.dataset.joinCode,nickname=state.nickname==="Invité"?prompt("Ton pseudo pour rejoindre ce salon :"):state.nickname;if(!nickname)return;try{const data=await api("/api/rooms/"+code+"/join",{method:"POST",body:JSON.stringify({nickname})});state.nickname=nickname.trim();state.playerId=data.playerId;state.playerToken=data.playerToken;sessionStorage.setItem("ck-player-id",state.playerId);sessionStorage.setItem("ck-player-token",state.playerToken);sessionStorage.setItem("ck-room-code",data.room.code);localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;lobbyScreen(data.room);}catch(error){notify(error.message);}return;}if(actionButton.dataset.kick){if(!state.room||!state.playerId||!confirm("Retirer ce joueur du salon ?"))return;try{const data=await api("/api/rooms/"+state.room.code+"/kick",{method:"POST",body:JSON.stringify({playerId:state.playerId,playerToken:state.playerToken,targetPlayerId:actionButton.dataset.kick})});notify("Joueur retiré du salon.");lobbyScreen(data.room);}catch(error){notify(error.message);}return;}if(actionButton.dataset.gamePower){const power=actionButton.dataset.gamePower;if(power==="guess"){const guessRole=prompt("Quel rôle penses-tu que ce joueur possède ?\n"+["Équipier","Détective","Médecin","Ingénieur","Juge","Shérif","Scientifique","Protecteur","Infirmier","Inspecteur","Journaliste","Tueur classique","Métamorphe","Ninja","Sniper","Hologramme","Faussaire","Dodo","Pélican","Mentaliste","Death Note","Voleur"].join(", "));if(!guessRole)return;await gameAction("power",{power,targetId:actionButton.dataset.gameTarget,guessRole});}else await gameAction("power",{power,targetId:actionButton.dataset.gameTarget});return;}if(actionButton.dataset.gameKill){await gameAction("kill",{targetId:actionButton.dataset.gameKill});return;}if(actionButton.dataset.gameTask){await openTaskMiniGame(actionButton.dataset.gameTask);return;}if(actionButton.dataset.gameSabotage){await gameAction("sabotage",{type:actionButton.dataset.gameSabotage});return;}if(actionButton.dataset.gameRepair){const data=await gameAction("repair",{pointId:actionButton.dataset.gameRepair});if(data?.result?.partial)notify(data.result.message);return;}if(actionButton.dataset.gameReport){await gameAction("report",{bodyId:actionButton.dataset.gameReport});return;}if(actionButton.dataset.gameVote){await gameAction("vote",{targetId:actionButton.dataset.gameVote});return;}if(actionButton.dataset.buyIndex!==undefined){const index=Number(actionButton.dataset.buyIndex),itemId=shopItemIds[index];if(!state.account){notify("Connecte-toi pour acheter un skin.");return;}try{const data=await api("/api/shop/purchase/"+itemId,{method:"POST",body:"{}"});state.account.cataris=data.cataris;sfx("buy");vibrate([35,30,70]);notify("Objet ajouté à ton inventaire !");shopScreen();}catch(error){sfx("fail");notify(error.message);}return;}if(actionButton.dataset.equip){try{await api("/api/inventory/equip/"+actionButton.dataset.equip,{method:"POST",body:"{}"});sfx("equip");notify("Objet équipé !");}catch(error){notify(error.message);}return;}if(actionButton.dataset.friendId){try{await api("/api/friends/"+actionButton.dataset.friendId,{method:"PATCH",body:JSON.stringify({status:actionButton.dataset.friendStatus})});notify(actionButton.dataset.friendStatus==="accepted"?"Demande acceptée.":"Demande refusée.");await refreshFriends();}catch(error){notify(error.message);}return;}if(!actionButton)return;switch(actionButton.dataset.action){case"home":homeScreen();break;case"play":playScreen();break;case"training":trainingPlayer={x:900,y:600};trainingScreen();break;case"stop-training":stopTraining();break;case"interact-training":interactTraining();break;case"online":await onlineScreen();break;case"create":createScreen();break;case"join":joinScreen();break;case"refresh":await refreshRooms();break;case"refresh-lobby":await refreshLobby();break;case"toggle-ready":await toggleReady();break;case"start-game":await startOnlineGame();break;case"leave-room":await leaveRoom();break;case"copy-code":if(state.room&&navigator.clipboard)navigator.clipboard.writeText(state.room.code).then(()=>notify("Code copié !")).catch(()=>notify("Copie indisponible sur ce navigateur."));else if(state.room)notify("Code du salon : "+state.room.code);break;case"inventory":await inventoryScreen();break;case"shop":shopScreen();break;case"pass":await passScreen();break;case"profile":profileScreen();break;case"admin":await adminScreen();break;case"logout":try{await api("/api/account/logout",{method:"POST",body:"{}"});state.account=null;profileScreen();notify("Déconnexion effectuée.");}catch(error){notify(error.message);}break;case"settings":settingsScreen();break;case"control-mode":setControlMode(actionButton.dataset.controlMode);break;case"leaderboard":await leaderboardScreen();break;case"guest-play":playScreen();notify("Mode invité : choisis un salon, ton pseudo te sera demandé.");break;case"spectate":await spectateRoom();break;case"friends":await friendsScreen();break;case"refresh-friends":await refreshFriends();break;case"friends-old":await friendsScreen();break;}});
document.addEventListener("submit",async event=>{const form=event.target;if(["nickname-form","register-form","login-form","create-form","join-form","friend-request-form","invite-form","meeting-chat-form","lobby-chat-form"].includes(form.id))event.preventDefault();if(form.id==="meeting-chat-form"){const input=form.querySelector("#meeting-chat-input");const text=(input?.value||"").trim();if(text)await gameAction("chat",{text});return;}if(form.id==="lobby-chat-form"){const input=form.querySelector("#lobby-chat-input");const text=(input?.value||"").trim();if(text)await sendLobbyChat(text);return;}if(form.id==="invite-form"){try{const data=await api("/api/rooms/"+state.room.code+"/invite",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(form)))});notify(data.message||"Invitation envoyée !");form.reset();}catch(error){notify(error.message);}return;}if(form.id==="friend-request-form"){try{const data=await api("/api/friends/request",{method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(form)))});notify("Demande envoyée à "+data.sentTo+".");form.reset();await refreshFriends();}catch(error){notify(error.message);}return;}if(form.id==="register-form"){await submitAccountForm(form,"/api/account/register");return;}if(form.id==="login-form"){await submitAccountForm(form,"/api/account/login");return;}if(form.id==="nickname-form"){const next=String(new FormData(form).get("nickname")||"").trim().replace(/\\s+/g," ");if(!next||next.length>18){notify("Le pseudo doit contenir de 1 à 18 caractères.");return;}if(state.account){try{const data=await api("/api/account/username",{method:"PATCH",body:JSON.stringify({username:next})});state.account.username=data.username;if(typeof data.isAdmin==="boolean")state.account.isAdmin=data.isAdmin;state.nickname=data.username;notify("Pseudo modifié et sauvegardé.");}catch(error){if(error.data?.code==="cell_7a3"){state.account=null;cellScreen(error);}else notify(error.message);return;}}else{state.nickname=next;notify("Pseudo invité modifié sur cet appareil.");}localStorage.setItem("cat-killeur-nickname",state.nickname);document.querySelector("#profile-name").textContent=state.nickname;profileScreen();return;}if(form.id==="create-form"){await createRoom(form);return;}if(form.id==="join-form")await joinRoom(form);});


// Panneau d'administration : visible uniquement si le serveur dit que le
// compte connecte est admin (state.account.isAdmin). Chaque bouton appelle
// une vraie route /api/admin/*, revérifiée côté serveur.
let adminDetail=null;
let adminCatalog=[];
async function adminScreen(){
 setScreen("profile","Administration","ADMINISTRATION / CAT AND COW");
 if(!state.account?.isAdmin){view.innerHTML='<div class="form-card"><p class="screen-intro">Accès réservé aux administrateurs.</p></div>';return;}
 view.innerHTML='<div class="form-card"><p class="screen-intro">Chargement des comptes et des salons…</p></div>';
 let data;
 try{data=await api("/api/admin/overview");}
 catch(error){view.innerHTML='<div class="form-card"><p class="screen-intro">'+escapeHtml(error.message)+'</p></div>';return;}
 adminCatalog=data.items||[];
 const stats=data.stats||{};
 const statsHtml='<div class="admin-stats">'
  +'<div><b>'+Number(stats.accounts||0)+'</b><small>Comptes</small></div>'
  +'<div><b>'+Number(stats.onlinePlayers||0)+'</b><small>Joueurs en ligne</small></div>'
  +'<div><b>'+Number(stats.activeRooms||0)+'</b><small>Salons actifs</small></div>'
  +'<div><b>'+Number(stats.gamesPlayed||0)+'</b><small>Parties jouées</small></div></div>';
 const announceHtml='<div class="admin-section"><h3>📣 Annonce à tous les joueurs</h3>'
  +(data.announcement?'<p class="notice-box">Annonce en cours jusqu’à '+new Date(data.announcement.expiresAt).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})+' : '+escapeHtml(data.announcement.message)+'</p>':'')
  +'<div class="field"><label for="admin-announce-text">MESSAGE</label><input id="admin-announce-text" maxlength="240" placeholder="Ex. Nouvelle carte ce soir à 20 h !"></div>'
  +'<div class="admin-row-actions" style="margin-top:10px"><button class="action-button" type="button" data-admin-announce>📣 ENVOYER L’ANNONCE</button></div></div>';
 const detailHtml=adminDetail?(()=>{
  const account=adminDetail.account,pass=adminDetail.pass;
  const inventoryRows=adminDetail.inventory.length?adminDetail.inventory.map(item=>'<div class="admin-row"><div class="admin-row-main"><b>'+escapeHtml(item.name)+'</b><small>'+escapeHtml(item.category)+' · '+escapeHtml(item.rarity)+'</small></div><div class="admin-row-actions"><button class="action-button danger" type="button" data-admin-remove-item="'+escapeHtml(item.id)+'" data-admin-id="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">RETIRER</button></div></div>').join(""):'<p class="notice-box">Inventaire vide.</p>';
  const itemOptions=adminCatalog.map(item=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.name)+' ('+escapeHtml(item.category)+')</option>').join("");
  return '<div class="admin-section admin-detail"><h3>🔎 Détail de '+escapeHtml(account.username)+'</h3>'
   +'<p class="notice-box">'+(account.isAdmin?'∞ Cataris (infini)':Number(account.cataris).toLocaleString("fr-FR")+' Cataris')+' · Niveau '+account.level+' · '+Number(account.xp).toLocaleString("fr-FR")+' XP · '+account.wins+' V / '+account.losses+' D · '+(adminDetail.matches?.total||0)+' parties'
   +'<br>Dernière connexion : '+(account.lastLoginAt?new Date(account.lastLoginAt).toLocaleString("fr-FR"):'jamais')
   +(pass?'<br>Passe '+escapeHtml(pass.seasonName)+' : niveau '+pass.level+'/27 · '+Number(pass.xp).toLocaleString("fr-FR")+' XP · Premium '+(pass.premiumUnlocked?'débloqué ✓':'verrouillé'):'')
   +'<br>Avertissements : '+adminDetail.warnings.length+'</p>'
   +'<div class="admin-row-actions">'
   +'<button class="action-button muted" type="button" data-admin-xp="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">⭐ XP / NIVEAUX</button>'
   +'<button class="action-button muted" type="button" data-admin-premium="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'" data-admin-premium-state="'+(pass?.premiumUnlocked?'1':'0')+'">'+(pass?.premiumUnlocked?'🔒 VERROUILLER PREMIUM':'👑 DÉBLOQUER PREMIUM')+'</button>'
   +'<button class="action-button muted" type="button" data-admin-warn="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">⚠️ AVERTIR</button>'
   +(account.isAdmin||account.id===state.account.id?'':'<button class="action-button danger" type="button" data-admin-cell="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">🔒 CELLULE</button>')
   +'<button class="action-button danger" type="button" data-admin-reset="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">♻️ RÉINITIALISER</button>'
   +'</div>'
   +'<h4>🎁 Offrir un objet</h4><div class="field"><label for="admin-gift-item">OBJET</label><select id="admin-gift-item">'+itemOptions+'</select></div>'
   +'<div class="admin-row-actions" style="margin-top:10px"><button class="action-button" type="button" data-admin-gift="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">🎁 OFFRIR</button></div>'
   +'<h4>🎒 Inventaire ('+adminDetail.inventory.length+')</h4>'+inventoryRows+'</div>';
 })():"";
 const accountRows=data.accounts.map(account=>{
  const inCell=account.isBanned&&account.bannedUntil&&new Date(account.bannedUntil)>new Date()&&/cellule/i.test(account.banReason||"");const badges=(account.isAdmin?' <span class="admin-badge">👑 ADMIN'+(account.isCodeAdmin?' 7A3':'')+'</span>':'')+(inCell?' <span class="admin-badge banned">🔒 CELLULE jusqu’à '+new Date(account.bannedUntil).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})+'</span>':account.isBanned?' <span class="admin-badge banned">🚫 BANNI</span>':'');
  const self=account.id===state.account.id;
  return '<div class="admin-row"><div class="admin-row-main"><b>'+escapeHtml(account.username)+'</b>'+badges+'<small>'+(account.isAdmin?'∞ Cataris (infini)':Number(account.cataris).toLocaleString("fr-FR")+' Cataris')+' · Niveau '+account.level+' · '+account.wins+' V / '+account.losses+' D</small></div>'
  +'<div class="admin-row-actions">'
  +'<button class="action-button muted" type="button" data-admin-detail="'+account.id+'">🔎 DÉTAIL</button>'
  +'<button class="action-button muted" type="button" data-admin-cataris="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">💎 CATARIS</button>'
  +'<button class="action-button muted" type="button" data-admin-xp="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">⭐ XP</button>'
  +'<button class="action-button muted" type="button" data-admin-warn="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">⚠️ AVERTIR</button>'
  +(account.isBanned
    ?'<button class="action-button" type="button" data-admin-unban="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">DÉBANNIR</button>'
    :(self||account.isAdmin?'':'<button class="action-button danger" type="button" data-admin-cell="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">🔒 CELLULE</button><button class="action-button danger" type="button" data-admin-ban="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">BANNIR</button>'))
  +(account.isAdmin
    ?(self||account.isEnvAdmin?'':'<button class="action-button muted" type="button" data-admin-revoke="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">RETIRER ADMIN</button>')
    :'<button class="action-button muted" type="button" data-admin-grant="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">👑 NOMMER ADMIN</button>')
  +'</div></div>';
 }).join("");
 const reports=data.reports||[];
 const reportsHtml=reports.length?reports.map(report=>'<div class="admin-row"><div class="admin-row-main"><b>'+escapeHtml(report.nickname)+'</b>'+(report.isAdmin?' <span class="admin-badge">👑 ADMIN</span>':'')+(report.isGuest?' <span class="admin-badge">INVITÉ</span>':'')+'<small>« '+escapeHtml(report.message)+' »<br>Salon '+escapeHtml(report.roomCode||"?")+' · '+escapeHtml(report.channel||"chat")+' · '+new Date(report.createdAt||report.at).toLocaleString("fr-FR")+' · signalé par '+escapeHtml(report.reporterBot||"Modération")+'<br>Avertissement '+report.strike+' · '+escapeHtml(report.sanctionKind||"warning")+(report.cellMinutes?' · cellule '+report.cellMinutes+' min':'')+'</small></div></div>').join(""):'<p class="notice-box">Aucun signalement d’insulte. 🎉</p>';
 const sanctioned=data.sanctioned||[];
 const sanctionedHtml=sanctioned.length?sanctioned.map(account=>'<div class="admin-row"><div class="admin-row-main"><b>'+escapeHtml(account.username)+'</b><small>'+escapeHtml(account.banReason||"Banni")+(account.bannedUntil?' · sortie dans environ '+account.remainingMinutes+' min ('+new Date(account.bannedUntil).toLocaleString("fr-FR")+')':' · sans date de fin')+'</small></div><div class="admin-row-actions"><button class="action-button" type="button" data-admin-unban="'+account.id+'" data-admin-name="'+escapeHtml(account.username)+'">DÉBANNIR</button></div></div>').join(""):'<p class="notice-box">Personne en cellule ni banni. 🎉</p>';
 const roomRows=data.rooms.length?data.rooms.map(room=>{
  const players=(room.players||[]).map(player=>'<div class="admin-row"><div class="admin-row-main"><b>'+escapeHtml(player.nickname)+'</b>'+(player.isHost?' <span class="admin-badge">CRÉATEUR</span>':'')+(player.isBot?' <span class="admin-badge">BOT</span>':'')+'<small>'+(player.ready?'Prêt':'Pas prêt')+(player.isGuest?' · invité':'')+'</small></div><div class="admin-row-actions"><button class="action-button danger" type="button" data-admin-kick-room="'+escapeHtml(room.code)+'" data-admin-kick-player="'+player.id+'" data-admin-name="'+escapeHtml(player.nickname)+'">EXPULSER</button></div></div>').join("");
  return '<div class="admin-section"><div class="admin-row"><div class="admin-row-main"><b>Salon '+escapeHtml(room.code)+'</b> <span class="admin-badge">'+escapeHtml(room.status)+'</span><small>'+escapeHtml(room.map)+' · '+room.playerCount+'/'+room.maxPlayers+' joueurs · '+escapeHtml(room.visibility)+'</small></div><div class="admin-row-actions">'
   +(room.status==="playing"?'<button class="action-button muted" type="button" data-admin-room-action="stop" data-admin-room="'+escapeHtml(room.code)+'">⏹️ ARRÊTER</button>':'<button class="action-button" type="button" data-admin-room-action="start" data-admin-room="'+escapeHtml(room.code)+'">▶️ LANCER</button>')
   +'<button class="action-button danger" type="button" data-admin-room-action="close" data-admin-room="'+escapeHtml(room.code)+'">FERMER</button>'
   +'<button class="action-button danger" type="button" data-admin-delete-room="'+escapeHtml(room.code)+'">SUPPRIMER</button></div></div>'+players+'</div>';
 }).join(""):'<p class="notice-box">Aucun salon en cours.</p>';
 view.innerHTML='<div class="form-card"><p class="screen-intro">👑 Tu es administrateur. Ces actions sont réelles et enregistrées.</p>'
 +statsHtml+announceHtml
 +'<h3 style="margin-top:22px">🚨 Signalements de modération ('+reports.length+')</h3>'+reportsHtml
 +detailHtml
 +'<h3>👥 Comptes ('+data.accounts.length+')</h3>'+accountRows
 +'<h3 style="margin-top:22px">🔒 Cellule et bannis ('+sanctioned.length+')</h3>'+sanctionedHtml
 +'<h3 style="margin-top:22px">🎮 Salons en cours ('+data.rooms.length+')</h3>'+roomRows
 +'<div class="form-actions"><button class="action-button muted" type="button" data-action="admin">↻ ACTUALISER</button><button class="action-button muted" type="button" data-action="profile">RETOUR AU PROFIL</button></div></div>';
}
document.addEventListener("click",async event=>{
 const announceButton=event.target.closest("[data-admin-announce]");
 if(announceButton){
  const input=document.querySelector("#admin-announce-text");
  const message=(input?.value||"").trim();
  if(!message){notify("Écris d'abord ton annonce.");return;}
  if(!confirm("Envoyer cette annonce à tous les joueurs ?\n\n"+message))return;
  try{const data=await api("/api/admin/announce",{method:"POST",body:JSON.stringify({message,durationMinutes:30})});notify("📣 Annonce envoyée dans "+data.roomsTouched+" salon(s).");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const detailButton=event.target.closest("[data-admin-detail]");
 if(detailButton){
  try{adminDetail=await api("/api/admin/accounts/"+detailButton.dataset.adminDetail);await adminScreen();document.querySelector(".admin-detail")?.scrollIntoView({behavior:"smooth",block:"start"});}
  catch(error){notify(error.message);}
  return;
 }
 const xpButton=event.target.closest("[data-admin-xp]");
 if(xpButton){
  const raw=prompt("XP pour "+xpButton.dataset.adminName+" :\nNombre positif = donner, négatif = retirer (500 XP = 1 niveau).");
  if(raw===null)return;
  const xp=Number.parseInt(raw,10);
  if(!Number.isInteger(xp)||xp===0){notify("Quantité d'XP invalide.");return;}
  try{const data=await api("/api/admin/accounts/"+xpButton.dataset.adminXp+"/xp",{method:"POST",body:JSON.stringify({xp})});notify(data.username+" est niveau "+data.level+" ("+Number(data.xp).toLocaleString("fr-FR")+" XP).");if(adminDetail?.account.id===xpButton.dataset.adminXp)adminDetail=await api("/api/admin/accounts/"+xpButton.dataset.adminXp);await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const giftButton=event.target.closest("[data-admin-gift]");
 if(giftButton){
  const itemId=document.querySelector("#admin-gift-item")?.value;
  if(!itemId){notify("Choisis un objet à offrir.");return;}
  if(!confirm("Offrir cet objet à "+giftButton.dataset.adminName+" ?"))return;
  try{const data=await api("/api/admin/accounts/"+giftButton.dataset.adminGift+"/items",{method:"POST",body:JSON.stringify({itemId,action:"gift"})});notify("🎁 "+data.item.name+" offert à "+data.username+" !");adminDetail=await api("/api/admin/accounts/"+giftButton.dataset.adminGift);await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const removeItemButton=event.target.closest("[data-admin-remove-item]");
 if(removeItemButton){
  if(!confirm("Retirer cet objet à "+removeItemButton.dataset.adminName+" ?"))return;
  try{const data=await api("/api/admin/accounts/"+removeItemButton.dataset.adminId+"/items",{method:"POST",body:JSON.stringify({itemId:removeItemButton.dataset.adminRemoveItem,action:"remove"})});notify(data.item.name+" retiré à "+data.username+".");adminDetail=await api("/api/admin/accounts/"+removeItemButton.dataset.adminId);await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const premiumButton=event.target.closest("[data-admin-premium]");
 if(premiumButton){
  const unlocked=premiumButton.dataset.adminPremiumState!=="1";
  if(!confirm((unlocked?"Débloquer":"Verrouiller")+" la piste premium du passe pour "+premiumButton.dataset.adminName+" ?"))return;
  try{const data=await api("/api/admin/accounts/"+premiumButton.dataset.adminPremium+"/premium",{method:"POST",body:JSON.stringify({unlocked})});notify("Piste premium "+(data.premiumUnlocked?"débloquée 👑":"verrouillée")+" pour "+data.username+".");adminDetail=await api("/api/admin/accounts/"+premiumButton.dataset.adminPremium);await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const warnButton=event.target.closest("[data-admin-warn]");
 if(warnButton){
  const message=prompt("Avertissement pour "+warnButton.dataset.adminName+" :\nIl le verra à sa prochaine connexion.");
  if(!message?.trim())return;
  try{await api("/api/admin/accounts/"+warnButton.dataset.adminWarn+"/warn",{method:"POST",body:JSON.stringify({message:message.trim()})});notify("⚠️ Avertissement envoyé à "+warnButton.dataset.adminName+".");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const cellButton=event.target.closest("[data-admin-cell]");
 if(cellButton){
  const raw=prompt("Cellule pour "+cellButton.dataset.adminName+" :\nDurée en minutes (ex. 30, 120 pour 2 heures, 1440 pour 1 jour).");
  if(raw===null)return;
  const minutes=Number.parseInt(raw,10);
  if(!Number.isInteger(minutes)||minutes<5||minutes>10080){notify("Durée invalide : entre 5 minutes et 7 jours.");return;}
  const reason=prompt("Raison de la cellule (optionnel) :")||"";
  if(!confirm("Mettre "+cellButton.dataset.adminName+" en cellule pendant "+minutes+" minutes ?"))return;
  try{const data=await api("/api/admin/accounts/"+cellButton.dataset.adminCell+"/cell",{method:"POST",body:JSON.stringify({minutes,reason})});notify("🔒 "+data.username+" est en cellule jusqu'à "+new Date(data.cellUntil).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})+".");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const resetButton=event.target.closest("[data-admin-reset]");
 if(resetButton){
  const raw=(prompt("Réinitialiser quoi pour "+resetButton.dataset.adminName+" ?\nTape : passe, progression ou tout")||"").trim().toLocaleLowerCase("fr");
  const scope={passe:"pass",progression:"progression",tout:"all"}[raw];
  if(!scope){notify("Choix invalide : tape passe, progression ou tout.");return;}
  if(!confirm("Attention : réinitialiser ("+raw+") pour "+resetButton.dataset.adminName+" ? C'est définitif."))return;
  try{await api("/api/admin/accounts/"+resetButton.dataset.adminReset+"/reset",{method:"POST",body:JSON.stringify({scope,confirm:true})});notify("♻️ Réinitialisation faite pour "+resetButton.dataset.adminName+".");adminDetail=await api("/api/admin/accounts/"+resetButton.dataset.adminReset);await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const roomActionButton=event.target.closest("[data-admin-room-action]");
 if(roomActionButton){
  const action=roomActionButton.dataset.adminRoomAction,code=roomActionButton.dataset.adminRoom;
  const labels={start:"Lancer la partie du salon "+code+" ?",stop:"Arrêter la partie du salon "+code+" ?",close:"Fermer le salon "+code+" ? Tous les joueurs seront sortis."};
  if(!confirm(labels[action]))return;
  try{await api("/api/admin/rooms/"+code+"/"+action,{method:"POST",body:"{}"});notify(action==="start"?"▶️ Partie lancée !":action==="stop"?"⏹️ Partie arrêtée.":"Salon "+code+" fermé.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const kickRoomButton=event.target.closest("[data-admin-kick-room]");
 if(kickRoomButton){
  if(!confirm("Expulser "+kickRoomButton.dataset.adminName+" du salon "+kickRoomButton.dataset.adminKickRoom+" ?"))return;
  try{await api("/api/admin/rooms/"+kickRoomButton.dataset.adminKickRoom+"/kick",{method:"POST",body:JSON.stringify({playerId:kickRoomButton.dataset.adminKickPlayer})});notify(kickRoomButton.dataset.adminName+" expulsé du salon.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const catarisButton=event.target.closest("[data-admin-cataris]");
 if(catarisButton){
  const raw=prompt("Cataris pour "+catarisButton.dataset.adminName+" :\nNombre positif = donner, négatif = retirer (ex. 500 ou -200).");
  if(raw===null)return;
  const amount=Number.parseInt(raw,10);
  if(!Number.isInteger(amount)||amount===0){notify("Montant invalide.");return;}
  try{const data=await api("/api/admin/accounts/"+catarisButton.dataset.adminCataris+"/cataris",{method:"POST",body:JSON.stringify({amount})});notify(data.username+" a maintenant "+Number(data.cataris).toLocaleString("fr-FR")+" Cataris.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const banButton=event.target.closest("[data-admin-ban]");
 if(banButton){
  if(!confirm("Bannir "+banButton.dataset.adminName+" ? Ce compte ne pourra plus se connecter."))return;
  const reason=prompt("Raison du bannissement (optionnel) :")||"";
  try{await api("/api/admin/accounts/"+banButton.dataset.adminBan+"/ban",{method:"POST",body:JSON.stringify({banned:true,reason})});notify(banButton.dataset.adminName+" est banni.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const unbanButton=event.target.closest("[data-admin-unban]");
 if(unbanButton){
  try{await api("/api/admin/accounts/"+unbanButton.dataset.adminUnban+"/ban",{method:"POST",body:JSON.stringify({banned:false})});notify(unbanButton.dataset.adminName+" peut de nouveau se connecter.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const grantButton=event.target.closest("[data-admin-grant]");
 if(grantButton){
  if(!confirm("Nommer "+grantButton.dataset.adminName+" administrateur ? Il aura accès à tout ce panneau."))return;
  try{await api("/api/admin/accounts/"+grantButton.dataset.adminGrant+"/admin",{method:"POST",body:JSON.stringify({isAdmin:true})});notify(grantButton.dataset.adminName+" est maintenant administrateur 👑");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const revokeButton=event.target.closest("[data-admin-revoke]");
 if(revokeButton){
  if(!confirm("Retirer le rôle admin à "+revokeButton.dataset.adminName+" ?"))return;
  try{await api("/api/admin/accounts/"+revokeButton.dataset.adminRevoke+"/admin",{method:"POST",body:JSON.stringify({isAdmin:false})});notify(revokeButton.dataset.adminName+" n'est plus administrateur.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
 const roomButton=event.target.closest("[data-admin-delete-room]");
 if(roomButton){
  if(!confirm("Supprimer le salon "+roomButton.dataset.adminDeleteRoom+" ? La partie en cours sera fermée."))return;
  try{await api("/api/admin/rooms/"+roomButton.dataset.adminDeleteRoom,{method:"DELETE"});notify("Salon "+roomButton.dataset.adminDeleteRoom+" supprimé.");await adminScreen();}
  catch(error){notify(error.message);}
  return;
 }
});
function settingsScreen(){
 setScreen("settings","Réglages","PARAMÈTRES");
 const st=state.settings;
 view.innerHTML='<div class="form-card"><h2>Tes réglages</h2>'
 +'<label class="setting-row"><span>🔊 Sons du jeu</span><input type="checkbox" id="set-sound" '+(st.sound?'checked':'')+'></label>'
 +'<label class="setting-row"><span>🎵 Musique</span><input type="checkbox" id="set-music" '+(st.music?'checked':'')+'></label>'
 +'<label class="setting-row"><span>🔉 Volume des sons</span><input type="range" id="set-sound-volume" min="0" max="1" step="0.05" value="'+st.soundVolume+'"></label>'
 +'<label class="setting-row"><span>🎶 Volume de la musique</span><input type="range" id="set-music-volume" min="0" max="1" step="0.05" value="'+st.musicVolume+'"></label>'
 +'<div class="setting-row"><span>🎧 Tester l\'audio</span><span><button class="action-button muted" type="button" id="test-sound">MIAOU</button> <button class="action-button muted" type="button" id="test-music">MUSIQUE</button></span></div>'
 +'<label class="setting-row"><span>📳 Vibrations</span><input type="checkbox" id="set-vibration" '+(st.vibration?'checked':'')+'></label>'
 +'<div class="setting-row"><span>🎮 Contrôles de déplacement</span>'+controlChoiceHtml()+'</div>'
 +'<label class="setting-row"><span>🕹️ Vitesse de déplacement</span><input type="range" id="set-sensitivity" min="0.6" max="1.6" step="0.1" value="'+st.sensitivity+'"></label>'
 +(state.account?.isAdmin?'<p class="notice-box">👑 Administrateur · 💎 CATARIS : ∞ (infini)</p><div class="form-actions"><button class="action-button" type="button" data-action="admin">👑 PANNEAU D\'ADMINISTRATION</button></div>':'')
 +'<p class="notice-box">'+(state.account?'Tes réglages sont sauvegardés sur ton compte et sur cet appareil.':'Tes réglages sont sauvegardés sur cet appareil. Connecte-toi pour les retrouver partout.')+'</p></div>';
 const bind=(id,key)=>{const el=document.querySelector(id);el.addEventListener('change',()=>{state.settings[key]=el.type==='checkbox'?el.checked:Number(el.value);saveSettings();notify('Réglage enregistré.');});};
 bind('#set-sound','sound');bind('#set-music','music');bind('#set-vibration','vibration');bind('#set-sensitivity','sensitivity');
 const bindVolume=(id,key)=>{const el=document.querySelector(id);el.addEventListener('input',()=>{state.settings[key]=clampVolume(el.value,key==='soundVolume'?.8:.55);applyAudioSettings();});el.addEventListener('change',()=>{saveSettings();notify('Volume enregistré.');});};
 bindVolume('#set-sound-volume','soundVolume');bindVolume('#set-music-volume','musicVolume');
 document.querySelector('#test-sound')?.addEventListener('click',()=>{unlockAudio();sfx('miaou');});
 document.querySelector('#test-music')?.addEventListener('click',()=>{unlockAudio();setMusicTrack('menu');notify(state.settings.music?'Musique du menu : tu dois l\'entendre doucement.':'Active d\'abord la musique.');});
}
async function leaderboardScreen(){
 setScreen("leaderboard","Classement","CLASSEMENT / MEILLEURS JOUEURS");
 view.innerHTML='<div class="empty-state">Chargement du classement…</div>';
 try{
  const data=await api("/api/leaderboard");
  const rows=data.leaderboard||data.players||[];
  view.innerHTML=rows.length?'<div class="form-card"><table class="leaderboard-table"><thead><tr><th>#</th><th>Joueur</th><th>Victoires</th><th>Défaites</th><th>Niveau</th><th>XP</th></tr></thead><tbody>'
   +rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+escapeHtml(r.username)+'</td><td>'+r.wins+'</td><td>'+r.losses+'</td><td>'+r.level+'</td><td>'+Number(r.xp).toLocaleString('fr-FR')+'</td></tr>').join('')
   +'</tbody></table></div>':'<div class="empty-state">Personne au classement pour le moment. Gagne une partie pour y entrer !</div>';
 }catch(error){view.innerHTML='<div class="empty-state">'+escapeHtml(error.message)+'</div>';}
}
async function spectateRoom(code){
 const roomCode=String(code||prompt("Code du salon à regarder :")||"").trim().toUpperCase();
 if(!roomCode)return;
 try{
  const data=await api("/api/rooms/"+encodeURIComponent(roomCode)+"/spectate",{method:"POST",body:JSON.stringify({nickname:state.nickname})});
  state.room=data.room;state.playerId=data.spectatorId||data.playerId;state.playerToken=data.spectatorToken||data.playerToken;state.spectator=true;
  sessionStorage.setItem("ck-player-id",state.playerId);sessionStorage.setItem("ck-player-token",state.playerToken);sessionStorage.setItem("ck-room-code",data.room.code);
  notify("Mode spectateur : tu regardes la partie sans jouer.");
  if(data.room.status==="playing")await loadLiveGame();else lobbyScreen(data.room);
 }catch(error){notify(error.message);}
}
async function restoreRoomSession(){const code=sessionStorage.getItem("ck-room-code");if(!code||!state.playerId||!state.playerToken)return false;try{const data=await api("/api/rooms/"+code);state.room=data.room;if(data.room.status==="playing"){await loadLiveGame();}else lobbyScreen(data.room);return true;}catch{sessionStorage.removeItem("ck-player-id");sessionStorage.removeItem("ck-player-token");sessionStorage.removeItem("ck-room-code");state.playerId=null;state.playerToken=null;return false;}}
loadAccount().finally(async()=>{checkServer();if(!(await restoreRoomSession()))homeScreen();});