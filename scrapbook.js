// Open Atlas Scrapbook: a photo wall by city, with optional thoughts and
// favorite places mixed in.
//
// Kept on purpose in its own file (plus scrapbook.css) so it can be left out
// of a release by removing two tags and the nav button.
//
// Privacy:
// - Everything stays on this device, in IndexedDB. Nothing is uploaded or
//   synced, and the family link doesn't include it.
// - Photos are resized (longest side 1600px) and re-encoded, which drops
//   EXIF data such as GPS location, camera and time.
// - Every photo and note is encrypted (AES-GCM) with a key made on this
//   device. The key can't be read back out, even by the app.
//
// This file runs after app.js and uses its helpers ($, state, sortedStops,
// stopStatus, escapeHTML, fmtDate, toISO, today, uid, icon, plural, readOnly).

(() => {
  const DB = 'openatlas-scrapbook';
  const MAX_SIDE = 1600;
  const THUMB_SIDE = 520;

  // ---------- storage: IndexedDB, everything encrypted ----------

  let dbp = null;
  const db = () => (dbp ??= new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('items', { keyPath: 'id' }); // { id, iv, data } (encrypted JSON)
      d.createObjectStore('blobs');                    // id -> { iv, data } (encrypted image bytes)
      d.createObjectStore('keys');                     // 'device' -> CryptoKey
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  }));
  const tx = async (store, mode, fn) => {
    const d = await db();
    return new Promise((ok, fail) => {
      const t = d.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r?.result);
      t.onerror = () => fail(t.error);
    });
  };

  let keyp = null;
  const deviceKey = () => (keyp ??= (async () => {
    const have = await tx('keys', 'readonly', (s) => s.get('device'));
    if (have) return have;
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await tx('keys', 'readwrite', (s) => s.put(key, 'device'));
    return key;
  })());
  const seal = async (bytes) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deviceKey(), bytes);
    return { iv, data };
  };
  const unseal = async ({ iv, data }) => crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await deviceKey(), data);
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  // Items in memory once loaded: { id, kind: 'photo'|'thought'|'place', stopId,
  // date, text, caption, fav, w, h }.
  let items = null;
  async function loadItems() {
    if (items) return items;
    const rows = await tx('items', 'readonly', (s) => s.getAll());
    items = (await Promise.all((rows || []).map(async (r) => {
      try { return JSON.parse(dec.decode(await unseal(r))); } catch { return null; }
    }))).filter(Boolean);
    return items;
  }
  async function putItem(item) {
    const sealed = await seal(enc.encode(JSON.stringify(item)));
    await tx('items', 'readwrite', (s) => s.put({ id: item.id, ...sealed }));
    const i = items.findIndex((x) => x.id === item.id);
    if (i >= 0) items[i] = item; else items.push(item);
  }
  async function deleteItem(item) {
    await tx('items', 'readwrite', (s) => s.delete(item.id));
    await tx('blobs', 'readwrite', (s) => { s.delete(`${item.id}:full`); return s.delete(`${item.id}:thumb`); });
    items = items.filter((x) => x.id !== item.id);
    [`${item.id}:full`, `${item.id}:thumb`].forEach((k) => { if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } });
  }

  // Decrypted photos as object URLs, made on demand.
  const urls = new Map();
  async function photoUrl(id, size) {
    const k = `${id}:${size}`;
    if (urls.has(k)) return urls.get(k);
    const row = await tx('blobs', 'readonly', (s) => s.get(k));
    if (!row) return '';
    const url = URL.createObjectURL(new Blob([await unseal(row)], { type: 'image/jpeg' }));
    urls.set(k, url);
    return url;
  }

  // ---------- photos: resize, re-encode (drops EXIF and GPS) ----------

  async function shrink(file, side) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', side > 1000 ? 0.84 : 0.8));
    return { bytes: await blob.arrayBuffer(), w, h };
  }

  async function addPhotos(files, stopId) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    toastMsg(`Adding ${plural(list.length, 'photo')}…`);
    for (const f of list) {
      try {
        const full = await shrink(f, MAX_SIDE);
        const thumb = await shrink(f, THUMB_SIDE);
        const id = uid();
        const [sf, st] = await Promise.all([seal(full.bytes), seal(thumb.bytes)]);
        await tx('blobs', 'readwrite', (s) => { s.put(sf, `${id}:full`); return s.put(st, `${id}:thumb`); });
        await putItem({ id, kind: 'photo', stopId, date: toISO(today()), caption: '', fav: false, w: full.w, h: full.h, at: Date.now() });
      } catch (e) {
        console.warn('Photo skipped', e);
        toastMsg("One photo couldn't be read (some HEIC files need converting first).");
      }
    }
    render();
  }

  const toastMsg = (t) => (typeof toast === 'function' ? toast(t) : null);

  // ---------- which city ----------

  function defaultStop() {
    const t = toISO(today());
    const stops = sortedStops();
    return stops.find((s) => stopStatus(s) === 'current')
      || [...stops].reverse().find((s) => s.arrive <= t)
      || stops[0];
  }

  // ---------- the wall ----------

  let filter = 'all';

  async function render() {
    const wall = $('#scrap-wall');
    const empty = $('#scrap-empty');
    const sub = $('#scrap-sub');
    const filters = $('#scrap-filters');
    if (readOnly) {
      wall.innerHTML = '';
      filters.hidden = true;
      sub.textContent = '';
      empty.textContent = 'The scrapbook is kept privately on the traveler’s phone.';
      empty.hidden = false;
      return;
    }
    let all;
    try { all = await loadItems(); } catch (e) {
      console.warn(e);
      empty.hidden = false;
      empty.textContent = "This browser can't keep a private scrapbook (private browsing may block storage).";
      return;
    }
    const stops = sortedStops();
    const stopOf = (it) => stops.find((s) => s.id === it.stopId);
    const photos = all.filter((x) => x.kind === 'photo').length;
    const thoughts = all.filter((x) => x.kind === 'thought').length;
    const cities = new Set(all.map((x) => x.stopId)).size;
    sub.textContent = all.length
      ? [plural(photos, 'photo'), thoughts && plural(thoughts, 'thought'), plural(cities, 'city').replace('citys', 'cities')].filter(Boolean).join(' · ')
      : 'Photos, thoughts and favorite places, by city. Private to this phone.';

    // Filters: All, Favorites, Thoughts (only once there's one), then countries.
    const countries = [...new Set(all.map((x) => stopOf(x)?.country).filter(Boolean))];
    const chips = [['all', 'All'], all.some((x) => x.fav) && ['fav', 'Favorites'], thoughts && ['thought', 'Thoughts'],
      ...(countries.length > 1 ? countries.map((c) => [`c:${c}`, c]) : [])].filter(Boolean);
    if (!chips.some(([k]) => k === filter)) filter = 'all';
    filters.hidden = chips.length < 2;
    filters.innerHTML = chips.map(([k, l]) => `<button type="button" class="chip${filter === k ? ' active' : ''}" data-f="${escapeHTML(k)}">${escapeHTML(l)}</button>`).join('');

    const shown = all.filter((x) => filter === 'all' || (filter === 'fav' && x.fav) || (filter === 'thought' && x.kind === 'thought')
      || (filter.startsWith('c:') && stopOf(x)?.country === filter.slice(2)));
    empty.hidden = all.length > 0;
    empty.textContent = 'Nothing here yet. Tap + Add for a photo, a thought or a favorite place. It goes under the city you’re in.';

    // Newest city first; inside a city, newest first.
    const order = [...new Set(shown.map((x) => x.stopId))]
      .sort((a, b) => (stops.findIndex((s) => s.id === b) - stops.findIndex((s) => s.id === a)));
    wall.innerHTML = order.map((sid) => {
      const s = stops.find((x) => x.id === sid);
      const its = shown.filter((x) => x.stopId === sid).sort((a, b) => (b.at || 0) - (a.at || 0));
      const p = its.filter((x) => x.kind === 'photo').length;
      const th = its.filter((x) => x.kind === 'thought').length;
      return `<section class="scrap-city">
        <div class="scrap-city-head"><h3 class="serif">${escapeHTML(s?.name || 'Elsewhere')}</h3>
          <span class="muted">${[p && plural(p, 'photo'), th && plural(th, 'thought')].filter(Boolean).join(' · ')}</span></div>
        <div class="scrap-grid">${its.map(tile).join('')}</div></section>`;
    }).join('');
    wall.querySelectorAll('img[data-id]').forEach(async (img) => {
      const url = await photoUrl(img.dataset.id, 'thumb');
      if (url) { img.src = url; img.closest('.scrap-tile').classList.add('ready'); }
    });
  }

  function tile(it) {
    const fav = it.fav ? `<span class="scrap-fav" aria-label="Favorite">${heart}</span>` : '';
    if (it.kind === 'photo') {
      return `<button type="button" class="scrap-tile photo-tile" data-open="${it.id}" style="aspect-ratio:${it.w || 4}/${it.h || 3}">
        <img data-id="${it.id}" alt="${escapeHTML(it.caption || 'Photo')}" />${fav}</button>
        ${it.caption ? `<p class="scrap-cap">${escapeHTML(it.caption)}</p>` : ''}`;
    }
    if (it.kind === 'thought') {
      return `<button type="button" class="scrap-tile thought-tile" data-open="${it.id}">${fav}
        <q>${escapeHTML(it.text)}</q><span class="scrap-date">${escapeHTML(fmtDate(it.date))}</span></button>`;
    }
    return `<button type="button" class="scrap-tile place-tile" data-open="${it.id}">${fav}
      <span class="place-name">${escapeHTML(it.text)}</span>${it.caption ? `<span class="muted">${escapeHTML(it.caption)}</span>` : ''}</button>`;
  }
  const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';

  // ---------- + Add ----------

  function stopOptions(selected) {
    const t = toISO(today());
    return sortedStops().filter((s) => s.arrive <= t || s === selected)
      .concat(sortedStops().filter((s) => s.arrive > t && s !== selected).slice(0, 1))
      .map((s) => `<option value="${s.id}"${s === selected ? ' selected' : ''}>${escapeHTML(s.name)}</option>`).join('');
  }

  function openAdd() {
    const s = defaultStop();
    if (!s) { toastMsg('Add a stop to your trip first.'); return; }
    $('#scrap-add-title').textContent = `Add to ${s.name}`;
    $('#scrap-add-stop').innerHTML = stopOptions(s);
    $('#scrap-add-menu').hidden = false;
    $('#scrap-note-form').hidden = true;
    $('#scrap-add').showModal();
  }
  function openNote(kind) {
    $('#scrap-add-menu').hidden = true;
    const f = $('#scrap-note-form');
    f.hidden = false;
    f.dataset.kind = kind;
    f.elements.text.value = '';
    f.elements.extra.value = '';
    f.elements.text.placeholder = kind === 'thought' ? 'A note, a quote, how the day felt' : 'Name of the place';
    $('#scrap-extra-label').hidden = kind !== 'place';
    f.elements.text.focus();
  }

  // ---------- viewing one item ----------

  let current = null;
  async function openItem(id) {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    current = it;
    const d = $('#scrap-view');
    const img = d.querySelector('img');
    img.hidden = it.kind !== 'photo';
    img.removeAttribute('src');
    if (it.kind === 'photo') photoUrl(it.id, 'full').then((u) => { if (current === it) img.src = u; });
    $('#scrap-view-text').hidden = it.kind === 'photo';
    $('#scrap-view-text').textContent = it.text || '';
    $('#scrap-view-text').className = `scrap-view-text ${it.kind}`;
    $('#scrap-caption').value = it.kind === 'thought' ? it.text : it.caption || '';
    $('#scrap-caption-label').firstChild.textContent = it.kind === 'thought' ? 'Thought' : it.kind === 'place' ? 'Note' : 'Caption';
    $('#scrap-view-stop').innerHTML = stopOptions(sortedStops().find((s) => s.id === it.stopId));
    $('#scrap-fav-btn').textContent = it.fav ? 'Unfavorite' : 'Favorite';
    $('#scrap-view-when').textContent = fmtDate(it.date);
    d.showModal();
  }

  // ---------- wiring ----------

  function wire() {
    $('#btn-scrap-add').addEventListener('click', openAdd);
    $('#scrap-filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      filter = b.dataset.f;
      render();
    });
    $('#scrap-wall').addEventListener('click', (e) => {
      const b = e.target.closest('[data-open]');
      if (b) openItem(b.dataset.open);
    });
    $('#scrap-add-stop').addEventListener('change', (e) => {
      const s = sortedStops().find((x) => x.id === e.target.value);
      $('#scrap-add-title').textContent = `Add to ${s?.name || ''}`;
    });
    $('#scrap-pick-photo').addEventListener('click', () => $('#scrap-file').click());
    $('#scrap-file').addEventListener('change', (e) => {
      const stopId = $('#scrap-add-stop').value;
      $('#scrap-add').close();
      addPhotos(e.target.files, stopId).finally(() => { e.target.value = ''; });
    });
    $('#scrap-pick-thought').addEventListener('click', () => openNote('thought'));
    $('#scrap-pick-place').addEventListener('click', () => openNote('place'));
    $('#scrap-add-close').addEventListener('click', () => $('#scrap-add').close());
    $('#scrap-note-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const text = f.elements.text.value.trim();
      if (!text) return;
      await putItem({ id: uid(), kind: f.dataset.kind, stopId: $('#scrap-add-stop').value, date: toISO(today()),
        text: text.slice(0, 2000), caption: f.elements.extra.value.trim().slice(0, 300), fav: false, at: Date.now() });
      $('#scrap-add').close();
      render();
    });
    $('#scrap-note-back').addEventListener('click', () => { $('#scrap-note-form').hidden = true; $('#scrap-add-menu').hidden = false; });

    $('#scrap-view-close').addEventListener('click', () => $('#scrap-view').close());
    $('#scrap-fav-btn').addEventListener('click', async () => {
      if (!current) return;
      await putItem({ ...current, fav: !current.fav });
      $('#scrap-view').close();
      render();
    });
    $('#scrap-save').addEventListener('click', async () => {
      if (!current) return;
      const v = $('#scrap-caption').value.trim();
      const next = { ...current, stopId: $('#scrap-view-stop').value };
      if (current.kind === 'thought') { if (v) next.text = v.slice(0, 2000); } else next.caption = v.slice(0, 300);
      await putItem(next);
      $('#scrap-view').close();
      render();
    });
    $('#scrap-delete').addEventListener('click', async () => {
      if (!current || !confirm('Delete this from your scrapbook? This can’t be undone.')) return;
      await deleteItem(current);
      $('#scrap-view').close();
      render();
    });
  }

  wire();
  window.renderScrapbook = render;
  // Opened straight onto #scrapbook: app.js showed the view before this file loaded.
  if (!$('#view-scrapbook').hidden) render();
})();
