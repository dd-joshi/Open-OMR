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
      const text = grade.review ? `Review needed. ${grade.correct} confirmed marks. ${grade.review} ${grade.review === 1 ? 'answer needs' : 'answers need'} checking.` : String(grade.correct);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-IN'; utterance.rate = .92;
      this.utterance = utterance;
      const token = this.token;
      this.busy = true;
      const finish = () => { if (token === this.token) { this.busy = false; clearTimeout(this.timer); } };
      utterance.onend = finish;
      utterance.onerror = event => {
        finish();
        if (token === this.token && event.error !== 'canceled' && event.error !== 'interrupted') {
          $('voicenote').hidden = false;
          $('voicenote').textContent = 'Voice could not play. Check the marks on screen or tap Read marks again.';
        }
      };
      // Mobile voices can finish playback without delivering an end event.
      const started = performance.now();
      const checkPlayback = () => {
        if (token !== this.token) return;
        if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) { finish(); return; }
        if (performance.now() - started < 15000) { this.timer = setTimeout(checkPlayback, 500); return; }
        window.speechSynthesis.cancel(); finish();
        $('voicenote').hidden = false;
        $('voicenote').textContent = 'Voice stopped before finishing. Check the marks on screen.';
      };
      this.timer = setTimeout(checkPlayback, 1500);
      try { window.speechSynthesis.speak(utterance); }
      catch {
        finish();
        $('voicenote').hidden = false;
        $('voicenote').textContent = 'Voice could not play. Check the marks on screen or tap Read marks again.';
      }
    },
  };

  const View = {
    status(text, state = '') {
      if ($('status').textContent !== text) $('status').textContent = text;
      $('status').dataset.state = state;
      if (Controller.continuous) $('resulthint').textContent = text;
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
      $('score').textContent = '—'; $('summary').textContent = 'No paper scanned';
      $('resultstate').textContent = 'Ready to scan'; $('answers').replaceChildren();
      $('repeat').disabled = true;
    },
    result(grade) {
      lastGrade = grade;
      $('resultempty').hidden = true; $('resultcontent').hidden = false;
      $('score').textContent = grade.review ? `${grade.correct}–${grade.correct + grade.review} / ${grade.total}` : `${grade.correct} / ${grade.total}`;
      $('summary').textContent = [`${grade.correct} correct`, grade.wrong && `${grade.wrong} wrong`, grade.blank && `${grade.blank} blank`, grade.multiple && `${grade.multiple} multiple`, grade.review && `${grade.review} to check`].filter(Boolean).join(' · ');
      $('resultstate').textContent = (grade.paperNumber ? `Scan ${grade.paperNumber} · ` : '') + (grade.review ? 'Review needed' : 'Scanned');
      $('resultstate').dataset.state = grade.review ? 'review' : 'good';
      $('reviewnote').hidden = !grade.review;
      $('reviewnote').textContent = `${grade.correct} confirmed marks. Check ${grade.review} ${grade.review === 1 ? 'answer' : 'answers'} before recording the total.`;
      $('answerbreakdown').open = !!grade.review;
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
    outline(result, w = 1, h = 1) {
      const canvas = $('overlay'); canvas.hidden = !result?.ok;
      if (!result?.ok) return;
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#A64B16'; ctx.lineWidth = Math.max(2, w / 350);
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
    let mode = savedKey ? 'student' : 'key', locked = false, stable = 0, signature = '';
    let stableSince = 0, lastStableAt = 0, referencePoints = null, observations = [];
    let live = false, auto = false, autoPaused = false, paperNumber = 0, trigger = 'motion', settleMs = 300;
    let revision = 0, manualRequest = false, lastCapture = null;
    let cycle = new ScanCycle.MotionCycle();
    function resetStability() { stable = 0; signature = ''; stableSince = 0; lastStableAt = 0; referencePoints = null; observations = []; }
    function reset(clear = false) {
      revision++; locked = false; resetStability();
      $('next').disabled = true; $('rescankey').disabled = true; $('rescankey').hidden = true;
      View.outline(null); if (clear) View.clear();
    }
    function configure() {
      const nextAuto = mode === 'student' && $('continuous').checked, nextTrigger = $('cyclemode').value;
      revision++; resetStability(); manualRequest = false;
      settleMs = Number($('settletime').value);
      if (!live || auto !== nextAuto || trigger !== nextTrigger) {
        cycle = nextTrigger === 'motion' ? new ScanCycle.MotionCycle() : new ScanCycle.Cycle();
        autoPaused = false;
        if (nextAuto && nextTrigger === 'motion' && locked && lastCapture) {
          const { scene, areas, points, rows } = lastCapture;
          cycle.capture(scene, areas, performance.now(), points, rows);
        }
      }
      auto = nextAuto; trigger = nextTrigger;
      if (auto && trigger === 'empty' && cycle.phase === 'setup') $('continuoussettings').open = true;
      $('calibrate').disabled = !auto || trigger !== 'empty'; $('calibrate').textContent = 'Set empty view';
      $('pauseauto').hidden = !auto; $('pauseauto').textContent = autoPaused ? 'Resume scanning' : 'Pause scanning'; $('pauseauto').setAttribute('aria-pressed', String(autoPaused));
      $('next').classList.toggle('primary', !auto);
      $('scanner').dataset.cyclePhase = autoPaused ? 'paused' : auto ? cycle.phase : 'manual';
    }
    function startLive() {
      paperNumber = 0; lastCapture = null; configure(); live = true;
      if (auto) View.status(trigger === 'motion' ? 'Place a paper in view and hold it still.' : 'Clear the desk, then tap Set empty view.');
    }
    function endLive() {
      revision++; live = false; auto = false; autoPaused = false; lastCapture = null; manualRequest = false; cycle.reset(); resetStability();
      $('calibrate').disabled = true; $('scanner').dataset.cyclePhase = 'off';
      $('pauseauto').hidden = true; $('pauseauto').textContent = 'Pause scanning'; $('pauseauto').setAttribute('aria-pressed', 'false');
      $('next').classList.add('primary');
      $('resulthint').textContent = 'Place the next paper, then tap Next paper.';
    }
    function beginCalibration() {
      if (!live || !auto || trigger !== 'empty') return;
      revision++; cycle.beginCalibration(); resetStability();
      $('calibrate').disabled = true;
      View.status('Keep the desk clear and the phone still.');
    }
    function manualNext() {
      if (auto) { cycle.manualNext(); autoPaused = false; $('pauseauto').textContent = 'Pause scanning'; $('pauseauto').setAttribute('aria-pressed', 'false'); }
      reset(); manualRequest = true;
    }
    function pause() { revision++; resetStability(); cycle.pause(); }
    function toggleAutoPause() {
      if (!live || !auto) return;
      autoPaused = !autoPaused; pause(); View.outline(null);
      $('pauseauto').textContent = autoPaused ? 'Resume scanning' : 'Pause scanning';
      $('pauseauto').setAttribute('aria-pressed', String(autoPaused));
      $('scanner').dataset.cyclePhase = autoPaused ? 'paused' : cycle.phase;
      View.status(autoPaused ? 'Scanning paused. Tap Resume scanning when ready.' : trigger === 'motion' ? 'Scanning resumed. Change the paper, or tap Next paper.' : 'Scanning resumed. Remove the whole paper to continue.');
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
      $('studentcontrols').hidden = !studentMode; $('continuoussettings').hidden = !studentMode;
      $('scanner-title').textContent = keyMode ? 'Scan answer key' : 'Scan a paper';
      $('file').setAttribute('aria-label', keyMode ? 'Upload an answer-key photo' : 'Upload a student paper photo');
      $('modehelp').textContent = keyMode ? 'Scan the teacher’s filled answer sheet, then check and save the answers.' : sheetMode ? 'Download an answer sheet for your quiz.' : 'Place a paper in view. The saved answer key is used to check it.';
      if (!sheetMode) View.status(keyMode ? 'Ready to scan your answer key.' : 'Ready for the first paper.');
    }
    function accept(result, w, h, still = false, scene = null, now = performance.now(), gapBudget = 800) {
      cycle.maxGapMs = gapBudget;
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
        if (event === 'setup') {
          resetStability(); $('calibrate').disabled = false; $('continuoussettings').open = true;
          View.status('Clear the desk, then tap Set empty view.'); return;
        }
        if (['calibrating', 'remove-sheet', 'hold-desk', 'light-background'].includes(event)) {
          resetStability();
          View.status(event === 'light-background' ? 'Use a darker desk or mat for this scan method.' : event === 'remove-sheet' ? 'Remove the paper before setting the empty view.' : 'Keep the desk clear while the empty view is saved.'); return;
        }
        if (event === 'calibrated' || event === 'cleared') {
          reset(); $('calibrate').disabled = false; $('calibrate').textContent = 'Reset empty view';
          if (event === 'calibrated') $('continuoussettings').open = false;
          View.status('Desk clear. Place the next paper.', 'good'); return;
        }
        if (event === 'held' || event === 'clearing') {
          View.outline(null);
          const text = Speech.busy ? 'Reading the marks aloud…' : event === 'clearing' ? 'Checking the empty desk…' : lastGrade?.review ? 'Check the highlighted answers before recording the marks.' : trigger === 'motion' ? 'Change the paper when you’re ready.' : 'Remove the paper when you’re ready.';
          View.status(text, lastGrade?.review ? 'bad' : ''); return;
        }
      }
      if (locked) return;
      View.outline(result, w, h);
      if (!result.ok) { resetStability(); View.status(result.message); return; }
      if (mode === 'student' && result.count !== savedKey.count) {
        resetStability();
        View.status(`This paper has ${result.count} questions. Your answer key has ${savedKey.count}.`, 'bad'); return;
      }
      if (auto && trigger === 'empty' && !still && !ScanCycle.paperContrast(scene, cycle.baseline)) {
        resetStability(); View.status('Use a darker desk or mat, or choose manual scanning.', 'bad'); return;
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
      const holdMs = auto && !manualRequest ? settleMs : 0;
      if (!still && (stable < 3 || now - stableSince < holdMs)) { View.status('Hold the paper still…'); return; }
      if (!still && auto && Speech.busy) { View.status('Finishing the spoken result…'); return; }
      if (!still) rows = rows.map((row, q) => {
        const variants = new Set(observations.map(frame => frame[q].type + ':' + frame[q].answer));
        return variants.size > 1 ? { ...row, type: 'review', answer: '' } : row;
      });
      locked = true; manualRequest = false;
      if (mode === 'key') {
        Draft.capture(result, rows); $('rescankey').disabled = false; $('rescankey').hidden = false;
        const incomplete = rows.some(r => r.type !== 'marked');
        View.status(incomplete ? 'Choose an answer for each highlighted question.' : `Answer key scanned. Check the answers, then save.`, incomplete ? 'bad' : 'good');
        View.reveal('keypanel');
      } else {
        const grade = OMR.grade(rows, savedKey.answers);
        if (!still) {
          const areas = result.markerAreas.map(area => area / (w * h));
          lastCapture = { scene, areas, points: result.points, rows };
          if (auto) {
            grade.paperNumber = ++paperNumber;
            cycle.capture(scene, areas, now, result.points, rows);
            $('scanner').dataset.cyclePhase = cycle.phase;
          }
        }
        View.result(grade); $('next').disabled = false;
        View.status(grade.review ? 'Review needed. Check the highlighted answers before recording the marks.' : auto && !still ? trigger === 'motion' ? 'Scanned. Change the paper when you’re ready.' : 'Scanned. Remove the paper when you’re ready.' : 'Scanned. Tap Next paper when you’re ready.', grade.review ? 'bad' : 'good');
        Speech.say(grade);
        if (!auto || still) View.reveal('resultpanel');
      }
    }
    return { get mode() { return mode; }, get revision() { return revision; }, get locked() { return locked; }, get continuous() { return auto; }, get autoPaused() { return autoPaused; }, get markersOnly() { return auto && trigger === 'empty' && cycle.phase === 'held'; }, reset, setMode, accept, startLive, endLive, configure, beginCalibration, manualNext, pause, toggleAutoPause };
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
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    async function frame(source, w, h, still = false) {
      const id = generation, revision = Controller.revision, started = performance.now();
      // Process the full frame; preview and overlay both use object-fit: contain.
      const scale = Math.min(1, 1600 / Math.max(w, h));
      const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { result, scene } = await FrameProcessor.read(image, { markersOnly: !still && Controller.markersOnly, describeScene: !still && Controller.mode === 'student' });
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
            if (sample !== lastSample && now - lastStart >= 80 && document.visibilityState === 'visible' && !Controller.autoPaused && (!Controller.locked || Controller.continuous) && video.readyState >= 2 && video.videoWidth) {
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
    return { start, stop, photo, clearPhoto, get active() { return !!stream; } };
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
  $('file').addEventListener('change', event => { Camera.photo(event.target.files[0]); event.target.value = ''; });
  $('calibrate').addEventListener('click', () => Controller.beginCalibration());
  function updateStandOptions() {
    const enabled = $('continuous').checked, empty = $('cyclemode').value === 'empty', seconds = Number($('settletime').value) / 1000;
    $('continuousoptions').hidden = !enabled; $('standhint').hidden = !enabled; $('manualhelp').hidden = enabled; $('calibrate').hidden = !enabled || !empty;
    $('standvalue').textContent = enabled ? (seconds === .3 ? 'Quick scan' : `${seconds}s hold`) : '';
    $('standhint').textContent = empty ? 'Use a dark desk or mat. Clear the whole paper between scans.' : `Moving or covering the answer grid can read the same paper again. Pause scanning while writing near it.`;
    $('continuoushelp').textContent = empty ? `Set the empty view once. Remove each paper and wait for “Desk clear” before adding the next.` : `Change the paper, then hold it still. Matching answers and marks are read again. No empty-desk gap is needed.`;
  }
  function changeStandSettings() {
    updateStandOptions();
    if (Camera.active) {
      Controller.configure();
      if (Controller.autoPaused) View.status('Scanning paused. Tap Resume scanning when ready.');
      else if (Controller.continuous && $('cyclemode').value === 'empty' && $('scanner').dataset.cyclePhase === 'setup') View.status('Clear the desk, then tap Set empty view.');
      else View.status(Controller.locked ? Controller.continuous ? 'Change the paper when you’re ready.' : 'Tap Next paper when you’re ready.' : 'Place a paper in view and hold it still.');
      return;
    }
    $('resulthint').textContent = $('continuous').checked ? 'Change the paper for the next scan. Pause scanning while writing near the grid.' : 'Place the next paper, then tap Next paper.';
    View.status($('continuous').checked ? $('cyclemode').value === 'motion' ? 'Auto scanning is on. Start the camera when ready.' : 'Start the camera on a clear desk, then tap Set empty view.' : 'Auto scanning is off. Tap Next paper after each result.');
  }
  $('continuous').addEventListener('change', changeStandSettings);
  $('cyclemode').addEventListener('change', changeStandSettings);
  $('settletime').addEventListener('change', changeStandSettings);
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
  $('next').addEventListener('click', () => { Speech.stop(); Camera.clearPhoto(); Controller.manualNext(); View.status(Camera.active ? 'Place the next paper in view.' : 'Start the camera or upload the next paper.'); View.reveal('scanner'); });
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
    if (Camera.active && document.visibilityState === 'visible') { ScreenAwake.request(); View.status(Controller.autoPaused ? 'Scanning is paused. Tap Resume scanning when ready.' : 'Camera resumed. Change the paper or tap Next paper.'); }
  });
  if (!Speech.available) { $('voice').checked = false; $('voice').disabled = true; $('voicenote').hidden = false; }
  Draft.show(savedKey ? [...savedKey.answers] : Array(10).fill(''), [], !!savedKey);
  if (savedKey) $('draftstate').textContent = 'Saved';
  View.saved(); Controller.setMode(Controller.mode); updatePreview(); updateStandOptions(); ScanDisplay.update();
})();
