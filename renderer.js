// Layered 2D Canvas renderer for SUNSET APEX
(function (global) {
  'use strict';

  class Renderer {
    constructor(canvas, minimapCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.minimapCanvas = minimapCanvas;
      this.mctx = minimapCanvas.getContext('2d');

      this.dpr = 1;
      this.viewW = 1280;
      this.viewH = 720;

      // Offscreen baked track & persistent skid layer
      this.trackCanvas = document.createElement('canvas');
      this.tctx = this.trackCanvas.getContext('2d');
      this.skidCanvas = document.createElement('canvas');
      this.sctx = this.skidCanvas.getContext('2d');
      this.bakeScale = 0.72; // crisp yet memory-friendly (~2600x1800)
      this.activeTrack = null;

      // Camera state
      this.camX = 0;
      this.camY = 0;
      this.camZoom = 0.92;
      this.shakeMag = 0;

      // Particles & floating texts
      this.particles = [];
      this.popups = [];
      this.time = 0;

      this.resize();
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      this.canvas.width = Math.floor(this.viewW * this.dpr);
      this.canvas.height = Math.floor(this.viewH * this.dpr);
      this.canvas.style.width = this.viewW + 'px';
      this.canvas.style.height = this.viewH + 'px';
    }

    addShake(amount) {
      this.shakeMag = Math.min(18, this.shakeMag + amount);
    }

    spawnParticle(p) {
      if (this.particles.length > 520) this.particles.shift();
      this.particles.push(p);
    }

    spawnPopup(x, y, text, color = '#ffd166', scale = 1) {
      this.popups.push({
        x,
        y,
        vy: -54,
        text,
        color,
        life: 1.05,
        maxLife: 1.05,
        scale,
      });
    }

    clearSkids() {
      this.sctx.clearRect(0, 0, this.skidCanvas.width, this.skidCanvas.height);
    }

    clearFX() {
      this.particles.length = 0;
      this.popups.length = 0;
      this.shakeMag = 0;
    }

    bakeTrack(track) {
      this.activeTrack = track;
      const b = track.bounds;
      const s = this.bakeScale;
      const cw = Math.ceil(b.width * s);
      const ch = Math.ceil(b.height * s);

      this.trackCanvas.width = cw;
      this.trackCanvas.height = ch;
      this.skidCanvas.width = cw;
      this.skidCanvas.height = ch;

      const ctx = this.tctx;
      ctx.save();
      ctx.scale(s, s);
      ctx.translate(-b.minX, -b.minY);

      const theme = track.theme;

      // 1. Base biome backdrop
      ctx.fillStyle = theme.bg;
      ctx.fillRect(b.minX, b.minY, b.width, b.height);

      // 2. Sculpted island / mesa / valley contour around track
      this._drawTrackPolygon(ctx, track, 290, theme.bgPattern === 'sea' ? '#6bc5d6' : theme.groundAlt, true);
      if (theme.bgPattern === 'sea') {
        this._drawTrackPolygon(ctx, track, 245, '#b6e6ea', true);
      }
      this._drawTrackPolygon(ctx, track, 210, theme.ground, true);
      this._drawTrackPolygon(ctx, track, 118, theme.grass, true);

      // Subtle organic ground grain patches
      ctx.save();
      const seedCount = 260;
      for (let i = 0; i < seedCount; i++) {
        const idx = (i * 37) % track.count;
        const p = track.samples[idx];
        const ang = i * 2.39996;
        const dist = 165 + ((i * 73) % 420);
        const gx = p.x + Math.cos(ang) * dist;
        const gy = p.y + Math.sin(ang) * dist;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
        ctx.beginPath();
        ctx.ellipse(gx, gy, 42 + (i % 45), 26 + (i % 30), ang, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 3. Runoff gravel / sand shoulder
      this._drawCenterStroke(ctx, track, track.runoff * 2, theme.runoff, 0, true);

      // 4. White guardrail border walls (outer edge of runoff)
      this._drawBorderLines(ctx, track, track.runoff - 2, 10, 'rgba(0,0,0,0.22)');
      this._drawBorderLines(ctx, track, track.runoff - 4, 7, theme.wall);

      // 5. Asphalt base + subtle edge bevel
      this._drawCenterStroke(ctx, track, 16, '#1f242b', 0, false);
      this._drawCenterStroke(ctx, track, 0, theme.asphalt, 0, false);

      // Subtle asphalt speckle texture along road
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < track.count; i++) {
        const p = track.samples[i];
        for (let k = 0; k < 5; k++) {
          const rand1 = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
          const f1 = rand1 - Math.floor(rand1);
          const rand2 = Math.sin(i * 45.12 + k * 19.81) * 19452.123;
          const f2 = rand2 - Math.floor(rand2);
          const lat = (f1 - 0.5) * p.halfW * 1.75;
          ctx.fillStyle = f2 > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)';
          ctx.fillRect(p.x + p.nx * lat, p.y + p.ny * lat, 3.5, 3.5);
        }
      }
      ctx.restore();

      // 6. Dark rubber racing groove along ideal line
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i <= track.count; i++) {
        const p = track.samples[i % track.count];
        const apexOff = Math.max(-0.46, Math.min(0.46, p.curv * 200)) * p.halfW;
        const rx = p.x + p.nx * apexOff;
        const ry = p.y + p.ny * apexOff;
        if (i === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.strokeStyle = 'rgba(12, 15, 19, 0.24)';
      ctx.lineWidth = 34;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // 7. Crisp edge lines
      this._drawEdgeStripes(ctx, track, -3, 4, 'rgba(255,255,255,0.72)');

      // 8. Alternating painted kerbs on corners
      this._drawKerbs(ctx, track);

      // 9. Faint center dashed racing guide
      ctx.save();
      ctx.setLineDash([24, 30]);
      ctx.beginPath();
      for (let i = 0; i <= track.count; i++) {
        const p = track.samples[i % track.count];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = theme.asphaltLine;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();

      // 10. Checkered Start / Finish Line & Starting Grid Slots
      this._drawStartFinish(ctx, track);

      // 11. Tire Barrier Stacks on tight outer corners
      for (const bar of track.barriers) {
        ctx.save();
        ctx.translate(bar.x, bar.y);
        ctx.rotate(bar.angle);
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.fillRect(-16, -5, 34, 15);
        for (let k = -1; k <= 1; k++) {
          ctx.fillStyle = k === 0 ? '#e63946' : '#f1f5f9';
          ctx.beginPath();
          ctx.arc(k * 10, 0, 6.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#22262d';
          ctx.beginPath();
          ctx.arc(k * 10, 0, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 12. Scenic environment props (grandstand, trees, villas, mesas, chalets)
      for (const prop of track.props) {
        this._drawProp(ctx, prop);
      }

      ctx.restore();
    }

    _drawTrackPolygon(ctx, track, extraWidth, color, useHalfW) {
      ctx.save();
      ctx.beginPath();
      const s = track.samples;
      for (let i = 0; i <= track.count; i++) {
        const p = s[i % track.count];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const avgW = s[0].halfW * 2;
      ctx.lineWidth = (useHalfW ? avgW : 0) + extraWidth * 2;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.restore();
    }

    _drawCenterStroke(ctx, track, extraWidth, color, offset, includeRunoff) {
      const s = track.samples;
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (let i = 0; i < track.count; i++) {
        const a = s[i];
        const b = s[(i + 1) % track.count];
        const wa = a.halfW + extraWidth * 0.5;
        const wb = b.halfW + extraWidth * 0.5;
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * (wa + offset), a.y + a.ny * (wa + offset));
        ctx.lineTo(b.x + b.nx * (wb + offset), b.y + b.ny * (wb + offset));
        ctx.lineTo(b.x - b.nx * (wb - offset), b.y - b.ny * (wb - offset));
        ctx.lineTo(a.x - a.nx * (wa - offset), a.y - a.ny * (wa - offset));
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawEdgeStripes(ctx, track, offsetFromEdge, lineWidth, color) {
      const s = track.samples;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        for (let i = 0; i <= track.count; i++) {
          const p = s[i % track.count];
          const d = (p.halfW + offsetFromEdge) * side;
          const x = p.x + p.nx * d;
          const y = p.y + p.ny * d;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawBorderLines(ctx, track, distFromEdge, lineWidth, color) {
      this._drawEdgeStripes(ctx, track, distFromEdge, lineWidth, color);
    }

    _drawKerbs(ctx, track) {
      const s = track.samples;
      const theme = track.theme;
      ctx.save();
      for (let i = 0; i < track.count; i++) {
        const a = s[i];
        const b = s[(i + 1) % track.count];
        const absC = Math.abs(a.curv);
        if (absC < 0.00088) continue;
        const side = a.curv >= 0 ? 1 : -1;
        // Draw kerb on inside edge of every corner
        const drawSide = (sd) => {
          const wIn = a.halfW - 4;
          const wOut = a.halfW + 10;
          const wbIn = b.halfW - 4;
          const wbOut = b.halfW + 10;
          ctx.fillStyle = i % 2 === 0 ? theme.kerbA : theme.kerbB;
          ctx.beginPath();
          ctx.moveTo(a.x + a.nx * sd * wIn, a.y + a.ny * sd * wIn);
          ctx.lineTo(b.x + b.nx * sd * wbIn, b.y + b.ny * sd * wbIn);
          ctx.lineTo(b.x + b.nx * sd * wbOut, b.y + b.ny * sd * wbOut);
          ctx.lineTo(a.x + a.nx * sd * wOut, a.y + a.ny * sd * wOut);
          ctx.closePath();
          ctx.fill();
        };
        drawSide(side);
        if (absC > 0.0018) drawSide(-side);
      }
      ctx.restore();
    }

    _drawStartFinish(ctx, track) {
      const p = track.samples[0];
      const ang = Math.atan2(p.ty, p.tx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);

      // Checkered strip
      const cols = 3;
      const rows = Math.floor((p.halfW * 2) / 14);
      const cellH = (p.halfW * 2) / rows;
      const cellW = 12;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          ctx.fillStyle = (c + r) % 2 === 0 ? '#faf8f2' : '#1b2026';
          ctx.fillRect(-cols * cellW * 0.5 + c * cellW, -p.halfW + r * cellH, cellW, cellH + 0.5);
        }
      }

      // Starting grid bracket boxes behind line
      ctx.strokeStyle = 'rgba(255,255,255,0.62)';
      ctx.lineWidth = 3;
      for (let slot = 0; slot < 6; slot++) {
        const row = Math.floor(slot / 2);
        const side = slot % 2 === 0 ? -1 : 1;
        const gx = -88 - row * 72;
        const gy = side * Math.min(36, p.halfW * 0.42);
        ctx.beginPath();
        ctx.moveTo(gx + 16, gy - 15);
        ctx.lineTo(gx + 26, gy - 15);
        ctx.lineTo(gx + 26, gy + 15);
        ctx.lineTo(gx + 16, gy + 15);
        ctx.stroke();
      }

      // Overhead Start Gantry shadows
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(10, -p.halfW - 22, 16, p.halfW * 2 + 44);
      // Gantry banner pillars
      ctx.fillStyle = '#e7edf2';
      ctx.fillRect(-10, -p.halfW - 24, 20, 14);
      ctx.fillRect(-10, p.halfW + 10, 20, 14);

      ctx.restore();
    }

    _drawProp(ctx, p) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(p.scale, p.scale);

      const shadowX = 9;
      const shadowY = 11;

      if (p.type === 'palm') {
        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.arc(shadowX, shadowY, 22, 0, Math.PI * 2);
        ctx.fill();
        // Fronds
        for (let i = 0; i < 7; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI * 2) / 7);
          ctx.fillStyle = i % 2 === 0 ? '#4d9b52' : '#3a7d44';
          ctx.beginPath();
          ctx.ellipse(14, 0, 15, 5.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = '#6c4d2d';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'pine') {
        ctx.fillStyle = 'rgba(0,0,0,0.26)';
        ctx.beginPath();
        ctx.arc(shadowX, shadowY, 21, 0, Math.PI * 2);
        ctx.fill();
        const cols = ['#1f4b39', '#285e46', '#337556'];
        const rads = [22, 16, 9];
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = cols[k];
          ctx.beginPath();
          for (let i = 0; i < 9; i++) {
            const a = (i * Math.PI * 2) / 9 + k * 0.35;
            const r = i % 2 === 0 ? rads[k] : rads[k] * 0.68;
            if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (p.type === 'villa') {
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.fillRect(-19 + 8, -14 + 9, 44, 34);
        ctx.fillStyle = '#f5ede0';
        ctx.fillRect(-20, -15, 40, 30);
        // Terracotta pitched roof
        ctx.fillStyle = p.tint > 0.5 ? '#c95c3e' : '#d66e45';
        ctx.fillRect(-22, -17, 44, 17);
        ctx.fillStyle = p.tint > 0.5 ? '#b34b2f' : '#bd5932';
        ctx.fillRect(-22, 0, 44, 17);
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(-22, -1, 44, 2);
      } else if (p.type === 'chalet') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(-24 + 9, -16 + 10, 52, 36);
        ctx.fillStyle = '#5c3c28';
        ctx.fillRect(-26, -18, 52, 18);
        ctx.fillStyle = '#472c1c';
        ctx.fillRect(-26, 0, 52, 18);
        ctx.fillStyle = '#dce7ed';
        ctx.fillRect(-22, -14, 12, 10);
        ctx.fillRect(6, -12, 14, 8);
      } else if (p.type === 'umbrella') {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.arc(5, 6, 13, 0, Math.PI * 2);
        ctx.fill();
        const cols = ['#ff6a3d', '#faf6ef'];
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = cols[i % 2];
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 12, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3);
          ctx.closePath();
          ctx.fill();
        }
      } else if (p.type === 'cactus') {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(6, 7, 10, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#4f8c54';
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.arc(-8, 1, 4.2, 0, Math.PI * 2);
        ctx.arc(8, -2, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'bush' || p.type === 'bushDry') {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.beginPath();
        ctx.arc(5, 5, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.type === 'bush' ? '#588c46' : '#8c7a49';
        ctx.beginPath();
        ctx.arc(-4, -2, 8, 0, Math.PI * 2);
        ctx.arc(5, 3, 7, 0, Math.PI * 2);
        ctx.arc(2, -5, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'rock' || p.type === 'rockRed' || p.type === 'slate') {
        ctx.fillStyle = 'rgba(0,0,0,0.24)';
        ctx.beginPath();
        ctx.ellipse(6, 7, 18, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p.type === 'rockRed' ? '#9e4c32' : p.type === 'slate' ? '#5d6b73' : '#9c9689';
        ctx.beginPath();
        ctx.ellipse(0, 0, 17, 12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.beginPath();
        ctx.ellipse(-4, -3, 9, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'mesa') {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.ellipse(12, 14, 58, 42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#9c4529';
        ctx.beginPath();
        ctx.ellipse(0, 0, 56, 40, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ba5a37';
        ctx.beginPath();
        ctx.ellipse(-3, -3, 42, 29, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d47c4f';
        ctx.beginPath();
        ctx.ellipse(-5, -5, 28, 18, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'grandstand') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(-130 + 10, -28 + 12, 260, 56);
        ctx.fillStyle = '#ece6db';
        ctx.fillRect(-130, -28, 260, 56);
        // Tiered seating stripes
        const seatCols = ['#ff5d38', '#f5f0e6', '#25b8d9', '#f5f0e6', '#ff9f1c'];
        for (let r = 0; r < 5; r++) {
          ctx.fillStyle = seatCols[r];
          ctx.fillRect(-124, -22 + r * 9.5, 248, 7);
        }
        // Roof lip
        ctx.fillStyle = '#1f2933';
        ctx.fillRect(-132, -32, 264, 10);
      } else if (p.type === 'pitbox') {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(-105 + 8, -22 + 9, 210, 44);
        ctx.fillStyle = '#2d3742';
        ctx.fillRect(-105, -22, 210, 44);
        ctx.fillStyle = '#e8eff4';
        ctx.fillRect(-98, -15, 196, 30);
        // Pit bay dividers
        ctx.fillStyle = '#ff6a3d';
        for (let i = -3; i <= 3; i++) {
          ctx.fillRect(i * 28 - 2, -22, 4, 44);
        }
      } else if (p.type === 'lighthouse') {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.beginPath();
        ctx.arc(10, 12, 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d4c3a1';
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8f5ef';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e63946';
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff5b8';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'sakura') {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.arc(shadowX, shadowY, 22, 0, Math.PI * 2);
        ctx.fill();
        const cols = ['#e87ea1', '#f7a1c0', '#ffd0e1'];
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = cols[k];
          ctx.beginPath();
          ctx.arc(k === 1 ? -6 : k === 2 ? 5 : 0, k === 1 ? -4 : k === 2 ? 4 : 0, 17 - k * 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#6d4c41';
        ctx.beginPath();
        ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'lantern') {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(-5, -4, 14, 14);
        ctx.fillStyle = '#a0999d';
        ctx.fillRect(-7, -7, 14, 14);
        ctx.fillStyle = 'rgba(255, 220, 130, 0.32)';
        ctx.beginPath();
        ctx.arc(0, 0, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe58f';
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'torii') {
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.fillRect(-46, 0, 102, 20);
        // Columns
        ctx.fillStyle = '#c82333';
        ctx.fillRect(-38, -8, 12, 16);
        ctx.fillRect(26, -8, 12, 16);
        // Top beam
        ctx.fillStyle = '#e03131';
        ctx.fillRect(-54, -12, 108, 14);
        ctx.fillStyle = '#1f232b';
        ctx.fillRect(-56, -15, 112, 6);
        // Plaque
        ctx.fillStyle = '#ffd43b';
        ctx.fillRect(-6, -11, 12, 10);
      } else if (p.type === 'boat') {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(5, 7, 26, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(26, 0);
        ctx.quadraticCurveTo(10, -11, -24, -8);
        ctx.lineTo(-24, 8);
        ctx.quadraticCurveTo(10, 11, 26, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = p.tint > 0.5 ? '#ff6a3d' : '#1fa3b8';
        ctx.fillRect(-16, -5, 16, 10);
        ctx.fillStyle = '#f5f0e6';
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(14, 0);
        ctx.lineTo(0, 4);
        ctx.closePath();
        ctx.fill();
      } else if (p.type === 'dock') {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(-26 + 5, -10 + 6, 52, 20);
        ctx.fillStyle = '#a47551';
        ctx.fillRect(-26, -10, 52, 20);
        ctx.fillStyle = '#7c5335';
        for (let x = -22; x <= 22; x += 8) {
          ctx.fillRect(x, -10, 2, 20);
        }
      } else if (p.type === 'basalt') {
        ctx.fillStyle = 'rgba(0,0,0,0.34)';
        ctx.beginPath();
        ctx.ellipse(8, 9, 24, 17, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2d282c';
        ctx.beginPath();
        ctx.ellipse(0, 0, 22, 16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#473e42';
        ctx.beginPath();
        ctx.ellipse(-4, -3, 12, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'lavaPool') {
        const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 28);
        grad.addColorStop(0, '#ffe066');
        grad.addColorStop(0.45, '#ff6b1a');
        grad.addColorStop(0.85, '#9e2412');
        grad.addColorStop(1, 'rgba(60, 20, 14, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(0, 0, 28, 20, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'volcanoCone') {
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath();
        ctx.arc(14, 16, 86, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2c2224';
        ctx.beginPath();
        ctx.arc(0, 0, 84, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#45312e';
        ctx.beginPath();
        ctx.arc(-4, -4, 62, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createRadialGradient(0, 0, 6, 0, 0, 42);
        g.addColorStop(0, '#fff3a1');
        g.addColorStop(0.4, '#ff6a1a');
        g.addColorStop(0.8, '#b82510');
        g.addColorStop(1, '#3d1f18');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 40, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    addSkidMarks(car) {
      if (!this.activeTrack) return;
      const b = this.activeTrack.bounds;
      const s = this.bakeScale;

      const rearDist = -14;
      const halfTrack = 10.5;
      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);
      const rx = -fy;
      const ry = fx;

      const lx = car.x + fx * rearDist - rx * halfTrack;
      const ly = car.y + fy * rearDist - ry * halfTrack;
      const rwx = car.x + fx * rearDist + rx * halfTrack;
      const rwy = car.y + fy * rearDist + ry * halfTrack;

      const shouldDraw = (car.drifting || car.slipIntensity > 0.34 || (car.braking && car.speed > 180)) && car.speed > 80;

      if (shouldDraw && car.lastSkidL && car.lastSkidR) {
        if (Math.hypot(lx - car.lastSkidL.x, ly - car.lastSkidL.y) < 42) {
          const ctx = this.sctx;
          ctx.save();
          ctx.scale(s, s);
          ctx.translate(-b.minX, -b.minY);
          const alpha = car.offTrack ? 0.22 : Math.min(0.42, 0.16 + car.slipIntensity * 0.26);
          ctx.strokeStyle = car.offTrack
            ? `rgba(110, 78, 46, ${alpha})`
            : `rgba(16, 18, 22, ${alpha})`;
          ctx.lineWidth = car.offTrack ? 5.2 : 4.2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(car.lastSkidL.x, car.lastSkidL.y);
          ctx.lineTo(lx, ly);
          ctx.moveTo(car.lastSkidR.x, car.lastSkidR.y);
          ctx.lineTo(rwx, rwy);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (shouldDraw) {
        car.lastSkidL = { x: lx, y: ly };
        car.lastSkidR = { x: rwx, y: rwy };
      } else {
        car.lastSkidL = null;
        car.lastSkidR = null;
      }
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 1 - (p.drag || 2.5) * dt;
        p.vy *= 1 - (p.drag || 2.5) * dt;
        p.size += (p.grow || 0) * dt;
      }

      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.life -= dt;
        pop.y += pop.vy * dt;
        pop.vy *= 0.94;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
    }

    render(track, cars, focusCar, ghostState, dt, isAttract) {
      this.time += dt;
      this.updateParticles(dt);

      // Smooth velocity look-ahead camera
      const lookFactor = isAttract ? 0.14 : 0.28;
      const targetX = focusCar.x + focusCar.vx * lookFactor;
      const targetY = focusCar.y + focusCar.vy * lookFactor;
      this.camX += (targetX - this.camX) * Math.min(1, dt * 6.5);
      this.camY += (targetY - this.camY) * Math.min(1, dt * 6.5);

      const baseScale = Math.min(this.viewW / 1180, this.viewH / 700);
      const speedZoom = Math.min(0.24, (focusCar.speed / 720) * 0.22);
      const boostZoom = focusCar.nitroActive || focusCar.boostTimer > 0 ? 0.05 : 0;
      const targetZoom = Math.max(0.56, Math.min(1.18, (isAttract ? 0.72 : 0.98 - speedZoom - boostZoom) * Math.max(0.86, baseScale)));
      this.camZoom += (targetZoom - this.camZoom) * Math.min(1, dt * 3.8);

      let shakeX = 0, shakeY = 0;
      if (this.shakeMag > 0.2) {
        shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
        shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
        this.shakeMag *= Math.pow(0.04, dt);
      } else {
        this.shakeMag = 0;
      }

      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // Backdrop fill
      ctx.fillStyle = track.theme.bg;
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      // Camera transform
      ctx.save();
      ctx.translate(this.viewW * 0.5 + shakeX, this.viewH * 0.5 + shakeY);
      ctx.scale(this.camZoom, this.camZoom);
      ctx.translate(-this.camX, -this.camY);

      // Animated subtle ocean shimmer lines on Solis Coast
      if (track.theme.bgPattern === 'sea') {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.lineWidth = 3;
        const b = track.bounds;
        const step = 140;
        const drift = (this.time * 24) % step;
        for (let y = b.minY - 200; y < b.maxY + 200; y += step) {
          for (let x = b.minX - 200; x < b.maxX + 200; x += 260) {
            const wx = x + ((y / step) % 2) * 110 + drift;
            ctx.beginPath();
            ctx.moveTo(wx, y);
            ctx.quadraticCurveTo(wx + 24, y - 6, wx + 48, y);
            ctx.stroke();
          }
        }
      }

      // Draw baked track canvas
      const b = track.bounds;
      ctx.drawImage(this.trackCanvas, b.minX, b.minY, b.width, b.height);

      // Draw persistent tire skid marks
      ctx.drawImage(this.skidCanvas, b.minX, b.minY, b.width, b.height);

      // Animated Apex Chevron Zones (diegetic target!)
      for (const ax of track.apexes) {
        const hit = focusCar.apexesHitThisLap && focusCar.apexesHitThisLap.has(ax.id);
        const pulse = 0.55 + Math.sin(this.time * 5 + ax.id) * 0.25;
        ctx.save();
        ctx.translate(ax.x, ax.y);
        const seg = track.samples[ax.segIdx];
        ctx.rotate(Math.atan2(seg.ty, seg.tx));

        ctx.strokeStyle = hit ? 'rgba(94, 252, 167, 0.72)' : `rgba(255, 209, 64, ${pulse})`;
        ctx.fillStyle = hit ? 'rgba(94, 252, 167, 0.18)' : `rgba(255, 190, 40, ${pulse * 0.24})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner directional chevron
        ctx.beginPath();
        ctx.moveTo(-7, -10);
        ctx.lineTo(7, 0);
        ctx.lineTo(-7, 10);
        ctx.stroke();
        ctx.restore();
      }

      // Rotating lighthouse beam on Solis Coast
      if (track.id === 'solis') {
        const lh = track.props.find((p) => p.type === 'lighthouse');
        if (lh) {
          ctx.save();
          ctx.translate(lh.x, lh.y);
          ctx.rotate(this.time * 0.85);
          const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 280);
          grad.addColorStop(0, 'rgba(255, 245, 175, 0.45)');
          grad.addColorStop(1, 'rgba(255, 245, 175, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, 280, -0.22, 0.22);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // Animated volcano caldera magma pulse
      if (track.id === 'caldera') {
        const vc = track.props.find((p) => p.type === 'volcanoCone');
        if (vc) {
          const glow = 0.26 + Math.sin(this.time * 2.6) * 0.14;
          const grad = ctx.createRadialGradient(vc.x, vc.y, 18, vc.x, vc.y, 260);
          grad.addColorStop(0, `rgba(255, 120, 40, ${glow})`);
          grad.addColorStop(1, 'rgba(255, 60, 15, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(vc.x, vc.y, 260, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Gently drifting cherry blossom petals on Sakura Ridge
      if (track.id === 'sakura') {
        ctx.fillStyle = 'rgba(255, 198, 222, 0.72)';
        for (let i = 0; i < 24; i++) {
          const px = this.camX - 520 + ((i * 197 + this.time * (36 + (i % 4) * 10)) % 1040);
          const py = this.camY - 340 + ((i * 131 + this.time * (22 + (i % 3) * 8) + Math.sin(this.time * 2 + i) * 24) % 680);
          ctx.beginPath();
          ctx.ellipse(px, py, 4.5, 2.5, this.time + i, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Ghost car in Time Trial mode
      if (ghostState) {
        this._drawCar(ctx, {
          x: ghostState.x,
          y: ghostState.y,
          angle: ghostState.a,
          steerAngle: 0,
          body: '#6bf0ff',
          stripe: '#ffffff',
          accent: '#25d8f5',
          braking: false,
          boostTimer: 0,
          nitroActive: false,
          hitFlash: 0,
        }, true);
      }

      // Slipstream ribbons between focusCar and draftTarget
      if (focusCar.drafting && focusCar.draftTarget) {
        this._drawSlipstream(ctx, focusCar, focusCar.draftTarget);
      }

      // Smoke & dust particles under cars
      for (const p of this.particles) {
        if (p.layer !== 'spark') {
          const alpha = Math.max(0, p.life / p.maxLife) * (p.alpha || 0.55);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Cars (draw player last so it pops slightly on top of close rubs)
      for (const car of cars) {
        if (car === focusCar) continue;
        this._drawCar(ctx, car, false);
      }
      this._drawCar(ctx, focusCar, false);

      // Diegetic drift charge arc around player car
      if (!isAttract && focusCar.drifting) {
        this._drawDriftArc(ctx, focusCar);
      }

      // Spark / confetti particles over cars
      for (const p of this.particles) {
        if (p.layer === 'spark') {
          const alpha = Math.max(0, p.life / p.maxLife);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Floating score / apex callouts
      for (const pop of this.popups) {
        const a = Math.min(1, (pop.life / pop.maxLife) * 1.4);
        ctx.save();
        ctx.translate(pop.x, pop.y);
        ctx.globalAlpha = a;
        ctx.font = `900 italic ${Math.round(18 * pop.scale)}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(10,14,20,0.8)';
        ctx.strokeText(pop.text, 0, 0);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, 0, 0);
        ctx.restore();
      }

      ctx.restore(); // end camera transform

      // Speed lines overlay when boosting / flying at high speed
      const speedFX =
        (focusCar.nitroActive ? 0.55 : 0) +
        (focusCar.boostTimer > 0 ? 0.35 : 0) +
        Math.max(0, (focusCar.speed - 510) / 360) * 0.32;
      if (!isAttract && speedFX > 0.08) {
        this._drawSpeedLines(ctx, Math.min(0.65, speedFX));
      }

      // Subtle warm golden-hour vignette
      const vig = ctx.createRadialGradient(
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.min(this.viewW, this.viewH) * 0.36,
        this.viewW * 0.5,
        this.viewH * 0.5,
        Math.max(this.viewW, this.viewH) * 0.72
      );
      vig.addColorStop(0, 'rgba(255, 210, 140, 0.04)');
      vig.addColorStop(1, 'rgba(18, 14, 16, 0.28)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      ctx.restore();
    }

    _drawCar(ctx, car, isGhost) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      if (isGhost) ctx.globalAlpha = 0.42;

      // Grounded directional drop shadow (cast down-right from golden-hour sun)
      if (!isGhost) {
        ctx.save();
        ctx.translate(5, 6);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        this._roundRectPath(ctx, -22, -11.5, 44, 23, 7);
        ctx.fill();
        ctx.restore();
      }

      // Wheels (front pair steer!)
      ctx.fillStyle = '#181c22';
      // Rear wheels
      ctx.fillRect(-16.5, -13.2, 9.5, 4.2);
      ctx.fillRect(-16.5, 9.0, 9.5, 4.2);
      // Front wheels
      for (const wy of [-11.2, 11.2]) {
        ctx.save();
        ctx.translate(11.5, wy);
        ctx.rotate(car.steerAngle || 0);
        ctx.fillRect(-4.7, -2.1, 9.4, 4.2);
        ctx.restore();
      }

      // Exhaust flames when boosting or overdrive active
      if (!isGhost && (car.boostTimer > 0 || car.nitroActive)) {
        const cyan = car.nitroActive || car.boostTier === 3;
        const flLen = 13 + Math.random() * 14 + (car.nitroActive ? 8 : 0);
        for (const ey of [-5.2, 5.2]) {
          const grad = ctx.createLinearGradient(-22, ey, -22 - flLen, ey);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.35, cyan ? '#25f5ff' : '#ffcf33');
          grad.addColorStop(1, cyan ? 'rgba(37, 150, 255, 0)' : 'rgba(255, 70, 25, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(-21, ey - 3.2);
          ctx.lineTo(-22 - flLen, ey);
          ctx.lineTo(-21, ey + 3.2);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Main sculpted chassis
      ctx.fillStyle = car.hitFlash > 0 ? '#ffffff' : car.body;
      this._roundRectPath(ctx, -22, -11.2, 44, 22.4, 7.2);
      ctx.fill();

      // Subtle side shading bevel
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(-18, 6.2, 34, 4.2);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(-18, -10.2, 34, 3.0);

      // Center racing stripe
      ctx.fillStyle = car.stripe;
      ctx.fillRect(-20, -2.8, 40, 5.6);

      // Hood vents / nose splitter accent
      ctx.fillStyle = '#1b212a';
      this._roundRectPath(ctx, 18.5, -9, 3.8, 18, 2);
      ctx.fill();
      ctx.fillStyle = car.accent;
      ctx.fillRect(10, -8.2, 4.5, 2.2);
      ctx.fillRect(10, 6.0, 4.5, 2.2);

      // Cockpit wraparound glass
      ctx.fillStyle = '#182430';
      this._roundRectPath(ctx, -10, -8.2, 18.5, 16.4, 4.8);
      ctx.fill();
      // Windshield glare
      ctx.fillStyle = 'rgba(180, 232, 255, 0.38)';
      ctx.beginPath();
      ctx.moveTo(2.5, -7);
      ctx.lineTo(7.8, -5.2);
      ctx.lineTo(7.8, 5.2);
      ctx.lineTo(2.5, 7);
      ctx.closePath();
      ctx.fill();

      // Roof panel
      ctx.fillStyle = car.body;
      this._roundRectPath(ctx, -7, -5.8, 9.5, 11.6, 2.8);
      ctx.fill();
      ctx.fillStyle = car.stripe;
      ctx.fillRect(-7, -2.2, 9.5, 4.4);

      // Rear GT Wing
      ctx.fillStyle = '#1a1f26';
      this._roundRectPath(ctx, -23.5, -12, 5.2, 24, 1.8);
      ctx.fill();
      ctx.fillStyle = car.accent;
      ctx.fillRect(-23.5, -12, 5.2, 2.4);
      ctx.fillRect(-23.5, 9.6, 5.2, 2.4);

      // Headlights
      ctx.fillStyle = '#fff9d6';
      ctx.fillRect(19.5, -8.5, 2.6, 4.2);
      ctx.fillRect(19.5, 4.3, 2.6, 4.2);

      // Tail / Brake lights
      if (car.braking) {
        ctx.fillStyle = '#ff2a42';
        ctx.shadowColor = '#ff2a42';
        ctx.shadowBlur = 10;
      } else {
        ctx.fillStyle = '#a82230';
      }
      ctx.fillRect(-22.2, -8.5, 2.4, 4.6);
      ctx.fillRect(-22.2, 3.9, 2.4, 4.6);
      ctx.shadowBlur = 0;

      // Subtle outline crispness
      ctx.strokeStyle = isGhost ? 'rgba(180,250,255,0.85)' : 'rgba(12,16,22,0.55)';
      ctx.lineWidth = 1.4;
      this._roundRectPath(ctx, -22, -11.2, 44, 22.4, 7.2);
      ctx.stroke();

      ctx.restore();
    }

    _drawDriftArc(ctx, car) {
      const progress = Math.min(1, car.driftCharge / 2.2);
      const col =
        car.driftTier === 3
          ? '#25f5ff'
          : car.driftTier === 2
          ? '#ff5a36'
          : car.driftTier === 1
          ? '#ffbe2e'
          : 'rgba(255,255,255,0.65)';

      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle + Math.PI);

      // Track arc background
      ctx.strokeStyle = 'rgba(0,0,0,0.42)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, 34, -0.95, 0.95);
      ctx.stroke();

      // Active fill arc
      ctx.strokeStyle = col;
      ctx.lineWidth = 4.2;
      ctx.shadowColor = col;
      ctx.shadowBlur = car.driftTier > 0 ? 12 : 0;
      ctx.beginPath();
      ctx.arc(0, 0, 34, -0.95, -0.95 + 1.9 * progress);
      ctx.stroke();
      ctx.restore();
    }

    _drawSlipstream(ctx, car, target) {
      ctx.save();
      const dx = car.x - target.x;
      const dy = car.y - target.y;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      ctx.translate(target.x, target.y);
      ctx.rotate(ang);

      ctx.strokeStyle = `rgba(160, 245, 255, ${0.28 + car.draftLock * 0.42})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([16, 14]);
      ctx.lineDashOffset = -this.time * 260;

      for (const side of [-12, 0, 12]) {
        ctx.beginPath();
        ctx.moveTo(16, side * 0.85);
        ctx.lineTo(dist - 16, side * 0.35);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawSpeedLines(ctx, intensity) {
      ctx.save();
      const cx = this.viewW * 0.5;
      const cy = this.viewH * 0.5;
      const maxR = Math.hypot(cx, cy);
      ctx.strokeStyle = `rgba(255, 250, 240, ${intensity * 0.32})`;
      ctx.lineWidth = 2;
      const lines = 22;
      for (let i = 0; i < lines; i++) {
        const a = (i / lines) * Math.PI * 2 + Math.sin(this.time * 18 + i) * 0.04;
        const r0 = maxR * (0.56 + ((this.time * 4 + i * 0.37) % 0.25));
        const r1 = maxR * 1.05;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderMinimap(track, cars, playerCar) {
      const mctx = this.mctx;
      const w = this.minimapCanvas.width;
      const h = this.minimapCanvas.height;
      mctx.clearRect(0, 0, w, h);

      const b = track.bounds;
      const pad = 10;
      const scale = Math.min((w - pad * 2) / (b.width - 680), (h - pad * 2) / (b.height - 680));
      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;

      const tx = (x) => w * 0.5 + (x - cx) * scale;
      const ty = (y) => h * 0.5 + (y - cy) * scale;

      // Track ribbon
      mctx.beginPath();
      for (let i = 0; i <= track.count; i += 2) {
        const p = track.samples[i % track.count];
        if (i === 0) mctx.moveTo(tx(p.x), ty(p.y));
        else mctx.lineTo(tx(p.x), ty(p.y));
      }
      mctx.closePath();
      mctx.strokeStyle = 'rgba(255,255,255,0.22)';
      mctx.lineWidth = 7.5;
      mctx.lineJoin = 'round';
      mctx.stroke();
      mctx.strokeStyle = 'rgba(255,255,255,0.72)';
      mctx.lineWidth = 2.2;
      mctx.stroke();

      // Start marker
      const sf = track.samples[0];
      mctx.fillStyle = '#5efca7';
      mctx.beginPath();
      mctx.arc(tx(sf.x), ty(sf.y), 3.6, 0, Math.PI * 2);
      mctx.fill();

      // Rivals
      for (const car of cars) {
        if (car === playerCar) continue;
        mctx.fillStyle = car.body;
        mctx.beginPath();
        mctx.arc(tx(car.x), ty(car.y), 3.3, 0, Math.PI * 2);
        mctx.fill();
      }

      // Player chevron
      mctx.save();
      mctx.translate(tx(playerCar.x), ty(playerCar.y));
      mctx.rotate(playerCar.angle);
      mctx.fillStyle = '#ffbe2e';
      mctx.strokeStyle = '#111';
      mctx.lineWidth = 1.2;
      mctx.beginPath();
      mctx.moveTo(6.5, 0);
      mctx.lineTo(-4.5, -4.2);
      mctx.lineTo(-2.5, 0);
      mctx.lineTo(-4.5, 4.2);
      mctx.closePath();
      mctx.fill();
      mctx.stroke();
      mctx.restore();
    }

    _roundRectPath(ctx, x, y, w, h, r) {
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
  }

  // Static SVG helper for garage Track Preview cards
  function createTrackPreviewSVG(track) {
    const b = track.bounds;
    const minX = b.minX + 160;
    const maxX = b.maxX - 160;
    const minY = b.minY + 160;
    const maxY = b.maxY - 160;
    const w = maxX - minX;
    const h = maxY - minY;
    const pts = [];
    for (let i = 0; i < track.count; i += 3) {
      const p = track.samples[i];
      pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    }
    return `
      <svg viewBox="${minX} ${minY} ${w} ${h}" width="100%" height="100%" style="background:${track.theme.bg};display:block;">
        <polygon points="${pts.join(' ')}" fill="none" stroke="${track.theme.ground}" stroke-width="290" stroke-linejoin="round" />
        <polygon points="${pts.join(' ')}" fill="none" stroke="${track.theme.grass}" stroke-width="200" stroke-linejoin="round" />
        <polygon points="${pts.join(' ')}" fill="none" stroke="${track.theme.asphalt}" stroke-width="115" stroke-linejoin="round" />
        <polygon points="${pts.join(' ')}" fill="none" stroke="${track.theme.accent}" stroke-width="26" stroke-linejoin="round" opacity="0.88" />
        <circle cx="${track.samples[0].x.toFixed(1)}" cy="${track.samples[0].y.toFixed(1)}" r="58" fill="#5efca7" />
      </svg>
    `;
  }

  function createCarSwatchSVG(spec) {
    return `
      <svg viewBox="-26 -16 52 32" width="38" height="24">
        <rect x="-20" y="-10" width="40" height="20" rx="6" fill="${spec.body}" stroke="rgba(0,0,0,0.45)" stroke-width="1.5"/>
        <rect x="-19" y="-2.5" width="38" height="5" fill="${spec.stripe}"/>
        <rect x="-9" y="-7.2" width="16" height="14.4" rx="4" fill="#182430"/>
        <rect x="-21.5" y="-11" width="4.5" height="22" rx="1.5" fill="#11161c"/>
        <rect x="11" y="-8" width="4" height="2.2" fill="${spec.accent}"/>
        <rect x="11" y="5.8" width="4" height="2.2" fill="${spec.accent}"/>
      </svg>
    `;
  }

  global.Renderer = Renderer;
  global.createTrackPreviewSVG = createTrackPreviewSVG;
  global.createCarSwatchSVG = createCarSwatchSVG;
})(window);
