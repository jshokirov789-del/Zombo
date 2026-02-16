(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });

  const healthEl = document.getElementById('player-health');
  const enemyCountEl = document.getElementById('enemy-count');
  const menuEl = document.getElementById('menu');
  const gameoverEl = document.getElementById('gameover');
  const startBtn = document.getElementById('start-btn');
  const restartBtn = document.getElementById('restart-btn');

  const joystick = document.getElementById('joystick');
  const stick = document.getElementById('stick');
  const jumpBtn = document.getElementById('jump-btn');
  const shootBtn = document.getElementById('shoot-btn');

  const input = {
    left: false,
    right: false,
    jumpPressed: false,
    shoot: false,
    pointerX: 0,
    pointerY: 0,
    pointerActive: false,
    joyX: 0,
    joyY: 0,
    joyActive: false
  };

  const CONFIG = {
    gravity: 2200,
    moveSpeed: 380,
    jumpSpeed: 820,
    fireRate: 0.18,
    bulletSpeed: 920,
    maxFall: 1700,
    enemySpeed: 220,
    enemyAttack: 12,
    enemyCooldown: 0.9
  };

  const TAU = Math.PI * 2;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (min, max) => min + Math.random() * (max - min);

  let width = 0;
  let height = 0;
  let dpr = Math.min(2, window.devicePixelRatio || 1);

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  class Sound {
    constructor() {
      this.ctx = null;
      this.master = null;
    }
    unlock() {
      if (this.ctx) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.12;
      this.master.connect(this.ctx.destination);
    }
    tone(freq, duration, type, gain) {
      if (!this.ctx) return;
      const t0 = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const amp = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      amp.gain.value = 0;
      osc.connect(amp);
      amp.connect(this.master);
      amp.gain.setValueAtTime(0, t0);
      amp.gain.linearRampToValueAtTime(gain, t0 + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    }
    noise(duration, gain) {
      if (!this.ctx) return;
      const length = Math.floor(this.ctx.sampleRate * duration);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
      const src = this.ctx.createBufferSource();
      const amp = this.ctx.createGain();
      amp.gain.value = gain;
      src.buffer = buffer;
      src.connect(amp);
      amp.connect(this.master);
      src.start();
    }
    shoot() {
      this.tone(680 + Math.random() * 80, 0.08, 'square', 0.6);
    }
    jump() {
      this.tone(420, 0.08, 'sine', 0.5);
    }
    hit() {
      this.tone(150, 0.12, 'sawtooth', 0.4);
    }
    explode() {
      this.tone(70, 0.2, 'triangle', 0.7);
      this.noise(0.2, 0.25);
    }
  }

  const sound = new Sound();

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function moveAndCollide(entity, platforms, dt) {
    entity.x += entity.vx * dt;
    for (const p of platforms) {
      if (rectsOverlap(entity, p)) {
        if (entity.vx > 0) entity.x = p.x - entity.w;
        if (entity.vx < 0) entity.x = p.x + p.w;
        entity.vx = 0;
      }
    }

    entity.y += entity.vy * dt;
    entity.onGround = false;
    for (const p of platforms) {
      if (rectsOverlap(entity, p)) {
        if (entity.vy > 0) {
          entity.y = p.y - entity.h;
          entity.vy = 0;
          entity.onGround = true;
        }
        if (entity.vy < 0) {
          entity.y = p.y + p.h;
          entity.vy = 0;
        }
      }
    }
  }

  class Particle {
    constructor(x, y, vx, vy, life, size, color, glow) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.life = life;
      this.maxLife = life;
      this.size = size;
      this.color = color;
      this.glow = glow;
    }
    update(dt) {
      this.life -= dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.vx *= 0.98;
      this.vy *= 0.98;
    }
    draw(ctx) {
      if (this.life <= 0) return;
      const alpha = this.life / this.maxLife;
      ctx.save();
      if (this.glow) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size * (0.6 + 0.4 * alpha), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  class Bullet {
    constructor(x, y, vx, vy) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.life = 1.2;
      this.r = 3;
      this.alive = true;
    }
    update(dt, game) {
      this.life -= dt;
      if (this.life <= 0) {
        this.alive = false;
        return;
      }
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      if (this.x < -200 || this.x > game.level.width + 200 || this.y < -200 || this.y > game.level.height + 200) {
        this.alive = false;
        return;
      }

      if (Math.random() < 0.5) {
        game.spawnParticle(this.x, this.y, -this.vx * 0.02, -this.vy * 0.02, 0.18, 2, 'rgba(90,220,255,0.8)', true);
      }

      for (const p of game.level.platforms) {
        if (rectsOverlap({ x: this.x - this.r, y: this.y - this.r, w: this.r * 2, h: this.r * 2 }, p)) {
          this.alive = false;
          game.spawnImpact(this.x, this.y, 'rgba(120,210,255,0.9)');
          return;
        }
      }

      for (const enemy of game.enemies) {
        if (rectsOverlap({ x: this.x - this.r, y: this.y - this.r, w: this.r * 2, h: this.r * 2 }, enemy)) {
          enemy.takeDamage(24, game);
          this.alive = false;
          game.spawnImpact(this.x, this.y, 'rgba(120,210,255,0.9)');
          return;
        }
      }
    }
    draw(ctx) {
      ctx.fillStyle = '#aef6ff';
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.r, 0, TAU);
      ctx.fill();
    }
  }

  class Player {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.w = 44;
      this.h = 64;
      this.vx = 0;
      this.vy = 0;
      this.health = 100;
      this.maxHealth = 100;
      this.facing = 1;
      this.onGround = false;
      this.fireTimer = 0;
      this.invulnerable = 0;
      this.animTime = 0;
      this.aim = { x: 1, y: 0 };
      this.flash = 0;
    }
    update(dt, game) {
      const moveRaw = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const joyX = input.joyActive ? input.joyX : 0;
      const move = Math.abs(joyX) > 0.15 ? joyX : moveRaw;

      const target = move * CONFIG.moveSpeed;
      this.vx += (target - this.vx) * Math.min(1, dt * 10);
      if (Math.abs(this.vx) < 1) this.vx = 0;
      if (move !== 0) this.facing = move > 0 ? 1 : -1;

      if (input.jumpPressed && this.onGround) {
        this.vy = -CONFIG.jumpSpeed;
        this.onGround = false;
        sound.jump();
        game.spawnDust(this.x + this.w / 2, this.y + this.h);
      }

      this.vy = clamp(this.vy + CONFIG.gravity * dt, -9999, CONFIG.maxFall);
      moveAndCollide(this, game.level.platforms, dt);

      this.animTime += dt * (Math.abs(this.vx) > 10 ? 8 : 2);

      this.fireTimer = Math.max(0, this.fireTimer - dt);
      this.invulnerable = Math.max(0, this.invulnerable - dt);
      this.flash = Math.max(0, this.flash - dt);

      this.aim = game.getAimDirection(this);
      if (Math.abs(this.aim.x) > 0.2) this.facing = this.aim.x > 0 ? 1 : -1;

      if (input.shoot) this.shoot(game);
    }
    idle(dt, game) {
      this.vy = clamp(this.vy + CONFIG.gravity * dt, -9999, CONFIG.maxFall);
      moveAndCollide(this, game.level.platforms, dt);
      this.animTime += dt * 2;
      this.fireTimer = Math.max(0, this.fireTimer - dt);
      this.invulnerable = Math.max(0, this.invulnerable - dt);
      this.flash = Math.max(0, this.flash - dt);
      this.aim = { x: this.facing, y: 0 };
    }
    shoot(game) {
      if (this.fireTimer > 0) return;
      this.fireTimer = CONFIG.fireRate;
      const dir = this.aim;
      const bx = this.x + this.w / 2 + dir.x * 22;
      const by = this.y + this.h * 0.45 + dir.y * 8;
      game.bullets.push(new Bullet(bx, by, dir.x * CONFIG.bulletSpeed, dir.y * CONFIG.bulletSpeed));
      game.spawnMuzzle(bx, by, dir.x, dir.y);
      this.flash = 0.08;
      sound.shoot();
    }
    takeDamage(amount, game) {
      if (this.invulnerable > 0) return;
      this.health = Math.max(0, this.health - amount);
      this.invulnerable = 0.6;
      game.shake = 0.2;
      sound.hit();
      game.spawnBlood(this.x + this.w / 2, this.y + this.h / 2, 'rgba(255,90,120,0.9)');
    }
    draw(ctx) {
      const px = this.x + this.w / 2;
      const py = this.y + this.h / 2;
      const run = Math.min(1, Math.abs(this.vx) / CONFIG.moveSpeed);
      const bob = this.onGround ? Math.sin(this.animTime * 1.4) * 3 * run : 0;
      const legSwing = this.onGround ? Math.sin(this.animTime * 1.6) * 10 * run : -4;

      ctx.save();
      ctx.translate(px, py);
      ctx.scale(this.facing, 1);
      ctx.translate(0, bob);
      ctx.globalAlpha = this.invulnerable > 0 ? 0.6 + Math.sin(this.invulnerable * 30) * 0.3 : 1;

      ctx.save();
      ctx.globalAlpha *= 0.35;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(0, this.h / 2 - 4, 18, 5, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#1b2331';
      ctx.fillRect(-12, -18, 24, 36);
      ctx.fillStyle = '#3de6ff';
      ctx.fillRect(-6, -8, 12, 6);

      ctx.fillStyle = '#d5e8ff';
      ctx.fillRect(-10, -34, 20, 16);
      ctx.fillStyle = '#33455d';
      ctx.fillRect(-10, -20, 20, 6);
      ctx.fillStyle = '#45f2ff';
      ctx.fillRect(-7, -30, 14, 4);

      ctx.strokeStyle = '#3b4a63';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, 16);
      ctx.lineTo(-6 + legSwing, 30);
      ctx.moveTo(6, 16);
      ctx.lineTo(6 - legSwing, 30);
      ctx.stroke();

      const angle = Math.atan2(this.aim.y, this.aim.x);
      ctx.save();
      ctx.rotate(angle);
      ctx.strokeStyle = '#5c6f8a';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(4, -4);
      ctx.lineTo(22, -2);
      ctx.stroke();
      ctx.fillStyle = '#1b1f28';
      ctx.fillRect(18, -6, 14, 6);
      if (this.flash > 0) {
        ctx.fillStyle = 'rgba(255,236,140,0.9)';
        ctx.beginPath();
        ctx.arc(36, -3, 6 + this.flash * 30, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      ctx.restore();
    }
  }

  class Enemy {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.w = 46;
      this.h = 60;
      this.vx = 0;
      this.vy = 0;
      this.health = 60;
      this.facing = 1;
      this.onGround = false;
      this.attackTimer = rand(0.1, 0.6);
      this.animTime = 0;
      this.hurt = 0;
    }
    update(dt, game) {
      const player = game.player;
      const dx = player.x - this.x;
      const dist = Math.abs(dx);
      const dir = dist < 720 ? Math.sign(dx) : 0;

      if (dir !== 0) {
        const target = dir * CONFIG.enemySpeed;
        this.vx += (target - this.vx) * Math.min(1, dt * 6);
        this.facing = dir;
      } else {
        this.vx *= this.onGround ? 0.86 : 0.95;
      }

      this.attackTimer -= dt;
      if (dist < 60 && Math.abs(player.y - this.y) < 40 && this.attackTimer <= 0) {
        player.takeDamage(CONFIG.enemyAttack, game);
        this.attackTimer = CONFIG.enemyCooldown;
      }

      this.vy = clamp(this.vy + CONFIG.gravity * dt, -9999, CONFIG.maxFall);
      moveAndCollide(this, game.level.platforms, dt);
      this.animTime += dt * (Math.abs(this.vx) > 10 ? 6 : 2);
      this.hurt = Math.max(0, this.hurt - dt);
    }
    takeDamage(amount, game) {
      this.health -= amount;
      this.hurt = 0.2;
      game.spawnBlood(this.x + this.w / 2, this.y + this.h / 2, 'rgba(120,255,140,0.9)');
      if (this.health <= 0) {
        sound.explode();
        game.spawnExplosion(this.x + this.w / 2, this.y + this.h / 2);
        game.shake = 0.35;
      }
    }
    draw(ctx) {
      const px = this.x + this.w / 2;
      const py = this.y + this.h / 2;
      const run = Math.min(1, Math.abs(this.vx) / CONFIG.enemySpeed);
      const bob = this.onGround ? Math.sin(this.animTime * 1.4) * 2 * run : 0;
      const legSwing = this.onGround ? Math.sin(this.animTime * 1.4) * 8 * run : -3;

      ctx.save();
      ctx.translate(px, py);
      ctx.scale(this.facing, 1);
      ctx.translate(0, bob);
      ctx.globalAlpha = this.hurt > 0 ? 0.6 : 1;

      ctx.fillStyle = '#1b2a20';
      ctx.fillRect(-12, -16, 24, 32);
      ctx.fillStyle = '#6dff7a';
      ctx.fillRect(-5, -6, 10, 4);

      ctx.fillStyle = '#6a8f5e';
      ctx.fillRect(-9, -30, 18, 14);
      ctx.fillStyle = '#1c2c20';
      ctx.fillRect(-9, -18, 18, 6);
      ctx.fillStyle = '#baff7c';
      ctx.fillRect(-6, -26, 4, 3);
      ctx.fillRect(2, -26, 4, 3);

      ctx.strokeStyle = '#2f4331';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, 14);
      ctx.lineTo(-6 + legSwing, 28);
      ctx.moveTo(6, 14);
      ctx.lineTo(6 - legSwing, 28);
      ctx.stroke();

      ctx.strokeStyle = '#334a38';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-10, -6);
      ctx.lineTo(-22, -2);
      ctx.moveTo(10, -6);
      ctx.lineTo(20, 0);
      ctx.stroke();

      ctx.restore();
    }
  }

  class Level {
    constructor() {
      this.width = 5200;
      this.height = 1400;
      this.platforms = [
        { x: 0, y: 1060, w: 5200, h: 260 },
        { x: 240, y: 860, w: 300, h: 26 },
        { x: 680, y: 720, w: 260, h: 24 },
        { x: 1030, y: 900, w: 360, h: 24 },
        { x: 1450, y: 760, w: 280, h: 24 },
        { x: 1850, y: 640, w: 260, h: 24 },
        { x: 2200, y: 820, w: 340, h: 24 },
        { x: 2640, y: 700, w: 300, h: 24 },
        { x: 3000, y: 560, w: 260, h: 24 },
        { x: 3320, y: 760, w: 360, h: 24 },
        { x: 3800, y: 640, w: 320, h: 24 },
        { x: 4200, y: 520, w: 280, h: 24 },
        { x: 4550, y: 720, w: 320, h: 24 },
        { x: 900, y: 940, w: 90, h: 120 },
        { x: 1680, y: 880, w: 120, h: 180 },
        { x: 2480, y: 900, w: 110, h: 160 },
        { x: 3600, y: 880, w: 90, h: 180 }
      ];
    }
  }

  class Game {
    constructor() {
      this.level = new Level();
      this.player = new Player(240, 300);
      this.enemies = [];
      this.bullets = [];
      this.particles = [];
      this.camera = { x: 0, y: 0 };
      this.time = 0;
      this.spawnTimer = 2;
      this.shake = 0;
      this.state = 'menu';
      this.createBackground();
      this.seedEnemies();
    }
    createBackground() {
      this.stars = [];
      this.fog = [];
      this.lights = [];
      for (let i = 0; i < 120; i++) {
        this.stars.push({ x: rand(0, this.level.width), y: rand(0, this.level.height), r: rand(0.6, 1.8), a: rand(0.2, 0.8), p: rand(0.15, 0.5) });
      }
      for (let i = 0; i < 18; i++) {
        this.fog.push({ x: rand(0, this.level.width), y: rand(100, this.level.height - 200), r: rand(120, 260) });
      }
      for (let i = 0; i < 8; i++) {
        this.lights.push({ x: rand(0, this.level.width), w: rand(120, 260), a: rand(0.05, 0.12) });
      }
    }
    seedEnemies() {
      this.enemies = [];
      for (let i = 0; i < 6; i++) this.spawnEnemy(true);
    }
    reset() {
      this.level = new Level();
      this.player = new Player(240, 300);
      this.enemies = [];
      this.bullets = [];
      this.particles = [];
      this.spawnTimer = 2;
      this.time = 0;
      this.shake = 0;
      this.createBackground();
      this.seedEnemies();
    }
    start() {
      this.reset();
      this.state = 'playing';
      menuEl.classList.remove('show');
      gameoverEl.classList.remove('show');
    }
    gameOver() {
      this.state = 'over';
      gameoverEl.classList.add('show');
    }
    update(dt) {
      this.time += dt;
      if (this.state !== 'playing') {
        this.player.idle(dt, this);
        this.updateCamera(dt);
        this.updateHud();
        return;
      }

      this.player.update(dt, this);

      for (const enemy of this.enemies) enemy.update(dt, this);

      for (let i = this.bullets.length - 1; i >= 0; i--) {
        const bullet = this.bullets[i];
        bullet.update(dt, this);
        if (!bullet.alive) this.bullets.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.update(dt);
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      for (let i = this.enemies.length - 1; i >= 0; i--) {
        if (this.enemies[i].health <= 0) this.enemies.splice(i, 1);
      }

      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        if (this.enemies.length < 14) this.spawnEnemy(false);
        this.spawnTimer = rand(3.2, 5.2);
      }

      this.updateCamera(dt);
      this.shake = Math.max(0, this.shake - dt);

      if (this.player.y > this.level.height + 200) this.player.health = 0;
      if (this.player.health <= 0) this.gameOver();

      this.updateHud();
    }
    updateCamera() {
      const targetX = clamp(this.player.x + this.player.w / 2 - width / 2, 0, this.level.width - width);
      const targetY = clamp(this.player.y + this.player.h / 2 - height * 0.55, 0, this.level.height - height);
      this.camera.x = lerp(this.camera.x, targetX, 0.08);
      this.camera.y = lerp(this.camera.y, targetY, 0.08);
    }
    updateHud() {
      const pct = clamp(this.player.health / this.player.maxHealth, 0, 1);
      healthEl.style.width = `${(pct * 100).toFixed(0)}%`;
      enemyCountEl.textContent = `${this.enemies.length}`;
    }
    spawnEnemy(initial) {
      const side = Math.random() > 0.5 ? 1 : -1;
      let x = initial ? rand(600, 3600) : this.player.x + side * rand(600, 1000);
      x = clamp(x, 120, this.level.width - 120);
      this.enemies.push(new Enemy(x, 200));
    }
    getAimDirection(player) {
      if (input.joyActive && Math.hypot(input.joyX, input.joyY) > 0.2) {
        const len = Math.hypot(input.joyX, input.joyY) || 1;
        return { x: input.joyX / len, y: input.joyY / len };
      }
      if (input.pointerActive) {
        const wx = input.pointerX + this.camera.x;
        const wy = input.pointerY + this.camera.y;
        const dx = wx - (player.x + player.w / 2);
        const dy = wy - (player.y + player.h * 0.45);
        const len = Math.hypot(dx, dy) || 1;
        return { x: dx / len, y: dy / len };
      }
      return { x: player.facing, y: 0 };
    }
    spawnParticle(x, y, vx, vy, life, size, color, glow) {
      this.particles.push(new Particle(x, y, vx, vy, life, size, color, glow));
      if (this.particles.length > 700) this.particles.shift();
    }
    spawnImpact(x, y, color) {
      for (let i = 0; i < 8; i++) {
        const a = rand(0, TAU);
        const speed = rand(80, 220);
        this.spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, rand(0.2, 0.5), rand(2, 4), color, true);
      }
    }
    spawnExplosion(x, y) {
      for (let i = 0; i < 24; i++) {
        const a = rand(0, TAU);
        const speed = rand(60, 260);
        this.spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed, rand(0.4, 0.9), rand(3, 6), 'rgba(255,130,90,0.9)', true);
      }
    }
    spawnMuzzle(x, y, dx, dy) {
      const base = Math.atan2(dy, dx);
      for (let i = 0; i < 6; i++) {
        const angle = base + rand(-0.4, 0.4);
        const speed = rand(80, 160);
        this.spawnParticle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, rand(0.12, 0.25), rand(2, 3), 'rgba(255,236,140,0.9)', true);
      }
    }
    spawnDust(x, y) {
      for (let i = 0; i < 8; i++) {
        const angle = rand(Math.PI, Math.PI * 2);
        const speed = rand(30, 120);
        this.spawnParticle(x, y, Math.cos(angle) * speed, Math.sin(angle) * speed, rand(0.3, 0.6), rand(2, 4), 'rgba(120,160,190,0.6)', false);
      }
    }
    spawnBlood(x, y, color) {
      for (let i = 0; i < 10; i++) {
        const a = rand(0, TAU);
        const speed = rand(40, 180);
        this.spawnParticle(x, y, Math.cos(a) * speed, Math.sin(a) * speed - 40, rand(0.4, 0.8), rand(2, 4), color, true);
      }
    }
    drawBackground() {
      const g = ctx.createLinearGradient(0, 0, 0, height);
      g.addColorStop(0, '#0b1119');
      g.addColorStop(1, '#06080d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);

      for (const s of this.stars) {
        const sx = s.x - this.camera.x * s.p;
        const sy = s.y - this.camera.y * s.p * 0.6;
        if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) continue;
        ctx.globalAlpha = s.a;
        ctx.fillStyle = '#bcd9ff';
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = '#89c6ff';
      for (let i = 0; i < this.fog.length; i++) {
        const f = this.fog[i];
        const drift = Math.sin(this.time * 0.15 + i) * 60;
        const fx = f.x - this.camera.x * 0.4 + drift;
        const fy = f.y - this.camera.y * 0.3;
        if (fx < -f.r || fx > width + f.r || fy < -f.r || fy > height + f.r) continue;
        ctx.beginPath();
        ctx.arc(fx, fy, f.r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < this.lights.length; i++) {
        const l = this.lights[i];
        const offset = Math.sin(this.time * 0.2 + i) * 80;
        const lx = l.x - this.camera.x * 0.2 + offset;
        const grad = ctx.createLinearGradient(lx, 0, lx + l.w, 0);
        grad.addColorStop(0, 'rgba(80,180,255,0)');
        grad.addColorStop(0.5, `rgba(80,180,255,${l.a})`);
        grad.addColorStop(1, 'rgba(80,180,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(lx - width * 0.1, 0, l.w + width * 0.2, height);
      }
      ctx.restore();

      const vg = ctx.createRadialGradient(width / 2, height / 2, width * 0.2, width / 2, height / 2, width * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, width, height);
    }
    drawLevel() {
      for (const p of this.level.platforms) {
        ctx.fillStyle = '#121a24';
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = '#1f2b38';
        ctx.fillRect(p.x, p.y, p.w, Math.min(6, p.h));
        ctx.strokeStyle = 'rgba(90,160,220,0.2)';
        ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
      }
    }
    drawCrosshair() {
      if (!input.pointerActive) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(120,220,255,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(input.pointerX - 8, input.pointerY);
      ctx.lineTo(input.pointerX + 8, input.pointerY);
      ctx.moveTo(input.pointerX, input.pointerY - 8);
      ctx.lineTo(input.pointerX, input.pointerY + 8);
      ctx.stroke();
      ctx.restore();
    }
    render() {
      this.drawBackground();

      const shakeMag = this.shake > 0 ? this.shake * 12 : 0;
      const shakeX = (Math.random() * 2 - 1) * shakeMag;
      const shakeY = (Math.random() * 2 - 1) * shakeMag;

      ctx.save();
      ctx.translate(-this.camera.x + shakeX, -this.camera.y + shakeY);

      this.drawLevel();
      for (const enemy of this.enemies) enemy.draw(ctx);
      this.player.draw(ctx);
      for (const bullet of this.bullets) bullet.draw(ctx);
      for (const particle of this.particles) particle.draw(ctx);

      ctx.restore();

      this.drawCrosshair();
    }
  }

  const game = new Game();
  resize();

  function updateTouchPointer(e, down) {
    if (!e || typeof e.clientX !== 'number' || typeof e.clientY !== 'number') return;
    const rect = canvas.getBoundingClientRect();
    input.pointerX = e.clientX - rect.left;
    input.pointerY = e.clientY - rect.top;
    input.pointerActive = down;
  }

  window.addEventListener('resize', resize);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyA') input.left = true;
    if (e.code === 'KeyD') input.right = true;
    if (e.code === 'KeyW' || e.code === 'Space') {
      if (!e.repeat) input.jumpPressed = true;
      e.preventDefault();
    }
    sound.unlock();
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyA') input.left = false;
    if (e.code === 'KeyD') input.right = false;
  });

  canvas.addEventListener('mousemove', (e) => updateTouchPointer(e, true));
  canvas.addEventListener('mousedown', (e) => {
    updateTouchPointer(e, true);
    input.shoot = true;
    sound.unlock();
  });
  window.addEventListener('mouseup', () => {
    input.shoot = false;
  });
  canvas.addEventListener('mouseleave', () => {
    input.pointerActive = false;
    input.shoot = false;
  });

  let joyId = null;
  function setJoystick(e) {
    const rect = joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const max = rect.width * 0.35;
    const dist = Math.hypot(dx, dy) || 1;
    const scale = dist > max ? max / dist : 1;
    const mx = dx * scale;
    const my = dy * scale;
    stick.style.transform = `translate(${mx}px, ${my}px)`;
    input.joyActive = true;
    input.joyX = mx / max;
    input.joyY = my / max;
  }
  function resetJoystick() {
    input.joyActive = false;
    input.joyX = 0;
    input.joyY = 0;
    stick.style.transform = 'translate(0px, 0px)';
  }

  joystick.addEventListener('pointerdown', (e) => {
    joyId = e.pointerId;
    joystick.setPointerCapture(joyId);
    setJoystick(e);
    sound.unlock();
  });
  joystick.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyId) return;
    setJoystick(e);
  });
  joystick.addEventListener('pointerup', (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null;
    resetJoystick();
  });
  joystick.addEventListener('pointercancel', (e) => {
    if (e.pointerId !== joyId) return;
    joyId = null;
    resetJoystick();
  });

  jumpBtn.addEventListener('pointerdown', (e) => {
    input.jumpPressed = true;
    sound.unlock();
    e.preventDefault();
  });

  shootBtn.addEventListener('pointerdown', (e) => {
    input.shoot = true;
    sound.unlock();
    e.preventDefault();
  });
  shootBtn.addEventListener('pointerup', () => {
    input.shoot = false;
  });
  shootBtn.addEventListener('pointercancel', () => {
    input.shoot = false;
  });

  startBtn.addEventListener('click', () => {
    sound.unlock();
    game.start();
  });

  restartBtn.addEventListener('click', () => {
    sound.unlock();
    game.start();
  });

  let last = 0;
  function loop(ts) {
    if (!last) last = ts;
    const dt = Math.min(0.033, (ts - last) / 1000);
    last = ts;
    game.update(dt);
    game.render();
    input.jumpPressed = false;
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js');
    });
  }
})();
