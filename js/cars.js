// Car specs, arcade-drift physics, AI driver, collisions & ghost replay
(function (global) {
  'use strict';

  const CAR_SPECS = [
    {
      id: 'vortex',
      name: 'VORTEX GT',
      role: 'BALANCED',
      body: '#ff5d38',
      stripe: '#fff4df',
      accent: '#ffb627',
      maxSpeed: 590,
      accel: 540,
      brake: 680,
      turnRate: 3.05,
      grip: 9.8,
      driftGrip: 2.35,
      driftChargeRate: 1.05,
      nitroPower: 235,
      enginePitch: 1.0,
      stats: { speed: 78, accel: 82, drift: 82 },
    },
    {
      id: 'apexrs',
      name: 'APEX RS',
      role: 'DRIFT KING',
      body: '#1fc8e8',
      stripe: '#f4fcff',
      accent: '#ffcf33',
      maxSpeed: 568,
      accel: 585,
      brake: 720,
      turnRate: 3.38,
      grip: 10.6,
      driftGrip: 1.95,
      driftChargeRate: 1.38,
      nitroPower: 225,
      enginePitch: 1.12,
      stats: { speed: 70, accel: 90, drift: 96 },
    },
    {
      id: 'comet',
      name: 'COMET V12',
      role: 'SPEEDSTER',
      body: '#f4be2a',
      stripe: '#1f2630',
      accent: '#ff4757',
      maxSpeed: 632,
      accel: 510,
      brake: 620,
      turnRate: 2.82,
      grip: 9.2,
      driftGrip: 2.6,
      driftChargeRate: 0.92,
      nitroPower: 270,
      enginePitch: 0.86,
      stats: { speed: 96, accel: 76, drift: 70 },
    },
    {
      id: 'valkyrie',
      name: 'VALKYRIE X',
      role: 'APEX HYPER',
      body: '#22c55e',
      stripe: '#111827',
      accent: '#a3e635',
      maxSpeed: 612,
      accel: 625,
      brake: 740,
      turnRate: 3.30,
      grip: 11.4,
      driftGrip: 2.5,
      driftChargeRate: 1.12,
      nitroPower: 245,
      enginePitch: 1.24,
      stats: { speed: 88, accel: 96, drift: 84 },
    },
    {
      id: 'stratos',
      name: 'STRATOS S',
      role: 'RALLY PRO',
      body: '#2563eb',
      stripe: '#ffffff',
      accent: '#ff9f1c',
      maxSpeed: 576,
      accel: 590,
      brake: 700,
      turnRate: 3.32,
      grip: 10.2,
      driftGrip: 2.05,
      driftChargeRate: 1.32,
      nitroPower: 230,
      offRoadSpeed: 0.88,
      enginePitch: 0.94,
      stats: { speed: 74, accel: 92, drift: 92 },
    },
    {
      id: 'phantom',
      name: 'PHANTOM Z',
      role: 'OVERDRIVE',
      body: '#9333ea',
      stripe: '#fde047',
      accent: '#22d3ee',
      maxSpeed: 622,
      accel: 545,
      brake: 650,
      turnRate: 2.98,
      grip: 9.6,
      driftGrip: 2.25,
      driftChargeRate: 1.2,
      nitroPower: 295,
      nitroRegen: 1.45,
      enginePitch: 1.06,
      stats: { speed: 92, accel: 82, drift: 80 },
    },
  ];

  const RIVAL_DEFS = [
    { name: 'K. VANCE', body: '#e63946', stripe: '#f1faee', accent: '#ffd166', skill: 0.99, laneBias: -0.25 },
    { name: 'M. SATO', body: '#2ec4b6', stripe: '#ffffff', accent: '#ff9f1c', skill: 0.96, laneBias: 0.18 },
    { name: 'L. MORETTI', body: '#f7f7f7', stripe: '#d62828', accent: '#2b2d42', skill: 0.93, laneBias: -0.1 },
    { name: 'D. KOWALSKI', body: '#8338ec', stripe: '#ffbe0b', accent: '#3a86ff', skill: 0.90, laneBias: 0.28 },
    { name: 'A. ROSSI', body: '#43aa8b', stripe: '#e9ffdb', accent: '#f94144', skill: 0.87, laneBias: 0.0 },
  ];

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function createCar(options) {
    const spec = options.spec;
    return {
      id: options.id,
      name: options.name,
      isPlayer: Boolean(options.isPlayer),
      isAI: Boolean(options.isAI),
      spec,
      body: options.body || spec.body,
      stripe: options.stripe || spec.stripe,
      accent: options.accent || spec.accent,

      // Transform & kinematics
      x: 0,
      y: 0,
      angle: 0,
      vx: 0,
      vy: 0,
      speed: 0,
      steerAngle: 0,

      // Drifting & turbo charge
      drifting: false,
      driftDir: 0,
      driftCharge: 0,
      driftTier: 0, // 0, 1, 2, 3
      driftScorePending: 0,
      boostTimer: 0,
      boostPower: 0,
      boostTier: 0,

      // Overdrive (Nitro) & Slipstream
      nitro: 25,
      nitroActive: false,
      drafting: false,
      draftLock: 0,
      draftTarget: null,

      // Gearbox / RPM (for audio & HUD)
      gear: 1,
      rpm: 0.2,
      throttle: 0,
      slipIntensity: 0,
      offTrack: false,
      onKerb: false,
      wrongWay: false,

      // Track progress
      segIdx: 0,
      progress: 0,
      lastProgress: 0,
      lateral: 0,
      lap: 1,
      passedMid: false,
      totalProgress: 0,
      finished: false,
      finishTime: 0,
      lapStartTime: 0,
      lapTimes: [],
      bestLap: Infinity,
      apexesHitThisLap: new Set(),

      // AI state
      aiSkill: options.skill || 0.92,
      aiLaneOffset: (options.laneBias || 0) * 42,
      aiLaneTimer: 1.5 + Math.random() * 2.5,
      aiOvertakeBias: 0,
      aiStuckTimer: 0,

      // Visual juice
      hitFlash: 0,
      braking: false,
      wheelSpin: 0,
      score: 0,
      lastSkidL: null,
      lastSkidR: null,
    };
  }

  function placeOnGrid(car, track, gridSlot) {
    // 2-wide staggered starting grid behind start line (s = 0)
    const row = Math.floor(gridSlot / 2);
    const col = gridSlot % 2 === 0 ? -1 : 1;
    const distBehind = 88 + row * 72;
    let s = track.totalLength - distBehind;
    while (s < 0) s += track.totalLength;
    const idx = Math.floor(s / track.segLen) % track.count;
    const seg = track.samples[idx];
    const lat = col * Math.min(36, seg.halfW * 0.42);

    car.x = seg.x + seg.nx * lat;
    car.y = seg.y + seg.ny * lat;
    car.angle = Math.atan2(seg.ty, seg.tx);
    car.vx = 0;
    car.vy = 0;
    car.speed = 0;
    car.segIdx = idx;
    car.progress = seg.s;
    car.lastProgress = seg.s;
    car.lateral = lat;
    car.lap = 1;
    car.passedMid = false;
    car.totalProgress = -distBehind;
    car.finished = false;
    car.finishTime = 0;
    car.lapTimes = [];
    car.bestLap = Infinity;
    car.lapStartTime = 0;
    car.apexesHitThisLap.clear();
    car.drifting = false;
    car.driftCharge = 0;
    car.driftTier = 0;
    car.driftScorePending = 0;
    car.boostTimer = 0;
    car.nitro = 25;
    car.nitroActive = false;
    car.drafting = false;
    car.draftLock = 0;
    car.score = 0;
    car.lastSkidL = null;
    car.lastSkidR = null;
    car.wrongWay = false;
    car.hitFlash = 0;
  }

  function computeAIControls(car, track, allCars, playerTotalProgress, dt) {
    // Dynamic lane variation so AI races side-by-side naturally
    car.aiLaneTimer -= dt;
    if (car.aiLaneTimer <= 0) {
      car.aiLaneTimer = 1.8 + Math.random() * 2.6;
      car.aiOvertakeBias = (Math.random() - 0.5) * 28;
    }

    // Look ahead distance scales with speed
    const lookDist = 115 + car.speed * 0.34;
    const lookSteps = Math.max(3, Math.round(lookDist / track.segLen));
    const targetIdx = (car.segIdx + lookSteps) % track.count;
    const targetSeg = track.samples[targetIdx];

    // Inside-line apex targeting based on upcoming curvature
    const curvHint = targetSeg.curv;
    const apexOffset = Math.max(-0.62, Math.min(0.62, curvHint * 240)) * targetSeg.halfW;
    let desiredLat = apexOffset + car.aiLaneOffset * 0.45 + car.aiOvertakeBias * 0.35;

    // Gentle rival avoidance / overtaking
    for (let i = 0; i < allCars.length; i++) {
      const other = allCars[i];
      if (other === car) continue;
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < 130) {
        const fx = Math.cos(car.angle);
        const fy = Math.sin(car.angle);
        const forwardDist = dx * fx + dy * fy;
        if (forwardDist > 12 && forwardDist < 120) {
          const rx = -fy;
          const ry = fx;
          const sideDist = dx * rx + dy * ry;
          if (Math.abs(sideDist) < 40) {
            desiredLat += sideDist >= 0 ? -46 : 46;
          }
        }
      }
    }

    const maxLat = targetSeg.halfW * 0.72;
    desiredLat = Math.max(-maxLat, Math.min(maxLat, desiredLat));

    const tx = targetSeg.x + targetSeg.nx * desiredLat;
    const ty = targetSeg.y + targetSeg.ny * desiredLat;
    const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
    const angleDiff = normalizeAngle(desiredAngle - car.angle);

    const steer = Math.max(-1, Math.min(1, angleDiff * 2.55));

    // Look further ahead for braking & drifting into sharp corners
    let maxFutureCurv = 0;
    for (let k = 2; k <= 11; k++) {
      const c = Math.abs(track.samples[(car.segIdx + k) % track.count].curv);
      if (c > maxFutureCurv) maxFutureCurv = c;
    }

    // Subtle rubber-banding keeps pack exciting without feeling unfair
    let paceMod = car.aiSkill;
    if (playerTotalProgress !== null) {
      const gap = car.totalProgress - playerTotalProgress;
      if (gap > 520) paceMod -= Math.min(0.11, (gap - 520) / 3600);
      else if (gap < -420) paceMod += Math.min(0.10, (-gap - 420) / 3600);
    }

    const safeCornerSpeed = Math.min(
      car.spec.maxSpeed * paceMod,
      Math.sqrt(1.18 / (maxFutureCurv + 0.00145)) * 18.8 * (0.94 + paceMod * 0.14)
    );

    const wantThrottle = car.speed < safeCornerSpeed * 1.03 ? 1 : 0.25;
    const wantBrake = car.speed > safeCornerSpeed * 1.16 && maxFutureCurv > 0.0016;
    const wantDrift = Math.abs(angleDiff) > 0.42 && maxFutureCurv > 0.0020 && car.speed > 260;
    const wantNitro = maxFutureCurv < 0.00095 && car.nitro >= 65 && Math.abs(angleDiff) < 0.18;

    return {
      throttle: wantThrottle,
      brake: wantBrake ? 0.75 : 0,
      steer,
      drift: wantDrift,
      nitro: wantNitro,
    };
  }

  function stepCar(car, input, track, allCars, dt, raceTime, racingActive, callbacks) {
    const spec = car.spec;
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;

    let forwardVel = car.vx * fx + car.vy * fy;
    let lateralVel = car.vx * rx + car.vy * ry;

    // Surface check from current track segment
    const closest = global.findClosestPoint(track, car.x, car.y, car.segIdx);
    const absLat = Math.abs(closest.lateral);
    const halfW = closest.seg.halfW;
    car.segIdx = closest.segIdx;
    car.lateral = closest.lateral;
    car.progress = closest.progress;

    const onKerb = absLat > halfW - 14 && absLat <= halfW + 10;
    const offTrack = absLat > halfW + 6;
    car.onKerb = onKerb;
    car.offTrack = offTrack;

    // Throttle / brake disabled during pre-race countdown (allow revving RPM slightly!)
    const throttle = racingActive ? input.throttle : 0;
    const brake = racingActive ? input.brake : 0;
    const steer = input.steer;

    car.throttle = racingActive ? throttle : input.throttle * 0.7;
    car.braking = racingActive && brake > 0.15;
    car.steerAngle += (steer * 0.45 - car.steerAngle) * Math.min(1, dt * 14);

    if (car.hitFlash > 0) car.hitFlash = Math.max(0, car.hitFlash - dt);

    // Slipstream drafting check (only against cars ahead)
    car.drafting = false;
    car.draftTarget = null;
    if (racingActive && forwardVel > 240 && !offTrack) {
      let bestDraft = Infinity;
      for (let i = 0; i < allCars.length; i++) {
        const other = allCars[i];
        if (other === car) continue;
        const dx = other.x - car.x;
        const dy = other.y - car.y;
        const fDist = dx * fx + dy * fy;
        if (fDist > 46 && fDist < 265) {
          const sDist = Math.abs(dx * rx + dy * ry);
          const headingMatch = Math.cos(car.angle - other.angle);
          if (sDist < 42 && headingMatch > 0.78 && fDist < bestDraft) {
            bestDraft = fDist;
            car.drafting = true;
            car.draftTarget = other;
          }
        }
      }
    }
    const nitroRegen = spec.nitroRegen || 1.0;
    if (car.drafting) {
      car.draftLock = Math.min(1, car.draftLock + dt * 1.45);
      car.nitro = Math.min(100, car.nitro + dt * 18 * nitroRegen);
      if (car.isPlayer) car.score += dt * 120;
    } else {
      car.draftLock = Math.max(0, car.draftLock - dt * 1.8);
    }

    // Overdrive (Nitro) activation
    if (racingActive && input.nitro && car.nitro > 4) {
      car.nitroActive = true;
      car.nitro = Math.max(0, car.nitro - dt * 31);
    } else if (!input.nitro || car.nitro <= 0.5) {
      car.nitroActive = false;
    }

    // Drift state machine
    const canDrift = racingActive && forwardVel > 210 && !offTrack;
    const initiateDrift = input.drift && canDrift && Math.abs(steer) > 0.14;
    if (!car.drifting && initiateDrift) {
      car.drifting = true;
      car.driftDir = steer > 0 ? 1 : -1;
      car.driftCharge = 0;
      car.driftTier = 0;
      car.driftScorePending = 0;
    } else if (car.drifting) {
      if (!input.drift || forwardVel < 165 || offTrack || !racingActive) {
        // Release drift -> trigger Mini-Turbo based on tier!
        if (car.driftTier > 0 && racingActive && !offTrack) {
          const durations = [0, 0.65, 1.05, 1.5];
          const powers = [0, 170, 245, 330];
          car.boostTimer = Math.max(car.boostTimer, durations[car.driftTier]);
          car.boostPower = Math.max(car.boostPower, powers[car.driftTier]);
          car.boostTier = Math.max(car.boostTier, car.driftTier);
          car.nitro = Math.min(100, car.nitro + car.driftTier * 7 * nitroRegen);
          if (car.isPlayer) {
            car.score += Math.round(car.driftScorePending);
          }
          if (callbacks && callbacks.onTurbo) callbacks.onTurbo(car, car.driftTier);
        }
        car.drifting = false;
        car.driftDir = 0;
        car.driftCharge = 0;
        car.driftTier = 0;
        car.driftScorePending = 0;
      } else {
        // Charging drift meter — turning deeper into drift charges faster!
        const sameDir = steer * car.driftDir;
        const chargeMult = sameDir > 0.2 ? 1.32 : sameDir < -0.2 ? 0.55 : 0.9;
        car.driftCharge += dt * spec.driftChargeRate * chargeMult;
        car.driftScorePending += dt * (110 + forwardVel * 0.22);

        const prevTier = car.driftTier;
        if (car.driftCharge >= 2.2) car.driftTier = 3;
        else if (car.driftCharge >= 1.28) car.driftTier = 2;
        else if (car.driftCharge >= 0.5) car.driftTier = 1;
        if (car.driftTier > prevTier && callbacks && callbacks.onDriftTier) {
          callbacks.onDriftTier(car, car.driftTier);
        }
      }
    }

    // Active boost timer
    let boostAccel = 0;
    let boostTopBonus = 0;
    if (car.boostTimer > 0) {
      car.boostTimer = Math.max(0, car.boostTimer - dt);
      boostAccel = 260;
      boostTopBonus = car.boostPower;
    } else {
      car.boostTier = 0;
    }

    if (car.nitroActive) {
      boostAccel += 320;
      boostTopBonus += spec.nitroPower;
    }

    if (car.drafting) {
      boostAccel += 110 * car.draftLock;
      boostTopBonus += 72 * car.draftLock;
    }

    // Top speed & surface multipliers
    const surfaceSpeedMult = offTrack ? (spec.offRoadSpeed || 0.62) : 1.0;
    const driftSpeedMult = car.drifting ? 0.93 : 1.0;
    const maxFwdSpeed = (spec.maxSpeed * (car.isAI ? Math.min(1.03, car.aiSkill + 0.04) : 1.0) + boostTopBonus) * surfaceSpeedMult * driftSpeedMult;

    // Acceleration / Braking / Reverse
    if (throttle > 0) {
      const accelCurve = 1 - Math.pow(Math.max(0, forwardVel) / (maxFwdSpeed + 120), 2.1);
      const accelForce = (spec.accel * Math.max(0.28, accelCurve) + boostAccel) * throttle;
      forwardVel += accelForce * dt;
    } else if (boostAccel > 0) {
      forwardVel += boostAccel * 0.7 * dt;
    }

    if (brake > 0) {
      if (forwardVel > 18) {
        forwardVel -= spec.brake * brake * dt;
      } else {
        forwardVel = Math.max(-180, forwardVel - 320 * brake * dt);
      }
    }

    // Soft aerodynamic drag & rolling resistance
    const drag = offTrack ? 1.85 : throttle > 0.05 ? 0.24 : 0.72;
    forwardVel *= Math.max(0, 1 - drag * dt);
    if (forwardVel > maxFwdSpeed && !car.nitroActive && car.boostTimer <= 0) {
      forwardVel += (maxFwdSpeed - forwardVel) * Math.min(1, dt * 4.0);
    }

    // Steering angular velocity
    const speedFactor = Math.min(1, Math.abs(forwardVel) / 140) * (forwardVel >= -5 ? 1 : -1);
    let angVel = 0;
    if (car.drifting) {
      // Locked bias toward drift direction + player modulates tight vs wide arc
      const driftTurn = car.driftDir * 0.58 + steer * 0.74;
      angVel = driftTurn * spec.turnRate * 0.96 * speedFactor;
    } else {
      const highSpeedDamp = 1 - Math.min(0.22, (Math.abs(forwardVel) / 900) * 0.22);
      angVel = steer * spec.turnRate * highSpeedDamp * speedFactor;
    }
    car.angle = normalizeAngle(car.angle + angVel * dt);

    // Recompute basis after turning? No — lateral damping naturally creates sweet slip!
    const latGrip = offTrack ? 3.8 : car.drifting ? spec.driftGrip : spec.grip;
    lateralVel *= Math.max(0, 1 - latGrip * dt);

    // Subtle outward drift slide impulse so drifting looks & feels delicious
    if (car.drifting) {
      lateralVel -= car.driftDir * Math.min(95, forwardVel * 0.16) * dt;
    }

    // Recombine into world velocity
    const nfx = Math.cos(car.angle);
    const nfy = Math.sin(car.angle);
    const nrx = -nfy;
    const nry = nfx;
    car.vx = nfx * forwardVel + nrx * lateralVel;
    car.vy = nfy * forwardVel + nry * lateralVel;

    // Integrate position
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.speed = Math.hypot(car.vx, car.vy);
    car.slipIntensity = Math.min(1, (Math.abs(lateralVel) / 180) + (car.drifting ? 0.35 : 0));
    car.wheelSpin += forwardVel * dt * 0.12;

    // Guardrail collision containment (impossible to escape track or get stuck)
    const wallLimit = halfW + track.runoff - 16;
    const post = global.findClosestPoint(track, car.x, car.y, car.segIdx, 8);
    if (Math.abs(post.lateral) > wallLimit) {
      const sign = post.lateral >= 0 ? 1 : -1;
      const overshoot = Math.abs(post.lateral) - wallLimit;
      car.x -= post.seg.nx * sign * overshoot;
      car.y -= post.seg.ny * sign * overshoot;

      const vn = car.vx * post.seg.nx + car.vy * post.seg.ny;
      if (vn * sign > 0) {
        const impact = Math.abs(vn);
        // Reflect slightly inward while keeping tangential flow
        car.vx -= post.seg.nx * vn * 1.32;
        car.vy -= post.seg.ny * vn * 1.32;
        car.vx *= 0.88;
        car.vy *= 0.88;
        car.hitFlash = 0.14;
        if (impact > 45 && callbacks && callbacks.onWallHit) {
          callbacks.onWallHit(car, Math.min(1, impact / 240));
        }
      }
      car.segIdx = post.segIdx;
      car.lateral = sign * wallLimit;
    }

    // Wrong-way detection
    const headingDot = nfx * post.seg.tx + nfy * post.seg.ty;
    car.wrongWay = racingActive && car.speed > 55 && headingDot < -0.35;

    // Apex Hit Detection!
    if (racingActive && !offTrack) {
      for (let i = 0; i < track.apexes.length; i++) {
        const ax = track.apexes[i];
        if (car.apexesHitThisLap.has(ax.id)) continue;
        const d = Math.hypot(car.x - ax.x, car.y - ax.y);
        if (d < 62) {
          car.apexesHitThisLap.add(ax.id);
          const cleanDrift = car.drifting || car.slipIntensity > 0.3;
          car.nitro = Math.min(100, car.nitro + (cleanDrift ? 16 : 9));
          car.boostTimer = Math.max(car.boostTimer, cleanDrift ? 0.55 : 0.3);
          car.boostPower = Math.max(car.boostPower, cleanDrift ? 145 : 95);
          if (car.isPlayer) {
            car.score += cleanDrift ? 350 : 150;
          }
          if (callbacks && callbacks.onApex) {
            callbacks.onApex(car, ax, cleanDrift);
          }
        }
      }
    }

    // Simulated 6-speed gearbox & RPM for crisp sound + HUD
    const speedRatio = Math.min(1.25, car.speed / 650);
    const gearThresholds = [0.0, 0.19, 0.36, 0.53, 0.70, 0.87];
    let newGear = 1;
    for (let g = 1; g < gearThresholds.length; g++) {
      if (speedRatio >= gearThresholds[g]) newGear = g + 1;
    }
    if (!racingActive) {
      // Rev in neutral on grid!
      car.gear = 1;
      const targetRpm = 0.22 + car.throttle * 0.74;
      car.rpm += (targetRpm - car.rpm) * Math.min(1, dt * 8);
    } else {
      if (newGear !== car.gear && car.isPlayer && newGear > car.gear && callbacks && callbacks.onGearShift) {
        callbacks.onGearShift();
      }
      car.gear = newGear;
      const lo = gearThresholds[newGear - 1];
      const hi = newGear < 6 ? gearThresholds[newGear] : 1.22;
      const rawRpm = Math.max(0.18, Math.min(1, (speedRatio - lo) / (hi - lo)));
      car.rpm += (rawRpm - car.rpm) * Math.min(1, dt * 10);
    }

    // Lap counting & monotonic totalProgress
    const prevP = car.lastProgress;
    const curP = post.progress;
    const halfLen = track.totalLength * 0.5;
    if (curP > track.totalLength * 0.42 && curP < track.totalLength * 0.62) {
      car.passedMid = true;
    }

    if (racingActive && !car.finished && car.passedMid && prevP > track.totalLength * 0.82 && curP < track.totalLength * 0.18) {
      // Completed a lap!
      const lapTime = raceTime - car.lapStartTime;
      car.lapTimes.push(lapTime);
      if (lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStartTime = raceTime;
      car.passedMid = false;
      car.apexesHitThisLap.clear();

      if (car.lap >= track.laps) {
        car.finished = true;
        car.finishTime = raceTime;
        if (callbacks && callbacks.onFinish) callbacks.onFinish(car);
      } else {
        car.lap += 1;
        if (callbacks && callbacks.onLap) callbacks.onLap(car, car.lap);
      }
    }

    car.lastProgress = curP;
    // Correct grid-behind wraparound before first crossing
    if (car.lap === 1 && !car.passedMid && curP > halfLen && car.totalProgress < halfLen * 0.5) {
      car.totalProgress = curP - track.totalLength;
    } else {
      car.totalProgress = (car.lap - 1) * track.totalLength + curP;
    }
  }

  function resolveCarCollisions(cars, callbacks) {
    const r = 16.5;
    const minDist = r * 2;
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i];
        const b = cars[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq === 0 || distSq >= minDist * minDist) continue;
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relNormal = rvx * nx + rvy * ny;
        if (relNormal < 0) {
          const impulse = -relNormal * 0.68;
          a.vx -= nx * impulse;
          a.vy -= ny * impulse;
          b.vx += nx * impulse;
          b.vy += ny * impulse;
          a.hitFlash = 0.1;
          b.hitFlash = 0.1;
          if (callbacks && callbacks.onCarHit && -relNormal > 35) {
            callbacks.onCarHit(
              (a.x + b.x) * 0.5,
              (a.y + b.y) * 0.5,
              Math.min(1, -relNormal / 220),
              a.isPlayer || b.isPlayer
            );
          }
        }
      }
    }
  }

  global.CAR_SPECS = CAR_SPECS;
  global.RIVAL_DEFS = RIVAL_DEFS;
  global.createCar = createCar;
  global.placeOnGrid = placeOnGrid;
  global.computeAIControls = computeAIControls;
  global.stepCar = stepCar;
  global.resolveCarCollisions = resolveCarCollisions;
})(window);
