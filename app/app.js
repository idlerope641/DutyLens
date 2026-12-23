/* Duty Lens — camera + library in one page.
   Photos and clips live only in this page's own IndexedDB on this phone. */

(() => {
  const DB_NAME = 'dutylens';
  const DB_VERSION = 1;
  const STORE = 'photos';

  const el = {
    cameraScreen: document.getElementById('cameraScreen'),
    libraryScreen: document.getElementById('libraryScreen'),
    viewerScreen: document.getElementById('viewerScreen'),
    viewerVideo: document.getElementById('viewerVideo'),
    video: document.getElementById('video'),
    fallback: document.getElementById('previewFallback'),
    fallbackTitle: document.getElementById('fallbackTitle'),
    fallbackText: document.getElementById('fallbackText'),
    retry: document.getElementById('retryCamera'),
    start: document.getElementById('startCamera'),
    startOverlay: document.getElementById('startOverlay'),
    captureInput: document.getElementById('captureInput'),
    clipInput: document.getElementById('clipInput'),
    sheetBackdrop: document.getElementById('sheetBackdrop'),
    liveToggle: document.getElementById('liveToggle'),
    hud: document.getElementById('hud'),
    shutter: document.getElementById('shutter'),
    flip: document.getElementById('flipCamera'),
    flash: document.getElementById('flashButton'),
    flashState: document.getElementById('flashState'),
    timer: document.getElementById('timerButton'),
    timerState: document.getElementById('timerState'),
    modePhoto: document.getElementById('modePhoto'),
    modeVideo: document.getElementById('modeVideo'),
    modeUnderline: document.getElementById('modeUnderline'),
    countdown: document.getElementById('countdown'),
    peek: document.getElementById('galleryPeek'),
    peekImage: document.getElementById('peekImage'),
    openCamera: document.getElementById('openCamera'),
    emptyCamera: document.getElementById('emptyCamera'),
    emptyState: document.getElementById('emptyState'),
    scroll: document.getElementById('libraryScroll'),
    grid: document.getElementById('grid'),
    footer: document.getElementById('gridFooter'),
    closeViewer: document.getElementById('closeViewer'),
    viewerCount: document.getElementById('viewerCount'),
    viewerImage: document.getElementById('viewerImage'),
    viewerStage: document.getElementById('viewerStage'),
    save: document.getElementById('saveToPhotos'),
    del: document.getElementById('deletePhoto'),
    toast: document.getElementById('toast'),
  };

  let db = null;
  let stream = null;
  let facing = 'environment';
  let mode = 'photo';          // 'photo' | 'video'
  let timerSeconds = 0;        // 0 = off
  let flashOn = false;
  let photos = [];             // newest first, in memory mirror of the store
  let viewingId = null;
  let toastTimer = 0;
  let objectUrls = new Map();
  let recorder = null;
  let recordChunks = [];
  let recordStart = 0;
  let recordTimerId = 0;
  let countdownId = 0;
  let autoStartAllowed = false;   // the browser already remembers the permission
  let cameraStarted = false;      // the person already answered this visit
  const REMEMBER_KEY = 'dutylens.allowed';   // our own note that it was allowed
  const LIVE_KEY = 'dutylens.live';          // preview inside the app, or the phone's sheet

  /* ---------------- storage ---------------- */

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const store = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('takenAt', 'takenAt');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function tx(modeName) {
    return db.transaction(STORE, modeName).objectStore(STORE);
  }

  function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function loadAll() {
    const rows = await request(tx('readonly').getAll());
    photos = rows
      .filter((r) => r && r.blob)
      .sort((a, b) => b.takenAt - a.takenAt || b.id - a.id);
  }

  async function addItem(blob, kind, extra = {}) {
    const record = {
      blob,
      kind,
      type: blob.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
      takenAt: Date.now(),
      ...extra,
    };
    const id = await request(tx('readwrite').add(record));
    record.id = id;
    photos.unshift(record);
    return record;
  }

  async function removeItem(id) {
    await request(tx('readwrite').delete(id));
    photos = photos.filter((p) => p.id !== id);
    const url = objectUrls.get(id);
    if (url) { URL.revokeObjectURL(url); objectUrls.delete(id); }
  }

  function urlFor(photo) {
    let url = objectUrls.get(photo.id);
    if (!url) { url = URL.createObjectURL(photo.blob); objectUrls.set(photo.id, url); }
    return url;
  }

  /* ---------------- small helpers ---------------- */

  function toast(text) {
    el.toast.textContent = text;
    el.toast.hidden = false;
    requestAnimationFrame(() => el.toast.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('show');
      setTimeout(() => { el.toast.hidden = true; }, 200);
    }, 1700);
  }

  function buzz(pattern) {
    if (navigator.vibrate) navigator.vibrate(pattern);
  }

  const pad = (n) => String(n).padStart(2, '0');

  function stamp() {
    const d = new Date();
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  function clock(ms) {
    const total = Math.floor(ms / 1000);
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }

  function setHud(text, rec) {
    el.hud.textContent = text;
    el.hud.classList.toggle('rec', !!rec);
  }

  /* ---------------- camera ---------------- */

  function showFallback(title, text) {
    el.fallbackTitle.textContent = title;
    el.fallbackText.textContent = text;
    el.fallback.hidden = false;
    el.startOverlay.hidden = true;
    el.shutter.disabled = true;
    setHud('', false);
  }

  function hideFallback() {
    el.fallback.hidden = true;
    el.startOverlay.hidden = true;
    el.shutter.disabled = false;
    setHud('', false);
  }

  /* Safari only remembers an "Allow" for a while and for the top-level site
     it opened from. Where that is not true, wait for one tap instead of
     throwing the prompt up by itself on every load. */
  async function cameraAlreadyAllowed() {
    // Ask the browser first: if it says the camera is already granted, starting
    // silently costs nothing. Anything else waits for a tap, which keeps the
    // permission prompt off the screen at launch — from the Home Screen too,
    // where iOS re-asks often enough that auto-starting just looks like a nag.
    try {
      const status = await navigator.permissions.query({ name: 'camera' });
      if (status.state === 'granted') return true;
      if (status.state === 'denied') return false;
    } catch { /* older Safari has no camera entry */ }
    return false;
  }

  function askToStart() {
    // holds the black card until the first tap, so no prompt appears on load
    el.fallback.hidden = true;
    el.startOverlay.hidden = false;
    const sheet = !livePreview;
    document.querySelector('.fallback-title', el.startOverlay);
    el.startOverlay.querySelector('.fallback-title').textContent = sheet ? 'Take a photo' : 'Start the camera';
    el.startOverlay.querySelector('.fallback-text').textContent = sheet
      ? 'The shutter opens the phone’s own camera. Nothing to allow first.'
      : 'Tap below and choose Allow. iOS asks again each launch — the browser, not the app.';
    el.startOverlay.querySelector('.fallback-hint').textContent = sheet
      ? 'Live preview is off. Switch it on for a preview inside the app.'
      : 'Add the page to your Home screen for less asking.';
    el.liveToggle.setAttribute('aria-pressed', String(livePreview));
    el.shutter.disabled = true;
    setHud('', false);
  }

  /* Safari forgets an "Allow" when the tab is closed, so the app cannot promise
     no prompt at all — but once the person allows it, it is remembered here. */
  function rememberAllowed() {
    try { localStorage.setItem(REMEMBER_KEY, '1'); } catch { /* private mode */ }
  }

  function wasAllowedBefore() {
    try { return localStorage.getItem(REMEMBER_KEY) === '1'; } catch { return false; }
  }

  /* The microphone is only opened while filming. A plain photo preview asks for
     video alone, so iOS shows no red dot in the status bar — only the green
     camera one, the way a normal camera app behaves. */
  let micStream = null;

  function releaseMic() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
  }

  // The camera light (and the red mark in the island) stays on while a stream is
  // open. Let it lapse when the screen is idle, so it is not lit the whole time
  // the app is open; any tap brings the preview straight back.
  let idleTimer = 0;
  function noteActivity() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(goIdle, 12000);
  }
  function goIdle() {
    if (el.cameraScreen.hidden || mode === 'video' && recorder) return;
    stopStream();
    cameraStarted = false;
    askToStart();
  }

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    el.video.srcObject = null;
    releaseMic();
  }

  async function ensureMic() {
    if (micStream) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      return true;
    } catch {
      return false;
    }
  }

  let livePreview = (() => { try { return localStorage.getItem(LIVE_KEY) === '1'; } catch { return false; } })();

  async function startCamera() {
    cameraStarted = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showFallback('No camera here', 'This browser cannot reach a camera. Open the page on the phone, over https.');
      return;
    }
    stopStream();
    el.video.classList.toggle('mirrored', facing === 'user');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: facing === 'user' ? 'user' : { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1440 },
        },
      });
      el.video.srcObject = stream;
      await el.video.play().catch(() => {});
      hideFallback();
      rememberAllowed();
      noteActivity();
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      if (denied) {
        showFallback('Camera is blocked', 'Tap below and choose Allow. Look for the camera icon in the address bar too.');
      } else if (err && err.name === 'NotFoundError') {
        showFallback('No camera found', 'This device does not report a camera to the page.');
      } else {
        showFallback('Camera did not start', 'Tap below to try again. Another app may be using the camera.');
      }
    }
  }

  function mirrorFrame(ctx, w, h) {
    if (facing === 'user') {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
  }

  /* ---------------- photo ---------------- */

  async function shoot() {
    if (mode === 'video') { toggleRecording(); return; }
    if (!stream || el.video.videoWidth === 0) { toast('Camera not ready'); return; }

    if (timerSeconds) {
      const ok = await runCountdown();
      if (!ok) return;
    }

    el.shutter.disabled = true;
    const w = el.video.videoWidth;
    const h = el.video.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    mirrorFrame(ctx, w, h);
    ctx.drawImage(el.video, 0, 0, w, h);

    // flash: brighten the still when the torch is not available
    if (flashOn && facing === 'environment') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255, 244, 214, 0.10)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }

    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    if (!blob) { toast('Could not save shot'); el.shutter.disabled = false; return; }

    await addItem(blob, 'photo');
    paintPeek();
    buzz(12);
    toast(`Saved · ${photos.length} in library`);
    el.shutter.disabled = false;
  }

  function runCountdown() {
    return new Promise((resolve) => {
      let left = timerSeconds;
      el.countdown.hidden = false;
      el.countdown.textContent = String(left);
      buzz(8);
      countdownId = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(countdownId);
          el.countdown.hidden = true;
          resolve(true);
        } else {
          el.countdown.textContent = String(left);
          buzz(8);
        }
      }, 1000);
    });
  }

  /* ---------------- video ---------------- */

  function bestVideoType() {
    const types = [
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    if (!window.MediaRecorder) return '';
    return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  }

  function toggleRecording() {
    if (recorder) { stopRecording(); return; }
    startRecording();
  }

  async function startRecording() {
    if (!stream) { toast('Camera not ready'); return; }
    const type = bestVideoType();
    if (!window.MediaRecorder || !type) {
      toast('Video not supported here');
      return;
    }

    // mic is opened only now, so the red dot lasts as long as the clip
    const withAudio = await ensureMic();
    const source = withAudio && micStream
      ? new MediaStream([...stream.getVideoTracks(), ...micStream.getAudioTracks()])
      : stream;
    const options = { mimeType: type };
    if (!withAudio) options.audioBitsPerSecond = 0;

    recordChunks = [];
    recorder = new MediaRecorder(source, options);

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) recordChunks.push(e.data);
    };
    recorder.onstop = async () => {
      clearInterval(recordTimerId);
      el.shutter.classList.remove('recording');
      el.shutter.disabled = false;
      const blob = new Blob(recordChunks, { type: recorder.mimeType || type });
      const duration = Date.now() - recordStart;
      const finished = recorder;
      recorder = null;
      recordChunks = [];
      el.shutter.setAttribute('aria-label', 'Record video');
      setHud('', false);
      releaseMic();                        // red dot goes away with the recording
      if (blob.size < 1200) { toast('Clip too short'); return; }
      await addItem(blob, 'video', { duration });
      paintPeek();
      buzz(18);
      toast(`Saved clip · ${clock(duration)}`);
      void finished;
    };

    recorder.start(1000);
    recordStart = Date.now();
    el.shutter.classList.add('recording');
    el.shutter.setAttribute('aria-label', 'Stop recording');
    recordTimerId = setInterval(() => {
      setHud(clock(Date.now() - recordStart), true);
    }, 250);
    setHud('00:00', true);
    buzz(14);
  }

  function stopRecording() {
    if (!recorder) return;
    el.shutter.disabled = true;
    try { recorder.stop(); } catch { /* already stopped */ }
  }

  /* ---------------- modes ---------------- */

  function placeUnderline() {
    const active = mode === 'video' ? el.modeVideo : el.modePhoto;
    const strip = active.parentElement;
    const box = active.getBoundingClientRect();
    const parentBox = strip.getBoundingClientRect();
    el.modeUnderline.style.width = `${box.width}px`;
    el.modeUnderline.style.transform = `translateX(${box.left - parentBox.left}px)`;
  }

  function setMode(next) {
    if (next === mode) return;
    if (recorder) stopRecording();
    mode = next;
    el.cameraScreen.dataset.mode = mode;
    const video = mode === 'video';
    el.modePhoto.classList.toggle('is-active', !video);
    el.modeVideo.classList.toggle('is-active', video);
    el.modePhoto.setAttribute('aria-pressed', String(!video));
    el.modeVideo.setAttribute('aria-pressed', String(video));
    el.shutter.setAttribute('aria-label', video ? 'Record video' : 'Take photo');
    // back in photo mode nothing listens, so let go of the microphone (and its red dot)
    if (!video) releaseMic();
    placeUnderline();
  }

  /* ---------------- screens ---------------- */

  function showCamera() {
    el.libraryScreen.hidden = true;
    el.viewerScreen.hidden = true;
    el.cameraScreen.hidden = false;
    if (!livePreview) {
      stopStream();
      hideFallback();
      if (photos.length) showBackdrop(photos[0]);
      else askToStart();
    } else if (stream) {
      hideFallback();
    } else if (cameraStarted || autoStartAllowed) {
      // answered already, or the browser remembers: no tap needed again
      hideFallback();
      startCamera();
    } else {
      askToStart();
    }
    requestAnimationFrame(placeUnderline);
  }

  function showLibrary() {
    clearTimeout(idleTimer);
    if (recorder) stopRecording();
    stopStream();
    el.cameraScreen.hidden = true;
    el.viewerScreen.hidden = true;
    el.libraryScreen.hidden = false;
    renderGrid();
    el.scroll.scrollTop = 0;
  }

  function openViewer(id) {
    const index = photos.findIndex((p) => p.id === id);
    if (index < 0) return;
    const item = photos[index];
    viewingId = id;
    const isVideo = item.kind === 'video';
    el.viewerImage.hidden = isVideo;
    el.viewerVideo.hidden = !isVideo;
    if (isVideo) {
      el.viewerImage.removeAttribute('src');
      el.viewerVideo.src = urlFor(item);
      el.viewerVideo.play().catch(() => {});
    } else {
      el.viewerVideo.pause();
      el.viewerVideo.removeAttribute('src');
      el.viewerImage.src = urlFor(item);
    }
    el.viewerCount.textContent = `${index + 1} of ${photos.length}`;
    el.viewerScreen.hidden = false;
    el.cameraScreen.hidden = true;
    el.libraryScreen.hidden = true;
  }

  function closeViewer() {
    viewingId = null;
    el.viewerImage.removeAttribute('src');
    el.viewerVideo.pause();
    el.viewerVideo.removeAttribute('src');
    el.viewerScreen.hidden = true;
    el.libraryScreen.hidden = false;
    renderGrid();
  }

  /* ---------------- rendering ---------------- */

  // The sheet closes onto whatever was last shot, rather than an empty black
  // screen. Only used in sheet mode.
  function showBackdrop(item) {
    if (!item || livePreview) { hideBackdrop(); return; }
    const url = urlFor(item);
    if (!url) return;
    el.sheetBackdrop.src = url;
    el.sheetBackdrop.hidden = false;
    el.startOverlay.hidden = true;
  }
  function hideBackdrop() { el.sheetBackdrop.hidden = true; }

  function paintPeek() {
    const first = photos.find((p) => p.kind !== 'video') || photos[0];
    if (first) {
      el.peekImage.src = urlFor(first);
      el.peekImage.hidden = false;
    } else {
      el.peekImage.removeAttribute('src');
      el.peekImage.hidden = true;
    }
  }

  function renderGrid() {
    el.grid.textContent = '';
    const count = photos.length;
    el.emptyState.hidden = count > 0;
    el.footer.textContent = count
      ? `${count} ${count === 1 ? 'item' : 'items'} · newest first`
      : '';

    const fragment = document.createDocumentFragment();
    photos.forEach((item) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.setAttribute('aria-label', item.kind === 'video' ? 'Video' : 'Photo');

      let media;
      if (item.kind === 'video') {
        media = document.createElement('video');
        media.src = urlFor(item);
        media.muted = true;
        media.playsInline = true;
        media.preload = 'metadata';
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm14 3l4-2.5v11L16 13z"/></svg>';
        badge.appendChild(document.createTextNode(clock(item.duration || 0)));
        cell.appendChild(badge);
      } else {
        media = document.createElement('img');
        media.src = urlFor(item);
        media.alt = '';
        media.loading = 'lazy';
        media.decoding = 'async';
      }
      cell.appendChild(media);
      cell.addEventListener('click', () => openViewer(item.id));
      fragment.appendChild(cell);
    });
    el.grid.appendChild(fragment);
    paintPeek();
  }

  /* ---------------- save to Photos ---------------- */

  async function saveToPhotos() {
    const item = photos.find((p) => p.id === viewingId);
    if (!item) return;
    const isVideo = item.kind === 'video';
    const ext = isVideo ? 'mov' : 'jpg';
    const type = isVideo ? (item.blob.type || 'video/mp4') : 'image/jpeg';
    const file = new File([item.blob], `DutyLens-${stamp()}.${ext}`, { type });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        toast(isVideo ? 'Choose “Save Video”' : 'Choose “Save Image”');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(item.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Saved to Downloads');
  }

  /* ---------------- wiring ---------------- */

  el.shutter.addEventListener('click', () => {
    // Default: hand the framing to iOS's own camera sheet. No permission
    // prompt, no camera light left on. The in-page preview stays available
    // behind the Live preview switch.
    if (!livePreview) {
      if (mode === 'video') el.clipInput.click();
      else el.captureInput.click();
      return;
    }
    shoot();
  });

  el.captureInput.addEventListener('change', async () => {
    const file = el.captureInput.files && el.captureInput.files[0];
    el.captureInput.value = '';
    if (!file) return;
    try {
      const saved = await addItem(file, 'photo');
      paintPeek();
      showBackdrop(saved || photos[0]);
      buzz(12);
      toast(`Saved · ${photos.length} in library`);
    } catch {
      toast('Could not save shot');
    }
  });

  el.clipInput.addEventListener('change', async () => {
    const file = el.clipInput.files && el.clipInput.files[0];
    el.clipInput.value = '';
    if (!file) return;
    try {
      await addItem(file, 'video');
      paintPeek();
      buzz(12);
      toast(`Saved · ${photos.length} in library`);
    } catch {
      toast('Could not save clip');
    }
  });

  el.liveToggle.addEventListener('click', () => {
    livePreview = !livePreview;
    try { localStorage.setItem(LIVE_KEY, livePreview ? '1' : '0'); } catch {}
    el.liveToggle.setAttribute('aria-pressed', String(livePreview));
    if (livePreview) { hideBackdrop(); hideFallback(); startCamera(); }
    else {
      stopStream();
      cameraStarted = false;
      if (photos.length) showBackdrop(photos[0]); else askToStart();
    }
  });
  el.cameraScreen.addEventListener('pointerdown', noteActivity);
  el.retry.addEventListener('click', startCamera);
  el.start.addEventListener('click', () => {
    if (!livePreview) { el.captureInput.click(); return; }
    cameraStarted = true;
    startCamera();
  });
  // a tap anywhere on the idle preview also starts it
  el.video.addEventListener('click', () => {
    // Same as the shutter: in sheet mode a tap anywhere asks the phone, never
    // the page, so no permission prompt appears.
    if (!livePreview) {
      if (mode === 'video') el.clipInput.click();
      else el.captureInput.click();
      return;
    }
    if (!el.startOverlay.hidden) {
      cameraStarted = true;
      startCamera();
    }
  });
  el.flip.addEventListener('click', () => {
    if (recorder) stopRecording();
    facing = facing === 'user' ? 'environment' : 'user';
    startCamera();
  });
  el.flash.addEventListener('click', () => {
    flashOn = !flashOn;
    el.flash.setAttribute('aria-pressed', String(flashOn));
    el.flashState.hidden = false;
    el.flashState.textContent = mode === 'video' || flashOn ? 'ON' : 'OFF';
    if (stream) {
      const track = stream.getVideoTracks()[0];
      if (track && track.getCapabilities && track.getCapabilities().torch) {
        track.applyConstraints({ advanced: [{ torch: flashOn }] }).catch(() => {});
      }
    }
  });
  el.timer.addEventListener('click', () => {
    timerSeconds = timerSeconds === 0 ? 3 : timerSeconds === 3 ? 10 : 0;
    el.timerState.hidden = timerSeconds === 0;
    el.timerState.textContent = timerSeconds === 0 ? '' : `${timerSeconds}s`;
    el.timer.setAttribute('aria-label', timerSeconds ? `Timer ${timerSeconds} seconds` : 'Timer off');
  });
  el.modePhoto.addEventListener('click', () => setMode('photo'));
  el.modeVideo.addEventListener('click', () => setMode('video'));
  el.peek.addEventListener('click', showLibrary);
  el.openCamera.addEventListener('click', showCamera);
  el.emptyCamera.addEventListener('click', showCamera);
  el.closeViewer.addEventListener('click', closeViewer);
  el.save.addEventListener('click', saveToPhotos);
  el.del.addEventListener('click', async () => {
    if (viewingId == null) return;
    const id = viewingId;
    await removeItem(id);
    buzz(18);
    toast('Deleted');
    const next = photos[0];
    if (next && photos.length) {
      viewingId = null;
      openViewer(next.id);
    } else {
      closeViewer();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!el.viewerScreen.hidden) closeViewer();
      else if (!el.libraryScreen.hidden) showCamera();
      return;
    }
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if (e.key === ' ' && !onButton && !el.cameraScreen.hidden) {
      e.preventDefault();
      shoot();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopStream();
    else if (!el.cameraScreen.hidden && !stream && cameraStarted) startCamera();
  });

  window.addEventListener('pagehide', stopStream);
  window.addEventListener('resize', placeUnderline);

  /* ---------------- boot ---------------- */

  // A deploy must reach the app without deleting and re-adding it. The worker
  // updates itself; this compares a build stamp and reloads once when it moved.
  async function checkFresh() {
    try {
      const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const { v } = await res.json();
      const seen = localStorage.getItem('dutylens.seen');
      localStorage.setItem('dutylens.seen', v);
      if (seen && seen !== v) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) await reg.update().catch(() => {});
        location.reload();
      }
    } catch { /* offline */ }
  }

  (async function boot() {
    checkFresh();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
    }
    el.cameraScreen.dataset.mode = mode;
    try {
      db = await openDb();
      await loadAll();
    } catch (err) {
      showFallback('Storage is not available', 'Private mode can block the page’s storage. Try a normal tab.');
      return;
    }
    autoStartAllowed = await cameraAlreadyAllowed();
    paintPeek();
    showCamera();
  })();
})();
