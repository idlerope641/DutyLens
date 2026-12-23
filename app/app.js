/* Duty Lens — camera + library in one page.
   Photos live only in this page's own IndexedDB on this phone. */

(() => {
  const DB_NAME = 'dutylens';
  const DB_VERSION = 1;
  const STORE = 'photos';

  const el = {
    cameraScreen: document.getElementById('cameraScreen'),
    libraryScreen: document.getElementById('libraryScreen'),
    viewerScreen: document.getElementById('viewerScreen'),
    video: document.getElementById('video'),
    fallback: document.getElementById('previewFallback'),
    fallbackTitle: document.getElementById('fallbackTitle'),
    fallbackText: document.getElementById('fallbackText'),
    retry: document.getElementById('retryCamera'),
    hud: document.getElementById('hud'),
    shutter: document.getElementById('shutter'),
    flip: document.getElementById('flipCamera'),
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
  let photos = [];          // newest first, in memory mirror of the store
  let viewingId = null;
  let toastTimer = 0;
  let objectUrls = new Map();
  let cameraWanted = false;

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

  function tx(mode) {
    return db.transaction(STORE, mode).objectStore(STORE);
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

  async function addPhoto(blob) {
    const record = { blob, takenAt: Date.now(), type: blob.type || 'image/jpeg' };
    const id = await request(tx('readwrite').add(record));
    record.id = id;
    photos.unshift(record);
    return record;
  }

  async function removePhoto(id) {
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
    }, 1600);
  }

  function buzz(pattern) {
    if (navigator.vibrate) navigator.vibrate(pattern);
  }

  const pad = (n) => String(n).padStart(2, '0');

  function stamp() {
    const d = new Date();
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  /* ---------------- camera ---------------- */

  function showFallback(title, text) {
    el.fallbackTitle.textContent = title;
    el.fallbackText.textContent = text;
    el.fallback.hidden = false;
    el.shutter.disabled = true;
    el.hud.textContent = '';
  }

  function hideFallback() {
    el.fallback.hidden = true;
    el.shutter.disabled = false;
    el.hud.textContent = 'LIVE';
  }

  function stopStream() {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    el.video.srcObject = null;
  }

  async function startCamera() {
    cameraWanted = true;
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

  async function shoot() {
    if (!stream || el.video.videoWidth === 0) { toast('Camera not ready'); return; }
    el.shutter.disabled = true;

    const w = el.video.videoWidth;
    const h = el.video.videoHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (facing === 'user') {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(el.video, 0, 0, w, h);

    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
    if (!blob) { toast('Could not save shot'); el.shutter.disabled = false; return; }

    await addPhoto(blob);
    paintPeek();
    buzz(12);
    toast(`Saved · ${photos.length} in library`);
    el.shutter.disabled = false;
  }

  /* ---------------- screens ---------------- */

  function showCamera() {
    el.libraryScreen.hidden = true;
    el.viewerScreen.hidden = true;
    el.cameraScreen.hidden = false;
    if (!stream) startCamera(); else hideFallback();
  }

  function showLibrary() {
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
    const photo = photos[index];
    viewingId = id;
    el.viewerImage.src = urlFor(photo);
    el.viewerCount.textContent = `${index + 1} of ${photos.length}`;
    el.viewerScreen.hidden = false;
    el.cameraScreen.hidden = true;
    el.libraryScreen.hidden = true;
  }

  function closeViewer() {
    viewingId = null;
    el.viewerImage.removeAttribute('src');
    el.viewerScreen.hidden = true;
    el.libraryScreen.hidden = false;
    renderGrid();
  }

  /* ---------------- rendering ---------------- */

  function paintPeek() {
    const first = photos[0];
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
    el.footer.textContent = count ? `${count} ${count === 1 ? 'photo' : 'photos'} · newest first` : '';

    const fragment = document.createDocumentFragment();
    photos.forEach((photo) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.setAttribute('aria-label', `Photo taken ${new Date(photo.takenAt).toLocaleString()}`);
      const img = document.createElement('img');
      img.src = urlFor(photo);
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      cell.appendChild(img);
      cell.addEventListener('click', () => openViewer(photo.id));
      fragment.appendChild(cell);
    });
    el.grid.appendChild(fragment);
    paintPeek();
  }

  /* ---------------- save to Photos ---------------- */

  function fileFor(photo) {
    return new File([photo.blob], `DutyLens-${stamp()}.jpg`, { type: 'image/jpeg' });
  }

  async function saveToPhotos() {
    const photo = photos.find((p) => p.id === viewingId);
    if (!photo) return;
    const file = fileFor(photo);

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        toast('Choose “Save Image”');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(photo.blob);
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

  el.shutter.addEventListener('click', shoot);
  el.retry.addEventListener('click', startCamera);
  el.flip.addEventListener('click', () => {
    facing = facing === 'user' ? 'environment' : 'user';
    startCamera();
  });
  el.peek.addEventListener('click', showLibrary);
  el.openCamera.addEventListener('click', showCamera);
  el.emptyCamera.addEventListener('click', showCamera);
  el.closeViewer.addEventListener('click', closeViewer);
  el.save.addEventListener('click', saveToPhotos);
  el.del.addEventListener('click', async () => {
    if (viewingId == null) return;
    const id = viewingId;
    await removePhoto(id);
    buzz(18);
    toast('Photo deleted');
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
    if (!document.hidden && cameraWanted && !el.cameraScreen.hidden && !stream) startCamera();
    if (document.hidden) stopStream();
  });

  window.addEventListener('pagehide', stopStream);

  /* ---------------- boot ---------------- */

  (async function boot() {
    try {
      db = await openDb();
      await loadAll();
    } catch (err) {
      showFallback('Storage is not available', 'Private mode can block the page’s storage. Try a normal tab.');
      return;
    }
    paintPeek();
    showCamera();
  })();
})();
