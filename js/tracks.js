// Track definitions, Catmull-Rom spline sampler, apex zones & scenic props
(function (global) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function catmullRom(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return {
      x:
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      y:
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      w: p1.w + (p2.w - p1.w) * t,
    };
  }

  function buildTrack(def) {
    const pts = def.controlPoints;
    const n = pts.length;
    const dense = [];
    const subSteps = 28;

    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      for (let s = 0; s < subSteps; s++) {
        dense.push(catmullRom(p0, p1, p2, p3, s / subSteps));
      }
    }

    // Arc length table
    const cumLen = [0];
    let total = 0;
    for (let i = 1; i <= dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i % dense.length];
      total += Math.hypot(b.x - a.x, b.y - a.y);
      cumLen.push(total);
    }

    // Resample uniformly by arc length
    const count = def.sampleCount || 280;
    const segLen = total / count;
    const samples = [];
    let dIdx = 0;

    for (let i = 0; i < count; i++) {
      const target = i * segLen;
      while (dIdx < dense.length - 1 && cumLen[dIdx + 1] < target) dIdx++;
      const l0 = cumLen[dIdx];
      const l1 = cumLen[dIdx + 1];
      const frac = l1 > l0 ? (target - l0) / (l1 - l0) : 0;
      const a = dense[dIdx];
      const b = dense[(dIdx + 1) % dense.length];
      samples.push({
        x: a.x + (b.x - a.x) * frac,
        y: a.y + (b.y - a.y) * frac,
        halfW: (a.w + (b.w - a.w) * frac) * 0.5,
        s: target,
        tx: 1,
        ty: 0,
        nx: 0,
        ny: 1,
        curv: 0,
        rawCurv: 0,
      });
    }

    // Compute tangents, normals & curvature
    for (let i = 0; i < count; i++) {
      const prev = samples[(i - 1 + count) % count];
      const next = samples[(i + 1) % count];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      samples[i].tx = tx;
      samples[i].ty = ty;
      // Right-hand normal (screen coords: +y down)
      samples[i].nx = -ty;
      samples[i].ny = tx;
    }

    for (let i = 0; i < count; i++) {
      const prev = samples[(i - 3 + count) % count];
      const next = samples[(i + 3) % count];
      const cross = prev.tx * next.ty - prev.ty * next.tx;
      const dot = Math.max(-1, Math.min(1, prev.tx * next.tx + prev.ty * next.ty));
      const angle = Math.atan2(cross, dot);
      samples[i].rawCurv = angle / (6 * segLen);
    }

    // Smooth curvature for cleaner kerb & AI speed profiling
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const r = 3;
      for (let k = -r; k <= r; k++) {
        sum += samples[(i + k + count) % count].rawCurv;
      }
      samples[i].curv = sum / (2 * r + 1);
    }

    // Bounds
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of samples) {
      if (p.x - p.halfW < minX) minX = p.x - p.halfW;
      if (p.x + p.halfW > maxX) maxX = p.x + p.halfW;
      if (p.y - p.halfW < minY) minY = p.y - p.halfW;
      if (p.y + p.halfW > maxY) maxY = p.y + p.halfW;
    }
    const pad = 420;
    const bounds = {
      minX: minX - pad,
      maxX: maxX + pad,
      minY: minY - pad,
      maxY: maxY + pad,
      width: maxX - minX + pad * 2,
      height: maxY - minY + pad * 2,
    };

    // Detect corner apex zones (local maxima of |curv|)
    const apexes = [];
    const apexThresh = 0.00145;
    let lastApexIdx = -18;
    for (let i = 8; i < count - 8; i++) {
      const absC = Math.abs(samples[i].curv);
      if (absC < apexThresh) continue;
      let isPeak = true;
      for (let k = -6; k <= 6; k++) {
        if (k !== 0 && Math.abs(samples[(i + k + count) % count].curv) > absC) {
          isPeak = false;
          break;
        }
      }
      if (isPeak && i - lastApexIdx >= 14) {
        lastApexIdx = i;
        const side = samples[i].curv >= 0 ? 1 : -1; // inside of corner
        apexes.push({
          id: apexes.length,
          segIdx: i,
          s: samples[i].s,
          side,
          curv: absC,
          x: samples[i].x + samples[i].nx * side * (samples[i].halfW * 0.56),
          y: samples[i].y + samples[i].ny * side * (samples[i].halfW * 0.56),
        });
      }
    }

    // Distance check helper to ensure scenic props never encroach on track
    const runoff = def.runoff || 66;
    function minDistToTrack(x, y) {
      let best = Infinity;
      for (let i = 0; i < count; i += 2) {
        const p = samples[i];
        const d = Math.hypot(x - p.x, y - p.y) - (p.halfW + runoff);
        if (d < best) best = d;
      }
      return best;
    }

    // Generate deterministic scenic props
    const rand = mulberry32(def.seed);
    const props = [];

    // Grandstand beside start/finish straight
    const sf = samples[0];
    props.push({
      type: 'grandstand',
      x: sf.x - sf.nx * (sf.halfW + runoff + 62),
      y: sf.y - sf.ny * (sf.halfW + runoff + 62),
      angle: Math.atan2(sf.ty, sf.tx),
      scale: 1,
    });
    // Opposite pit garages
    props.push({
      type: 'pitbox',
      x: sf.x + sf.nx * (sf.halfW + runoff + 54),
      y: sf.y + sf.ny * (sf.halfW + runoff + 54),
      angle: Math.atan2(sf.ty, sf.tx) + Math.PI,
      scale: 1,
    });

    // Optional landmark prop
    if (def.landmark) {
      props.push(def.landmark);
    }

    // Scatter biome props around track
    const propCount = def.propCount || 150;
    let attempts = 0;
    while (props.length < propCount + 3 && attempts < propCount * 16) {
      attempts++;
      // Either near a random track segment or across bounds
      let px, py;
      if (rand() < 0.72) {
        const p = samples[Math.floor(rand() * count)];
        const side = rand() < 0.5 ? -1 : 1;
        const dist = p.halfW + runoff + 46 + rand() * 290;
        px = p.x + p.nx * side * dist;
        py = p.y + p.ny * side * dist;
      } else {
        px = bounds.minX + 80 + rand() * (bounds.width - 160);
        py = bounds.minY + 80 + rand() * (bounds.height - 160);
      }

      if (minDistToTrack(px, py) < 38) continue;

      // Avoid overlapping other props
      let tooClose = false;
      for (let j = 0; j < props.length; j++) {
        const minGap = props[j].type === 'grandstand' || props[j].type === 'pitbox' ? 140 : 44;
        if (Math.hypot(px - props[j].x, py - props[j].y) < minGap) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const types = def.propTypes;
      const type = types[Math.floor(rand() * types.length)];
      props.push({
        type,
        x: px,
        y: py,
        angle: rand() * Math.PI * 2,
        scale: 0.78 + rand() * 0.58,
        tint: rand(),
      });
    }

    // Tire barrier stacks on sharp outer corners
    const barriers = [];
    for (const ax of apexes) {
      if (ax.curv < 0.0021) continue;
      for (let k = -4; k <= 4; k += 2) {
        const seg = samples[(ax.segIdx + k + count) % count];
        const outSide = -ax.side;
        barriers.push({
          x: seg.x + seg.nx * outSide * (seg.halfW + runoff + 2),
          y: seg.y + seg.ny * outSide * (seg.halfW + runoff + 2),
          angle: Math.atan2(seg.ty, seg.tx),
        });
      }
    }

    return {
      id: def.id,
      name: def.name,
      subtitle: def.subtitle,
      difficulty: def.difficulty,
      laps: def.laps || 3,
      runoff,
      theme: def.theme,
      targetLap: def.targetLap,
      samples,
      count,
      segLen,
      totalLength: total,
      bounds,
      apexes,
      props,
      barriers,
    };
  }

  // Track Definitions — verified smooth non-intersecting closed loops
  const TRACK_DEFS = [
    {
      id: 'solis',
      name: 'SOLIS COAST',
      subtitle: 'Golden Mediterranean Circuit',
      difficulty: 'EASY',
      laps: 3,
      seed: 1017,
      sampleCount: 280,
      runoff: 68,
      targetLap: 24.5,
      propCount: 155,
      propTypes: ['palm', 'palm', 'villa', 'bush', 'rock', 'umbrella'],
      theme: {
        bg: '#2b8db8',
        bgPattern: 'sea',
        ground: '#d8c393',
        groundAlt: '#c9b27e',
        grass: '#7ba65b',
        asphalt: '#343b45',
        asphaltLine: 'rgba(255, 248, 232, 0.45)',
        runoff: '#e2cea0',
        kerbA: '#e84f3d',
        kerbB: '#faf4e6',
        wall: '#f2ece1',
        accent: '#ff9f1c',
      },
      controlPoints: [
        { x: -450, y: 520, w: 176 },
        { x: 250, y: 520, w: 176 },
        { x: 920, y: 490, w: 176 },
        { x: 1180, y: 180, w: 172 },
        { x: 980, y: -230, w: 168 },
        { x: 560, y: -330, w: 166 },
        { x: 260, y: -120, w: 168 },
        { x: -90, y: -400, w: 166 },
        { x: -640, y: -560, w: 170 },
        { x: -1120, y: -310, w: 174 },
        { x: -1150, y: 180, w: 176 },
        { x: -900, y: 500, w: 176 },
      ],
      landmark: { type: 'lighthouse', x: 1460, y: -340, angle: 0, scale: 1.25 },
    },
    {
      id: 'canyon',
      name: 'CANYON SWITCHBACK',
      subtitle: 'Red Rock Mesa Raceway',
      difficulty: 'MEDIUM',
      laps: 3,
      seed: 2049,
      sampleCount: 300,
      runoff: 62,
      targetLap: 27.8,
      propCount: 165,
      propTypes: ['mesa', 'cactus', 'cactus', 'rockRed', 'bushDry', 'rockRed'],
      theme: {
        bg: '#b96743',
        bgPattern: 'sand',
        ground: '#d48655',
        groundAlt: '#c27446',
        grass: '#a85f3b',
        asphalt: '#2f3137',
        asphaltLine: 'rgba(255, 224, 178, 0.42)',
        runoff: '#e0a06c',
        kerbA: '#ff962e',
        kerbB: '#332d2b',
        wall: '#ebd5be',
        accent: '#ff6a3d',
      },
      controlPoints: [
        { x: -400, y: 660, w: 162 },
        { x: 400, y: 660, w: 162 },
        { x: 1120, y: 580, w: 160 },
        { x: 1320, y: 140, w: 154 },
        { x: 860, y: 40, w: 152 },
        { x: 960, y: -380, w: 154 },
        { x: 480, y: -680, w: 158 },
        { x: -120, y: -480, w: 152 },
        { x: -480, y: -700, w: 156 },
        { x: -1140, y: -520, w: 160 },
        { x: -1300, y: -40, w: 156 },
        { x: -840, y: 160, w: 152 },
        { x: -1020, y: 560, w: 160 },
      ],
      landmark: { type: 'mesa', x: 0, y: 100, angle: 0.4, scale: 2.3 },
    },
    {
      id: 'timberline',
      name: 'TIMBERLINE PASS',
      subtitle: 'Alpine Pine Switchbacks',
      difficulty: 'HARD',
      laps: 3,
      seed: 3181,
      sampleCount: 320,
      runoff: 54,
      targetLap: 31.2,
      propCount: 190,
      propTypes: ['pine', 'pine', 'pine', 'slate', 'chalet', 'pine'],
      theme: {
        bg: '#2c4d41',
        bgPattern: 'alpine',
        ground: '#4a7a56',
        groundAlt: '#3e6a4a',
        grass: '#355c42',
        asphalt: '#2a3038',
        asphaltLine: 'rgba(240, 248, 255, 0.42)',
        runoff: '#8d9699',
        kerbA: '#25b8d9',
        kerbB: '#f4f7f9',
        wall: '#d8e2e6',
        accent: '#25d8f5',
      },
      controlPoints: [
        { x: -420, y: 740, w: 150 },
        { x: 420, y: 740, w: 150 },
        { x: 1180, y: 690, w: 148 },
        { x: 1380, y: 260, w: 144 },
        { x: 860, y: 160, w: 142 },
        { x: 1240, y: -260, w: 144 },
        { x: 960, y: -740, w: 146 },
        { x: 340, y: -620, w: 144 },
        { x: 40, y: -260, w: 144 },
        { x: -340, y: -740, w: 146 },
        { x: -1020, y: -680, w: 148 },
        { x: -1360, y: -220, w: 144 },
        { x: -940, y: 40, w: 142 },
        { x: -1240, y: 480, w: 146 },
        { x: -920, y: 740, w: 150 },
      ],
      landmark: { type: 'chalet', x: -120, y: 230, angle: -0.2, scale: 1.55 },
    },
    {
      id: 'sakura',
      name: 'SAKURA RIDGE',
      subtitle: 'Twilight Blossom Touge',
      difficulty: 'MEDIUM',
      laps: 3,
      seed: 4217,
      sampleCount: 300,
      runoff: 60,
      targetLap: 28.4,
      propCount: 175,
      propTypes: ['sakura', 'sakura', 'sakura', 'lantern', 'slate', 'bush'],
      theme: {
        bg: '#312b42',
        bgPattern: 'twilight',
        ground: '#5d7d57',
        groundAlt: '#4f6d4a',
        grass: '#456147',
        asphalt: '#2f2f3b',
        asphaltLine: 'rgba(255, 224, 236, 0.45)',
        runoff: '#9f959a',
        kerbA: '#ff6d9c',
        kerbB: '#fff6f9',
        wall: '#f5e9ee',
        accent: '#ff77a9',
      },
      controlPoints: [
        { x: -460, y: 650, w: 164 },
        { x: 340, y: 660, w: 164 },
        { x: 1080, y: 590, w: 162 },
        { x: 1320, y: 180, w: 156 },
        { x: 960, y: -60, w: 154 },
        { x: 1180, y: -460, w: 154 },
        { x: 640, y: -700, w: 158 },
        { x: 80, y: -420, w: 156 },
        { x: -460, y: -700, w: 158 },
        { x: -1080, y: -560, w: 160 },
        { x: -1260, y: -120, w: 156 },
        { x: -840, y: 100, w: 154 },
        { x: -1060, y: 520, w: 162 },
      ],
      landmark: { type: 'torii', x: 40, y: 140, angle: 0.12, scale: 1.4 },
    },
    {
      id: 'oasis',
      name: 'OASIS HARBOR',
      subtitle: 'Sunlit Lagoon Marina',
      difficulty: 'EASY',
      laps: 3,
      seed: 5503,
      sampleCount: 270,
      runoff: 70,
      targetLap: 23.6,
      propCount: 150,
      propTypes: ['palm', 'palm', 'umbrella', 'boat', 'dock', 'villa'],
      theme: {
        bg: '#1fa3b8',
        bgPattern: 'sea',
        ground: '#ecd49f',
        groundAlt: '#e0c588',
        grass: '#70b37a',
        asphalt: '#343d48',
        asphaltLine: 'rgba(255, 250, 224, 0.48)',
        runoff: '#f2dfb3',
        kerbA: '#ffb703',
        kerbB: '#ffffff',
        wall: '#faf6ef',
        accent: '#00d4c8',
      },
      controlPoints: [
        { x: -500, y: 500, w: 184 },
        { x: 240, y: 500, w: 184 },
        { x: 960, y: 470, w: 182 },
        { x: 1220, y: 120, w: 176 },
        { x: 1040, y: -320, w: 176 },
        { x: 520, y: -560, w: 176 },
        { x: -60, y: -480, w: 172 },
        { x: -640, y: -540, w: 176 },
        { x: -1160, y: -240, w: 180 },
        { x: -1120, y: 240, w: 182 },
      ],
      landmark: { type: 'boat', x: 1520, y: -120, angle: -0.7, scale: 1.55 },
    },
    {
      id: 'caldera',
      name: 'VOLCANO CALDERA',
      subtitle: 'Obsidian Magma Switchbacks',
      difficulty: 'HARD',
      laps: 3,
      seed: 6791,
      sampleCount: 320,
      runoff: 56,
      targetLap: 30.8,
      propCount: 175,
      propTypes: ['basalt', 'basalt', 'lavaPool', 'basalt', 'lavaPool', 'rockRed'],
      theme: {
        bg: '#231618',
        bgPattern: 'magma',
        ground: '#3f3536',
        groundAlt: '#332b2c',
        grass: '#513c38',
        asphalt: '#24252b',
        asphaltLine: 'rgba(255, 168, 92, 0.48)',
        runoff: '#694e45',
        kerbA: '#ff521b',
        kerbB: '#ffcb3d',
        wall: '#e6d8cc',
        accent: '#ff521b',
      },
      controlPoints: [
        { x: -420, y: 740, w: 154 },
        { x: 460, y: 740, w: 154 },
        { x: 1200, y: 660, w: 150 },
        { x: 1360, y: 220, w: 146 },
        { x: 840, y: 120, w: 144 },
        { x: 1220, y: -320, w: 146 },
        { x: 820, y: -760, w: 148 },
        { x: 240, y: -560, w: 146 },
        { x: -160, y: -760, w: 148 },
        { x: -820, y: -720, w: 150 },
        { x: -1280, y: -360, w: 148 },
        { x: -900, y: -20, w: 144 },
        { x: -1260, y: 380, w: 148 },
        { x: -940, y: 720, w: 152 },
      ],
      landmark: { type: 'volcanoCone', x: 0, y: 140, angle: 0, scale: 1.9 },
    },
  ];

  // Utility: closest segment search on closed track spline
  function findClosestPoint(track, x, y, hintIdx = -1, windowSize = 22) {
    const samples = track.samples;
    const count = track.count;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIdx >= 0 && hintIdx < count) {
      for (let off = -windowSize; off <= windowSize; off++) {
        const i = (hintIdx + off + count) % count;
        const dx = x - samples[i].x;
        const dy = y - samples[i].y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
      // Fallback full scan if surprisingly far (e.g. teleport)
      if (bestDistSq > 420 * 420) {
        for (let i = 0; i < count; i++) {
          const dx = x - samples[i].x;
          const dy = y - samples[i].y;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < count; i++) {
        const dx = x - samples[i].x;
        const dy = y - samples[i].y;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const s0 = samples[bestIdx];
    const dx = x - s0.x;
    const dy = y - s0.y;
    const along = dx * s0.tx + dy * s0.ty;
    const lateral = dx * s0.nx + dy * s0.ny;
    let progress = s0.s + along;
    if (progress < 0) progress += track.totalLength;
    if (progress >= track.totalLength) progress -= track.totalLength;

    return {
      segIdx: bestIdx,
      seg: s0,
      lateral,
      progress,
      along,
    };
  }

  const TRACKS = TRACK_DEFS.map(buildTrack);

  global.TRACKS = TRACKS;
  global.findClosestPoint = findClosestPoint;
})(window);
