// Main game controller, loop, input, HUD sync & persistence for SUNSET APEX
(function () {
  'use strict';

  const STORAGE_KEY = 'sunset_apex_records_v1';

  const dom = {
    canvas: document.getElementById('game-canvas'),
    minimap: document.getElementById('minimap-canvas'),
    introSplash: document.getElementById('intro-splash'),
    introVideo: document.getElementById('intro-video'),
    btnSkipIntro: document.getElementById('btn-skip-intro'),
    hud: document.getElementById('hud'),
    hudPos: document.getElementById('hud-pos'),
    hudTotal: document.getElementById('hud-total'),
    hudLap: document.getElementById('hud-lap'),
    hudTimeLabel: document.getElementById('hud-time-label'),
    hudTime: document.getElementById('hud-time'),
    hudBest: document.getElementById('hud-best'),
    hudScore: document.getElementById('hud-score'),
    hudRpm: document.getElementById('hud-rpm-bar'),
    hudGear: document.getElementById('hud-gear'),
    hudSpeed: document.getElementById('hud-speed'),
    hudNitroPct: document.getElementById('hud-nitro-pct'),
    hudNitroFill: document.getElementById('hud-nitro-fill'),
    chipSlip: document.getElementById('chip-slipstream'),
    chipDrift: document.getElementById('chip-drift'),
    chipBoost: document.getElementById('chip-boost'),
    countdown: document.getElementById('countdown-overlay'),
    banner: document.getElementById('center-banner'),
    bannerMain: document.getElementById('banner-main'),
    bannerSub: document.getElementById('banner-sub'),
    wrongWay: document.getElementById('wrong-way'),
    ziggyToast: document.getElementById('ziggy-toast'),
    ziggyToastImg: document.getElementById('ziggy-toast-img'),
    ziggyToastText: document.getElementById('ziggy-toast-text'),
    touchControls: document.getElementById('touch-controls'),
    btnTouchToggle: document.getElementById('btn-touch-toggle'),
    steerPad: document.getElementById('t-steer-pad'),
    steerLeftEl: document.getElementById('t-left'),
    steerRightEl: document.getElementById('t-right'),

    menu: document.getElementById('menu-overlay'),
    trackCount: document.getElementById('track-count'),
    carCount: document.getElementById('car-count'),
    trackList: document.getElementById('track-list'),
    carList: document.getElementById('car-list'),
    modeToggle: document.getElementById('mode-toggle'),
    btnStart: document.getElementById('btn-start'),
    btnRules: document.getElementById('btn-rules'),
    btnMute: document.getElementById('btn-mute'),
    btnMenuMute: document.getElementById('menu-mute-btn'),
    btnPause: document.getElementById('btn-pause'),

    rules: document.getElementById('rules-overlay'),
    btnCloseRules: document.getElementById('btn-close-rules'),
    btnPauseRules: document.getElementById('btn-pause-rules'),

    pause: document.getElementById('pause-overlay'),
    pauseTrackName: document.getElementById('pause-track-name'),
    btnResume: document.getElementById('btn-resume'),
    btnRestart: document.getElementById('btn-restart'),
    btnQuit: document.getElementById('btn-quit'),

    finish: document.getElementById('finish-overlay'),
    finishZiggy: document.getElementById('finish-ziggy'),
    finishQuote: document.getElementById('finish-quote'),
    finishMedal: document.getElementById('finish-medal'),
    finishTitle: document.getElementById('finish-title'),
    finishTrack: document.getElementById('finish-track'),
    finishRecord: document.getElementById('finish-record'),
    resTotalTime: document.getElementById('res-total-time'),
    resBestLap: document.getElementById('res-best-lap'),
    resScore: document.getElementById('res-score'),
    resStandings: document.getElementById('res-standings'),
    btnFinishRetry: document.getElementById('btn-finish-retry'),
    btnFinishNext: document.getElementById('btn-finish-next'),
    btnFinishMenu: document.getElementById('btn-finish-menu'),
  };

  const sound = new window.SoundEngine();
  const renderer = new window.Renderer(dom.canvas, dom.minimap);

  let records = loadRecords();
  let selectedTrackIdx = 0;
  let selectedCarIdx = 0;
  let selectedMode = 'race'; // 'race' | 'timetrial'

  let state = 'menu'; // 'menu' | 'countdown' | 'racing' | 'paused' | 'finished'
  let activeTrack = window.TRACKS[0];
  let cars = [];
  let playerCar = null;
  let raceTime = 0;
  let countdownTimer = 0;
  let lastCountdownNum = 4;
  let countdownHideTimer = null;
  let bannerTimer = 0;
  let ziggyTimer = 0;
  let ziggyLastWallToast = 0;
  let offTrackDuration = 0;
  let finishDelay = 0;

  const ZIGGY_IMGS = {
    main: 'assets/Ziggy_Main.png',
    happy: 'assets/Ziggy_Happy_2.png',
    angry: 'assets/Ziggy_Angry.png',
    bored: 'assets/Ziggy_Bored.png',
    curious: 'assets/Ziggy_Curious_2.png',
  };

  function showZiggy(mood, text, duration = 2.0) {
    if (!dom.ziggyToast) return;
    dom.ziggyToastImg.src = ZIGGY_IMGS[mood] || ZIGGY_IMGS.main;
    dom.ziggyToastText.textContent = text;
    dom.ziggyToast.classList.remove('hidden');
    dom.ziggyToast.style.animation = 'none';
    void dom.ziggyToast.offsetWidth;
    dom.ziggyToast.style.animation = '';
    ziggyTimer = duration;
  }

  let introDismissed = false;
  function dismissIntro() {
    if (introDismissed) return;
    introDismissed = true;
    dom.introSplash.classList.add('fade-out');
    dom.menu.classList.remove('hidden');
    try { dom.introVideo.pause(); } catch {}
    setTimeout(() => {
      dom.introSplash.classList.add('hidden');
    }, 360);
  }

  // Ghost recording / playback for Time Trial
  let currentLapGhost = [];
  let ghostSampleAcc = 0;
  let activeGhostFrames = null;
  let ghostLapTimer = 0;

  // Keyboard & touch input
  const keys = Object.create(null);
  const touch = { left: false, right: false, gas: false, brake: false, drift: false, nitro: false };
  let smoothSteer = 0;
  let particleAcc = 0;

  let lastTs = performance.now();

  // ---------------- Storage ----------------
  function loadRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveRecords() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // ignore quota errors
    }
  }

  function getTrackRec(id) {
    return records[id] || { bestLap: null, bestTotal: null, bestPos: null, ghost: null };
  }

  // ---------------- Formatting ----------------
  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '--:--.--';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const cs = Math.floor((sec % 1) * 100);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function ordinalSuffix(n) {
    if (n === 1) return 'ST';
    if (n === 2) return 'ND';
    if (n === 3) return 'RD';
    return 'TH';
  }

  function showBanner(main, sub, duration = 1.65) {
    dom.bannerMain.textContent = main;
    dom.bannerSub.textContent = sub || '';
    dom.banner.classList.remove('hidden');
    bannerTimer = duration;
  }

  const CAR_PERKS = {
    vortex: 'All-round cornering & steady boost',
    apexrs: '+31% Drift turbo charge speed',
    comet: 'Highest natural top speed',
    valkyrie: 'Sharpest apex grip & launch',
    stratos: 'Minimal slowdown on gravel/sand',
    phantom: '+45% Overdrive meter charge rate',
  };

  // ---------------- Menu Rendering ----------------
  function renderMenuCards() {
    if (dom.trackCount) dom.trackCount.textContent = String(window.TRACKS.length);
    if (dom.carCount) dom.carCount.textContent = String(window.CAR_SPECS.length);
    // Tracks
    dom.trackList.innerHTML = '';
    window.TRACKS.forEach((track, idx) => {
      const rec = getTrackRec(track.id);
      const card = document.createElement('div');
      card.className = 'track-card' + (idx === selectedTrackIdx ? ' selected' : '');
      const diffClass = track.difficulty.toLowerCase();
      card.innerHTML = `
        <div class="track-preview">${window.createTrackPreviewSVG(track)}</div>
        <div class="track-name">${track.name}</div>
        <div class="track-meta">
          <span class="diff-pill diff-${diffClass}">${track.difficulty}</span>
          <span>${track.laps} LAPS</span>
        </div>
        <div class="track-record">${rec.bestLap ? 'BEST ' + fmtTime(rec.bestLap) : 'TARGET ' + fmtTime(track.targetLap)}</div>
      `;
      card.addEventListener('click', () => {
        sound.init();
        if (selectedTrackIdx !== idx) {
          selectedTrackIdx = idx;
          renderMenuCards();
          setupAttractScene();
        }
      });
      dom.trackList.appendChild(card);
    });

    // Cars
    dom.carList.innerHTML = '';
    window.CAR_SPECS.forEach((spec, idx) => {
      const card = document.createElement('div');
      card.className = 'car-card' + (idx === selectedCarIdx ? ' selected' : '');
      card.innerHTML = `
        <div class="car-swatch">${window.createCarSwatchSVG(spec)}</div>
        <div>
          <div class="car-top">
            <span class="car-name">${spec.name}</span>
            <span class="car-role">${spec.role}</span>
          </div>
          <div class="stat-bars">
            <div class="mini-stat"><span>SPEED</span><div class="mini-bar"><div style="width:${spec.stats.speed}%"></div></div></div>
            <div class="mini-stat"><span>ACCEL</span><div class="mini-bar"><div style="width:${spec.stats.accel}%"></div></div></div>
            <div class="mini-stat"><span>DRIFT</span><div class="mini-bar"><div style="width:${spec.stats.drift}%"></div></div></div>
          </div>
          <div class="car-perk">★ ${CAR_PERKS[spec.id] || ''}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.init();
        selectedCarIdx = idx;
        renderMenuCards();
      });
      dom.carList.appendChild(card);
    });

    dom.btnStart.textContent = selectedMode === 'race' ? 'START RACE' : 'START TIME TRIAL';
  }

  function updateMuteUI() {
    dom.btnMute.textContent = sound.muted ? '🔇' : '🔊';
    dom.btnMenuMute.textContent = sound.muted ? 'SOUND: OFF' : 'SOUND: ON';
  }

  // ---------------- Scene Setup ----------------
  function setupAttractScene() {
    activeTrack = window.TRACKS[selectedTrackIdx];
    renderer.bakeTrack(activeTrack);
    renderer.clearSkids();
    renderer.clearFX();

    cars = [];
    const specs = window.CAR_SPECS;
    for (let i = 0; i < 6; i++) {
      const spec = specs[i % specs.length];
      const def = i === 0 ? { name: 'DEMO', body: spec.body, stripe: spec.stripe, accent: spec.accent, skill: 0.96, laneBias: 0 } : window.RIVAL_DEFS[i - 1];
      const c = window.createCar({
        id: 'ai_' + i,
        name: def.name,
        isPlayer: false,
        isAI: true,
        spec,
        body: def.body,
        stripe: def.stripe,
        accent: def.accent,
        skill: def.skill,
        laneBias: def.laneBias,
      });
      window.placeOnGrid(c, activeTrack, i);
      // Give rolling start for immediate exciting background
      const seg = activeTrack.samples[c.segIdx];
      c.vx = seg.tx * 290;
      c.vy = seg.ty * 290;
      c.speed = 290;
      cars.push(c);
    }
    playerCar = cars[0];
    renderer.camX = playerCar.x;
    renderer.camY = playerCar.y;
  }

  function startRace() {
    sound.init();
    activeTrack = window.TRACKS[selectedTrackIdx];
    renderer.bakeTrack(activeTrack);
    renderer.clearSkids();
    renderer.clearFX();

    const playerSpec = window.CAR_SPECS[selectedCarIdx];
    cars = [];

    if (selectedMode === 'race') {
      // Spawn 5 rivals ahead of player (player starts P6 for thrilling overtakes!)
      for (let i = 0; i < 5; i++) {
        const rd = window.RIVAL_DEFS[i];
        const rSpec = window.CAR_SPECS[(i + 1) % window.CAR_SPECS.length];
        const rival = window.createCar({
          id: 'rival_' + i,
          name: rd.name,
          isPlayer: false,
          isAI: true,
          spec: rSpec,
          body: rd.body,
          stripe: rd.stripe,
          accent: rd.accent,
          skill: rd.skill,
          laneBias: rd.laneBias,
        });
        window.placeOnGrid(rival, activeTrack, i);
        cars.push(rival);
      }
      playerCar = window.createCar({
        id: 'player',
        name: 'YOU',
        isPlayer: true,
        isAI: false,
        spec: playerSpec,
      });
      window.placeOnGrid(playerCar, activeTrack, 5);
      cars.push(playerCar);
      activeGhostFrames = null;
    } else {
      // Time Trial solo + ghost replay of saved best lap!
      playerCar = window.createCar({
        id: 'player',
        name: 'YOU',
        isPlayer: true,
        isAI: false,
        spec: playerSpec,
      });
      window.placeOnGrid(playerCar, activeTrack, 0);
      cars.push(playerCar);
      const rec = getTrackRec(activeTrack.id);
      activeGhostFrames = rec.ghost && rec.ghost.length > 10 ? rec.ghost : null;
    }

    currentLapGhost = [];
    ghostSampleAcc = 0;
    ghostLapTimer = 0;
    if (countdownHideTimer) {
      clearTimeout(countdownHideTimer);
      countdownHideTimer = null;
    }
    raceTime = 0;
    countdownTimer = 2.99;
    lastCountdownNum = 3;
    finishDelay = 0;
    smoothSteer = 0;

    renderer.camX = playerCar.x;
    renderer.camY = playerCar.y;

    state = 'countdown';
    dom.menu.classList.add('hidden');
    dom.pause.classList.add('hidden');
    dom.finish.classList.add('hidden');
    dom.hud.classList.remove('hidden');
    dom.countdown.textContent = '3';
    dom.countdown.classList.remove('hidden', 'go');
    dom.countdown.style.animation = 'none';
    void dom.countdown.offsetWidth;
    dom.countdown.style.animation = '';
    sound.playCountdown(false);
    dom.banner.classList.add('hidden');
    dom.wrongWay.classList.add('hidden');

    const rec = getTrackRec(activeTrack.id);
    dom.hudBest.textContent = rec.bestLap ? 'BEST ' + fmtTime(rec.bestLap) : 'TARGET ' + fmtTime(activeTrack.targetLap);
    dom.hudTimeLabel.textContent = selectedMode === 'race' ? 'TIME' : 'LAP TIME';
  }

  function pauseGame() {
    if (state !== 'racing' && state !== 'countdown') return;
    state = 'paused';
    dom.pauseTrackName.textContent = activeTrack.name;
    dom.pause.classList.remove('hidden');
    sound.updateVehicle(false, 0, 0, 0, 0, false, false, false, 1);
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = countdownTimer > 0 ? 'countdown' : 'racing';
    dom.pause.classList.add('hidden');
    lastTs = performance.now();
  }

  function exitToMenu() {
    state = 'menu';
    dom.hud.classList.add('hidden');
    dom.pause.classList.add('hidden');
    dom.finish.classList.add('hidden');
    dom.menu.classList.remove('hidden');
    sound.updateVehicle(false, 0, 0, 0, 0, false, false, false, 1);
    renderMenuCards();
    setupAttractScene();
  }

  // ---------------- Physics Callbacks & Particles ----------------
  const physCallbacks = {
    onTurbo(car, tier) {
      if (state === 'menu') return;
      if (car.isPlayer) {
        sound.playTurbo(tier);
        renderer.addShake(tier * 2.4);
        const labels = ['', 'MINI TURBO!', 'SUPER TURBO!', 'ULTRA TURBO!'];
        const cols = ['', '#ffcf33', '#ff6a3d', '#25f5ff'];
        renderer.spawnPopup(car.x, car.y - 26, labels[tier], cols[tier], 0.95 + tier * 0.14);
        if (tier === 3) showZiggy('happy', 'ULTRA TURBO! Flying!', 1.8);
      }
      const pCol = tier === 3 ? '#25f5ff' : tier === 2 ? '#ff6a3d' : '#ffcf33';
      for (let i = 0; i < 10 + tier * 5; i++) {
        const a = car.angle + Math.PI + (Math.random() - 0.5) * 0.9;
        const spd = 120 + Math.random() * 200;
        renderer.spawnParticle({
          x: car.x - Math.cos(car.angle) * 20,
          y: car.y - Math.sin(car.angle) * 20,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          size: 3 + Math.random() * 3,
          grow: 4,
          color: pCol,
          life: 0.35 + Math.random() * 0.25,
          maxLife: 0.6,
          layer: 'spark',
        });
      }
    },
    onDriftTier(car, tier) {
      if (!car.isPlayer || state === 'menu') return;
      const col = tier === 3 ? '#25f5ff' : tier === 2 ? '#ff6a3d' : '#ffcf33';
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        renderer.spawnParticle({
          x: car.x - Math.cos(car.angle) * 18,
          y: car.y - Math.sin(car.angle) * 18,
          vx: Math.cos(a) * 140,
          vy: Math.sin(a) * 140,
          size: 3.2,
          color: col,
          life: 0.32,
          maxLife: 0.32,
          layer: 'spark',
        });
      }
    },
    onApex(car, ax, cleanDrift) {
      if (!car.isPlayer || state === 'menu') return;
      sound.playApex();
      renderer.spawnPopup(
        ax.x,
        ax.y - 22,
        cleanDrift ? 'PERFECT APEX! +350' : 'APEX HIT +150',
        cleanDrift ? '#5efca7' : '#ffcf33',
        cleanDrift ? 1.15 : 0.95
      );
      if (cleanDrift) showZiggy('happy', 'Nailed that apex!', 1.6);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        renderer.spawnParticle({
          x: ax.x,
          y: ax.y,
          vx: Math.cos(a) * 150,
          vy: Math.sin(a) * 150,
          size: 3.5,
          color: cleanDrift ? '#5efca7' : '#ffcf33',
          life: 0.45,
          maxLife: 0.45,
          layer: 'spark',
        });
      }
    },
    onWallHit(car, intensity) {
      if (state === 'menu') return;
      if (car.isPlayer) {
        sound.playImpact(intensity, true);
        renderer.addShake(intensity * 7);
        if (intensity > 0.6 && raceTime - ziggyLastWallToast > 4.0) {
          ziggyLastWallToast = raceTime;
          showZiggy('angry', 'Watch the wall! Brake earlier!', 1.8);
        }
      }
      spawnSparks(car.x, car.y, Math.ceil(4 + intensity * 7));
    },
    onCarHit(x, y, intensity, involvesPlayer) {
      if (state === 'menu') return;
      if (involvesPlayer) {
        sound.playImpact(intensity, false);
        renderer.addShake(intensity * 8);
      }
      spawnSparks(x, y, Math.ceil(5 + intensity * 8));
    },
    onGearShift() {
      sound.playGearShift();
    },
    onLap(car, newLap) {
      if (!car.isPlayer) return;
      const isFinal = newLap === activeTrack.laps;
      sound.playLap(isFinal);
      const lastLapTime = car.lapTimes[car.lapTimes.length - 1];
      showBanner(isFinal ? 'FINAL LAP!' : `LAP ${newLap} / ${activeTrack.laps}`, `LAST LAP ${fmtTime(lastLapTime)}`, 1.9);

      // Save Time Trial ghost if faster lap!
      if (selectedMode === 'timetrial') {
        const rec = getTrackRec(activeTrack.id);
        if (!rec.bestLap || lastLapTime < rec.bestLap) {
          rec.bestLap = lastLapTime;
          rec.ghost = currentLapGhost.slice(0, 600);
          activeGhostFrames = rec.ghost;
          records[activeTrack.id] = rec;
          saveRecords();
          dom.hudBest.textContent = 'BEST ' + fmtTime(rec.bestLap);
          renderer.spawnPopup(car.x, car.y - 44, 'NEW GHOST RECORD!', '#25f5ff', 1.2);
        }
        currentLapGhost = [];
        ghostLapTimer = 0;
      }
    },
    onFinish(car) {
      if (!car.isPlayer) return;
      // Save final lap ghost if Time Trial
      if (selectedMode === 'timetrial') {
        const lastLapTime = car.lapTimes[car.lapTimes.length - 1];
        const rec = getTrackRec(activeTrack.id);
        if (!rec.bestLap || lastLapTime < rec.bestLap) {
          rec.bestLap = lastLapTime;
          rec.ghost = currentLapGhost.slice(0, 600);
          records[activeTrack.id] = rec;
          saveRecords();
        }
      }
      const rank = getStandings().indexOf(car) + 1;
      sound.playFinish(rank === 1);
      showBanner('FINISH!', selectedMode === 'race' ? `${rank}${ordinalSuffix(rank)} PLACE` : fmtTime(car.finishTime), 2.2);
      spawnConfetti(car.x, car.y);
      finishDelay = 1.35;
    },
  };

  function spawnSparks(x, y, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 210;
      renderer.spawnParticle({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.2 + Math.random() * 2,
        color: i % 2 === 0 ? '#fff5b8' : '#ff9f1c',
        life: 0.22 + Math.random() * 0.2,
        maxLife: 0.42,
        layer: 'spark',
      });
    }
  }

  function spawnConfetti(x, y) {
    const cols = ['#ff5d38', '#ffcf33', '#25f5ff', '#5efca7', '#ffffff', '#ff477e'];
    for (let i = 0; i < 64; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 120 + Math.random() * 340;
      renderer.spawnParticle({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 4 + Math.random() * 3.5,
        drag: 1.4,
        color: cols[i % cols.length],
        life: 1.2 + Math.random() * 0.8,
        maxLife: 2.0,
        layer: 'spark',
      });
    }
  }

  function getStandings() {
    return cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
  }

  function showFinishModal() {
    state = 'finished';
    sound.updateVehicle(false, 0, 0, 0, 0, false, false, false, 1);

    const standings = getStandings();
    const rank = standings.indexOf(playerCar) + 1;
    const rec = getTrackRec(activeTrack.id);
    let newRecord = false;

    if (playerCar.bestLap < (rec.bestLap || Infinity)) {
      rec.bestLap = playerCar.bestLap;
      newRecord = true;
    }
    if (selectedMode === 'race') {
      if (!rec.bestTotal || playerCar.finishTime < rec.bestTotal) {
        rec.bestTotal = playerCar.finishTime;
        newRecord = true;
      }
      if (!rec.bestPos || rank < rec.bestPos) rec.bestPos = rank;
    }
    records[activeTrack.id] = rec;
    saveRecords();

    dom.finishRecord.classList.toggle('hidden', !newRecord);

    if (selectedMode === 'race') {
      dom.finishTitle.textContent = `${rank}${ordinalSuffix(rank)} PLACE`;
      dom.finishMedal.className = 'finish-badge';
      if (rank === 1) {
        dom.finishMedal.textContent = 'GOLD TROPHY';
        dom.finishZiggy.src = ZIGGY_IMGS.happy;
        dom.finishQuote.textContent = 'Untouchable pace — champion of the sunset!';
      } else if (rank === 2) {
        dom.finishMedal.textContent = 'SILVER TROPHY';
        dom.finishMedal.classList.add('silver');
        dom.finishZiggy.src = ZIGGY_IMGS.happy;
        dom.finishQuote.textContent = 'So close to P1! One more ultra turbo next time.';
      } else if (rank === 3) {
        dom.finishMedal.textContent = 'BRONZE TROPHY';
        dom.finishMedal.classList.add('bronze');
        dom.finishZiggy.src = ZIGGY_IMGS.happy;
        dom.finishQuote.textContent = 'Podium finish! Solid drifting out there.';
      } else if (rank <= 5) {
        dom.finishMedal.textContent = 'CHECKERED FLAG';
        dom.finishMedal.classList.add('silver');
        dom.finishZiggy.src = ZIGGY_IMGS.bored;
        dom.finishQuote.textContent = 'Not bad — try drafting rivals and hitting apexes!';
      } else {
        dom.finishMedal.textContent = 'CHECKERED FLAG';
        dom.finishMedal.classList.add('silver');
        dom.finishZiggy.src = ZIGGY_IMGS.angry;
        dom.finishQuote.textContent = 'Ouch! Less wall-banging, more drifting!';
      }
    } else {
      const beatTarget = playerCar.bestLap <= activeTrack.targetLap;
      dom.finishTitle.textContent = fmtTime(playerCar.finishTime);
      dom.finishMedal.className = 'finish-badge' + (beatTarget ? '' : ' silver');
      dom.finishMedal.textContent = beatTarget ? 'GOLD PACE' : 'TIME TRIAL COMPLETE';
      dom.finishZiggy.src = beatTarget ? ZIGGY_IMGS.happy : ZIGGY_IMGS.curious;
      dom.finishQuote.textContent = beatTarget
        ? 'Blistering lap! Can you beat your new ghost?'
        : 'Good run! Follow your ghost line to shave tenths.';
    }

    dom.finishTrack.textContent = `${activeTrack.name} — ${selectedMode === 'race' ? 'GRAND PRIX' : 'TIME TRIAL'}`;
    dom.resTotalTime.textContent = fmtTime(playerCar.finishTime);
    dom.resBestLap.textContent = fmtTime(playerCar.bestLap);
    dom.resScore.textContent = Math.round(playerCar.score).toLocaleString();

    dom.resStandings.innerHTML = '';
    standings.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'standing-row' + (c.isPlayer ? ' player' : '');
      const gapText = c.finished
        ? fmtTime(c.finishTime)
        : `+${((playerCar.totalProgress - c.totalProgress) / 520).toFixed(1)}s`;
      row.innerHTML = `
        <span class="mono" style="font-weight:900;">#${i + 1}</span>
        <span class="standing-dot" style="background:${c.body};"></span>
        <span>${c.name}</span>
        <span class="mono">${gapText}</span>
      `;
      dom.resStandings.appendChild(row);
    });

    dom.finish.classList.remove('hidden');
  }

  // ---------------- Input ----------------
  function getPlayerInput(dt) {
    const gas = keys.KeyW || keys.ArrowUp || touch.gas ? 1 : 0;
    const brake = keys.KeyS || keys.ArrowDown || touch.brake ? 1 : 0;
    const left = keys.KeyA || keys.ArrowLeft || touch.left ? 1 : 0;
    const right = keys.KeyD || keys.ArrowRight || touch.right ? 1 : 0;
    const targetSteer = right - left;
    const rate = targetSteer === 0 ? 14 : 11;
    smoothSteer += (targetSteer - smoothSteer) * Math.min(1, dt * rate);

    return {
      throttle: gas,
      brake,
      steer: Math.abs(smoothSteer) < 0.02 ? 0 : smoothSteer,
      drift: Boolean(keys.Space || touch.drift),
      nitro: Boolean(keys.ShiftLeft || keys.ShiftRight || keys.KeyE || touch.nitro),
    };
  }

  function emitDriveParticles(car, dt) {
    if (car.speed < 80) return;
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;

    if (car.offTrack) {
      if (Math.random() < dt * 28) {
        const side = Math.random() < 0.5 ? -10 : 10;
        renderer.spawnParticle({
          x: car.x - fx * 17 + rx * side,
          y: car.y - fy * 17 + ry * side,
          vx: -fx * 50 + (Math.random() - 0.5) * 45,
          vy: -fy * 50 + (Math.random() - 0.5) * 45,
          size: 4 + Math.random() * 4,
          grow: 10,
          color: activeTrack.theme.runoff,
          alpha: 0.55,
          life: 0.45,
          maxLife: 0.45,
          layer: 'smoke',
        });
      }
    } else if (car.drifting || car.slipIntensity > 0.36) {
      if (Math.random() < dt * 36) {
        for (const side of [-10, 10]) {
          renderer.spawnParticle({
            x: car.x - fx * 16 + rx * side,
            y: car.y - fy * 16 + ry * side,
            vx: (Math.random() - 0.5) * 32,
            vy: (Math.random() - 0.5) * 32,
            size: 3.8 + Math.random() * 3.5,
            grow: 11,
            color: '#e8eaed',
            alpha: 0.42,
            life: 0.42,
            maxLife: 0.42,
            layer: 'smoke',
          });
        }
      }
      // Subtle drift-tier sparks on rear tires!
      if (car.driftTier > 0 && Math.random() < dt * 28) {
        const sparkCol = car.driftTier === 3 ? '#25f5ff' : car.driftTier === 2 ? '#ff5a36' : '#ffcf33';
        const side = Math.random() < 0.5 ? -11 : 11;
        renderer.spawnParticle({
          x: car.x - fx * 18 + rx * side,
          y: car.y - fy * 18 + ry * side,
          vx: -fx * 110 + (Math.random() - 0.5) * 90,
          vy: -fy * 110 + (Math.random() - 0.5) * 90,
          size: 2.3 + car.driftTier * 0.5,
          color: sparkCol,
          life: 0.22,
          maxLife: 0.22,
          layer: 'spark',
        });
      }
    }
  }

  function sampleGhostState() {
    if (!activeGhostFrames || activeGhostFrames.length < 2) return null;
    const t = ghostLapTimer;
    const idxFloat = t * 15; // recorded at 15 Hz
    const i0 = Math.floor(idxFloat);
    if (i0 >= activeGhostFrames.length - 1) return null;
    const f = idxFloat - i0;
    const a = activeGhostFrames[i0];
    const b = activeGhostFrames[i0 + 1];
    let da = b.a - a.a;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    return {
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      a: a.a + da * f,
    };
  }

  function updateHUD() {
    const standings = getStandings();
    const pos = standings.indexOf(playerCar) + 1;
    dom.hudPos.innerHTML = `${pos}<span class="pos-suffix">${ordinalSuffix(pos)}</span>`;
    dom.hudLap.textContent = `${Math.min(playerCar.lap, activeTrack.laps)} / ${activeTrack.laps}`;
    dom.hudTime.textContent = selectedMode === 'race'
      ? fmtTime(raceTime)
      : fmtTime(Math.max(0, raceTime - playerCar.lapStartTime));
    dom.hudScore.textContent = Math.round(playerCar.score).toLocaleString();

    const kmh = Math.round(playerCar.speed * 0.42);
    dom.hudSpeed.textContent = String(kmh);
    dom.hudGear.textContent = String(playerCar.gear);
    dom.hudRpm.style.width = `${Math.min(100, Math.round(playerCar.rpm * 100))}%`;

    const nitroPct = Math.round(playerCar.nitro);
    dom.hudNitroPct.textContent = `${nitroPct}%`;
    dom.hudNitroFill.style.width = `${nitroPct}%`;

    dom.chipSlip.classList.toggle('hidden', !playerCar.drafting);
    dom.chipDrift.classList.toggle('hidden', !playerCar.drifting);
    dom.chipBoost.classList.toggle('hidden', !(playerCar.boostTimer > 0 || playerCar.nitroActive));
    dom.wrongWay.classList.toggle('hidden', !playerCar.wrongWay);

    renderer.renderMinimap(activeTrack, cars, playerCar);
  }

  // ---------------- Main Loop ----------------
  function tick(ts) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;

    if (state === 'paused') {
      renderer.render(activeTrack, cars, playerCar, null, 0, false);
      return;
    }

    if (state === 'menu') {
      // Live AI attract-mode race behind the title overlay
      for (const car of cars) {
        const aiIn = window.computeAIControls(car, activeTrack, cars, null, dt);
        window.stepCar(car, aiIn, activeTrack, cars, dt, raceTime, true, null);
        renderer.addSkidMarks(car);
        emitDriveParticles(car, dt);
      }
      window.resolveCarCollisions(cars, null);
      renderer.render(activeTrack, cars, cars[0], null, dt, true);
      return;
    }

    // Countdown handling
    if (state === 'countdown') {
      countdownTimer -= dt;
      const ceilNum = Math.ceil(countdownTimer);
      if (countdownTimer > 0 && ceilNum < lastCountdownNum && ceilNum >= 1) {
        lastCountdownNum = ceilNum;
        dom.countdown.textContent = String(ceilNum);
        dom.countdown.classList.remove('go');
        // Restart animation
        dom.countdown.style.animation = 'none';
        void dom.countdown.offsetWidth;
        dom.countdown.style.animation = '';
        sound.playCountdown(false);
      }
      if (countdownTimer <= 0) {
        state = 'racing';
        dom.countdown.textContent = 'GO!';
        dom.countdown.classList.add('go');
        sound.playCountdown(true);
        countdownHideTimer = setTimeout(() => {
          dom.countdown.classList.add('hidden');
          countdownHideTimer = null;
        }, 650);
      }
    }

    const racingActive = state === 'racing';
    if (racingActive && !playerCar.finished) {
      raceTime += dt;
      ghostLapTimer += dt;
    }

    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) dom.banner.classList.add('hidden');
    }

    if (ziggyTimer > 0) {
      ziggyTimer -= dt;
      if (ziggyTimer <= 0) dom.ziggyToast.classList.add('hidden');
    }

    if (racingActive && !playerCar.finished && playerCar.offTrack && playerCar.spec.id !== 'stratos') {
      offTrackDuration += dt;
      if (offTrackDuration > 1.8) {
        offTrackDuration = -2.5;
        showZiggy('bored', 'Back on the asphalt — gravel slows us!', 2.0);
      }
    } else {
      offTrackDuration = Math.max(0, offTrackDuration - dt * 2);
    }

    // Step player & AI cars
    const pIn = getPlayerInput(dt);
    const pProgress = selectedMode === 'race' ? playerCar.totalProgress : null;

    for (const car of cars) {
      let input;
      if (car.isPlayer) {
        input = car.finished ? window.computeAIControls(car, activeTrack, cars, null, dt) : pIn;
      } else {
        input = window.computeAIControls(car, activeTrack, cars, pProgress, dt);
      }
      window.stepCar(car, input, activeTrack, cars, dt, raceTime, racingActive, physCallbacks);
      if (racingActive) {
        renderer.addSkidMarks(car);
        emitDriveParticles(car, dt);
      }
    }

    window.resolveCarCollisions(cars, physCallbacks);

    // Ghost recording (15Hz) in Time Trial
    if (selectedMode === 'timetrial' && racingActive && !playerCar.finished) {
      ghostSampleAcc += dt;
      if (ghostSampleAcc >= 1 / 15) {
        ghostSampleAcc -= 1 / 15;
        currentLapGhost.push({
          x: Math.round(playerCar.x),
          y: Math.round(playerCar.y),
          a: Number(playerCar.angle.toFixed(2)),
        });
      }
    }

    // Audio sync
    const activeAudio = state === 'racing' || state === 'countdown';
    sound.updateVehicle(
      activeAudio,
      playerCar.rpm,
      playerCar.throttle,
      Math.min(1.2, playerCar.speed / 600),
      playerCar.slipIntensity,
      playerCar.offTrack,
      playerCar.drafting,
      playerCar.nitroActive || playerCar.boostTimer > 0,
      playerCar.spec.enginePitch
    );

    // Check delayed finish overlay
    if (playerCar.finished && finishDelay > 0) {
      finishDelay -= dt;
      if (finishDelay <= 0 && state === 'racing') {
        showFinishModal();
      }
    }

    const ghostState = selectedMode === 'timetrial' && racingActive ? sampleGhostState() : null;
    renderer.render(activeTrack, cars, playerCar, ghostState, dt, false);
    updateHUD();
  }

  // ---------------- Event Bindings ----------------
  window.addEventListener('resize', () => renderer.resize());
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => renderer.resize());
  }

  // Rules / How to Play modal helpers
  function openRules() {
    sound.init();
    dom.rules.classList.remove('hidden');
  }
  function closeRules() {
    dom.rules.classList.add('hidden');
  }

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!introDismissed && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
      dismissIntro();
      return;
    }
    keys[e.code] = true;
    sound.init();

    if (e.code === 'KeyM') {
      sound.toggleMute();
      updateMuteUI();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!dom.rules.classList.contains('hidden')) closeRules();
      else if (state === 'paused') resumeGame();
      else if (state === 'racing' || state === 'countdown') pauseGame();
    } else if (e.code === 'KeyR' && (state === 'racing' || state === 'countdown' || state === 'paused' || state === 'finished')) {
      startRace();
    } else if (e.code === 'Enter' && state === 'menu' && dom.rules.classList.contains('hidden')) {
      startRace();
    }
  }, { passive: false });

  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
  });

  window.addEventListener('blur', () => {
    Object.keys(keys).forEach((k) => { keys[k] = false; });
    touch.left = touch.right = touch.gas = touch.brake = touch.drift = touch.nitro = false;
    if (state === 'racing') pauseGame();
  });

  // Mode toggle
  dom.modeToggle.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.init();
      dom.modeToggle.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMode = btn.dataset.mode;
      renderMenuCards();
    });
  });

  // Intro splash bindings
  if (dom.introVideo) {
    dom.introVideo.addEventListener('ended', dismissIntro);
    dom.introVideo.addEventListener('error', dismissIntro);
    dom.introVideo.addEventListener('click', dismissIntro);
    // Fallback safety timer in case autoplay video stalls on some mobile browsers
    setTimeout(() => {
      if (!introDismissed && dom.introVideo.paused) dismissIntro();
    }, 3200);
    setTimeout(dismissIntro, 7000);
  } else {
    dismissIntro();
  }
  if (dom.btnSkipIntro) dom.btnSkipIntro.addEventListener('click', dismissIntro);

  dom.btnStart.addEventListener('click', startRace);
  if (dom.btnRules) dom.btnRules.addEventListener('click', openRules);
  if (dom.btnPauseRules) dom.btnPauseRules.addEventListener('click', openRules);
  if (dom.btnCloseRules) dom.btnCloseRules.addEventListener('click', closeRules);
  dom.btnMute.addEventListener('click', () => { sound.init(); sound.toggleMute(); updateMuteUI(); });
  dom.btnMenuMute.addEventListener('click', () => { sound.init(); sound.toggleMute(); updateMuteUI(); });
  dom.btnPause.addEventListener('click', pauseGame);
  dom.btnResume.addEventListener('click', resumeGame);
  dom.btnRestart.addEventListener('click', startRace);
  dom.btnQuit.addEventListener('click', exitToMenu);
  dom.btnFinishRetry.addEventListener('click', startRace);
  dom.btnFinishNext.addEventListener('click', () => {
    selectedTrackIdx = (selectedTrackIdx + 1) % window.TRACKS.length;
    startRace();
  });
  dom.btnFinishMenu.addEventListener('click', exitToMenu);

  // Manual touch-controls toggle (great for tablets / convertible laptops)
  if (dom.btnTouchToggle) {
    dom.btnTouchToggle.addEventListener('click', () => {
      dom.touchControls.classList.toggle('force-show');
    });
  }

  // Slideable multi-touch Steering Pad (supports sliding thumb left <-> right!)
  if (dom.steerPad) {
    const steerPointers = new Map();
    const updateSteerFromPointers = () => {
      let l = false;
      let r = false;
      const rect = dom.steerPad.getBoundingClientRect();
      const mid = rect.left + rect.width * 0.5;
      steerPointers.forEach((clientX) => {
        if (clientX < mid) l = true;
        else r = true;
      });
      touch.left = l;
      touch.right = r;
      dom.steerLeftEl.classList.toggle('active', l);
      dom.steerRightEl.classList.toggle('active', r);
    };
    dom.steerPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.init();
      try { dom.steerPad.setPointerCapture(e.pointerId); } catch {}
      steerPointers.set(e.pointerId, e.clientX);
      updateSteerFromPointers();
    });
    dom.steerPad.addEventListener('pointermove', (e) => {
      if (!steerPointers.has(e.pointerId)) return;
      e.preventDefault();
      steerPointers.set(e.pointerId, e.clientX);
      updateSteerFromPointers();
    });
    const endSteer = (e) => {
      steerPointers.delete(e.pointerId);
      updateSteerFromPointers();
    };
    dom.steerPad.addEventListener('pointerup', endSteer);
    dom.steerPad.addEventListener('pointercancel', endSteer);
    dom.steerPad.addEventListener('lostpointercapture', endSteer);
  }

  // Multi-touch action buttons (pointerId Set tracking so multi-finger holds never drop)
  const touchMap = {
    't-gas': 'gas',
    't-brake': 'brake',
    't-drift': 'drift',
    't-nitro': 'nitro',
  };
  Object.entries(touchMap).forEach(([id, field]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const activeIds = new Set();
    const sync = () => {
      touch[field] = activeIds.size > 0;
      el.classList.toggle('active', touch[field]);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.init();
      try { el.setPointerCapture(e.pointerId); } catch {}
      activeIds.add(e.pointerId);
      sync();
    });
    const off = (e) => {
      activeIds.delete(e.pointerId);
      sync();
    };
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
  });

  // Boot!
  updateMuteUI();
  renderMenuCards();
  setupAttractScene();
  requestAnimationFrame(tick);
})();
