// CS-Advanced — Enhanced top-down + experimental raycasting FP mode
// Features added: bullet drop, velocity, penetration check with cover, improved recoil & spread, map obstacles, better HUD & procedural sounds.
// Mode toggle: topdown / fp (raycast). Raycast is a simple 2D raycaster for walls (no textures, simple shading).

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width = 1280, H = canvas.height = 720;

let mode = 'topdown'; // 'topdown' or 'fp'
document.getElementById('selMode').addEventListener('change', (e)=>{ mode = e.target.value; resetRound(); });

const selMap = document.getElementById('selMap');
const selAI = document.getElementById('selAI');
const overlayStart = document.getElementById('overlayStart');
const overlayEnd = document.getElementById('overlayEnd');
const overlayHelp = document.getElementById('overlayHelp');
const btnStart = document.getElementById('btnStart');
const btnRestart = document.getElementById('btnRestart');
const btnCloseHelp = document.getElementById('btnCloseHelp');
btnCloseHelp.addEventListener('click', ()=> overlayHelp.classList.remove('visible'));

btnStart.addEventListener('click', ()=>{
  overlayStart.classList.remove('visible');
  startMatch();
});

btnRestart.addEventListener('click', ()=> location.reload());

document.addEventListener('keydown', e=>{ if (e.key.toLowerCase()==='h') overlayHelp.classList.add('visible'); });

// Input
const input = { mx: W/2, my: H/2, down:false, keys:{} };
canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); input.mx = (e.clientX - r.left) * (canvas.width / r.width); input.my = (e.clientY - r.top) * (canvas.height / r.height); });
canvas.addEventListener('mousedown', e => { input.down = true; });
canvas.addEventListener('mouseup', e => { input.down = false; });
document.addEventListener('keydown', e => { input.keys[e.key.toLowerCase()] = true; });
document.addEventListener('keyup', e => { input.keys[e.key.toLowerCase()] = false; });

// Audio simple procedural
class AudioSys {
  constructor(){ try{ this.ctx = new (window.AudioContext||window.webkitAudioContext)(); }catch(e){ this.ctx=null; } this.muted=false; }
  tone(freq, dur=0.08, type='sine', vol=0.04){ if(!this.ctx||this.muted) return; const o=this.ctx.createOscillator(); const g=this.ctx.createGain(); o.type=type; o.frequency.value=freq; g.gain.value=vol; o.connect(g); g.connect(this.ctx.destination); o.start(); setTimeout(()=>o.stop(), dur*1000); }
  shot(){ this.tone(220,0.08,'sawtooth',0.06); }
  hit(){ this.tone(160,0.12,'triangle',0.05); }
  reload(){ this.tone(420,0.12,'sine',0.045); setTimeout(()=>this.tone(360,0.12,'sine',0.045), 140); }
  click(){ this.tone(900,0.05,'square',0.03); }
}
const S = new AudioSys();

// Utils
const clamp = (v,a,b)=> Math.max(a, Math.min(b, v));
const lerp = (a,b,t)=> a + (b-a)*t;
const rnd = (a,b)=> a + Math.random()*(b-a);

// Game world / maps with obstacles
const MAPS = {
  arena: {
    w: W, h: H,
    blocks: [
      {x: W/2-140, y: H/2-40, w: 280, h: 80},
      {x: 220, y: 140, w: 60, h:260},
      {x: W-280, y: 260, w: 60, h:300},
    ]
  },
  warehouse: {
    w: W, h: H,
    blocks: [
      {x: 160, y: 120, w: 120, h: 360},
      {x: 360, y: 220, w: 80, h: 180},
      {x: 820, y: 160, w: 160, h: 120},
      {x: 980, y: 320, w: 120, h: 260},
      {x: W/2-60, y: H/2-200, w: 120, h: 80},
    ]
  }
};

let currentMap = MAPS.arena;

// Entities
class Weapon {
  constructor(name, mag, reserve, rpm, recoil, spread, vel, drop){
    this.name=name; this.mag=mag; this.reserve=reserve; this.rpm=rpm; this.recoil=recoil; this.spread=spread; this.vel=vel; this.drop=drop;
    this.fireDelay = 60 / rpm;
  }
}

const WEAPONS = [
  new Weapon('Rifle',30,90,600, 0.12, 0.06, 18, 0.003), // faster, less drop
  new Weapon('SMG',40,120,900, 0.18, 0.12, 16, 0.005),
];

class Player {
  constructor(x,y,team='player'){
    this.x=x; this.y=y; this.vx=0; this.vy=0; this.size=12; this.rot=0; this.speed=2.4; this.hp=100;
    this.team=team; this.recoil=0; this.weaponIndex=0; this.weapons = WEAPONS;
    this.ammo = {}; this.weapons.forEach(w=> this.ammo[w.name] = w.mag);
    this.cooldown = 0; this.isPlayer = team==='player';
    this.sprinting=false;
  }
  update(dt){
    if (this.isPlayer) this.updatePlayer(dt); else this.updateAI(dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.recoil = Math.max(0, this.recoil - dt*1.5);
  }
  updatePlayer(dt){
    // movement
    let mx = (input.keys['d']?1:0) - (input.keys['a']?1:0);
    let my = (input.keys['s']?1:0) - (input.keys['w']?1:0);
    const running = input.keys['shift'];
    this.sprinting = running;
    const spd = running? this.speed*1.6 : this.speed;
    this.vx = lerp(this.vx, mx*spd, 0.2); this.vy = lerp(this.vy, my*spd, 0.2);
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    // aim
    this.rot = Math.atan2(input.my - this.y, input.mx - this.x);
    // shoot
    if (input.down) this.tryFire();
    // reload
    if (input.keys['r']){ this.reload(); input.keys['r']=false; }
    if (input.keys['1']) this.weaponIndex = 0;
    if (input.keys['2']) this.weaponIndex = 1;
    // collisions with map boundaries and blocks
    this.resolveMapCollisions();
  }
  updateAI(dt){
    // simple AI: wander or approach player and shoot if line of sight
    const dx = player.x - this.x, dy = player.y - this.y; const d = Math.hypot(dx,dy)||1;
    const target = (d>220) ? {x: player.x + rnd(-120,120), y: player.y + rnd(-120,120)} : {x: player.x, y: player.y};
    const dirx = target.x - this.x, diry = target.y - this.y; const m = Math.hypot(dirx,diry)||1;
    this.vx = lerp(this.vx, dirx/m * this.speed*0.85, 0.05);
    this.vy = lerp(this.vy, diry/m * this.speed*0.85, 0.05);
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.rot = Math.atan2(player.y - this.y, player.x - this.x);
    // try to shoot if visible
    if (Math.random() < 0.01 * AI.skill && this.canSeePlayer()) this.tryFire();
    this.resolveMapCollisions();
  }
  resolveMapCollisions(){
    // bounds
    this.x = clamp(this.x, 40, W-40); this.y = clamp(this.y, 40, H-40);
    // block collisions simple AABB pushout
    for (const b of currentMap.blocks){
      const overlapX = Math.max(0, Math.min(this.x+this.size, b.x+b.w) - Math.max(this.x-this.size, b.x));
      const overlapY = Math.max(0, Math.min(this.y+this.size, b.y+b.h) - Math.max(this.y-this.size, b.y));
      if (overlapX > 0 && overlapY > 0){
        // push in smaller overlap axis
        if (overlapX < overlapY){
          if (this.x < b.x) this.x -= overlapX; else this.x += overlapX;
        } else {
          if (this.y < b.y) this.y -= overlapY; else this.y += overlapY;
        }
      }
    }
  }
  canSeePlayer(){
    // check ray between this and player intersects blocks
    const steps = Math.ceil(Math.hypot(player.x-this.x, player.y-this.y)/8);
    for (let i=1;i<steps;i++){
      const t = i/steps;
      const sx = lerp(this.x, player.x, t), sy = lerp(this.y, player.y, t);
      for (const b of currentMap.blocks){
        if (sx > b.x && sx < b.x + b.w && sy > b.y && sy < b.y + b.h) return false;
      }
    }
    return true;
  }
  tryFire(){
    const w = this.weapons[this.weaponIndex];
    if (this.cooldown > 0) return;
    if (this.ammo[w.name] <= 0){ S.click(); return; }
    // fire bullet with velocity, drop, and spread based on recoil and movement
    const moving = Math.hypot(this.vx, this.vy) > 0.4;
    const baseSpread = w.spread + (moving? 0.08 : 0) + this.recoil*0.02;
    const angle = this.rot + rnd(-baseSpread, baseSpread);
    const speed = w.vel;
    const bx = this.x + Math.cos(angle)*18, by = this.y + Math.sin(angle)*18;
    bullets.push(new Bullet(bx, by, Math.cos(angle)*speed, Math.sin(angle)*speed, w, this));
    this.ammo[w.name]--;
    this.cooldown = w.fireDelay;
    this.recoil += w.recoil;
    S.shot();
  }
  reload(){ const w = this.weapons[this.weaponIndex]; this.ammo[w.name] = w.mag; S.reload(); }
  draw(){ /* draw as simple rectangle + HP */ 
    ctx.save(); ctx.translate(this.x,this.y); ctx.rotate(this.rot);
    ctx.fillStyle = this.isPlayer ? '#4da6ff' : '#ff7b7b'; roundRect(-12,-10,24,20,4); ctx.fill();
    // gun barrel
    ctx.fillStyle = '#111'; ctx.fillRect(10,-4,18,8);
    ctx.restore();
    // HP bar
    ctx.fillStyle = '#000'; ctx.fillRect(this.x-20, this.y+18, 40,6);
    ctx.fillStyle = '#2ecc71'; ctx.fillRect(this.x-20, this.y+18, 40*(this.hp/100),6);
  }
}

class Bullet {
  constructor(x,y,vx,vy,weapon,owner){
    this.x=x; this.y=y; this.vx=vx; this.vy=vy; this.weapon=weapon; this.owner=owner;
    this.life = 4; this.penetration = 1; // can penetrate thin objects
  }
  update(dt){
    // apply drop (gravity-like) to vy over time based on weapon.drop
    this.vy += this.weapon.drop * dt * 60;
    this.x += this.vx * dt * 60; this.y += this.vy * dt * 60;
    this.life -= dt;
    // collision with entities
    // check players
    const targets = [player, ...entities].filter(e=> e !== this.owner);
    for (const t of targets){
      const d = Math.hypot(t.x - this.x, t.y - this.y);
      if (d < 14){
        t.hp -= 30;
        this.life = 0;
        S.hit();
        return;
      }
    }
    // collision with map blocks (AABB)
    for (const b of currentMap.blocks){
      if (this.x > b.x && this.x < b.x + b.w && this.y > b.y && this.y < b.y + b.h){
        // simple penetration: decrement and allow if penetration>0 else destroy
        this.penetration -= 1;
        if (this.penetration <= 0){
          this.life = 0;
          // spawn impact particles (visual)
          for (let i=0;i<8;i++) particles.push({x:this.x,y:this.y,vx:rnd(-1,1)*2,vy:rnd(-1,1)*2,life:0.4});
        } else {
          // slightly reduce speed
          this.vx *= 0.6; this.vy *= 0.6;
        }
      }
    }
    // bounds
    if (this.x < 0 || this.x > W || this.y < 0 || this.y > H) this.life=0;
  }
  draw(){ ctx.beginPath(); ctx.fillStyle = '#ffeaa7'; ctx.arc(this.x,this.y,3,0,Math.PI*2); ctx.fill(); }
}

// Particles for impacts/confetti
const particles = [];
function updateParticles(dt){
  for (let i=particles.length-1;i>=0;i--){
    particles[i].life -= dt;
    particles[i].x += (particles[i].vx||0) * dt * 60;
    particles[i].y += (particles[i].vy||0) * dt * 60;
    if (particles[i].life <= 0) particles.splice(i,1);
  }
}
function drawParticles(){ ctx.save(); for (const p of particles){ ctx.globalAlpha = Math.max(0, p.life); ctx.beginPath(); ctx.fillStyle = '#fff'; ctx.arc(p.x,p.y,(p.size||2),0,Math.PI*2); ctx.fill(); } ctx.globalAlpha = 1; ctx.restore(); }

// Globals
let player = new Player(W/2, H/2, 'player');
let entities = [];
let bullets = [];
let AI = { skill: 0.9 };

function spawnBots(n=5){
  entities = [];
  for (let i=0;i<n;i++){
    const x = rnd(120, W-120), y = rnd(120, H-120);
    const e = new Player(x,y, 'bot'); e.isPlayer=false; e.hp=100;
    entities.push(e);
  }
}

function resetRound(){
  bullets = []; particles.length = 0;
  player.x = W/2; player.y = H/2; player.hp = 100; player.ammo = {}; WEAPONS.forEach(w=> player.ammo[w.name]=w.mag);
  spawnBots(6);
  currentMap = MAPS[selMap.value] || MAPS.arena;
}

// HUD update
function updateHUD(){
  document.getElementById('hp').textContent = Math.max(0, Math.round(player.hp));
  const w = player.weapons[player.weaponIndex];
  document.getElementById('ammo').textContent = `${player.ammo[w.name]} / ${w.reserve}`;
}

// Map drawing
function drawMapTopdown(){
  // background
  ctx.fillStyle = '#0b1320'; ctx.fillRect(0,0,W,H);
  // floor
  ctx.fillStyle = '#14202a';
  for (let y=0;y<H;y+=40){
    for (let x=0;x<W;x+=40){
      ctx.fillRect(x,y,36,36);
    }
  }
  // blocks
  ctx.fillStyle = '#6b6b6b';
  for (const b of currentMap.blocks){
    ctx.fillRect(b.x, b.y, b.w, b.h);
    // outline
    ctx.strokeStyle = '#222'; ctx.strokeRect(b.x,b.y,b.w,b.h);
  }
}

// Raycasting FP simple
function castRays(){
  // very simple raycast: treat blocks as walls in world grid; render vertical slices
  // Build simple grid from blocks (coarse)
  const cols = 160; const rows = 90;
  const cellW = W/cols, cellH = H/rows;
  // For performance, we'll cast 120 rays across FOV
  const fov = Math.PI/3; const numRays = 160;
  const px = player.x, py = player.y, pa = player.rot;
  for (let r=0;r<numRays;r++){
    const rayAng = pa - fov/2 + (r/numRays)*fov;
    let depth = 0; let hit = false; let hx=0, hy=0; let wall = null;
    while (!hit && depth < 800){
      depth += 6;
      const rx = px + Math.cos(rayAng)*depth, ry = py + Math.sin(rayAng)*depth;
      // check hit blocks
      for (const b of currentMap.blocks){
        if (rx > b.x && rx < b.x + b.w && ry > b.y && ry < b.y + b.h){ hit = true; hx=rx; hy=ry; wall = b; break; }
      }
    }
    // draw vertical slice from center screen height based on depth
    const shade = clamp(1 - depth/800, 0, 1);
    const height = clamp(800/depth * 120, 2, H);
    const sliceW = Math.ceil(W/numRays);
    const sx = r*sliceW, sy = (H/2) - height/2;
    ctx.fillStyle = `rgba(200,200,200,${shade})`;
    ctx.fillRect(sx, sy, sliceW+1, height);
  }
  // draw HUD crosshair
  ctx.fillStyle = '#fff'; ctx.fillRect(W/2-8, H/2-1, 16,2); ctx.fillRect(W/2-1, H/2-8, 2,16);
}

// Game loop
let prev = performance.now()/1000;
function loop(){
  const t = performance.now()/1000; let dt = t - prev; prev = t; if (dt>0.05) dt=0.05;
  // update
  if (player.hp <= 0){ endGame('Você foi eliminado'); }
  if (mode === 'topdown'){
    // update player rotation according to mouse
    player.rot = Math.atan2(input.my - player.y, input.mx - player.x);
    // movement
    let mx = (input.keys['d']?1:0) - (input.keys['a']?1:0);
    let my = (input.keys['s']?1:0) - (input.keys['w']?1:0);
    const running = input.keys['shift'];
    const spd = running? player.speed*1.6 : player.speed;
    player.vx = lerp(player.vx, mx*spd, 0.18); player.vy = lerp(player.vy, my*spd, 0.18);
    player.x += player.vx * dt * 60; player.y += player.vy * dt * 60;
    // entities
    for (const e of entities) e.update(dt);
    // bullets
    for (let i=bullets.length-1;i>=0;i--){ bullets[i].update(dt); if (bullets[i].life<=0) bullets.splice(i,1); }
    updateParticles(dt);
    // render topdown
    drawMapTopdown();
    for (const b of bullets) b.draw();
    for (const e of entities) e.draw();
    player.draw();
    drawParticles();
    // crosshair
    ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(input.mx-8,input.my); ctx.lineTo(input.mx+8,input.my); ctx.moveTo(input.mx,input.my-8); ctx.lineTo(input.mx,input.my+8); ctx.stroke();
  } else {
    // FP mode update (use keyboard to rotate with mouse center)
    // player rotation comes from mouse relative to center
    const centerX = W/2, centerY = H/2;
    // map mouse pos to small rotation offset if moved
    const dx = input.mx - centerX, dy = input.my - centerY;
    player.rot += dx * 0.0008;
    // movement: WSAD move in direction of player.rot
    let forward = (input.keys['w']?1:0) - (input.keys['s']?1:0);
    let strafe = (input.keys['d']?1:0) - (input.keys['a']?1:0);
    const mvx = Math.cos(player.rot)*forward + Math.cos(player.rot+Math.PI/2)*strafe;
    const mvy = Math.sin(player.rot)*forward + Math.sin(player.rot+Math.PI/2)*strafe;
    player.x += mvx * player.speed * dt * 60; player.y += mvy * player.speed * dt * 60;
    // update bots
    for (const e of entities) e.update(dt);
    // bullets (in FP mode same bullets but aim from center)
    for (let i=bullets.length-1;i>=0;i--){ bullets[i].update(dt); if (bullets[i].life<=0) bullets.splice(i,1); }
    updateParticles(dt);
    // rendering: sky + floor + raycast walls
    // sky
    ctx.fillStyle = '#74b9ff'; ctx.fillRect(0,0,W,H/2);
    // floor
    ctx.fillStyle = '#777'; ctx.fillRect(0,H/2,W,H/2);
    castRays();
    // draw HUD elements 2D projected (mini player & bots top-left small radar)
    ctx.save(); ctx.translate(12,12);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0,0,160,120);
    ctx.fillStyle = '#fff'; ctx.fillText('Radar',8,14);
    // mini map display of entities
    for (const b of currentMap.blocks){ ctx.fillStyle='#444'; ctx.fillRect(8 + (b.x/W)*140, 20 + (b.y/H)*90, (b.w/W)*140, (b.h/H)*90); }
    ctx.fillStyle = '#4da6ff'; ctx.fillRect(8 + (player.x/W)*140 -3, 20 + (player.y/H)*90 -3,6,6);
    ctx.fillStyle = '#ff7b7b'; for (const e of entities) ctx.fillRect(8 + (e.x/W)*140 -2, 20 + (e.y/H)*90 -2,4,4);
    ctx.restore();
  }

  updateHUD();
  requestAnimationFrame(loop);
}

// start / reset
function startMatch(){
  currentMap = MAPS[selMap.value] || MAPS.arena;
  AI.skill = selAI.value === 'easy' ? 0.7 : selAI.value === 'normal' ? 0.95 : 1.2;
  resetRound();
  loop();
}

function endGame(text){
  document.getElementById('resultText').textContent = text;
  overlayEnd.classList.add('visible');
  S.click();
}

// utility draw
function roundRect(c,x,y,w,h,r){ c.beginPath(); c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r); c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath(); }

// Bind UI for help
document.getElementById('btnRestart').addEventListener('click', ()=> location.reload());
document.getElementById('btnStart').addEventListener('click', ()=> startMatch());
document.getElementById('btnStart').addEventListener('keydown', e=> e.key==='Enter' && startMatch());

// mouse fire mapping: in topdown mode aim with mouse; in fp mode, fire from center
canvas.addEventListener('mousedown', (e)=>{
  input.down = true;
  if (mode === 'fp') {
    // fire ray from center
    fireFP();
  }
});
canvas.addEventListener('mouseup', ()=> input.down = false);

// FP shooting - cast a single ray from center and create bullet along direction
function fireFP(){
  const ang = player.rot;
  const w = player.weapons[player.weaponIndex];
  if (player.cooldown > 0) return;
  if (player.ammo[w.name] <= 0){ S.click(); return; }
  // spawn fast bullet in direction
  const bx = player.x + Math.cos(ang)*18, by = player.y + Math.sin(ang)*18;
  bullets.push(new Bullet(bx, by, Math.cos(ang)*w.vel, Math.sin(ang)*w.vel, w, player));
  player.ammo[w.name]--;
  player.cooldown = w.fireDelay;
  player.recoil += w.recoil;
  S.shot();
}

// initial map selection
currentMap = MAPS.arena;

// click help overlay when H pressed
document.addEventListener('keydown', e=>{ if (e.key.toLowerCase()==='h') overlayHelp.classList.add('visible'); });
