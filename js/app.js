/* UI, persistence, scan state, media source and speech have separate owners. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const L = window.SheetLayout, OMR = window.OMR;

  const KeyStore = {
    load() {
      try {
        const key = JSON.parse(localStorage.getItem('omr.v2.key'));
        if (key?.version === L.BASE.version && L.validCount(key.count) && typeof key.answers === 'string' && /^[ABCD]{1,40}$/.test(key.answers) && key.answers.length === key.count) return key;
      } catch { /* Storage may be disabled or contain an older schema. */ }
      return null;
    },
    save(key) {
      try { localStorage.setItem('omr.v2.key', JSON.stringify(key)); return true; }
      catch { return false; }
    },
  };
  let savedKey = KeyStore.load(), lastGrade = null;

  const Speech = {
    available: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
    busy: false, token: 0, timer: null,
    stop() { this.token++; this.busy = false; clearTimeout(this.timer); if (this.available) window.speechSynthesis.cancel(); },
    say(grade) {
      this.stop();
      if (!this.available || !$('voice').checked) return;
      const text = grade.review || grade.multiple ? `Review needed. ${grade.correct} confirmed marks.` : String(grade.correct);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US'; utterance.rate = 1.0;
      this.utterance = utterance;
      const token = this.token;
      this.busy = true;
      utterance.onend = () => { if (token === this.token) { this.busy = false; clearTimeout(this.timer); } };
      utterance.onerror = () => { if (token === this.token) { this.busy = false; clearTimeout(this.timer); $('voicenote').hidden = false; $('voicenote').textContent = 'Voice could not play. Check the marks on screen.'; } };
      try { window.speechSynthesis.speak(utterance); } catch { this.busy = false; $('voicenote').hidden = false; $('voicenote').textContent = 'Voice could not play. Check the marks on screen or tap Read marks again.'; }
      // Auto-release so scanning isn't blocked by a slow voice engine.
      this.timer = setTimeout(() => { if (token === this.token) this.busy = false; }, 3000);
    },
  };

  const View = {
    status(text, state = '') {
      if ($('status').textContent !== text) $('status').textContent = text;
      $('status').dataset.state = state;
    },
    reveal(id) {
      if (document.fullscreenElement || window.matchMedia('(orientation: landscape)').matches || !window.matchMedia('(max-width: 860px)').matches) return;
      requestAnimationFrame(() => $(id).scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }));
    },
    saved(persisted = true) {
      $('savedstate').textContent = savedKey ? (persisted ? 'Key saved' : 'Key ready · this session') : 'No answer key';
      $('keytotals').hidden = !savedKey;
      $('totalquestions').textContent = savedKey?.count ?? '—';
      $('totalmarks').textContent = savedKey?.count ?? '—';
      $('mode-student').disabled = !savedKey;
      $('scankeycontext').textContent = savedKey ? `Using saved answer key: ${savedKey.count} questions · ${savedKey.count} marks` : '';
    },
    clear() {
      lastGrade = null;
      $('resultempty').hidden = false; $('resultcontent').hidden = true;
      $('answerbreakdown').open = false; $('reviewnote').hidden = true;
      $('score').textContent = '—'; $('scoretotal').textContent = ''; $('summary').textContent = 'No paper scanned';
      $('resultstate').textContent = 'Ready to scan'; $('answers').replaceChildren();
      $('repeat').disabled = true;
    },
    result(grade) {
      lastGrade = grade;
      $('resultempty').hidden = true; $('resultcontent').hidden = false;
      const checkQuestions = grade.detail.flatMap((answer, i) => ['review', 'multiple'].includes(answer.status) ? ['Q' + (i + 1)] : []);
      $('score').textContent = `${grade.correct} correct`;
      $('scoretotal').textContent = `of ${grade.total}`;
      $('score').setAttribute('aria-label', `${grade.correct} confirmed correct out of ${grade.total}. ${grade.review} uncertain and ${grade.multiple} multiple answers.`);
      $('summary').textContent = `${grade.blank} blank · ${grade.wrong} wrong`;
      $('resultstate').textContent = (grade.paperNumber ? `Scan ${grade.paperNumber} · ` : '') + (checkQuestions.length ? 'Review needed' : 'Scanned');
      $('resultstate').dataset.state = checkQuestions.length ? 'review' : 'good';
      $('reviewnote').hidden = !checkQuestions.length;
      $('reviewnote').textContent = checkQuestions.length ? 'Check ' + checkQuestions.join(', ') : '';
      $('reviewnote').title = grade.review ? `${grade.correct}–${grade.correct + grade.review} possible marks. Multiple answers earn zero.` : 'Multiple answers earn zero.';
      $('answerbreakdown').open = false;
      $('answers').replaceChildren(...grade.detail.map((d, i) => {
        const el = document.createElement('div'); el.className = 'cell ' + d.status;
        const b = document.createElement('strong');
        b.textContent = d.status === 'multiple' ? '×2' : d.status === 'review' ? '?' : d.answer || '—';
        const label = document.createElement('small'); label.textContent = { correct: 'Correct', wrong: `Key: ${d.key}`, review: 'Check', multiple: 'Multiple', blank: 'Blank' }[d.status];
        el.append('Q' + (i + 1), b, label);
        el.title = `Question ${i + 1}: ${d.status}; answer ${d.answer || 'none'}; correct answer ${d.key}`;
        el.setAttribute('aria-label', el.title);
        return el;
      }));
      $('repeat').disabled = !Speech.available || !$('voice').checked;
    },
    outline(result, w = 1, h = 1, state = 'reading') {
      const canvas = $('overlay'); canvas.hidden = !result?.ok;
      canvas.dataset.state = result?.ok ? state : 'off';
      if (!result?.ok) return;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(state === 'approved' ? '--success' : '--accent').trim();
      ctx.lineWidth = Math.max(3, w / 260);
      ctx.beginPath(); result.points.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.arc(...result.fifth, w / 85, 0, Math.PI * 2); ctx.stroke();
    },
  };

  const Draft = {
    show(answers, issues = [], reveal = true) {
      $('keyempty').hidden = reveal; $('keyeditor').hidden = !reveal; $('draftstate').hidden = !reveal;
      $('keycount').value = answers.length;
      $('keygrid').replaceChildren(...answers.map((answer, i) => {
        const label = document.createElement('label'); label.textContent = 'Q' + (i + 1);
        if (!answer) label.className = 'needs-review';
        const select = document.createElement('select'); select.setAttribute('aria-label', 'Correct answer to question ' + (i + 1));
        const empty = document.createElement('option'); empty.value = ''; empty.textContent = '—'; select.append(empty);
        for (const a of L.OPTIONS) { const option = document.createElement('option'); option.value = a; option.textContent = a; select.append(option); }
        select.value = answer;
        if (issues[i] && issues[i] !== 'marked') label.title = `Scan found ${issues[i]}. Choose the intended correct answer.`;
        select.addEventListener('change', () => { label.classList.toggle('needs-review', !select.value); this.validate(); });
        label.append(select); return label;
      }));
      this.validate();
    },
    answers() { return [...$('keygrid').querySelectorAll('select')].map(s => s.value); },
    validate() {
      const answers = this.answers(), count = Number($('keycount').value), missing = answers.filter(a => !a).length;
      const valid = L.validCount($('keycount').value) && answers.length === count;
      const unchanged = savedKey && count === savedKey.count && answers.join('') === savedKey.answers;
      $('savekey').disabled = !valid || missing > 0 || unchanged;
      $('draftstate').textContent = unchanged ? 'Saved' : 'Not saved';
      $('keymsg').textContent = !valid ? 'Enter a whole number from 1 to 40.' : missing ? `Choose an answer for ${missing} highlighted ${missing === 1 ? 'question' : 'questions'}.` : unchanged ? 'This is your saved answer key.' : 'Check the answers, then save your key.';
    },
    capture(result, rows) {
      this.show(rows.map(r => r.type === 'marked' ? r.answer : ''), rows.map(r => r.type));
      $('draftstate').textContent = 'Scanned';
      // Blank-sheet generation is a separate draft, not a reflection of the key.
    },
  };

  const Controller = (() => {
    let mode = 'key', locked = false, stable = 0, signature = '';
    let stableSince = 0, lastStableAt = 0, referencePoints = null, observations = [];
    let auto = false, autoPaused = false, paperNumber = 0;
    let revision = 0;
    let lastCache = { sig: '', at: 0, grade: null, count: 0 };
    const cycle = new ScanCycle.MotionCycle();
    function resetStability() { stable = 0; signature = ''; stableSince = 0; lastStableAt = 0; referencePoints = null; observations = []; }
    function reset(clear = false) {
      revision++; locked = false; resetStability(); lastCache = { sig: '', at: 0, grade: null, count: 0 };
      $('rescankey').disabled = true; $('rescankey').hidden = true;
      View.outline(null); if (clear) View.clear();
    }
    function startLive() {
      revision++; resetStability(); cycle.reset();
      auto = mode === 'student'; autoPaused = false; paperNumber = 0;
      $('pauseauto').hidden = !auto;
      $('pauseauto').textContent = 'Pause'; $('pauseauto').setAttribute('aria-label', 'Pause scanning'); $('pauseauto').setAttribute('aria-pressed', 'false');
      $('scanner').dataset.cyclePhase = auto ? cycle.phase : 'key';
      View.status('Place a paper in view and hold it still.');
    }
    function endLive() {
      revision++; auto = false; autoPaused = false; cycle.reset(); resetStability();
      $('scanner').dataset.cyclePhase = 'off';
      $('pauseauto').hidden = true; $('pauseauto').textContent = 'Pause'; $('pauseauto').setAttribute('aria-pressed', 'false');
    }
    function lightingChanged() {
      revision++; resetStability();
      if (locked) cycle.pause(); else cycle.reset();
      View.outline(null);
    }
    function pause() { revision++; resetStability(); cycle.pause(); }
    function toggleAutoPause() {
      if (!auto) return;
      autoPaused = !autoPaused; pause(); View.outline(null);
      $('pauseauto').textContent = autoPaused ? 'Resume' : 'Pause';
      $('pauseauto').setAttribute('aria-label', autoPaused ? 'Resume scanning' : 'Pause scanning');
      $('pauseauto').setAttribute('aria-pressed', String(autoPaused));
      $('scanner').dataset.cyclePhase = autoPaused ? 'paused' : cycle.phase;
      View.status(autoPaused ? 'Scanning paused. Tap Resume when ready.' : 'Scanning resumed. Change the paper when ready.');
    }
    function setMode(nextMode) {
      mode = nextMode; reset(true);
      const keyMode = mode === 'key', studentMode = mode === 'student', sheetMode = mode === 'sheet';
      document.body.classList.toggle('scan-workspace-active', !sheetMode);
      $('keyheader').hidden = !keyMode;
      $('mode-key').setAttribute('aria-pressed', String(keyMode));
      $('mode-student').setAttribute('aria-pressed', String(studentMode));
      $('mode-sheet').setAttribute('aria-pressed', String(sheetMode));
      $('scanworkspace').hidden = sheetMode; $('downloadpanel').hidden = !sheetMode;
      $('keypanel').hidden = !keyMode; $('resultpanel').hidden = !studentMode;
      $('studentcontrols').hidden = !studentMode;
      $('scanner-title').textContent = keyMode ? 'Scan answer key' : 'Scan a paper';
      $('file').setAttribute('aria-label', keyMode ? 'Upload an answer-key photo' : 'Upload a student paper photo');
      $('modehelp').textContent = keyMode ? 'Scan the teacher’s filled answer sheet, then check and save the answers.' : sheetMode ? 'Download an answer sheet for your quiz.' : 'Place a paper in view. The saved answer key is used to check it.';
      if (!sheetMode) View.status(keyMode ? 'Ready to scan your answer key.' : 'Ready for the first paper.');
    }
    function accept(result, w, h, still = false, scene = null, now = performance.now(), gapBudget = 800) {
      cycle.maxGapMs = gapBudget;
      // CACHE: return cached grade for a static paper — skip OCR entirely.
      if (auto && !still && lastCache.grade && now - lastCache.at < 1500 && result.ok && result.count === lastCache.count) {
        View.outline(result, w, h, 'approved');
        View.result(lastCache.grade);
        return;
      }
      let rows = result.ok ? OMR.classify(result.values) : null;
      if (auto && !still) {
        if (autoPaused) return;
        const event = cycle.observe(scene, result, now, rows);
        $('scanner').dataset.cyclePhase = cycle.phase;
        if (event === 'moved' || event === 'reposition') {
          reset();
          View.status('Paper changed. Hold it still.'); return;
        }
        if (event === 'moving') {
          resetStability(); View.outline(null);
          View.status('Hold the paper still.'); return;
        }
        if (event === 'held') {
          View.outline(result, w, h, 'approved');
          const needsCheck = lastGrade?.review || lastGrade?.multiple;
          const text = needsCheck ? 'Check the listed questions before recording the marks.' : 'Change the paper when you’re ready.';
          View.status(text, needsCheck ? 'bad' : 'good'); return;
        }
      }
      if (locked) return;
      View.outline(result, w, h);
      if (!result.ok) { resetStability(); View.status(result.message); return; }
      if (mode === 'student' && result.count !== savedKey.count) {
        resetStability();
        View.status(`This paper has ${result.count} questions. Your answer key has ${savedKey.count}.`, 'bad'); return;
      }
      const sig = String(result.count);
      const stillGeometry = referencePoints && result.points.every((p, i) => Math.hypot(p[0] - referencePoints[i][0], p[1] - referencePoints[i][1]) <= Math.hypot(w, h) * .005);
      const previous = observations[observations.length - 1];
      const changedAnswers = sig === signature && previous && rows.some((row, q) => {
        const before = previous[q];
        return row.type !== 'review' && before.type !== 'review' && (row.type !== before.type || row.answer !== before.answer);
      });
      if (sig === signature && stillGeometry && !changedAnswers && now - lastStableAt <= gapBudget) stable++;
      else { stable = 1; stableSince = now; referencePoints = result.points; observations = []; }
      observations.push(rows); if (observations.length > 16) observations.shift();
      signature = sig; lastStableAt = now;
      const holdMs = auto ? 300 : 0;
      if (!still && (stable < 3 || now - stableSince < holdMs)) { View.status('Hold the paper still…'); return; }
      if (!still) rows = rows.map((row, q) => {
        const variants = new Set(observations.map(frame => frame[q].type + ':' + frame[q].answer));
        return variants.size > 1 ? { ...row, type: 'review', answer: '' } : row;
      });
      locked = true;
      View.outline(result, w, h, 'approved');
      if (mode === 'key') {
        Draft.capture(result, rows); $('rescankey').disabled = false; $('rescankey').hidden = false;
        const incomplete = rows.some(r => r.type !== 'marked');
        View.status(incomplete ? 'Choose an answer for each highlighted question.' : `Answer key scanned. Check the answers, then save.`, incomplete ? 'bad' : 'good');
        View.reveal('keypanel');
      } else {
        const grade = OMR.grade(rows, savedKey.answers);
        if (auto && !still) {
          const areas = result.markerAreas.map(area => area / (w * h));
          grade.paperNumber = ++paperNumber;
          cycle.capture(scene, areas, now, result.points, rows);
          $('scanner').dataset.cyclePhase = cycle.phase;
        }
        // CACHE: store grade for static-paper shortcut.
        lastCache = { sig: String(result.count), at: now, grade, count: result.count };
        View.result(grade);
        const needsCheck = grade.review || grade.multiple;
        View.status(needsCheck ? 'Review needed. Check the listed questions before recording the marks.' : auto && !still ? 'Scanned. Change the paper when you’re ready.' : 'Scanned. Upload the next paper when ready.', needsCheck ? 'bad' : 'good');
        Speech.say(grade);
        if (!auto || still) View.reveal('resultpanel');
      }
    }
    return { get mode() { return mode; }, get revision() { return revision; }, get locked() { return locked; }, get continuous() { return auto; }, get autoPaused() { return autoPaused; }, reset, setMode, accept, startLive, endLive, lightingChanged, pause, toggleAutoPause };
  })();

  const ScreenAwake = {
    enabled: false, lock: null, pending: false, generation: 0,
    async request() {
      if (this.lock?.released) this.lock = null;
      if (!this.enabled || document.visibilityState !== 'visible' || this.lock || this.pending) return;
      const id = this.generation;
      $('wakestatus').hidden = false;
      if (!navigator.wakeLock?.request) { $('wakestatus').textContent = 'Keep this tab open and the screen on.'; return; }
      this.pending = true;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (!this.enabled || id !== this.generation || document.visibilityState !== 'visible') { await lock.release(); return; }
        this.lock = lock; $('wakestatus').textContent = 'Screen stays on while scanning.';
        lock.addEventListener('release', () => {
          if (this.lock !== lock) return;
          this.lock = null;
          if (this.enabled) $('wakestatus').textContent = 'Keep the screen on while scanning.';
        });
      } catch {
        if (this.enabled && id === this.generation) $('wakestatus').textContent = 'Keep the phone screen on manually while scanning.';
      } finally {
        this.pending = false;
        if (this.enabled && id !== this.generation) this.request();
      }
    },
    start() { this.enabled = true; this.generation++; this.request(); },
    stop() { this.enabled = false; this.generation++; const lock = this.lock; this.lock = null; if (lock) lock.release().catch(() => {}); $('wakestatus').hidden = true; },
  };

  const ScanDisplay = {
    update() {
      const scanning = Controller.mode !== 'sheet';
      $('landscape-hint').hidden = !scanning || !matchMedia('(orientation: portrait) and (max-width: 860px)').matches;
      const full = document.fullscreenElement === $('scanworkspace');
      $('scanworkspace').classList.toggle('scan-fullscreen', full);
      $('scanfullscreen').textContent = full ? 'Exit full screen' : 'Full screen';
      $('scanfullscreen').hidden = !document.fullscreenEnabled || !scanning;
    },
    async toggle() {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      try {
        await $('scanworkspace').requestFullscreen();
        try { await screen.orientation?.lock?.('landscape'); } catch { /* Rotation remains a manual browser/device choice. */ }
      } catch { View.status('Full screen is unavailable. Turn the phone sideways for more camera space.'); }
      this.update();
    },
    leave() {
      if (document.fullscreenElement === $('scanworkspace')) document.exitFullscreen().catch(() => {});
    },
  };
  $('scanfullscreen').addEventListener('click', () => ScanDisplay.toggle());
  window.addEventListener('resize', () => ScanDisplay.update());
  document.addEventListener('fullscreenchange', () => {
    Controller.pause();
    if (!document.fullscreenElement) { try { screen.orientation?.unlock?.(); } catch {} }
    ScanDisplay.update();
  });

  const Camera = (() => {
    let stream = null, timer = null, frameCallback = null, generation = 0, photoURL = null, expectedInterval = 0;
    let torchTrack = null, torchOn = false, torchBusy = false, lightingUntil = 0;
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    function updateTorch() {
      $('torch').hidden = !torchTrack;
      $('torch').disabled = !torchTrack || torchBusy;
      $('torch').textContent = torchOn ? 'Light on' : 'Flashlight';
      $('torch').setAttribute('aria-pressed', String(torchOn));
      const label = torchOn ? 'Turn flashlight off' : 'Turn flashlight on';
      $('torch').setAttribute('aria-label', label); $('torch').title = label;
    }
    function configureTorch(track) {
      try {
        const capability = track?.getCapabilities?.().torch;
        const supported = capability === true || (Array.isArray(capability) && capability.includes(true) && capability.includes(false));
        if (supported && typeof track.applyConstraints === 'function') {
          torchTrack = track; torchOn = track.getSettings?.().torch === true;
        }
      } catch { /* Some camera drivers expose no lighting controls. */ }
      updateTorch();
    }
    async function toggleTorch() {
      if (!torchTrack || torchBusy) return;
      const track = torchTrack, id = generation, enabled = !torchOn;
      torchBusy = true; updateTorch(); Controller.lightingChanged();
      $('torchstatus').hidden = true;
      try {
        await track.applyConstraints({ advanced: [{ torch: enabled }] });
        if (id !== generation) {
          if (enabled && track.readyState === 'live') await track.applyConstraints({ advanced: [{ torch: false }] });
          return;
        }
        const actual = track.getSettings?.().torch;
        torchOn = typeof actual === 'boolean' ? actual : enabled;
        if (torchOn !== enabled) throw new Error('Camera did not apply the flashlight setting.');
      } catch {
        if (id !== generation) return;
        $('torchstatus').textContent = 'Could not change the flashlight. Try again.';
        $('torchstatus').hidden = false;
      } finally {
        if (id === generation) {
          torchBusy = false; lightingUntil = performance.now() + 500;
          Controller.lightingChanged(); updateTorch();
        }
      }
    }
    async function frame(source, w, h, still = false) {
      const id = generation, revision = Controller.revision, started = performance.now();
      // Process the full frame; preview and overlay both use object-fit: contain.
      const scale = Math.min(1, 1200 / Math.max(w, h));
      const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { result, scene } = await FrameProcessor.read(image, { describeScene: !still && Controller.mode === 'student' });
      if (id !== generation || revision !== Controller.revision || (!still && document.visibilityState !== 'visible')) return;
      const elapsed = performance.now() - started;
      // Reading speed affects cadence, not the required number of verified observations.
      const gapBudget = Math.min(8000, Math.max(1800, expectedInterval * 2.5, elapsed * 2 + 500));
      $('read-diagnostics').textContent = `Image ${w} × ${h}; reading ${image.width} × ${image.height}; ${Math.round(elapsed)} ms; ${result.diagnostics?.stage || (result.ok ? 'verified' : 'searching')}.`;
      Controller.accept(result, image.width, image.height, still, scene, performance.now(), gapBudget);
    }
    function clearPhoto() {
      $('photo').hidden = true; $('photo').removeAttribute('src');
      if (photoURL) URL.revokeObjectURL(photoURL); photoURL = null;
      $('hint').hidden = !!stream;
    }
    function stop() {
      generation++; clearTimeout(timer); timer = null;
      if (torchTrack && (torchOn || torchBusy)) {
        try { torchTrack.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {}); } catch {}
      }
      torchTrack = null; torchOn = false; torchBusy = false; lightingUntil = 0;
      updateTorch(); $('torchstatus').hidden = true;
      if (frameCallback !== null) $('video').cancelVideoFrameCallback(frameCallback);
      frameCallback = null;
      FrameProcessor.cancel();
      ScreenAwake.stop(); Controller.endLive();
      if (stream) stream.getTracks().forEach(t => t.stop()); stream = null;
      $('video').srcObject = null; $('video').hidden = true;
      clearPhoto(); View.outline(null); $('start').disabled = false; $('start').hidden = false; $('stop').disabled = true; $('stop').hidden = true;
      Controller.reset();
    }
    async function start() {
      stop(); Speech.stop(); Controller.reset(true);
      $('start').disabled = true; $('start').hidden = true; $('stop').disabled = false; $('stop').hidden = false; View.status('Opening camera…');
      const id = generation;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera needs HTTPS or localhost. You can also select a photo.');
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, aspectRatio: { ideal: 16 / 9 } } });
        if (id !== generation) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s; const video = $('video'); video.srcObject = s; video.hidden = false; $('hint').hidden = true;
        const frameRate = s.getVideoTracks()[0]?.getSettings?.().frameRate;
        expectedInterval = frameRate > 0 ? 1000 / frameRate : 0;
        s.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
          if (id !== generation) return;
          stop(); Speech.stop(); View.status('Camera stopped. Tap Start camera to continue.', 'bad');
        }));
        await video.play(); if (id !== generation) return;
        configureTorch(s.getVideoTracks()[0]);
        View.status('Keep the full answer sheet in view.');
        Controller.startLive(); ScreenAwake.start();
        let lastStart = -Infinity, lastSample = null;
        const schedule = () => {
          if (id !== generation || !stream) return;
          if (video.requestVideoFrameCallback) frameCallback = video.requestVideoFrameCallback(tick);
          else timer = setTimeout(() => tick(performance.now()), Math.max(30, 90 - (performance.now() - lastStart)));
        };
        const tick = async (now, metadata) => {
          if (id !== generation || !stream) return;
          frameCallback = null;
          const sample = metadata?.mediaTime ?? (video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime);
          try {
            if (sample !== lastSample && now - lastStart >= 80 && !torchBusy && now >= lightingUntil && document.visibilityState === 'visible' && !Controller.autoPaused && (!Controller.locked || Controller.continuous) && video.readyState >= 2 && video.videoWidth) {
              lastSample = sample; lastStart = now;
              await frame(video, video.videoWidth, video.videoHeight);
            }
          }
          catch (error) { if (id === generation && error.name !== 'AbortError') { console.warn('OMR frame could not be read', error); View.status('Could not read this view. Hold the paper still or try a photo.', 'bad'); } }
          schedule();
        };
        schedule();
      } catch (error) {
        if (id !== generation) return;
        stop();
        const messages = { NotAllowedError: 'Camera access was denied. Allow camera access in your browser or choose a photo.', NotFoundError: 'No camera found. Choose a photo instead.', NotReadableError: 'Camera is busy. Close other camera apps or choose a photo.' };
        View.status(messages[error.name] || error.message || 'Camera unavailable. Choose a photo instead.', 'bad');
      }
    }
    async function photo(file) {
      if (!file) return;
      stop(); Speech.stop(); Controller.reset(true); View.status('Reading photo…');
      const id = generation, url = URL.createObjectURL(file);
      try {
        // Decode separately so a failed or superseded upload cannot leave an old image visible.
        const image = new Image(); image.src = url; await image.decode();
        if (id !== generation) return;
        photoURL = url; $('photo').src = url; $('photo').hidden = false; $('hint').hidden = true;
        await frame(image, image.naturalWidth, image.naturalHeight, true);
      } catch (error) {
        if (id === generation) { clearPhoto(); View.status('Could not read this photo. Try a clear PNG or JPG.', 'bad'); }
      } finally { if (photoURL !== url) URL.revokeObjectURL(url); }
    }
    return { start, stop, photo, clearPhoto, toggleTorch, get active() { return !!stream; } };
  })();

  function updatePreview() {
    const value = $('sheetcount').value, valid = L.validCount(value);
    $('download').disabled = !valid;
    if (!valid) { $('downloadmsg').textContent = 'Enter a whole number from 1 to 40.'; return; }
    const count = Number(value), canvas = SheetExport.render(count, .6);
    $('sheetpreview').dataset.format = $('format').value;
    $('sheetpreview').setAttribute('aria-label', $('format').value === 'pdf' ? 'A4 portrait blank answer sheet preview' : 'Blank answer sheet preview');
    $('sheetpreview').replaceChildren(canvas); $('previewcaption').textContent = `${count} questions · ${count} marks`;
    $('downloadmsg').textContent = $('format').value === 'pdf' ? 'A4 portrait PDF, 210 × 297 mm. Print at actual size without cropping.' : 'Print the full sheet without cropping. Use A4 PDF for a print-ready page.';
  }

  $('start').addEventListener('click', () => Camera.start());
  $('stop').addEventListener('click', () => { Camera.stop(); Speech.stop(); View.status('Camera stopped.'); });
  $('torch').addEventListener('click', () => Camera.toggleTorch());
  $('file').addEventListener('change', event => { Camera.photo(event.target.files[0]); event.target.value = ''; });
  $('pauseauto').addEventListener('click', () => Controller.toggleAutoPause());
  $('mode-key').addEventListener('click', () => { ScanDisplay.leave(); Camera.stop(); Speech.stop(); Controller.setMode('key'); ScanDisplay.update(); View.reveal('scanner'); });
  $('mode-student').addEventListener('click', () => { if (savedKey) { ScanDisplay.leave(); Camera.stop(); Speech.stop(); Controller.setMode('student'); ScanDisplay.update(); View.reveal('scanner'); } });
  $('mode-sheet').addEventListener('click', () => { ScanDisplay.leave(); Camera.stop(); Speech.stop(); Controller.setMode('sheet'); ScanDisplay.update(); View.reveal('downloadpanel'); });
  $('manualkey').addEventListener('click', () => { Draft.show(Draft.answers()); $('keycount').focus(); });
  $('keycount').addEventListener('input', () => {
    if (!L.validCount($('keycount').value)) { Draft.validate(); return; }
    const answers = Draft.answers(), count = Number($('keycount').value);
    Draft.show(Array.from({ length: count }, (_, i) => answers[i] || ''));
  });
  $('savekey').addEventListener('click', () => {
    const answers = Draft.answers().join(''), count = Number($('keycount').value);
    if (!L.validCount(count) || answers.length !== count || !/^[ABCD]{1,40}$/.test(answers)) return;
    Camera.stop(); Speech.stop();
    savedKey = { version: L.BASE.version, count, answers, updatedAt: new Date().toISOString() };
    const persisted = KeyStore.save(savedKey); View.saved(persisted); Controller.setMode('student');
    ScanDisplay.update();
    $('draftstate').textContent = 'Saved';
    View.status('Place a paper in view, then start the camera or upload a photo.');
    if (!persisted) $('scankeycontext').textContent += ' · This session only; browser storage is unavailable.';
    View.reveal('scanner');
  });
  $('rescankey').addEventListener('click', () => { Camera.clearPhoto(); Controller.reset(); View.status(Camera.active ? 'Ready to scan another answer key.' : 'Start the camera or upload another key photo.'); View.reveal('scanner'); });
  $('repeat').addEventListener('click', () => { if (lastGrade) Speech.say(lastGrade); });
  $('voice').addEventListener('change', () => { if (!$('voice').checked) Speech.stop(); $('repeat').disabled = !lastGrade || !Speech.available || !$('voice').checked; });
  $('sheetcount').addEventListener('input', updatePreview);
  $('format').addEventListener('change', updatePreview);
  $('download').addEventListener('click', async () => {
    if (!L.validCount($('sheetcount').value)) return;
    $('download').disabled = true;
    try {
      await SheetExport.download(Number($('sheetcount').value), $('format').value);
      $('downloadmsg').textContent = 'Sheet downloaded. Print the full sheet without cropping.';
    } catch (error) { $('downloadmsg').textContent = error.message; }
    finally { $('download').disabled = !L.validCount($('sheetcount').value); }
  });
  window.addEventListener('pagehide', () => { Camera.stop(); Speech.stop(); });
  document.addEventListener('visibilitychange', () => {
    Controller.pause();
    if (Camera.active && document.visibilityState === 'visible') { ScreenAwake.request(); View.status(Controller.autoPaused ? 'Scanning is paused. Tap Resume when ready.' : 'Camera resumed. Change the paper when ready.'); }
  });
  if (!Speech.available) { $('voice').checked = false; $('voice').disabled = true; $('voicenote').hidden = false; }
  Draft.show(Array(10).fill(''), [], false);
  View.saved(); Controller.setMode(Controller.mode); updatePreview(); ScanDisplay.update();

  // Pro UX: keyboard shortcuts.
  window.addEventListener('keydown', (e) => {
    if (e.key === ' ') { e.preventDefault(); Camera.active ? Camera.stop() : Camera.start(); }
    if (e.key === 'Escape') { Controller.toggleAutoPause(); }
    if (e.key.toLowerCase() === 'r' && lastGrade) { Speech.say(lastGrade); }
  });

  // Hide loader once the app is interactive.
  const loader = $('loader');
  if (loader) loader.classList.add('hidden');
})();
