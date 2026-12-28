/* ==========================================================================
   js/stadium.js — Live 2D Top-Down Round Cricket Stadium Visualizer
   High-DPI HTML5 Canvas with:
     - Animated crowd stands in BOTH active teams' authentic jersey colors
     - Concentric grass mowing stripes, boundary rope, 30-yard dashed circle
     - Brown rectangular pitch, creases, stumps & bails
     - Bowler, Batter, Wicketkeeper, Non-Striker & 8 dynamic fielders
     - Distinct animations for 0 (DOT), 1/2/3/5 (RUNS + fielder chase & throw),
       4 (FOUR past diving fielder + rope flash), 6 (SIX parabolic arc + shadow
       + confetti burst), and WICKET (stump/bail shatter + screen shake)
   ========================================================================== */
(function (global) {
  'use strict';

  const IPLHC = (global.IPLHC = global.IPLHC || {});

  class StadiumCanvas {
    constructor(canvas, frameEl) {
      this.canvas = canvas;
      this.frameEl = frameEl;
      this.ctx = canvas.getContext('2d');
      this.width = 600;
      this.height = 600;
      this.cx = 300;
      this.cy = 300;
      this.radius = 280;
      this.rafId = null;
      this.lastTime = performance.now();

      this.batTeam = IPLHC.Data.getTeam('CSK');
      this.bowlTeam = IPLHC.Data.getTeam('MI');

      this.crowd = [];
      this.particles = [];
      this.flyingBails = [];
      this.dustPuffs = [];
      this.baseFielders = this._initFielders();
      this.activeAnim = null;
      this.ropeFlash = { alpha: 0, color: '#ffe066' };
      this.impactFlash = 0;
      this.crowdExcitement = 0; // 0..1
      this.stumpsBroken = false;
      this.batterShift = { x: 0, y: 0, swing: 0 };
      this.bowlerProgress = 0; // 0 idle, 0..1 running in
      this.ballState = { visible: false, x: 0, y: 0, z: 0, r: 4.5, trail: [] };
      this.textPopup = null;
      this.choosingPulse = false;

      this._buildCrowd();
      this.resize();
      global.addEventListener('resize', () => this.resize());
    }

    _initFielders() {
      // Normalized polar coordinates relative to outfield radius (0..1)
      const layout = [
        { angle: -Math.PI * 0.82, dist: 0.44, name: 'Slip' },
        { angle: -Math.PI * 0.56, dist: 0.54, name: 'Gully' },
        { angle: -Math.PI * 0.28, dist: 0.48, name: 'Point' },
        { angle: -Math.PI * 0.04, dist: 0.72, name: 'Cover' },
        { angle: Math.PI * 0.24, dist: 0.52, name: 'MidOff' },
        { angle: Math.PI * 0.78, dist: 0.52, name: 'MidOn' },
        { angle: Math.PI * 1.02, dist: 0.74, name: 'MidWkt' },
        { angle: Math.PI * 1.32, dist: 0.62, name: 'FineLeg' }
      ];
      return layout.map((f) => ({
        baseAngle: f.angle,
        baseDist: f.dist,
        x: 0,
        y: 0,
        offsetX: 0,
        offsetY: 0,
        dive: 0
      }));
    }

    _buildCrowd() {
      this.crowd = [];
      const rings = 4;
      for (let ring = 0; ring < rings; ring++) {
        const count = 48 + ring * 14;
        const rNorm = 0.865 + ring * 0.032;
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2 + ring * 0.17;
          // Left half supports batting team, right half supports bowling team, mixed pockets
          const isBatSide = Math.cos(angle) < (Math.sin(angle * 3) * 0.22);
          this.crowd.push({
            angle,
            rNorm,
            isBatSide,
            shade: Math.floor(Math.random() * 3),
            phase: Math.random() * Math.PI * 2,
            speed: 2.2 + Math.random() * 2.4,
            size: 2.4 + Math.random() * 1.6
          });
        }
      }
    }

    setTeams(batTeam, bowlTeam) {
      if (batTeam) this.batTeam = batTeam;
      if (bowlTeam) this.bowlTeam = bowlTeam;
    }

    setChoosing(isChoosing) {
      this.choosingPulse = Boolean(isChoosing);
    }

    resize() {
      if (!this.canvas || !this.canvas.parentElement) return;
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const size = Math.max(260, Math.min(rect.width || 420, 620));
      const dpr = Math.min(global.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(size * dpr);
      this.canvas.height = Math.round(size * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.width = size;
      this.height = size;
      this.cx = size / 2;
      this.cy = size / 2;
      this.radius = size * 0.485;
    }

    start() {
      if (this.rafId) return;
      this.lastTime = performance.now();
      const loop = (now) => {
        const dt = Math.min(0.05, (now - this.lastTime) / 1000);
        this.lastTime = now;
        this._update(dt, now / 1000);
        this._render(now / 1000);
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    stop() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    resetBallVisual() {
      this.stumpsBroken = false;
      this.flyingBails = [];
      this.batterShift = { x: 0, y: 0, swing: 0 };
      this.bowlerProgress = 0;
      this.ballState.visible = false;
      this.ballState.trail = [];
      this.baseFielders.forEach((f) => {
        f.offsetX = 0;
        f.offsetY = 0;
        f.dive = 0;
      });
    }

    /**
     * Plays a complete delivery animation for the resolved ball.
     * outcome: 'dot' | 'runs' | 'four' | 'six' | 'wicket'
     */
    playBallAnimation(outcome, runs) {
      this.resetBallVisual();
      const R = this.radius * 0.82; // playing field radius (inside boundary rope)
      const pitchLen = R * 0.34;
      const strikerY = -pitchLen * 0.5 + 8;
      const bowlerStartY = pitchLen * 0.5 + 24;
      const bowlerReleaseY = pitchLen * 0.5 - 6;
      const keeperY = -pitchLen * 0.5 - 24;

      // Pick shot target direction based on run value
      let shotAngle = -Math.PI * 0.2;
      if (runs === 1) shotAngle = Math.PI * (Math.random() > 0.5 ? 0.14 : 0.86);
      else if (runs === 2) shotAngle = Math.PI * (Math.random() > 0.5 ? 0.04 : 0.96);
      else if (runs === 3) shotAngle = Math.PI * (Math.random() > 0.5 ? -0.18 : 1.18);
      else if (runs === 4) shotAngle = Math.PI * (Math.random() > 0.5 ? -0.06 : 1.06);
      else if (runs === 5) shotAngle = Math.PI * (Math.random() > 0.5 ? 0.22 : 0.78);
      else if (runs === 6) shotAngle = -Math.PI * (0.18 + Math.random() * 0.64);
      // Randomize slightly so it feels alive
      shotAngle += (Math.random() - 0.5) * 0.26;

      // Find nearest fielder for runs/four interception
      let targetX = this.cx + Math.cos(shotAngle) * R * 0.65;
      let targetY = this.cy + Math.sin(shotAngle) * R * 0.65;
      if (outcome === 'runs') {
        const distFactor = Math.min(0.88, 0.42 + runs * 0.1);
        targetX = this.cx + Math.cos(shotAngle) * R * distFactor;
        targetY = this.cy + Math.sin(shotAngle) * R * distFactor;
      } else if (outcome === 'four') {
        targetX = this.cx + Math.cos(shotAngle) * R;
        targetY = this.cy + Math.sin(shotAngle) * R;
      } else if (outcome === 'six') {
        targetX = this.cx + Math.cos(shotAngle) * (this.radius * 0.95);
        targetY = this.cy + Math.sin(shotAngle) * (this.radius * 0.95);
      }

      let nearestIdx = 0;
      let minDist = Infinity;
      this.baseFielders.forEach((f, idx) => {
        const fx = this.cx + Math.cos(f.baseAngle) * (f.baseDist * R);
        const fy = this.cy + Math.sin(f.baseAngle) * (f.baseDist * R);
        const d = Math.hypot(fx - targetX, fy - targetY);
        if (d < minDist) {
          minDist = d;
          nearestIdx = idx;
        }
      });

      this.activeAnim = {
        outcome,
        runs,
        elapsed: 0,
        duration: outcome === 'runs' ? 1.85 : outcome === 'six' ? 1.75 : 1.5,
        pitchLen,
        strikerY,
        bowlerStartY,
        bowlerReleaseY,
        keeperY,
        shotAngle,
        targetX,
        targetY,
        fielderIdx: nearestIdx,
        triggeredImpact: false,
        triggeredFinish: false,
        divePoint: null
      };
    }

    _spawnConfetti(x, y, count, colors) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 60 + Math.random() * 190;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 30,
          life: 1.0 + Math.random() * 0.7,
          maxLife: 1.7,
          size: 3 + Math.random() * 4,
          color: colors[i % colors.length],
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 10
        });
      }
    }

    _spawnDust(x, y, count) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 18 + Math.random() * 45;
        this.dustPuffs.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.7,
          r: 3 + Math.random() * 5
        });
      }
    }

    _shatterStumps(sx, sy) {
      this.stumpsBroken = true;
      this.impactFlash = 0.65;
      if (this.frameEl) {
        this.frameEl.classList.remove('shake');
        void this.frameEl.offsetWidth;
        this.frameEl.classList.add('shake');
      }
      // Flying bails + splintered stumps
      const pieces = [
        { vx: -95, vy: -85, len: 10, w: 3, color: '#fef08a' },
        { vx: 110, vy: -75, len: 10, w: 3, color: '#fef08a' },
        { vx: -48, vy: -115, len: 14, w: 3.5, color: '#f8fafc' },
        { vx: 55, vy: -105, len: 14, w: 3.5, color: '#f8fafc' },
        { vx: 10, vy: -135, len: 12, w: 3.5, color: '#ef4444' }
      ];
      pieces.forEach((p) => {
        this.flyingBails.push({
          x: sx,
          y: sy,
          vx: p.vx,
          vy: p.vy,
          angle: Math.random() * Math.PI,
          va: (Math.random() - 0.5) * 18,
          len: p.len,
          w: p.w,
          color: p.color,
          life: 1.2
        });
      });
      this._spawnDust(sx, sy, 10);
    }

    _update(dt) {
      const R = this.radius * 0.82;
      this.crowdExcitement = Math.max(0, this.crowdExcitement - dt * 0.48);
      this.ropeFlash.alpha = Math.max(0, this.ropeFlash.alpha - dt * 1.4);
      this.impactFlash = Math.max(0, this.impactFlash - dt * 2.2);

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 110 * dt;
        p.rot += p.vrot * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      // Update dust puffs
      for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
        const d = this.dustPuffs[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.r += dt * 12;
        d.life -= dt;
        if (d.life <= 0) this.dustPuffs.splice(i, 1);
      }

      // Update flying bails/stumps
      for (let i = this.flyingBails.length - 1; i >= 0; i--) {
        const b = this.flyingBails[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.vx *= 0.94;
        b.vy *= 0.94;
        b.angle += b.va * dt;
        b.life -= dt;
        if (b.life <= 0) this.flyingBails.splice(i, 1);
      }

      // Update popup text
      if (this.textPopup) {
        this.textPopup.life -= dt;
        this.textPopup.y -= dt * 18;
        if (this.textPopup.life <= 0) this.textPopup = null;
      }

      // Update active delivery animation
      if (!this.activeAnim) return;
      const a = this.activeAnim;
      a.elapsed += dt;
      const t = a.elapsed;
      const sx = this.cx;
      const sy = this.cy + a.strikerY;
      const releaseX = this.cx;
      const releaseY = this.cy + a.bowlerReleaseY;

      // Phase 1: Bowler run-up (0.0 -> 0.25s)
      if (t < 0.25) {
        this.bowlerProgress = t / 0.25;
        this.ballState.visible = false;
        return;
      }

      // Phase 2: Delivery flight to striker (0.25 -> 0.55s)
      if (t < 0.55) {
        const p = (t - 0.25) / 0.3;
        this.bowlerProgress = 1;
        this.ballState.visible = true;
        this.ballState.x = releaseX;
        this.ballState.y = releaseY + (sy - releaseY) * p;
        this.ballState.z = Math.sin(p * Math.PI) * 5;
        this._pushTrail(this.ballState.x, this.ballState.y);

        if (a.outcome === 'dot' && p > 0.55) {
          this.batterShift.x = -8 * ((p - 0.55) / 0.45);
        }
        return;
      }

      // Trigger impact effects once at t >= 0.55
      if (!a.triggeredImpact) {
        a.triggeredImpact = true;
        if (a.outcome === 'wicket') {
          this._shatterStumps(sx, sy - 6);
          this.crowdExcitement = 1.0;
          this.textPopup = { text: 'WICKET!', x: sx, y: sy - 24, color: '#ef4444', life: 1.1 };
        } else if (a.outcome === 'dot') {
          this.textPopup = { text: 'DOT BALL', x: sx, y: sy - 20, color: '#cbd5e1', life: 0.95 };
        } else {
          this.batterShift.swing = 1.0;
          this._spawnDust(sx, sy, 5);
        }
      }

      // Decay bat swing
      this.batterShift.swing = Math.max(0, this.batterShift.swing - dt * 4);

      const post = t - 0.55;

      if (a.outcome === 'dot') {
        const p = Math.min(1, post / 0.35);
        this.ballState.x = sx;
        this.ballState.y = sy + (this.cy + a.keeperY - sy) * p;
        this.ballState.z = 0;
        this._pushTrail(this.ballState.x, this.ballState.y);
      } else if (a.outcome === 'wicket') {
        const p = Math.min(1, post / 0.45);
        this.ballState.x = sx + p * 18;
        this.ballState.y = sy - 6 - p * 30;
        this.ballState.z = Math.sin(p * Math.PI) * 8;
        this._pushTrail(this.ballState.x, this.ballState.y);
      } else if (a.outcome === 'runs') {
        const f = this.baseFielders[a.fielderIdx];
        const fBaseX = this.cx + Math.cos(f.baseAngle) * (f.baseDist * R);
        const fBaseY = this.cy + Math.sin(f.baseAngle) * (f.baseDist * R);

        if (post < 0.58) {
          // Ball shoots to gap; nearest fielder sprints to intercept
          const p = post / 0.58;
          const ease = 1 - Math.pow(1 - p, 2);
          this.ballState.x = sx + (a.targetX - sx) * ease;
          this.ballState.y = sy + (a.targetY - sy) * ease;
          this.ballState.z = Math.sin(p * Math.PI) * 6;
          this._pushTrail(this.ballState.x, this.ballState.y);

          const interceptEase = Math.min(1, p * 1.12);
          f.offsetX = (a.targetX - fBaseX) * interceptEase;
          f.offsetY = (a.targetY - fBaseY) * interceptEase;
        } else {
          // Fielder throws ball back to keeper
          if (!a.triggeredFinish) {
            a.triggeredFinish = true;
            this.textPopup = {
              text: `+${a.runs} ${a.runs === 1 ? 'RUN' : 'RUNS'}`,
              x: a.targetX,
              y: a.targetY - 14,
              color: '#38bdf8',
              life: 0.9
            };
            this.crowdExcitement = 0.35;
          }
          const tp = Math.min(1, (post - 0.58) / 0.52);
          const kx = this.cx;
          const ky = this.cy + a.keeperY;
          this.ballState.x = a.targetX + (kx - a.targetX) * tp;
          this.ballState.y = a.targetY + (ky - a.targetY) * tp;
          this.ballState.z = Math.sin(tp * Math.PI) * 14;
          this._pushTrail(this.ballState.x, this.ballState.y);
        }
      } else if (a.outcome === 'four') {
        const f = this.baseFielders[a.fielderIdx];
        const fBaseX = this.cx + Math.cos(f.baseAngle) * (f.baseDist * R);
        const fBaseY = this.cy + Math.sin(f.baseAngle) * (f.baseDist * R);
        const p = Math.min(1, post / 0.62);
        this.ballState.x = sx + (a.targetX - sx) * p;
        this.ballState.y = sy + (a.targetY - sy) * p;
        this.ballState.z = 2;
        this._pushTrail(this.ballState.x, this.ballState.y);

        // Fielder sprints & dives short of the boundary
        const diveX = (fBaseX + a.targetX) * 0.5;
        const diveY = (fBaseY + a.targetY) * 0.5;
        f.offsetX = (diveX - fBaseX) * Math.min(1, p * 1.4);
        f.offsetY = (diveY - fBaseY) * Math.min(1, p * 1.4);
        if (p > 0.42 && f.dive === 0) {
          f.dive = 1;
          this._spawnDust(fBaseX + f.offsetX, fBaseY + f.offsetY, 6);
        }

        if (p >= 1 && !a.triggeredFinish) {
          a.triggeredFinish = true;
          this.ropeFlash = { alpha: 1.0, color: this.batTeam.primary || '#ffe066' };
          this.crowdExcitement = 0.85;
          this._spawnConfetti(a.targetX, a.targetY, 18, [this.batTeam.primary, '#ffe066', '#38bdf8']);
          this.textPopup = { text: 'FOUR!', x: this.cx, y: this.cy - 20, color: '#38bdf8', life: 1.0 };
        }
      } else if (a.outcome === 'six') {
        const p = Math.min(1, post / 0.82);
        this.ballState.x = sx + (a.targetX - sx) * p;
        this.ballState.y = sy + (a.targetY - sy) * p;
        // High parabolic arc simulating altitude!
        this.ballState.z = Math.sin(p * Math.PI) * 58;
        this._pushTrail(this.ballState.x, this.ballState.y);

        if (p >= 1 && !a.triggeredFinish) {
          a.triggeredFinish = true;
          this.ropeFlash = { alpha: 1.0, color: '#ffe066' };
          this.crowdExcitement = 1.0;
          this._spawnConfetti(
            a.targetX,
            a.targetY,
            34,
            [this.batTeam.primary, this.batTeam.secondary, '#ffe066', '#f472b6', '#ffffff']
          );
          this.textPopup = { text: 'SIX!', x: this.cx, y: this.cy - 28, color: '#fde047', life: 1.1 };
        }
      }

      if (t >= a.duration) {
        this.activeAnim = null;
        this.bowlerProgress = 0;
        this.ballState.visible = false;
        this.ballState.trail = [];
        this.baseFielders.forEach((f) => {
          f.offsetX = 0;
          f.offsetY = 0;
          f.dive = 0;
        });
      }
    }

    _pushTrail(x, y) {
      this.ballState.trail.push({ x, y, z: this.ballState.z });
      if (this.ballState.trail.length > 10) {
        this.ballState.trail.shift();
      }
    }

    _render(timeSec) {
      const ctx = this.ctx;
      const { cx, cy, radius } = this;
      ctx.clearRect(0, 0, this.width, this.height);

      // 1. Stadium outer bowl / tiered stands
      const bowlGrad = ctx.createRadialGradient(cx, cy, radius * 0.78, cx, cy, radius * 1.02);
      bowlGrad.addColorStop(0, '#162033');
      bowlGrad.addColorStop(0.5, '#1e293b');
      bowlGrad.addColorStop(1, '#090e1a');
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = bowlGrad;
      ctx.fill();

      // Stand tier separator lines
      [0.85, 0.90, 0.95].forEach((m) => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * m, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // 2. Animated crowd dots colored in active teams' jerseys
      const batColors = this.batTeam.crowdColors || [this.batTeam.primary];
      const bowlColors = this.bowlTeam.crowdColors || [this.bowlTeam.primary];
      const exciteAmp = 1 + this.crowdExcitement * 3.8;
      for (let i = 0; i < this.crowd.length; i++) {
        const c = this.crowd[i];
        const bounce = Math.sin(timeSec * (c.speed + this.crowdExcitement * 6) + c.phase) * exciteAmp * 0.8;
        const rr = radius * c.rNorm + bounce;
        const px = cx + Math.cos(c.angle) * rr;
        const py = cy + Math.sin(c.angle) * rr;
        const pal = c.isBatSide ? batColors : bowlColors;
        ctx.fillStyle = pal[c.shade % pal.length];
        ctx.beginPath();
        ctx.arc(px, py, c.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Concentric green grass outfield with mowing stripes
      const fieldR = radius * 0.82;
      const grassGrad = ctx.createRadialGradient(cx, cy, fieldR * 0.1, cx, cy, fieldR);
      grassGrad.addColorStop(0, '#239652');
      grassGrad.addColorStop(0.6, '#18753e');
      grassGrad.addColorStop(1, '#0f512a');
      ctx.beginPath();
      ctx.arc(cx, cy, fieldR, 0, Math.PI * 2);
      ctx.fillStyle = grassGrad;
      ctx.fill();

      // Subtle concentric mowing bands
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, fieldR, 0, Math.PI * 2);
      ctx.clip();
      for (let ring = 0; ring < 7; ring += 2) {
        ctx.beginPath();
        ctx.arc(cx, cy, fieldR * ((ring + 1) / 7), 0, Math.PI * 2);
        ctx.arc(cx, cy, fieldR * (ring / 7), 0, Math.PI * 2, true);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        ctx.fill();
      }
      // Diagonal soft turf shine
      ctx.fillStyle = 'rgba(255,255,255,0.025)';
      for (let s = -fieldR; s < fieldR; s += 26) {
        ctx.fillRect(cx + s, cy - fieldR, 12, fieldR * 2);
      }
      ctx.restore();

      // 4. Boundary rope (flashes on 4 / 6)
      ctx.beginPath();
      ctx.arc(cx, cy, fieldR - 3, 0, Math.PI * 2);
      ctx.lineWidth = this.ropeFlash.alpha > 0.05 ? 5 + this.ropeFlash.alpha * 3 : 3.2;
      ctx.strokeStyle = this.ropeFlash.alpha > 0.05 ? this.ropeFlash.color : 'rgba(248, 250, 252, 0.86)';
      ctx.stroke();

      if (this.ropeFlash.alpha > 0.05) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, fieldR - 3, 0, Math.PI * 2);
        ctx.lineWidth = 10;
        ctx.strokeStyle = IPLHC.Data.hexToRgba(this.ropeFlash.color, this.ropeFlash.alpha * 0.45);
        ctx.stroke();
        ctx.restore();
      }

      // 5. White 30-yard dashed inner circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, fieldR * 0.48, 0, Math.PI * 2);
      ctx.setLineDash([7, 7]);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(255,255,255,0.52)';
      ctx.stroke();
      ctx.restore();

      // Subtle choosing ring pulse on inner circle
      if (this.choosingPulse) {
        const pulseA = 0.14 + Math.sin(timeSec * 5) * 0.1;
        ctx.beginPath();
        ctx.arc(cx, cy, fieldR * 0.48, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(34, 211, 238, ${pulseA})`;
        ctx.lineWidth = 6;
        ctx.stroke();
      }

      // 6. Central brown rectangular pitch + creases
      const pitchLen = fieldR * 0.34;
      const pitchW = Math.max(24, fieldR * 0.115);
      const px0 = cx - pitchW / 2;
      const py0 = cy - pitchLen / 2;

      // Compatibility helper for older Android WebViews lacking ctx.roundRect
      const drawRoundRect = (x, y, w, h, r) => {
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(x, y, w, h, r);
        } else {
          ctx.beginPath();
          ctx.moveTo(x + r, y);
          ctx.lineTo(x + w - r, y);
          ctx.quadraticCurveTo(x + w, y, x + w, y + r);
          ctx.lineTo(x + w, y + h - r);
          ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
          ctx.lineTo(x + r, y + h);
          ctx.quadraticCurveTo(x, y + h, x, y + h - r);
          ctx.lineTo(x, y + r);
          ctx.quadraticCurveTo(x, y, x + r, y);
          ctx.closePath();
        }
      };

      // Pitch shadow
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      drawRoundRect(px0 - 2, py0 - 2, pitchW + 4, pitchLen + 4, 6);
      ctx.fill();

      // Pitch clay
      const pitchGrad = ctx.createLinearGradient(px0, py0, px0 + pitchW, py0);
      pitchGrad.addColorStop(0, '#b58d58');
      pitchGrad.addColorStop(0.5, '#d6b582');
      pitchGrad.addColorStop(1, '#b58d58');
      ctx.fillStyle = pitchGrad;
      drawRoundRect(px0, py0, pitchW, pitchLen, 4);
      ctx.fill();

      // Crease lines
      ctx.strokeStyle = 'rgba(255,255,255,0.88)';
      ctx.lineWidth = 1.5;
      const topCreaseY = py0 + 13;
      const botCreaseY = py0 + pitchLen - 13;
      [topCreaseY, botCreaseY].forEach((cyLine) => {
        ctx.beginPath();
        ctx.moveTo(px0 - 5, cyLine);
        ctx.lineTo(px0 + pitchW + 5, cyLine);
        ctx.stroke();
      });

      // Stumps & bails (both ends)
      const drawStumps = (sy, broken) => {
        if (broken) {
          // Small stump sockets / knocked marks
          ctx.fillStyle = '#451a03';
          [-4, 0, 4].forEach((dx) => {
            ctx.beginPath();
            ctx.arc(cx + dx, sy, 1.5, 0, Math.PI * 2);
            ctx.fill();
          });
          return;
        }
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 0.8;
        [-4.5, 0, 4.5].forEach((dx) => {
          ctx.beginPath();
          ctx.arc(cx + dx, sy, 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
        // Bails
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx - 4.5, sy);
        ctx.lineTo(cx + 4.5, sy);
        ctx.stroke();
      };
      drawStumps(py0 + 6, this.stumpsBroken);
      drawStumps(py0 + pitchLen - 6, false);

      // 7. Fielders (bowling team jersey)
      this.baseFielders.forEach((f) => {
        const fx = cx + Math.cos(f.baseAngle) * (f.baseDist * fieldR) + f.offsetX;
        const fy = cy + Math.sin(f.baseAngle) * (f.baseDist * fieldR) + f.offsetY;
        this._drawPlayer(fx, fy, this.bowlTeam.primary, this.bowlTeam.secondary, 6.4, f.dive ? 1.45 : 1);
      });

      // Wicketkeeper (behind striker stumps)
      this._drawPlayer(cx, py0 - 16, this.bowlTeam.primary, '#ffffff', 6.8, 1);

      // Non-striker (subtle)
      this._drawPlayer(cx + pitchW * 0.65, py0 + pitchLen - 16, this.batTeam.primary, this.batTeam.secondary, 5.8, 1);

      // Bowler (runs in)
      const bowlerY = (py0 + pitchLen + 24) - this.bowlerProgress * 28;
      this._drawPlayer(cx - 5, bowlerY, this.bowlTeam.primary, '#ffe066', 7.4, 1);

      // Batter (striker crease) with bat
      const bx = cx + this.batterShift.x;
      const by = py0 + 16 + this.batterShift.y;
      ctx.save();
      ctx.translate(bx, by);
      const batAngle = this.batterShift.swing > 0 ? -0.9 + (1 - this.batterShift.swing) * 2.1 : 0.45;
      ctx.rotate(batAngle);
      ctx.fillStyle = '#e6c28b';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1;
      drawRoundRect(4, -2, 13, 4, 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      this._drawPlayer(bx, by, this.batTeam.primary, '#ffffff', 7.8, 1);

      // Dust puffs
      this.dustPuffs.forEach((d) => {
        ctx.fillStyle = `rgba(226, 232, 240, ${(d.life / d.maxLife) * 0.45})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Flying stumps/bails
      this.flyingBails.forEach((b) => {
        ctx.save();
        ctx.globalAlpha = Math.max(0, b.life);
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.fillStyle = b.color;
        ctx.fillRect(-b.len / 2, -b.w / 2, b.len, b.w);
        ctx.restore();
      });

      // 8. Ball trail + ground shadow + ball (height scaled!)
      if (this.ballState.visible) {
        for (let i = 0; i < this.ballState.trail.length; i++) {
          const tr = this.ballState.trail[i];
          const a = ((i + 1) / this.ballState.trail.length) * 0.4;
          const r = 2.2 + (i / this.ballState.trail.length) * 2.4 + tr.z * 0.06;
          ctx.fillStyle = `rgba(255, 245, 200, ${a})`;
          ctx.beginPath();
          ctx.arc(tr.x, tr.y - tr.z * 0.55, r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Ground shadow (offset to show height clearly!)
        const z = this.ballState.z;
        ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.16, 0.42 - z * 0.004)})`;
        ctx.beginPath();
        ctx.ellipse(
          this.ballState.x + z * 0.28,
          this.ballState.y + z * 0.22 + 2,
          Math.max(2.5, 4.8 - z * 0.03),
          Math.max(1.8, 3.6 - z * 0.02),
          0, 0, Math.PI * 2
        );
        ctx.fill();

        // Cricket ball (white match ball for T20/IPL broadcast look)
        const visualR = this.ballState.r + z * 0.14;
        const bxBall = this.ballState.x;
        const byBall = this.ballState.y - z * 0.55;
        ctx.beginPath();
        ctx.arc(bxBall, byBall, visualR, 0, Math.PI * 2);
        ctx.fillStyle = '#f8fafc';
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = '#dc2626';
        ctx.stroke();
      }

      // 9. Confetti burst particles
      this.particles.forEach((p) => {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.6));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        ctx.restore();
      });

      // 10. Impact red flash on wicket
      if (this.impactFlash > 0.02) {
        ctx.fillStyle = `rgba(239, 68, 68, ${this.impactFlash * 0.26})`;
        ctx.fillRect(0, 0, this.width, this.height);
      }

      // 11. Floating mini outcome popup on canvas
      if (this.textPopup) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, this.textPopup.life * 1.4));
        ctx.font = '900 18px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(2, 6, 23, 0.9)';
        ctx.strokeText(this.textPopup.text, this.textPopup.x, this.textPopup.y);
        ctx.fillStyle = this.textPopup.color;
        ctx.fillText(this.textPopup.text, this.textPopup.x, this.textPopup.y);
        ctx.restore();
      }

      // 12. Subtle stadium corner floodlight glow
      const corners = [
        [this.width * 0.08, this.height * 0.08],
        [this.width * 0.92, this.height * 0.08]
      ];
      corners.forEach(([lx, ly]) => {
        const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, radius * 0.36);
        lg.addColorStop(0, 'rgba(255, 255, 230, 0.14)');
        lg.addColorStop(1, 'rgba(255, 255, 230, 0)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, 0, this.width, this.height);
      });
    }

    _drawPlayer(x, y, primary, ringColor, r, stretchX) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(x, y);
      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(0, 3.2, r * (stretchX || 1), r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      // Body dot
      ctx.fillStyle = primary || '#f59e0b';
      ctx.strokeStyle = ringColor || '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (stretchX || 1), r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  IPLHC.StadiumCanvas = StadiumCanvas;
})(window);
