// Open Atlas Scrapbook: a photo wall by city, with optional thoughts and
// favorite places mixed in. Family sees it through the family link.
//
// Kept on purpose in its own file (plus scrapbook.css) so it can be left out
// of a release by removing two tags and the nav button.
//
// Privacy:
// - Photos are resized and re-encoded on the device, which drops EXIF data
//   such as GPS location, camera and time.
// - On this device everything is kept in IndexedDB, encrypted with a key made
//   here that can't be read back out, even by the app.
// - When signed in (and supabase/scrapbook-update.sql has been run), each item
//   is also uploaded, encrypted first in the browser with the scrapbook key.
//   That key lives in the trip itself and in the family link after the '#',
//   so the database only ever holds scrambled data. This is also the backup.
//
// This file runs after app.js and uses its globals ($, state, sortedStops,
// stopStatus, escapeHTML, fmtDate, toISO, today, uid, plural, readOnly, sb,
// user, trip, serverVersion, viewToken, scrapKeyFromUrl, isLocked, save,
// sealWith, openWith, newShareKey, shareCryptoKey, toB64, fromB64).

(() => {
  const DB = 'openatlas-scrapbook';
  const PHOTO_SIDE = 1280;
  const THUMB_SIDE = 400;
  const DELETED_KEY = 'openatlas-scrap-deleted';
  const LINK_NOTE_KEY = 'openatlas-scrap-link-sent';

  // ---------- this device: IndexedDB, everything encrypted ----------

  let dbp = null;
  const db = () => (dbp ??= new Promise((ok, fail) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('items', { keyPath: 'id' }); // { id, iv, data } (encrypted JSON)
      d.createObjectStore('blobs');                    // 'id:full' | 'id:thumb' -> { iv, data }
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

  // Items in memory: { id, kind: 'photo'|'thought'|'place', stopId, date, text,
  // caption, fav, w, h, at } plus, on the owner's devices, sync bookkeeping:
  // updated (last change), synced (the change last uploaded), cloudPhoto, tripId.
  let items = null;
  let loadedAt = 0;
  async function loadItems() {
    if (items) return items;
    const rows = await tx('items', 'readonly', (s) => s.getAll());
    items = (await Promise.all((rows || []).map(async (r) => {
      try { return JSON.parse(dec.decode(await unseal(r))); } catch { return null; }
    }))).filter(Boolean);
    return items;
  }
  async function putItem(item, changed = true) {
    const next = changed ? { ...item, updated: Date.now() } : item;
    const sealed = await seal(enc.encode(JSON.stringify(next)));
    await tx('items', 'readwrite', (s) => s.put({ id: next.id, ...sealed }));
    const i = items.findIndex((x) => x.id === next.id);
    if (i >= 0) items[i] = next; else items.push(next);
    return next;
  }
  async function deleteItem(item, tellCloud = true) {
    await tx('items', 'readwrite', (s) => s.delete(item.id));
    await tx('blobs', 'readwrite', (s) => { s.delete(`${item.id}:full`); return s.delete(`${item.id}:thumb`); });
    items = items.filter((x) => x.id !== item.id);
    [`${item.id}:full`, `${item.id}:thumb`].forEach((k) => { if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } });
    if (tellCloud && item.synced) {
      try { await api().del(item.id); } catch { rememberDeleted(item.id); } // retried on the next sync
    }
  }
  const deletedIds = () => { try { return JSON.parse(localStorage.getItem(DELETED_KEY)) || []; } catch { return []; } };
  const setDeleted = (ids) => { try { localStorage.setItem(DELETED_KEY, JSON.stringify(ids)); } catch { /* full */ } };
  const rememberDeleted = (id) => setDeleted([...new Set([...deletedIds(), id])]);

  // ---------- the cloud copy (encrypted before upload) ----------

  // Supabase returns at most 1000 rows per request, so lists come in pages.
  async function allPages(query) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) throw error;
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }
  function ownerApi() {
    if (!sb || !user || !trip?.id || serverVersion < 4 || isLocked()) return null;
    const tripId = trip.id;
    return {
      tripId,
      list: () => allPages(() => sb.from('scrap_items').select('id, meta, updated_at').eq('trip_id', tripId).order('id')),
      async put(row) {
        const { error } = await sb.from('scrap_items').upsert({ ...row, trip_id: tripId });
        if (error) throw error;
      },
      async del(id) {
        const { error } = await sb.from('scrap_items').delete().eq('id', id);
        if (error) throw error;
      },
      async blobs(ids, col) {
        const { data, error } = await sb.from('scrap_items').select(`id, blob:${col === 'photo' ? 'photo' : 'thumb'}`).in('id', ids);
        if (error) throw error;
        return data;
      },
    };
  }
  function sharedApi() {
    if (!sb || !viewToken) return null;
    return {
      list: () => allPages(() => sb.rpc('get_shared_scrapbook', { token: viewToken })),
      async blobs(ids, col) {
        const { data, error } = await sb.rpc('get_shared_scrap_blobs', { token: viewToken, ids, col });
        if (error) throw error;
        return data;
      },
    };
  }
  // window.__scrapApi lets the local test page stand in for Supabase; it is
  // only read on localhost.
  const api = () => (location.hostname === 'localhost' && window.__scrapApi) || (readOnly ? sharedApi() : ownerApi());

  let cloudKeyP = null;
  let cloudKeyFor = '';
  function cloudKey() {
    const raw = readOnly ? scrapKeyFromUrl : state.scrapKey;
    if (!raw) return Promise.resolve(null);
    if (raw !== cloudKeyFor) { cloudKeyFor = raw; cloudKeyP = shareCryptoKey(raw); }
    return cloudKeyP;
  }
  async function sealBlob(key, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return `${toB64(iv)}.${toB64(ct)}`;
  }
  async function openBlob(key, s) {
    const [iv, ct] = s.split('.');
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, key, fromB64(ct));
  }
  // Only what family needs: no sync bookkeeping.
  const publicMeta = ({ kind, stopId, date, text, caption, fav, w, h, at }) => ({ kind, stopId, date, text, caption, fav, w, h, at });

  async function localBytes(id, size) {
    const row = await tx('blobs', 'readonly', (s) => s.get(`${id}:${size}`));
    return row ? unseal(row) : null;
  }

  async function push(it) {
    const a = api();
    const key = await cloudKey();
    if (!a || !key) return;
    const row = { id: it.id, meta: await sealWith(key, publicMeta(it)), updated_at: new Date(it.updated || it.at || Date.now()).toISOString() };
    let sentPhoto = false;
    if (it.kind === 'photo' && !it.cloudPhoto) {
      const [t, f] = await Promise.all([localBytes(it.id, 'thumb'), localBytes(it.id, 'full')]);
      if (!t || !f) return; // the photo isn't on this device
      row.thumb = await sealBlob(key, t);
      row.photo = await sealBlob(key, f);
      sentPhoto = true;
    }
    await a.put(row);
    // Mark it uploaded without undoing an edit made while this was in flight.
    const now = items.find((x) => x.id === it.id);
    if (now) await putItem({ ...now, synced: it.updated, cloudPhoto: now.cloudPhoto || sentPhoto || it.kind !== 'photo', tripId: a.tripId }, false);
  }

  // Two-way sync for the owner's devices: upload what changed here, bring
  // in what was added or changed elsewhere, and drop what was deleted.
  let syncing = null;
  let lastSync = 0;
  function sync(force = false) {
    if (readOnly || !api()) return Promise.resolve();
    if (syncing) return syncing;
    if (!force && Date.now() - lastSync < 60000) return Promise.resolve();
    syncing = (async () => {
      try {
        await loadItems();
        const a = api();
        const rows = await a.list();
        // Make the key only for a brand-new scrapbook; otherwise it comes with the trip.
        if (!state.scrapKey) {
          if (rows.length) return;
          state.scrapKey = newShareKey();
          save();
        }
        const key = await cloudKey();
        const remote = new Map(rows.map((r) => [r.id, r]));
        const gone = deletedIds();
        for (const id of gone) { if (remote.has(id)) await a.del(id); remote.delete(id); }
        if (gone.length) setDeleted([]);
        let changed = false;
        for (const r of remote.values()) {
          const mine = items.find((x) => x.id === r.id);
          const t = Date.parse(r.updated_at);
          const clean = mine && mine.synced === mine.updated;
          if (!mine || (clean && t > mine.updated)) {
            let meta;
            try { meta = await openWith(key, r.meta); } catch { continue; }
            await putItem({ ...(mine || {}), ...meta, id: r.id, updated: t, synced: t, cloudPhoto: true, tripId: a.tripId }, false);
            changed = true;
          }
        }
        for (const it of [...items]) {
          if (it.tripId && it.tripId !== a.tripId) continue; // belongs to another trip
          if (remote.has(it.id)) {
            if (it.synced !== it.updated || (it.kind === 'photo' && !it.cloudPhoto)) await push(it);
          } else if (it.synced) {
            await deleteItem(it, false); // deleted on another device
            changed = true;
          } else {
            await push(it);
          }
        }
        lastSync = Date.now();
        if (changed && !$('#view-scrapbook').hidden) render(false);
        else shareNote();
      } catch (e) {
        console.warn('Scrapbook sync', e);
      } finally {
        syncing = null;
      }
    })();
    return syncing;
  }
  const pushSoon = (it) => { if (api()) push(it).catch((e) => console.warn('Scrapbook upload', e)).finally(shareNote); };

  // Family view: the list comes from the family link, decrypted here.
  let sharedState = '';
  async function loadShared() {
    if (items && Date.now() - loadedAt < 60000) return items;
    const a = api();
    const key = await cloudKey();
    if (!key) { sharedState = 'nokey'; items = []; return items; }
    try {
      const rows = await a.list();
      items = (await Promise.all(rows.map(async (r) => {
        try { return { ...(await openWith(key, r.meta)), id: r.id }; } catch { return null; }
      }))).filter(Boolean);
      sharedState = 'ok';
    } catch (e) {
      console.warn(e);
      sharedState = 'error';
      items = items || [];
    }
    loadedAt = Date.now();
    return items;
  }

  // ---------- photos on screen ----------

  // Decrypted photos as object URLs, made on demand. Photos that aren't on this
  // device yet come from the cloud copy in batches, and the owner's devices keep them.
  const urls = new Map();
  const waiting = { thumb: new Map(), photo: new Map() };
  const timers = {};
  function fetchBlob(id, col) {
    return new Promise((resolve) => {
      const m = waiting[col];
      if (!m.has(id)) m.set(id, []);
      m.get(id).push(resolve);
      clearTimeout(timers[col]);
      timers[col] = setTimeout(() => flush(col), 25);
    });
  }
  async function flush(col) {
    const m = waiting[col];
    waiting[col] = new Map();
    const ids = [...m.keys()];
    for (let i = 0; i < ids.length; i += 40) {
      const chunk = ids.slice(i, i + 40);
      let rows = [];
      try { rows = await api().blobs(chunk, col); } catch (e) { console.warn(e); }
      chunk.forEach((id) => {
        const blob = rows.find((r) => r.id === id)?.blob || null;
        m.get(id).forEach((res) => res(blob));
      });
    }
  }
  async function photoUrl(id, size) {
    const k = `${id}:${size}`;
    if (urls.has(k)) return urls.get(k);
    let bytes = readOnly ? null : await localBytes(id, size);
    if (!bytes && api()) {
      const blob = await fetchBlob(id, size === 'thumb' ? 'thumb' : 'photo');
      const key = await cloudKey();
      if (blob && key) {
        try { bytes = await openBlob(key, blob); } catch { bytes = null; }
        if (bytes && !readOnly) {
          const sealed = await seal(bytes);
          await tx('blobs', 'readwrite', (s) => s.put(sealed, k));
        }
      }
    }
    if (!bytes) return '';
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    urls.set(k, url);
    return url;
  }

  // ---------- adding photos: resize, re-encode (drops EXIF and GPS) ----------

  async function shrink(file, side) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', side > 1000 ? 0.82 : 0.78));
    return { bytes: await blob.arrayBuffer(), w, h };
  }

  async function addPhotos(files, stopId) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    toastMsg(`Adding ${plural(list.length, 'photo')}…`);
    for (const f of list) {
      try {
        const full = await shrink(f, PHOTO_SIDE);
        const thumb = await shrink(f, THUMB_SIDE);
        const id = uid();
        const [sf, st] = await Promise.all([seal(full.bytes), seal(thumb.bytes)]);
        await tx('blobs', 'readwrite', (s) => { s.put(sf, `${id}:full`); return s.put(st, `${id}:thumb`); });
        pushSoon(await putItem({ id, kind: 'photo', stopId, date: toISO(today()), caption: '', fav: false, w: full.w, h: full.h, at: Date.now() }));
      } catch (e) {
        console.warn('Photo skipped', e);
        toastMsg("One photo couldn't be read (some HEIC files need converting first).");
      }
    }
    render(false);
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

  // One line under the title saying who can see the scrapbook.
  function shareNote() {
    const el = $('#scrap-share');
    if (!el) return;
    let text = '';
    if (readOnly) text = '';
    else if (!sb) text = 'Saved on this device only.';
    else if (!user) text = 'Saved on this device only. Sign in to back it up and share it on your family link.';
    else if (isLocked()) text = 'Unlock the trip to back up the scrapbook and share it with family.';
    else if (serverVersion < 4) text = 'Saved on this device only. Sharing with family needs a one-time database update (supabase/scrapbook-update.sql).';
    else if (!trip?.share_token) text = 'Backed up and encrypted. Make a family link (You menu, Family link) to share it.';
    else if (!localStorage.getItem(LINK_NOTE_KEY)) text = 'Backed up and encrypted. Send your family link again once (You menu, Family link) so it opens the scrapbook too.';
    else text = 'Backed up, encrypted, and on your family link.';
    el.textContent = text;
    el.hidden = !text;
  }

  let filter = 'all';

  async function render(withSync = true) {
    const wall = $('#scrap-wall');
    const empty = $('#scrap-empty');
    const sub = $('#scrap-sub');
    const filters = $('#scrap-filters');
    if (!$('#scrap-share')) sub.insertAdjacentHTML('afterend', '<p id="scrap-share" class="scrap-share muted" hidden></p>');
    let all;
    try { all = readOnly ? await loadShared() : await loadItems(); } catch (e) {
      console.warn(e);
      empty.hidden = false;
      empty.textContent = "This browser can't keep a scrapbook (private browsing may block storage).";
      return;
    }
    if (!readOnly && withSync) sync().then(shareNote);
    shareNote();
    const stops = sortedStops();
    const stopOf = (it) => stops.find((s) => s.id === it.stopId);
    const photos = all.filter((x) => x.kind === 'photo').length;
    const thoughts = all.filter((x) => x.kind === 'thought').length;
    const cities = new Set(all.map((x) => x.stopId)).size;
    sub.textContent = all.length
      ? [plural(photos, 'photo'), thoughts && plural(thoughts, 'thought'), cities === 1 ? '1 city' : `${cities} cities`].filter(Boolean).join(' · ')
      : 'Photos, thoughts and favorite places from the trip, by city.';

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
    empty.textContent = !readOnly
      ? 'Nothing here yet. Tap + Add for a photo, a thought or a favorite place. It goes under the city you’re in.'
      : sharedState === 'nokey' ? 'To see the scrapbook, ask for the newest family link.'
        : sharedState === 'error' ? "Couldn't load the scrapbook. Check your connection and refresh."
          : 'No photos yet. Check back soon.';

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
      return `<button type="button" class="scrap-tile photo-tile" data-open="${escapeHTML(it.id)}" style="aspect-ratio:${Number(it.w) || 4}/${Number(it.h) || 3}">
        <img data-id="${escapeHTML(it.id)}" alt="${escapeHTML(it.caption || 'Photo')}" />${fav}</button>
        ${it.caption ? `<p class="scrap-cap">${escapeHTML(it.caption)}</p>` : ''}`;
    }
    if (it.kind === 'thought') {
      return `<button type="button" class="scrap-tile thought-tile" data-open="${escapeHTML(it.id)}">${fav}
        <q>${escapeHTML(it.text)}</q><span class="scrap-date">${escapeHTML(fmtDate(it.date))}</span></button>`;
    }
    return `<button type="button" class="scrap-tile place-tile" data-open="${escapeHTML(it.id)}">${fav}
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
    if (it.kind === 'photo') {
      // Show the small one at once, then the sharp one when it arrives.
      photoUrl(it.id, 'thumb').then((u) => { if (current === it && u && !img.src) img.src = u; });
      photoUrl(it.id, 'full').then((u) => { if (current === it && u) img.src = u; });
    }
    $('#scrap-view-text').hidden = it.kind === 'photo';
    $('#scrap-view-text').textContent = it.text || '';
    $('#scrap-view-text').className = `scrap-view-text ${it.kind}`;
    const cap = $('#scrap-view-cap');
    cap.textContent = it.kind === 'thought' ? '' : it.caption || '';
    cap.hidden = !readOnly || !cap.textContent;
    $('#scrap-caption').value = it.kind === 'thought' ? it.text : it.caption || '';
    $('#scrap-caption-label').firstChild.textContent = it.kind === 'thought' ? 'Thought ' : it.kind === 'place' ? 'Note ' : 'Caption ';
    $('#scrap-view-stop').innerHTML = stopOptions(sortedStops().find((s) => s.id === it.stopId));
    $('#scrap-fav-btn').textContent = it.fav ? 'Unfavorite' : 'Favorite';
    const city = sortedStops().find((s) => s.id === it.stopId)?.name;
    $('#scrap-view-when').textContent = [city, fmtDate(it.date)].filter(Boolean).join(' · ');
    d.showModal();
  }

  // ---------- wiring ----------

  function wire() {
    $('#btn-scrap-add').addEventListener('click', openAdd);
    $('#scrap-filters').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      filter = b.dataset.f;
      render(false);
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
      pushSoon(await putItem({ id: uid(), kind: f.dataset.kind, stopId: $('#scrap-add-stop').value, date: toISO(today()),
        text: text.slice(0, 2000), caption: f.elements.extra.value.trim().slice(0, 300), fav: false, at: Date.now() }));
      $('#scrap-add').close();
      render(false);
    });
    $('#scrap-note-back').addEventListener('click', () => { $('#scrap-note-form').hidden = true; $('#scrap-add-menu').hidden = false; });

    $('#scrap-view-close').addEventListener('click', () => $('#scrap-view').close());
    $('#scrap-fav-btn').addEventListener('click', async () => {
      if (!current) return;
      pushSoon(await putItem({ ...current, fav: !current.fav }));
      $('#scrap-view').close();
      render(false);
    });
    $('#scrap-save').addEventListener('click', async () => {
      if (!current) return;
      const v = $('#scrap-caption').value.trim();
      const next = { ...current, stopId: $('#scrap-view-stop').value };
      if (current.kind === 'thought') { if (v) next.text = v.slice(0, 2000); } else next.caption = v.slice(0, 300);
      pushSoon(await putItem(next));
      $('#scrap-view').close();
      render(false);
    });
    $('#scrap-delete').addEventListener('click', async () => {
      if (!current) return;
      const msg = current.synced
        ? 'Delete this from your scrapbook? It goes for family too. This can’t be undone.'
        : 'Delete this from your scrapbook? This can’t be undone.';
      if (!confirm(msg)) return;
      await deleteItem(current);
      $('#scrap-view').close();
      render(false);
    });
    // Opening the family link dialog counts as having the new link to send.
    $('#btn-share')?.addEventListener('click', () => {
      if (state.scrapKey) { try { localStorage.setItem(LINK_NOTE_KEY, '1'); } catch { /* full */ } }
      shareNote();
    });
    // Catch up when coming back to the app.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !$('#view-scrapbook').hidden) render();
      else if (!document.hidden && !readOnly) sync();
    });
  }

  wire();
  window.renderScrapbook = render;
  window.syncScrapbook = sync;
  // Opened straight onto #scrapbook: app.js showed the view before this file loaded.
  if (!$('#view-scrapbook').hidden) render();
})();
