// Open Atlas (formerly Wanderlog) — a tiny travel tracker. Data lives in localStorage and, when
// signed in, is also synced to Supabase so every device sees the same trip.

const STORAGE_KEY = 'wanderlog-v1';
const DAY = 24 * 60 * 60 * 1000;

// ---------- helpers ----------

const $ = (sel) => document.querySelector(sel);

// Line icons (no emojis): 24×24, drawn with the current text color.
const ICONS = {
  plane: '<path d="M12 2.5c.8 0 1.4.7 1.4 1.5v5.2l7.1 4.3v2.2l-7.1-2.3v5l2.3 1.8v1.4L12 20.8l-3.7.8v-1.4l2.3-1.8v-5l-7.1 2.3v-2.2l7.1-4.3V4c0-.8.6-1.5 1.4-1.5z"/>',
  train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 14h.01M15 14h.01M8.5 21l2-4M15.5 21l-2-4"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="2.5"/><path d="M4 11h16M8 14.5h.01M16 14.5h.01M7 18v2.5M17 18v2.5"/>',
  ferry: '<path d="M3 18.5c2 1.3 4 1.3 6 0s4-1.3 6 0 4 1.3 6 0M5 15.5 4 10h16l-1 5.5M8 10V6h8v4M12 3v3"/>',
  car: '<path d="M5 17h14v-4.5L17 7H7l-2 5.5zM5 12.5h14M7.5 17v2.5M16.5 17v2.5M8 14.5h.01M16 14.5h.01"/>',
  stay: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M14 7v2M14 11v2M14 15v2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.5 1.6A3.5 3.5 0 0 0 7 18.5z"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .6 3.5 2.3 3.5 5.2"/>',
};
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.ticket}</svg>`;
// Older saved trips stored transport as e.g. "✈️ Plane"; keep just the words.
const noEmoji = (t) => String(t ?? '')
  .replace(/[\u{1F000}-\u{1FFFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0E}\u{FE0F}\u{200D}]/gu, '')
  .replace(/\s+/g, ' ').trim();
const transportIcon = (t) => icon({ plane: 'plane', flight: 'plane', train: 'train', bus: 'bus', ferry: 'ferry', boat: 'ferry', car: 'car' }[noEmoji(t).toLowerCase()] || 'plane');
const uid = () => Math.random().toString(36).slice(2, 10);
const toISO = (d) => d.toISOString().slice(0, 10);
const parseDate = (s) => new Date(s + 'T00:00:00');
const today = () => parseDate(toISO(new Date()));
const addDays = (d, n) => new Date(d.getTime() + n * DAY);
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / DAY);
const fmtDate = (s) =>
  parseDate(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function escapeHTML(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Great-circle distance in km
function haversine(a, b) {
  const R = 6371;
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Rough guess so the region field is usually right; it can always be changed.
function guessContinent(lat, lng) {
  const crete = lat > 34.8 && lng > 23;
  if (lat < 35.8 && lng > -18 && lng < 32 && !crete) return 'Africa';
  return lng > 29 ? 'Asia' : 'Europe';
}

// Country flags: from the code saved when a place is picked from search,
// or looked up by name for stops typed in by hand.
const COUNTRY_CODES = {
  albania: 'AL', austria: 'AT', belgium: 'BE', 'bosnia and herzegovina': 'BA', cambodia: 'KH', china: 'CN',
  croatia: 'HR', czechia: 'CZ', 'czech republic': 'CZ', denmark: 'DK', egypt: 'EG', france: 'FR',
  germany: 'DE', greece: 'GR', hungary: 'HU', iceland: 'IS', india: 'IN', indonesia: 'ID', ireland: 'IE',
  israel: 'IL', italy: 'IT', japan: 'JP', jordan: 'JO', laos: 'LA', malaysia: 'MY', mexico: 'MX',
  montenegro: 'ME', morocco: 'MA', nepal: 'NP', netherlands: 'NL', 'north macedonia': 'MK', norway: 'NO',
  philippines: 'PH', poland: 'PL', portugal: 'PT', serbia: 'RS', singapore: 'SG', slovakia: 'SK',
  slovenia: 'SI', 'south korea': 'KR', spain: 'ES', 'sri lanka': 'LK', sweden: 'SE', switzerland: 'CH',
  taiwan: 'TW', thailand: 'TH', turkey: 'TR', 'türkiye': 'TR', 'united arab emirates': 'AE',
  'united kingdom': 'GB', 'united states': 'US', vietnam: 'VN', 'viet nam': 'VN',
};
function countryCodeOf(s) {
  const code = COUNTRY_CODES[(s.country || '').trim().toLowerCase()] || (s.countryCode || '').toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : '';
}
// Flags were emojis; the design now uses region colors instead.
const flagFor = () => '';

// ---------- state ----------

function defaultState() {
  const start = today();
  return {
    trip: { name: 'My Trip', start: toISO(start), end: toISO(addDays(start, 137)), home: null },
    stops: [],
    bookings: [],
    todos: [],
    todoState: {},
    profile: {},
    wishlist: [],
    notForMe: [],
    money: { budget: null, expenses: [], extras: [] },
    asiaPlan: null,
    planSync: null,
  };
}

// Fill in fields that older saves or imports may be missing, and coerce
// every field that ends up in page markup to the kind of value it should
// hold. Trips can arrive from an import file or another account, so a
// tampered value must never be able to inject markup or script.
const CONTINENTS = ['Europe', 'Africa', 'Asia'];
const STOP_STATUSES = ['booked', 'tentative', 'idea'];
const EXPENSE_CATS = { stay: 'Stays', food: 'Food & drink', local: 'Getting around', fun: 'Activities', travel: 'Travel between stops', extras: 'One-off costs', other: 'Other' };
const BOOKING_TYPE_IDS = ['flight', 'train', 'bus', 'ferry', 'stay', 'activity'];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v) => (v == null ? '' : String(v));
function cleanSheet(x) {
  const money = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
  if (x && typeof x === 'object' && x.kind === 'overview') {
    const t = x.totals && typeof x.totals === 'object' ? x.totals : {};
    const list = (a, n, f) => (Array.isArray(a) ? a : []).filter((r) => r && typeof r === 'object').slice(0, n).map(f);
    return {
      kind: 'overview', at: str(x.at).slice(0, 40), name: str(x.name).slice(0, 120),
      totals: { budget: money(t.budget), spent: money(t.spent), remaining: money(t.remaining), have: money(t.have), beyond: money(t.beyond) },
      places: list(x.places, 60, (r) => ({
        leg: str(r.leg).slice(0, 40), where: str(r.where).slice(0, 80), budgeted: money(r.budgeted), spent: money(r.spent),
        remaining: money(r.remaining), nights: money(r.nights), perDay: money(r.perDay), note: str(r.note).slice(0, 300),
      })),
      categories: list(x.categories, 20, (r) => ({ name: str(r.name).slice(0, 60), budgeted: money(r.budgeted), spent: money(r.spent), remaining: money(r.remaining) })),
      methods: list(x.methods, 20, (r) => ({ name: str(r.name).slice(0, 40), spent: money(r.spent) })),
      log: list(x.log, 400, (r) => ({
        date: /^\d{4}-\d{2}-\d{2}$/.test(str(r.date)) ? str(r.date) : '', where: str(r.where).slice(0, 60), category: str(r.category).slice(0, 60),
        amount: money(r.amount), paidWith: str(r.paidWith).slice(0, 40), note: str(r.note).slice(0, 200),
      })),
      notes: list(x.notes, 10, (r) => str(r).slice(0, 300)),
    };
  }
  if (!x || typeof x !== 'object' || !Array.isArray(x.rows)) return null;
  return {
    at: str(x.at).slice(0, 40), name: str(x.name).slice(0, 120),
    rows: x.rows.slice(0, 60).filter((r) => r && typeof r === 'object').map((r) => ({ name: str(r.name).slice(0, 120), planned: money(r.planned), actual: money(r.actual) })),
    plannedTotal: money(x.plannedTotal), actualTotal: money(x.actualTotal), target: money(x.target),
  };
}
function migrate(data) {
  data.trip ??= {};
  data.trip.name = str(data.trip.name) || 'My Trip';
  const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(parseDate(d).getTime());
  if (!isDay(data.trip.start)) data.trip.start = toISO(today());
  if (!isDay(data.trip.end) || data.trip.end < data.trip.start) data.trip.end = toISO(addDays(parseDate(data.trip.start), 137));
  data.trip.home = data.trip.home
    ? { name: str(data.trip.home.name), lat: num(data.trip.home.lat), lng: num(data.trip.home.lng) }
    : null;
  data.stops = Array.isArray(data.stops) ? data.stops : [];
  data.stops.forEach((s) => {
    s.id = str(s.id) || uid();
    s.status = STOP_STATUSES.includes(s.status) ? s.status : 'booked';
    s.continent = CONTINENTS.includes(s.continent) ? s.continent : 'Europe';
    s.lat = num(s.lat);
    s.lng = num(s.lng);
    s.rating = Math.max(0, Math.min(5, Math.round(num(s.rating))));
    ['name', 'country', 'notes', 'photo', 'transport', 'leg', 'arrive', 'depart'].forEach((k) => { s[k] = str(s[k]); });
    s.transport = noEmoji(s.transport);
  });
  data.bookings = Array.isArray(data.bookings) ? data.bookings : [];
  data.bookings.forEach((b) => {
    b.id = str(b.id) || uid();
    if (!BOOKING_TYPE_IDS.includes(b.type)) b.type = 'activity';
  });
  data.wishlist = Array.isArray(data.wishlist) ? data.wishlist : [];
  data.wishlist.forEach((w) => {
    w.lat = w.lat == null ? null : num(w.lat);
    w.lng = w.lng == null ? null : num(w.lng);
  });
  data.notForMe = (Array.isArray(data.notForMe) ? data.notForMe : []).map(str).slice(0, 2000); // Discover picks you hid
  data.todos ??= [];        // your own tasks
  data.todoState ??= {};    // suggested reminders you've ticked off or dismissed
  data.profile ??= {};      // travel-preferences quiz answers (the trip owner's)
  // Travel partners' own answers, by account, so Discover suggests their own picks.
  data.profiles = data.profiles && typeof data.profiles === 'object' && !Array.isArray(data.profiles)
    ? Object.fromEntries(Object.entries(data.profiles).filter(([k, v]) => /^[\w-]{10,60}$/.test(k) && v && typeof v === 'object').slice(0, 10)) : {};
  // Budget: an optional total (US$) and the spending log.
  const m = data.money && typeof data.money === 'object' ? data.money : {};
  data.money = {
    budget: m.budget == null || m.budget === '' ? null : Math.max(0, num(m.budget)),
    expenses: (Array.isArray(m.expenses) ? m.expenses : []).filter((e) => e && typeof e === 'object').slice(0, 5000).map((e) => ({
      id: str(e.id) || uid(),
      date: isDay(str(e.date)) ? str(e.date) : toISO(today()),
      amount: Math.max(0, num(e.amount)),
      currency: /^[A-Z]{3}$/.test(str(e.currency)) ? str(e.currency) : 'USD',
      usd: Math.max(0, num(e.usd)),
      category: Object.hasOwn(EXPENSE_CATS, e.category) ? e.category : 'other',
      stopId: str(e.stopId),
      note: str(e.note).slice(0, 200),
    })),
    // Numbers read from the budget spreadsheet (see Drive plan updates).
    sheet: cleanSheet(m.sheet),
    // One-off costs the estimate can't see (insurance, visas, gear…), in US$.
    extras: (Array.isArray(m.extras) ? m.extras : []).filter((x) => x && typeof x === 'object').slice(0, 100).map((x) => ({
      id: str(x.id) || uid(), name: str(x.name).slice(0, 80) || 'Cost', usd: Math.max(0, num(x.usd)),
    })),
  };
  // Plan file in Google Drive that the app checks for itinerary updates.
  const ps = data.planSync;
  data.planSync = ps && typeof ps === 'object' && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(str(ps.url)) && /^[\w-]{20,80}$/.test(str(ps.key))
    ? {
      url: str(ps.url), key: str(ps.key), seen: str(ps.seen).slice(0, 40),
      folder: /^[\w-]{10,100}$/.test(str(ps.folder)) ? str(ps.folder) : '',
      prefix: str(ps.prefix).slice(0, 80),
      sheet: /^[\w-]{20,100}$/.test(str(ps.sheet)) ? str(ps.sheet) : '',
    } : null;
  // Asia leg planner draft.
  const ap = data.asiaPlan;
  data.asiaPlan = ap && typeof ap === 'object' && Array.isArray(ap.stops) ? {
    start: isDay(str(ap.start)) ? str(ap.start) : '',
    end: isDay(str(ap.end)) ? str(ap.end) : '',
    stops: ap.stops.filter((x) => x && typeof x === 'object').slice(0, 40).map((x) => ({
      name: str(x.name).slice(0, 80), country: str(x.country).slice(0, 60), lat: num(x.lat), lng: num(x.lng),
      nights: Math.max(1, Math.min(60, Math.round(num(x.nights)) || 1)),
    })),
  } : null;
  return data;
}

// ---------- end-to-end encryption (optional) ----------
//
// With encryption on, the trip is sealed on this device with AES-256-GCM,
// using a key derived from a passphrase (PBKDF2-SHA256, 600k rounds), before
// it is stored in this browser or uploaded. Supabase only ever holds the
// sealed box. The passphrase never leaves the device; if it's forgotten the
// trip can't be recovered by anyone.
//
// The family link gets its own sealed snapshot (sensitive fields removed)
// under a separate random key that only exists in the link's #fragment,
// which browsers never send to a server.

const KDF_ROUNDS = 600000;
const vault = {
  salt: null,  // set when encryption is on (Uint8Array)
  iter: KDF_ROUNDS,
  key: null,   // CryptoKey while unlocked
  box: null,   // a sealed trip waiting to be unlocked
};
const isSealed = (d) => !!d && typeof d === 'object' && d.enc === 1 && typeof d.ct === 'string';
const encryptionOn = () => !!vault.salt;
const isLocked = () => encryptionOn() && !vault.key;

function toB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64url = (buf) => toB64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

async function deriveKey(passphrase, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}
async function sealWith(key, obj, extra = {}) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { enc: 1, v: 1, ...extra, iv: toB64(iv), ct: toB64(ct) };
}
async function openWith(key, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv) }, key, fromB64(box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
const sealTrip = (obj) => sealWith(vault.key, obj, { kdf: 'PBKDF2-SHA256', iter: vault.iter, salt: toB64(vault.salt) });

// The family link's snapshot: no booking codes, links, notes or addresses, no to-dos,
// profile, wishlist or the snapshot key itself.
function familySnapshot(s) {
  const { todos, todoState, profile, profiles, wishlist, notForMe, shareKey, scrapKey, money, asiaPlan, planSync, ...rest } = s;
  // Exact addresses stay private too: family sees the place name and dates.
  return { ...rest, bookings: (s.bookings || []).map(({ confirmation, link, notes, address, ...b }) => b) };
}
const newShareKey = () => toB64url(crypto.getRandomValues(new Uint8Array(32)));
const shareCryptoKey = (k) => crypto.subtle.importKey('raw', fromB64url(k), 'AES-GCM', false, ['encrypt', 'decrypt']);

// "Remember on this device": the unlocked key is kept in IndexedDB as a
// non-extractable CryptoKey (its bytes can't be read back out, even by this app).
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('wanderlog', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction('keys', mode).objectStore('keys'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const rememberKey = (key, salt) => idbDo('readwrite', (s) => s.put({ key, salt: toB64(salt) }, 'trip-key')).catch(() => {});
const forgetKey = () => idbDo('readwrite', (s) => s.delete('trip-key')).catch(() => {});
const rememberedKey = () => idbDo('readonly', (s) => s.get('trip-key')).catch(() => null);

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      // An encrypted trip stays sealed until it's unlocked (see unlockWith).
      if (isSealed(data)) {
        vault.salt = fromB64(data.salt);
        vault.iter = data.iter;
        vault.box = data;
        return defaultState();
      }
      return migrate(data);
    }
  } catch (e) {
    console.warn('Could not read saved data', e);
  }
  return defaultState();
}

// A family "view only" link carries ?view=<token>. That mode never reads or
// writes this browser's saved trip.
// Installed on a home screen, the app opens its main page, not the link that was
// sent. So the family link is remembered on that device, and the main page goes
// back to it when the device has no trip and no account of its own.
const FAMILY_KEY = 'openatlas-family-link';
(() => {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('view')) {
      if (/[#&]k=/.test(location.hash)) localStorage.setItem(FAMILY_KEY, location.href);
      return;
    }
    const saved = localStorage.getItem(FAMILY_KEY);
    const ownTrip = localStorage.getItem('wanderlog-v1') || Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k));
    if (saved && !ownTrip && new URL(saved).origin === location.origin) location.replace(saved);
  } catch { /* storage unavailable */ }
})();
const viewToken = new URLSearchParams(location.search).get('view');
const readOnly = !!viewToken;
// An encrypted trip's family link carries its key after '#': ?view=…#k=…
const shareKeyFromUrl = readOnly ? new URLSearchParams(location.hash.slice(1)).get('k') : null;
// The scrapbook's key travels in the family link too ("&s=…"), never through the database.
const scrapKeyFromUrl = readOnly ? new URLSearchParams(location.hash.slice(1)).get('s') : null;

let state = readOnly ? defaultState() : load();
let filter = 'all';

let localWrites = 0;
function saveLocal() {
  if (readOnly || isLocked()) return; // never overwrite a sealed trip with a placeholder
  const seq = ++localWrites;
  const write = (value) => {
    if (seq !== localWrites) return; // a newer save already happened
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch (e) { console.warn('Could not save', e); }
  };
  if (vault.key) sealTrip(state).then(write).catch((e) => console.warn('Could not encrypt', e));
  else write(state);
}

// Every edit goes through here: save on this device, then upload if signed in.
function save() {
  saveLocal();
  queueUpload();
}

// "Ideas" are places you're considering that don't have dates yet.
const isIdea = (s) => s.status === 'idea';
const sortedStops = () =>
  state.stops.filter((s) => !isIdea(s)).sort((a, b) => a.arrive.localeCompare(b.arrive));
const ideaStops = () =>
  state.stops.filter(isIdea).sort((a, b) => a.name.localeCompare(b.name));

function stopStatus(stop) {
  const t = toISO(today());
  if (t < stop.arrive) return 'upcoming';
  if (t >= stop.depart) return 'past';
  return 'current';
}

// ---------- map ----------

// minZoom 2 keeps the world from repeating side by side.
const map = L.map('map', { worldCopyJump: true, minZoom: 2 }).setView([40, 50], 3);
// Esri street tiles need no API key. If they fail to load, fall back to OpenStreetMap.
// A quiet gray basemap (light or dark to match the device) so the colored
// route and pins stand out; place names come from a separate label layer.
const canvas = 'Dark'; // the app is always dark
const esriUrl = (layer) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_${canvas}_Gray_${layer}/MapServer/tile/{z}/{y}/{x}`;
const esriTiles = L.tileLayer(esriUrl('Base'), {
  attribution: 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
  maxNativeZoom: 16, maxZoom: 18, crossOrigin: true, // CORS tiles can be cached for offline use
}).addTo(map);
const esriLabels = L.tileLayer(esriUrl('Reference'), { maxNativeZoom: 16, maxZoom: 18, crossOrigin: true }).addTo(map);

let tileErrors = 0;
esriTiles.on('tileerror', () => {
  if (++tileErrors !== 5) return;
  map.removeLayer(esriTiles);
  map.removeLayer(esriLabels);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 18, crossOrigin: true,
  }).addTo(map);
});

const markerLayer = L.layerGroup().addTo(map);
const markersById = {};

map.on('click', async (e) => {
  if (readOnly) return;
  const latlng = e.latlng.wrap();
  openStopDialog(null, { lat: latlng.lat, lng: latlng.lng });
  reverseGeocode(latlng.lat, latlng.lng);
});

const pinIcon = (cls, label) => {
  // Wider pill for combined labels like "2·5".
  const width = String(label).startsWith('<svg') ? 26 : Math.max(26, 16 + String(label).length * 7);
  return L.divIcon({
    className: '',
    html: `<div class="pin ${cls}">${label}</div>`,
    iconSize: [width, 26],
    iconAnchor: [width / 2, 13],
  });
};

// Draw one leg of the route. Legs that are shorter going across the
// Pacific (e.g. Asia -> North America) are split at the date line.
function drawLeg(a, b, style) {
  const d = b.lng - a.lng;
  if (Math.abs(d) <= 180) {
    L.polyline([[a.lat, a.lng], [b.lat, b.lng]], style).addTo(routeLayer);
    return;
  }
  const edge = d > 0 ? -180 : 180;
  const bLng = b.lng + (d > 0 ? -360 : 360);
  const t = (edge - a.lng) / (bLng - a.lng);
  const lat = a.lat + t * (b.lat - a.lat);
  L.polyline([[a.lat, a.lng], [lat, edge]], style).addTo(routeLayer);
  L.polyline([[lat, -edge], [b.lat, b.lng]], style).addTo(routeLayer);
}

function popupHTML(s) {
  const when = isIdea(s) ? 'Idea — no dates yet' : `${fmtDate(s.arrive)} → ${fmtDate(s.depart)}`;
  return `<div class="popup-stop">
    ${flagFor(s)}<strong>${escapeHTML(s.name)}</strong>, ${escapeHTML(s.country)}<br/>
    ${when}${s.status === 'tentative' ? ' · tentative' : ''}
    ${s.notes ? `<p style="margin:6px 0 0">${escapeHTML(s.notes)}</p>` : ''}</div>`;
}

// Zoomed out (below this), stops merge into one bubble per country.
const COUNTRY_ZOOM = 5;
const routeLayer = L.layerGroup().addTo(map);
function renderMap(fit = false) {
  renderMarkers();
  renderRoute();
  if (fit) {
    userMovedMap = false;
    fitToTrip();
  }
}
map.on('zoomend', () => renderMarkers());

function renderMarkers() {
  markerLayer.clearLayers();
  const stops = sortedStops();
  const ideas = ideaStops();
  const home = state.trip.home;

  if (map.getZoom() < COUNTRY_ZOOM && stops.length) {
    const byCountry = new Map();
    stops.forEach((s, i) => {
      const k = (s.country || s.name).toLowerCase();
      if (!byCountry.has(k)) byCountry.set(k, []);
      byCountry.get(k).push({ s, n: i + 1 });
    });
    const placed = [];
    // Longest stays get their name first; crowded neighbours become dots.
    const nightsIn = (g) => g.reduce((n, { s }) => n + Math.max(0, daysBetween(s.arrive, s.depart)), 0);
    [...byCountry.values()].sort((a, b) => nightsIn(b) - nightsIn(a)).forEach((group) => {
      let lat = group.reduce((a, { s }) => a + s.lat, 0) / group.length;
      let lng = group.reduce((a, { s }) => a + s.lng, 0) / group.length;
      // Where labels would overlap, show a small dot instead (name on hover).
      const pt = map.latLngToContainerPoint([lat, lng]);
      const crowded = placed.some((q) => Math.abs(q.x - pt.x) < 90 && Math.abs(q.y - pt.y) < 30);
      if (!crowded) placed.push(pt);
      const first = group[0].s;
      const current = group.some(({ s }) => stopStatus(s) === 'current');
      const name = escapeHTML(first.country || first.name);
      const count = group.length;
      const html = crowded
        ? `<div class="pin country dot ${first.continent}${current ? ' current' : ''}"></div>`
        : `<div class="pin country ${first.continent}${current ? ' current' : ''}">${name}${count > 1 ? ` <b>${count}</b>` : ''}</div>`;
      const m = L.marker([lat, lng], { icon: L.divIcon({ className: '', html, iconSize: null }), riseOnHover: true })
        .addTo(markerLayer);
      if (crowded) m.bindTooltip(`${name}<br><span>${fmtDate(first.arrive)} – ${fmtDate(group.at(-1).s.depart)}</span>`, { direction: 'top', offset: [0, -10], className: 'country-tip' });
      m.on('click', () => {
        userMovedMap = true;
        const pts = group.map(({ s }) => [s.lat, s.lng]);
        if (pts.length > 1) map.flyToBounds(pts, { padding: [60, 60], maxZoom: 8, duration: 0.8 });
        else map.flyTo(pts[0], 7, { duration: 0.8 });
        highlight(first.id);
      });
      group.forEach(({ s }) => { markersById[s.id] = m; });
    });
    ideas.forEach((s) => {
      const m = L.marker([s.lat, s.lng], { icon: pinIcon(`${s.continent} idea`, '?') }).addTo(markerLayer).bindPopup(popupHTML(s));
      markersById[s.id] = m;
    });
    if (home) {
      L.marker([home.lat, home.lng], { icon: pinIcon('home', icon('stay')) }).addTo(markerLayer).bindPopup(`<strong>Home</strong> · ${escapeHTML(home.name)}`);
    }
    return;
  }

  // Stops at the same place (e.g. Madrid twice) share one pin labelled "2·5".
  const groups = new Map();
  stops.forEach((s, i) => {
    const key = `${s.lat.toFixed(3)},${s.lng.toFixed(3)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ s, n: i + 1 });
  });
  groups.forEach((group) => {
    const first = group[0].s;
    const statuses = group.map(({ s }) => stopStatus(s));
    const cls = [
      first.continent,
      statuses.includes('current') ? 'current' : statuses[0],
      group.every(({ s }) => s.status === 'booked') ? 'booked' : 'tentative',
    ].join(' ');
    const m = L.marker([first.lat, first.lng], { icon: pinIcon(cls, group.map((g) => g.n).join('·')) })
      .addTo(markerLayer)
      .bindPopup(group.map(({ s }) => popupHTML(s)).join(''));
    m.on('click', () => highlight(first.id));
    group.forEach(({ s }) => { markersById[s.id] = m; });
  });

  ideas.forEach((s) => {
    const m = L.marker([s.lat, s.lng], { icon: pinIcon(`${s.continent} idea`, '?') })
      .addTo(markerLayer).bindPopup(popupHTML(s));
    m.on('click', () => highlight(s.id));
    markersById[s.id] = m;
  });

  if (home) {
    L.marker([home.lat, home.lng], { icon: pinIcon('home', icon('stay')) })
      .addTo(markerLayer).bindPopup(`<strong>Home</strong> · ${escapeHTML(home.name)}`);
  }
}

function renderRoute() {
  routeLayer.clearLayers();
  const stops = sortedStops();
  const home = state.trip.home;
  // Route: home -> stops -> home. Solid where you've been, dashed for what's ahead.
  const route = home && stops.length ? [home, ...stops, home] : stops;
  const offset = route === stops ? 0 : 1;
  const lastDone = stops.findLastIndex((s) => stopStatus(s) !== 'upcoming');
  const tripOver = toISO(today()) >= state.trip.end;
  const doneLegs = tripOver ? route.length : lastDone + offset;
  for (let i = 0; i < route.length - 1; i++) {
    drawLeg(route[i], route[i + 1], i < doneLegs
      ? { color: '#4fae86', weight: 3 }
      : { color: '#8fa39a', weight: 2, dashArray: '6 8' });
  }
}

// Zoom the map to show the whole trip. Until the user pans or zooms it
// themselves, refit whenever the map's size changes (page still laying
// out, window resized, phone rotated) so it never stays zoomed out.
let userMovedMap = false;
function fitToTrip() {
  const all = [...sortedStops(), ...ideaStops()];
  if (!all.length) return;
  map.invalidateSize();
  map.fitBounds(all.map((s) => [s.lat, s.lng]), { padding: [40, 40], maxZoom: 6 });
}
['mousedown', 'wheel', 'touchstart', 'keydown'].forEach((type) =>
  map.getContainer().addEventListener(type, () => { userMovedMap = true; }, { passive: true }));
new ResizeObserver(() => {
  map.invalidateSize();
  if (!userMovedMap) fitToTrip();
}).observe(map.getContainer());

// Scroll the Trip list to a city and flash it.
function highlight(id) {
  const el = document.querySelector(`#trip-legs [data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1500);
}

// ---------- header, progress, stats ----------

// The Home hero is drawn by renderHome (see the Home section).
function renderHeader() {
  document.title = `${state.trip.name} · Open Atlas`;
}

// ---------- Trip: the atlas, the legs and the day-by-day list ----------

let tripFocus = null;     // 'trip' or a leg name; starts on the leg you're on
let tripTab = 'legs';     // 'legs' or 'days'
let streetMap = false;    // showing the street map instead of the atlas
const legOpen = new Map(); // leg name -> open or not (the leg you're on starts open)

const nightsText = (s) => plural(Math.max(0, daysBetween(s.arrive, s.depart)), 'night');
const shortRange = (a, b) => {
  const A = parseDate(a); const B = parseDate(b);
  const sameMonth = A.getMonth() === B.getMonth();
  return `${fmtDate(a)} – ${sameMonth ? B.getDate() : fmtDate(b)}`;
};

function transportGlyph(mode = '') {
  const m = mode.toLowerCase();
  return m.includes('train') || m.includes('rail') ? icon('train')
    : m.includes('bus') ? icon('bus') : m.includes('ferry') || m.includes('boat') ? icon('ferry')
    : m.includes('car') ? icon('car') : icon('plane');
}

function renderList() {
  const stops = sortedStops();
  const ideas = ideaStops();
  const legs = tripLegs();
  const t = toISO(today());
  $('#empty').hidden = stops.length + ideas.length > 0;
  const countries = new Set(stops.map((x) => x.country.trim().toLowerCase()));
  $('#trip-sub').textContent = stops.length
    ? `${fmtDate(state.trip.start)} – ${fmtDate(state.trip.end)} · ${plural(stops.length, 'city').replace('citys', 'cities')} · ${countries.size} ${countries.size === 1 ? 'country' : 'countries'}`
    : '';

  // Map view buttons: Whole trip, then one per leg.
  if (tripFocus === null && homePhase() === 'during') {
    const t0 = toISO(today());
    tripFocus = (stops.find((x) => stopStatus(x) === 'current') || stops.find((x) => x.arrive > t0))?.leg ?? 'trip';
  }
  if (tripFocus !== 'trip' && !legs.some((l) => l.name === tripFocus)) tripFocus = 'trip';
  $('#trip-focus').innerHTML = [['trip', 'Whole trip'], ...legs.map((l, i) => [l.name, legs.length > 1 ? `Leg ${i + 1}` : l.title])]
    .map(([v, label]) => `<button type="button" class="chip${tripFocus === v ? ' active' : ''}" data-focus="${escapeHTML(v)}">${escapeHTML(label)}</button>`).join('');
  $('#trip-focus').querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => {
    tripFocus = c.dataset.focus;
    renderList();
  }));
  drawTripMap();

  // ----- Legs -----
  const legsEl = $('#trip-legs');
  legsEl.innerHTML = '';
  let stopNumber = 1;
  legs.forEach((l, i) => {
    const now = l.start <= t && t < l.end;
    const done = l.end <= t;
    const lc = new Set(l.stops.map((x) => x.country.trim().toLowerCase())).size;
    const sec = document.createElement('section');
    const firstUpcoming = !legs.some((x) => x.start <= t && t < x.end) && legs.find((x) => x.end > t) === l;
    const open = legOpen.get(l.name) ?? (now || firstUpcoming);
    sec.className = `leg-block${now ? ' now' : ''}${done ? ' done' : ''}${open ? '' : ' shut'}`;
    sec.innerHTML = `
      <p class="eyebrow">${legs.length > 1 ? `Leg ${i + 1}` : 'Your trip'}${now ? ' · Now' : done ? ' · Done' : ''}</p>
      <h3 class="leg-title serif">${escapeHTML(l.title)}</h3>
      <p class="muted leg-meta">${shortRange(l.start, l.end)} · ${lc} ${lc === 1 ? 'country' : 'countries'} · ${plural(daysBetween(l.start, l.end), 'night')}</p>
      <div class="leg-strip">${l.stops.slice(0, 4).map((x) => `<button type="button" class="strip-photo photo" data-id="${x.id}" aria-label="${escapeHTML(x.name)}"><img alt="" /></button>`).join('')}</div>
      <ol class="city-list"></ol>
      <button type="button" class="leg-toggle link">${open ? 'Hide cities' : `Show ${plural(l.stops.length, 'city').replace('citys', 'cities')}`}</button>`;
    sec.querySelector('.leg-toggle').addEventListener('click', () => { legOpen.set(l.name, !open); renderList(); });
    const ol = sec.querySelector('.city-list');
    const rows = stopRows(l.stops);
    rows.forEach((r, j) => {
      const first = r.stops[0];
      const prev = j ? rows[j - 1].stops.at(-1) : null;
      if (prev) ol.appendChild(hopRow(prev, first));
      const st = r.stops.some((x) => stopStatus(x) === 'current') ? 'current' : stopStatus(r.stops.at(-1)) === 'past' ? 'past' : stopStatus(first);
      const li = document.createElement('li');
      li.className = `city-card ${st}${r.group ? ' country-row' : ''}`;
      li.dataset.id = first.id;
      const from = first.arrive, to = r.stops.at(-1).depart;
      const nights = r.group ? plural(daysBetween(from, to), 'night') : nightsText(first);
      const sub = r.group
        ? `${shortRange(from, to)} · ${nights}<br>Ideas: ${r.stops.map((x) => escapeHTML(x.name)).join(', ')}`
        : `${escapeHTML(first.country)} · ${shortRange(from, to)} · ${nights}`;
      li.innerHTML = `<span class="stop-num">${stopNumber++}</span><span class="thumb photo"><img alt="" /></span>
        <span class="city-body"><span class="city-title">${escapeHTML(r.group ? first.country : first.name)}</span>
        <span class="muted">${sub}</span></span>
        ${st === 'current' ? '<span class="now-pill">Now</span>' : r.group ? '<span class="soft-pill">Not final</span>' : first.status === 'tentative' ? '<span class="soft-pill">Tentative</span>' : ''}`;
      li.addEventListener('click', () => showStop(first.id));
      ol.appendChild(li);
    });
    // The hop into the next leg.
    const nextLegFirst = legs[i + 1]?.stops[0];
    if (nextLegFirst) ol.appendChild(hopRow(l.stops.at(-1), nextLegFirst));
    legsEl.appendChild(sec);
    sec.querySelectorAll('.strip-photo, .city-card').forEach((el) => {
      const x = state.stops.find((y) => y.id === el.dataset.id);
      Atlas.setPhoto(el.querySelector('img'), x, 330);
    });
    sec.querySelectorAll('.strip-photo').forEach((el) => el.addEventListener('click', () => showStop(el.dataset.id)));
  });

  if (ideas.length) {
    const sec = document.createElement('section');
    sec.className = 'leg-block ideas';
    sec.innerHTML = `<p class="eyebrow">Ideas · not scheduled yet</p><ol class="city-list"></ol>`;
    ideas.forEach((x) => {
      const li = document.createElement('li');
      li.className = 'city-card idea';
      li.dataset.id = x.id;
      li.innerHTML = `<span class="city-body"><span class="city-title">${escapeHTML(x.name)}</span><span class="muted">${escapeHTML(x.country)} · no dates yet</span></span>`;
      li.addEventListener('click', () => showStop(x.id));
      sec.querySelector('ol').appendChild(li);
    });
    legsEl.appendChild(sec);
  }

  renderDays();
  $('#trip-legs').hidden = tripTab !== 'legs';
  $('#trip-days').hidden = tripTab !== 'days';
  $('#tab-legs').classList.toggle('active', tripTab === 'legs');
  $('#tab-days').classList.toggle('active', tripTab === 'days');
  $('#tab-legs').setAttribute('aria-selected', String(tripTab === 'legs'));
  $('#tab-days').setAttribute('aria-selected', String(tripTab === 'days'));
}

// Rows for the stop list. Until a stretch is booked, back-to-back stops in the
// same country show as one country row (the cities are still ideas).
function stopRows(stops) {
  const firm = (x) => x.status === 'booked' || bookingsForStop(x).length > 0;
  const rows = [];
  stops.forEach((x) => {
    const last = rows.at(-1);
    if (last && !firm(x) && !last.stops.some(firm) && last.stops[0].country.trim().toLowerCase() === x.country.trim().toLowerCase()) {
      last.stops.push(x);
      last.group = true;
    } else rows.push({ stops: [x], group: false });
  });
  return rows;
}

// The travel between two cities: how, how far, and whether it's booked.
function hopRow(a, b) {
  const li = document.createElement('li');
  const travel = bookingsForStop(b).find((x) => !['stay', 'activity'].includes(x.type));
  const booked = !!travel || b.status === 'booked';
  const mode = noEmoji(b.transport) || 'Travel';
  const km = Math.round(haversine(a, b)).toLocaleString();
  li.className = `hop ${booked ? 'booked' : 'open'}`;
  li.innerHTML = `<span class="hop-icon">${transportGlyph(mode)}</span>
    <span class="hop-text">${escapeHTML(mode)} · ${km} km</span>
    <span class="hop-state">${booked ? 'Booked' : 'Not booked'}</span>`;
  if (travel) { li.classList.add('clickable'); li.addEventListener('click', () => showBooking(travel.id)); }
  return li;
}

// Day by day: every day of the trip as a row, grouped by month and week.
function renderDays() {
  const el = $('#trip-days');
  const stops = sortedStops();
  if (!stops.length) { el.innerHTML = ''; return; }
  const t = toISO(today());
  const nights = nightMap();
  const rows = [];
  let lastGroup = '';
  const first = state.trip.start < stops[0].arrive ? state.trip.start : stops[0].arrive;
  const last = stops.at(-1).depart > state.trip.end ? stops.at(-1).depart : state.trip.end;
  for (let d = parseDate(first); toISO(d) <= last; d = addDays(d, 1)) {
    const day = toISO(d);
    const sleep = nights.get(day);
    const arriving = stops.find((x) => x.arrive === day);
    const leaving = stops.find((x) => x.depart === day);
    if (!sleep && !arriving && !leaving) continue;
    const group = `Week of ${fmtDate(toISO(addDays(d, -d.getDay())))}`;
    if (group !== lastGroup) { rows.push(`<li class="day-group">${group}</li>`); lastGroup = group; }
    let title; let sub = '';
    if (arriving && leaving && arriving !== leaving) {
      const travel = bookingsForStop(arriving).find((x) => !['stay', 'activity'].includes(x.type));
      const booked = !!travel || arriving.status === 'booked';
      title = `${noEmoji(arriving.transport) || 'Travel'} to ${escapeHTML(arriving.name)}`;
      sub = `${travel ? `${escapeHTML(travel.title)} · ` : ''}<span class="${booked ? 'st booked' : 'st open'}">${booked ? 'Booked' : 'Not booked'}</span>`;
    } else {
      const s = sleep || arriving || leaving;
      title = escapeHTML(s.name);
      const n = daysBetween(s.arrive, day) + 1;
      const total = Math.max(1, daysBetween(s.arrive, s.depart));
      sub = leaving && !sleep ? 'Heading home' : `Day ${n} of ${total}`;
    }
    const id = (sleep || arriving || leaving).id;
    rows.push(`<li class="day-row${day === t ? ' today' : ''}${day < t ? ' past' : ''}" data-id="${id}" data-day="${day}">
      <span class="dow">${d.toLocaleDateString(undefined, { weekday: 'short' })}<b>${d.getDate()}</b></span>
      <span class="day-body"><span class="day-title">${title}</span><span class="muted">${sub}</span></span>
      ${day === t ? '<span class="now-pill">Today</span>' : ''}</li>`);
  }
  el.innerHTML = `<ol class="day-list">${rows.join('')}</ol>`;
  el.querySelectorAll('.day-row').forEach((r) => r.addEventListener('click', () => showStop(r.dataset.id)));
}

$('#tab-legs').addEventListener('click', () => { tripTab = 'legs'; renderList(); });
$('#tab-days').addEventListener('click', () => {
  tripTab = 'days';
  renderList();
  $('#trip-days .today')?.scrollIntoView({ block: 'center' });
});

function drawTripMap() {
  if ($('#view-trip').hidden || streetMap) return;
  Atlas.draw($('#trip-atlas'), { focus: tripFocus, onCity: showStop });
}
let tripMapW = 0;
new ResizeObserver(([e]) => {
  const w = Math.round(e.contentRect.width);
  if (w && w !== tripMapW) { tripMapW = w; drawTripMap(); }
}).observe($('#trip-atlas'));

// The street map: the old zoomable map, for looking closely or tapping to add a stop.
function setStreetMap(on, focusStop) {
  streetMap = on;
  $('#map').hidden = !on;
  $('#trip-atlas').hidden = on;
  $('#trip-focus').hidden = on;
  $('#btn-street').textContent = on ? 'Atlas' : 'Street map';
  if (on) {
    requestAnimationFrame(() => {
      map.invalidateSize();
      if (focusStop) { userMovedMap = true; map.setView([focusStop.lat, focusStop.lng], 11); }
      else fitToTrip();
    });
  } else drawTripMap();
}
$('#btn-street').addEventListener('click', () => setStreetMap(!streetMap));

function render(fit = false) {
  renderHeader();
  renderList();
  renderBookings();
  renderTodos();
  renderHome();
  renderProfile();
  renderBudget();
  if (!$('#view-planner').hidden) renderPlanner();
  renderCryptoStatus();
  if (!$('#view-discover').hidden) renderDiscover();
  renderMap(fit);
}

// ---------- bookings: flights, trains, stays & confirmations ----------

const BOOKING_TYPES = {
  flight: { icon: 'plane', start: 'Departs', end: 'Arrives' },
  train: { icon: 'train', start: 'Departs', end: 'Arrives' },
  bus: { icon: 'bus', start: 'Departs', end: 'Arrives' },
  ferry: { icon: 'ferry', start: 'Departs', end: 'Arrives' },
  stay: { icon: 'stay', start: 'Check-in', end: 'Check-out' },
  activity: { icon: 'ticket', start: 'Starts', end: 'Ends' },
};
const bookingIcon = (b) => icon(BOOKING_TYPES[b.type]?.icon ?? 'ticket');

// Booking times are stored as typed ("2027-01-06T17:30"), in the local time
// of the place, and shown the same way.
function nowLocal() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function fmtDateTime(s) {
  if (!s) return '';
  const d = new Date(s);
  return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ` +
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
const sortedBookings = () => [...state.bookings].sort((a, b) => a.start.localeCompare(b.start));
const bookingsForStop = (s) => sortedBookings().filter((b) => b.stopId === s.id);

function bookingChips(s) {
  const list = bookingsForStop(s);
  if (!list.length) return '';
  return `<div class="booking-chips">${list.map((b) =>
    `<button type="button" class="bchip" data-booking="${b.id}">${bookingIcon(b)} ${escapeHTML(b.title)}</button>`
  ).join('')}</div>`;
}

// Pick the stop a booking belongs to: transport goes with the stop you arrive
// at (overnight flights land the next day); stays and activities with the
// stop whose dates include them.
function autoStopId(type, start, end) {
  const transport = !['stay', 'activity'].includes(type);
  const day = ((transport && end) || start).slice(0, 10);
  const stops = sortedStops();
  const match = (transport && stops.find((s) => s.arrive === day)) ||
    stops.find((s) => s.arrive <= day && day < s.depart);
  return match?.id ?? '';
}

function bookingItem(b) {
  const stop = state.stops.find((s) => s.id === b.stopId);
  const link = /^https?:\/\//i.test(b.link || '') ? b.link : '';
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address || '')}`;
  const li = document.createElement('li');
  li.className = `booking${(b.end || b.start) < nowLocal() ? ' past' : ''}`;
  li.dataset.id = b.id;
  li.innerHTML = `
    <div class="b-icon">${bookingIcon(b)}</div>
    <div>
      <div class="title">${escapeHTML(b.title)}</div>
      <div class="meta">${fmtDateTime(b.start)}${b.end ? ` → ${fmtDateTime(b.end)}` : ''}</div>
      ${b.provider || b.confirmation ? `<div class="meta">
        ${escapeHTML(b.provider || '')}${b.provider && b.confirmation ? ' · ' : ''}
        ${b.confirmation ? `Conf. <span class="conf">${escapeHTML(b.confirmation)}</span>
          <button type="button" class="copy">Copy</button>` : ''}
      </div>` : ''}
      ${b.details ? `<div class="notes">${escapeHTML(b.details)}</div>` : ''}
      ${b.address ? `<div class="notes"><a href="${mapsUrl}" target="_blank" rel="noopener noreferrer">${icon('pin')} ${escapeHTML(b.address)}</a></div>` : ''}
      ${link ? `<div class="notes"><a href="${escapeHTML(link)}" target="_blank" rel="noopener noreferrer">Open booking ↗</a></div>` : ''}
      ${b.notes ? `<div class="notes">${escapeHTML(b.notes)}</div>` : ''}
      ${stop ? `<div class="meta">For: ${escapeHTML(stop.name)}</div>` : ''}
    </div>`;
  li.querySelector('.copy')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(b.confirmation);
      e.target.textContent = 'Copied!';
      setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
    } catch { /* clipboard blocked: the number is visible to copy by hand */ }
  });
  li.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => e.stopPropagation()));
  li.addEventListener('click', () => openBookingDialog(b));
  return li;
}

function renderBookings() {
  const list = $('#booking-list');
  list.innerHTML = '';
  const all = sortedBookings();
  $('#bookings-empty').hidden = all.length > 0;
  const now = nowLocal();
  const upcoming = all.filter((b) => (b.end || b.start) >= now);
  const past = all.filter((b) => (b.end || b.start) < now);
  const head = (text) => {
    const li = document.createElement('li');
    li.className = 'section-head';
    li.textContent = text;
    list.appendChild(li);
  };
  if (upcoming.length) head(`Upcoming (${upcoming.length})`);
  upcoming.forEach((b) => list.appendChild(bookingItem(b)));
  if (past.length) head(`Past (${past.length})`);
  past.forEach((b) => list.appendChild(bookingItem(b)));
}

// ---------- views: Home · Trip · Bookings · To-dos · Profile ----------

const VIEWS = ['home', 'trip', 'discover', 'scrapbook', 'bookings', 'budget', 'todos', 'profile', 'planner'];
const PRIVATE_VIEWS = ['discover', 'budget', 'todos', 'profile', 'planner']; // not shown on the family link

function showView(name) {
  if (!VIEWS.includes(name) || (readOnly && PRIVATE_VIEWS.includes(name))) name = 'home';
  VIEWS.forEach((v) => { $(`#view-${v}`).hidden = v !== name; });
  // Bookings, Profile and the planner live in the You menu; the planner sits under Trip.
  const navName = name === 'planner' ? 'trip' : name;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === navName));
  window.scrollTo({ top: 0 });
  if (name === 'discover') openDiscover();
  if (name === 'budget') refreshRates();
  if (name === 'planner') renderPlanner();
  if (name === 'scrapbook' && typeof renderScrapbook === 'function') renderScrapbook();
  if (name === 'home') drawHomeMap();
  if (name === 'trip') drawTripMap();
}
// The URL hash remembers the tab (#trip, #todos, …) so back/forward and refresh work.
function goTo(name) {
  const keys = [shareKeyFromUrl && `k=${shareKeyFromUrl}`, scrapKeyFromUrl && `s=${scrapKeyFromUrl}`].filter(Boolean);
  const target = keys.length ? [`v=${name}`, ...keys].join('&') : name;
  if (location.hash === `#${target}`) showView(name);
  else location.hash = target;
}
// On a family link the #fragment also holds its key, as "#v=trip&k=…".
function hashView() {
  const h = location.hash.slice(1);
  return h.includes('=') ? new URLSearchParams(h).get('v') || 'home' : h;
}
window.addEventListener('hashchange', () => showView(hashView()));
document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.view)));
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-goto]');
  if (link) goTo(link.dataset.goto);
});

function showBooking(id) {
  goTo('bookings');
  const el = document.querySelector(`#booking-list [data-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1500);
}

// The city popup: photo, dates, how you get there, and what to do next.
const cityDialog = $('#city-dialog');
let cityId = null;
function showStop(id) {
  const s = state.stops.find((x) => x.id === id);
  if (!s) return;
  cityId = id;
  const st = isIdea(s) ? 'idea' : stopStatus(s);
  const n = sortedStops().indexOf(s);
  $('#city-eyebrow').textContent = [s.leg?.split('·')[0].trim(), st === 'current' ? 'Now' : st === 'past' ? 'Been' : st === 'idea' ? 'Idea' : ''].filter(Boolean).join(' · ');
  $('#city-name').textContent = s.name;
  $('#city-when').textContent = isIdea(s) ? `${s.country} · no dates yet` : `${s.country} · ${shortRange(s.arrive, s.depart)} · ${nightsText(s)}`;
  const prev = n > 0 ? sortedStops()[n - 1] : null;
  const travel = bookingsForStop(s).find((x) => !['stay', 'activity'].includes(x.type));
  const stay = bookingsForStop(s).find((x) => x.type === 'stay');
  const facts = [];
  if (prev) facts.push(`<div><span class="k">Getting there</span><span>${escapeHTML(noEmoji(s.transport) || 'Travel')} from ${escapeHTML(prev.name)} · ${travel || s.status === 'booked' ? '<span class="st booked">Booked</span>' : '<span class="st open">Not booked</span>'}</span></div>`);
  if (!readOnly) facts.push(`<div><span class="k">Stay</span><span>${stay ? escapeHTML(stay.title) : '<span class="st open">Not booked</span>'}</span></div>`);
  const saved = wishlistFor(s.id).length;
  if (saved && !readOnly) facts.push(`<div><span class="k">Saved</span><span>${plural(saved, 'place')} to see</span></div>`);
  $('#city-facts').innerHTML = facts.join('');
  $('#city-notes').textContent = s.notes || '';
  $('#city-notes').hidden = !s.notes;
  $('#city-discover').hidden = readOnly;
  Atlas.setPhoto(cityDialog.querySelector('.city-photo img'), s, 960);
  if (!cityDialog.open) cityDialog.showModal();
  if (!$('#view-trip').hidden) highlight(s.id);
}
$('#city-close').addEventListener('click', () => cityDialog.close());
cityDialog.addEventListener('click', (e) => { if (e.target === cityDialog) cityDialog.close(); });
$('#city-edit').addEventListener('click', () => {
  const s = state.stops.find((x) => x.id === cityId);
  cityDialog.close();
  if (s) openStopDialog(s);
});
$('#city-street').addEventListener('click', () => {
  const s = state.stops.find((x) => x.id === cityId);
  cityDialog.close();
  goTo('trip');
  setStreetMap(true, s);
});
$('#city-discover').addEventListener('click', () => {
  cityDialog.close();
  if (typeof openDiscoverFor === 'function') openDiscoverFor(cityId);
  else goTo('discover');
});

// ---------- to-dos: reminders built from the trip, plus your own ----------

// Schengen area: 90 days in any 180 for visitors such as US passport holders.
const SCHENGEN = new Set(['AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IT',
  'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH']);

function schengenStatus() {
  const days = new Set();
  const countries = new Set();
  sortedStops().forEach((s) => {
    if (!SCHENGEN.has(countryCodeOf(s))) return;
    countries.add(s.country);
    for (let d = parseDate(s.arrive); toISO(d) <= s.depart; d = addDays(d, 1)) days.add(toISO(d));
  });
  if (!days.size) return null;
  const sorted = [...days].sort();
  let max = 0;
  let worstEnd = sorted[0];
  for (const end of sorted) {
    const from = toISO(addDays(parseDate(end), -179));
    const count = sorted.filter((d) => d >= from && d <= end).length;
    if (count > max) { max = count; worstEnd = end; }
  }
  return { max, worstEnd, countries: [...countries] };
}

const isTransport = (b) => ['flight', 'train', 'bus', 'ferry'].includes(b.type);
const dayOf = (dt) => (dt || '').slice(0, 10);
const daysBefore = (day, n) => toISO(addDays(parseDate(day), -n));

// How far ahead to book, by kind of trip: [days, why].
const BOOK_AHEAD = {
  long: [70, 'Long-haul flights: book about 10 weeks ahead. Fares to a new continent climb in the last two months.'],
  short: [42, 'Short flights: book about 6 weeks ahead. Prices usually climb in the last month.'],
  train: [28, 'High-speed trains: book about 4 weeks ahead, when the cheapest fares are still left.'],
  bus: [10, 'Buses and ferries: a week or two ahead is plenty, except on holidays.'],
  stay: [28, 'Places to stay: book about 4 weeks ahead, before the good, cheap ones go.'],
};
// What kind of trip a leg is: by the mode you picked and the distance.
function legKind(a, b, fromHome) {
  const mode = noEmoji(b.transport || '').toLowerCase();
  const km = a?.lat != null && b?.lat != null ? kmBetween([a.lat, a.lng], [b.lat, b.lng]) : 0;
  const continents = a?.continent && b?.continent && a.continent !== b.continent;
  if (fromHome || km > 3500 || (continents && km > 1500)) return { word: 'flight', label: 'Flight', days: BOOK_AHEAD.long[0], why: BOOK_AHEAD.long[1] };
  if (/plane|flight/.test(mode) || km > 1000) return { word: 'flight', label: 'Flight', days: BOOK_AHEAD.short[0], why: BOOK_AHEAD.short[1] };
  if (/train/.test(mode)) return { word: 'train', label: 'Train', days: BOOK_AHEAD.train[0], why: BOOK_AHEAD.train[1] };
  if (/bus|ferry|boat|car/.test(mode)) return { word: mode.split(/\s/)[0], label: mode.includes('ferry') || mode.includes('boat') ? 'Ferry' : 'Bus', days: BOOK_AHEAD.bus[0], why: BOOK_AHEAD.bus[1] };
  return { word: 'travel', label: 'Travel', days: BOOK_AHEAD.short[0], why: BOOK_AHEAD.short[1] };
}

// Reminders worked out from the stops and bookings. Ids are stable so
// ticking one off (or dismissing it) is remembered.
function autoTodos() {
  const list = [];
  const add = (key, text, due, extra = {}) => list.push({ id: `auto:${key}`, auto: true, text, due, ...extra });
  const t = toISO(today());
  const stops = sortedStops();
  const bookings = sortedBookings();
  const home = state.trip.home;

  // Before you go
  if (t < state.trip.start) {
    [
      ['passport', 'Check your passport is valid for 6+ months after you get home', 90],
      ['vaccines', 'Check which vaccines you need (CDC travel pages)', 60],
      ['insurance', 'Get travel insurance', 30],
      ['phone', 'Sort out an international phone plan or eSIM', 14],
      ['bank', "Tell your bank and card companies you'll be abroad", 7],
      ['docs', 'Save copies of your passport and bookings where you can reach them offline', 7],
    ].forEach(([key, text, days]) => add(`pre:${key}`, text, daysBefore(state.trip.start, days)));
  }

  // Per country: entry rules (one for the whole Schengen area), a local SIM, cash.
  const seenCountry = new Set();
  let lastCurrency = 'USD';
  stops.forEach((s) => {
    const code = countryCodeOf(s) || s.country;
    const cur = currencyFor(s);
    const newCountry = !seenCountry.has(code);
    seenCountry.add(code);
    if (s.arrive >= t && newCountry) {
      add(`sim:${code}`, `Get a local SIM or eSIM for ${s.country}`, s.arrive, { stopId: s.id, short: 'Get a local SIM or eSIM' });
    }
    if (s.arrive >= t && cur !== 'USD' && cur !== lastCurrency) {
      add(`cash:${cur}:${s.id}`, `Get some ${cur} for ${s.country}`, daysBefore(s.arrive, 1), { stopId: s.id, short: `Get some ${cur}`, hint: 'An ATM on arrival usually beats exchange desks' });
    }
    lastCurrency = cur;
  });

  // Entry rules: one reminder for the Schengen area, one per other country.
  const seen = new Set();
  stops.filter((s) => s.arrive >= t).forEach((s) => {
    const code = countryCodeOf(s) || s.country;
    const key = SCHENGEN.has(code) ? 'schengen' : code;
    if (seen.has(key)) return;
    seen.add(key);
    if (key === 'schengen') {
      add('entry:schengen', 'Check Schengen entry rules (passport, 90-day limit, ETIAS)', daysBefore(s.arrive, 45), {
        hint: 'Official info: travel-europe.europa.eu', stopId: s.id, short: 'Check Schengen entry rules',
      });
    } else {
      add(`entry:${key}`, `Check entry & visa rules for ${s.country}`, daysBefore(s.arrive, 45), {
        hint: 'Visa or e-visa, passport validity, arrival forms', short: `Check entry & visa rules for ${s.country}`,
        stopId: s.id,
      });
    }
  });

  // Getting to each stop, and a place to sleep there.
  stops.filter((s) => s.arrive >= t).forEach((s) => {
    const i = stops.indexOf(s);
    const from = i > 0 ? stops[i - 1].name : home?.name;
    const hasTransport = bookings.some((b) => isTransport(b) && (b.stopId === s.id || dayOf(b.end || b.start) === s.arrive));
    if (!hasTransport && from) {
      const prev = i > 0 ? stops[i - 1] : home;
      const leg = legKind(prev, s, i === 0);
      add(`transport:${s.id}`, `Book ${leg.word} to ${s.name}`, daysBefore(s.arrive, leg.days), {
        hint: `From ${from} · ${fmtDate(s.arrive)}`, stopId: s.id, short: `Book your ${leg.word} from ${from}`,
        book: { kind: leg.label, route: `${from} to ${s.name}`, travel: s.arrive, why: leg.why },
      });
    }
    const nights = daysBetween(s.arrive, s.depart);
    const hasStay = bookings.some((b) => b.type === 'stay' &&
      (b.stopId === s.id || (dayOf(b.start) <= s.arrive && s.arrive < dayOf(b.end || b.start))));
    if (nights > 0 && !hasStay) {
      add(`stay:${s.id}`, `Book a place to stay in ${s.name}`, daysBefore(s.arrive, BOOK_AHEAD.stay[0]), {
        hint: `${nights} night${nights === 1 ? '' : 's'}`, stopId: s.id, short: 'Book a stay',
        book: { kind: 'Stay', route: `A place in ${s.name}`, travel: s.arrive, nights, why: BOOK_AHEAD.stay[1] },
      });
    }
  });

  // Leaving each stop: pack and check out.
  stops.filter((s) => s.depart >= t && daysBetween(s.arrive, s.depart) > 0).forEach((s) => {
    add(`checkout:${s.id}`, `Pack and check out of ${s.name}`, s.depart, { stopId: s.id, short: 'Pack and check out' });
  });

  // Getting home.
  const last = stops.at(-1);
  if (home && last && last.depart >= t &&
      !bookings.some((b) => isTransport(b) && dayOf(b.start) >= last.depart)) {
    add('home', `Book your flight home to ${home.name}`, daysBefore(last.depart, BOOK_AHEAD.long[0]), {
      hint: `From ${last.name} · ${fmtDate(last.depart)}`, stopId: last.id,
      book: { kind: 'Flight', route: `${last.name} to ${home.name}`, travel: last.depart, why: BOOK_AHEAD.long[1] },
    });
  }

  // Booked things: online check-in and missing details.
  bookings.filter((b) => dayOf(b.start) >= t).forEach((b) => {
    if (b.type === 'flight') {
      add(`checkin:${b.id}`, `Check in online: ${b.title}`, daysBefore(dayOf(b.start), 1), {
        hint: 'Online check-in usually opens 24 hours before departure.', bookingId: b.id, stopId: b.stopId,
      });
    }
    const missing = [b.type === 'stay' && !b.address && 'address', !b.confirmation && 'confirmation code'].filter(Boolean);
    if (missing.length) {
      add(`details:${b.id}`, `Add the ${missing.join(' and ')} for ${b.title}`, daysBefore(dayOf(b.start), 14), { bookingId: b.id, stopId: b.stopId });
    }
  });

  return list;
}

// Every to-do, suggested and your own. "Not needed" ones are left out here;
// notNeededTodos() lists them (they still count toward progress).
function allTodos() {
  const marks = state.todoState;
  const auto = autoTodos()
    .filter((x) => marks[x.id] !== 'dismissed')
    .map((x) => ({ ...x, done: marks[x.id] === 'done' }));
  return [...auto, ...state.todos.filter((x) => !x.notNeeded)];
}
function notNeededTodos() {
  return [...autoTodos().filter((x) => state.todoState[x.id] === 'dismissed'), ...state.todos.filter((x) => x.notNeeded)];
}
const byDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
const openTodos = () => allTodos().filter((x) => !x.done).sort(byDue);

function dueInfo(due) {
  if (!due) return { text: '', cls: '' };
  const days = daysBetween(toISO(today()), due);
  if (days < 0) return { text: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, cls: 'overdue' };
  if (days === 0) return { text: 'Due today', cls: 'soon' };
  if (days <= 7) return { text: `Due in ${days} day${days === 1 ? '' : 's'}`, cls: 'soon' };
  return { text: `Due ${fmtDate(due)}`, cls: '' };
}

// One to-do row: a round check, the text (a green spark if Open Atlas
// suggested it), and when it's due. Swipe left (or use the ⋯) for Done or Not needed.
function todoItem(x, { compact = false, grouped = false } = {}) {
  const text = grouped && x.short ? x.short : x.text;
  const due = dueInfo(x.due);
  const li = document.createElement('li');
  li.className = `task ${x.done ? 'done' : due.cls}`;
  const when = !x.due ? '' : due.cls === 'overdue' ? 'Overdue'
    : daysBetween(toISO(today()), x.due) <= 6 && daysBetween(toISO(today()), x.due) >= 0
      ? (x.due === toISO(today()) ? 'Today' : parseDate(x.due).toLocaleDateString(undefined, { weekday: 'short' }))
      : fmtDate(x.due);
  li.innerHTML = `
    <button type="button" class="check" role="checkbox" aria-checked="${x.done}" aria-label="Done" ${readOnly ? 'disabled' : ''}></button>
    <div class="task-body">
      <div class="task-text">${escapeHTML(text)}${x.auto ? '<span class="spark" title="Suggested by Open Atlas">+</span>' : ''}</div>
      ${!compact && x.hint ? `<div class="task-meta">${escapeHTML(x.hint)}</div>` : ''}
    </div>
    <span class="task-when ${due.cls}">${when}</span>
    ${compact || readOnly ? '' : `<button type="button" class="task-more" aria-label="More">⋯</button>
    <div class="task-actions">
      <button type="button" class="act-done">${x.done ? 'Not done' : 'Done'}</button>
      <button type="button" class="act-skip">${x.auto ? 'Not needed' : 'Delete'}</button>
    </div>`}`;
  li.querySelector('.check').addEventListener('click', (e) => { e.stopPropagation(); setTodoDone(x, !x.done); });
  li.querySelector('.act-done')?.addEventListener('click', () => setTodoDone(x, !x.done));
  li.querySelector('.act-skip')?.addEventListener('click', () => removeTodo(x));
  li.querySelector('.task-more')?.addEventListener('click', (e) => { e.stopPropagation(); li.classList.toggle('reveal'); });
  li.querySelector('.task-body').addEventListener('click', () => {
    if (li.classList.contains('reveal')) { li.classList.remove('reveal'); return; }
    if (x.bookingId) showBooking(x.bookingId);
    else if (x.stopId) showStop(x.stopId);
  });
  if (x.bookingId || x.stopId) li.querySelector('.task-body').classList.add('clickable');
  if (!compact && !readOnly) addSwipe(li);
  return li;
}

// Swipe a row left to show Done / Not needed; swipe right to hide them.
function addSwipe(li) {
  let x0 = null; let y0 = 0;
  li.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  li.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = Math.abs(e.changedTouches[0].clientY - y0);
    x0 = null;
    if (dy > 30) return;
    if (dx < -50) {
      document.querySelectorAll('.task.reveal').forEach((r) => r !== li && r.classList.remove('reveal'));
      li.classList.add('reveal');
    } else if (dx > 50) li.classList.remove('reveal');
  });
}

function setTodoDone(x, done) {
  if (x.auto) {
    if (done) state.todoState[x.id] = 'done';
    else delete state.todoState[x.id];
  } else {
    state.todos = state.todos.map((t) => (t.id === x.id ? { ...t, done } : t));
  }
  save();
  render();
}

// Suggested: mark Not needed (it still counts as handled). Your own: delete.
function removeTodo(x) {
  if (x.auto) state.todoState[x.id] = 'dismissed';
  else state.todos = state.todos.filter((t) => t.id !== x.id);
  save();
  render();
}
function restoreTodo(x) {
  if (x.auto) delete state.todoState[x.id];
  save();
  render();
}

// + Add: text, an optional city and an optional date.
const todoDialog = $('#todo-dialog');
$('#btn-todo-add').addEventListener('click', () => {
  const t = toISO(today());
  const stops = sortedStops();
  const here = stops.find((s) => stopStatus(s) === 'current');
  $('#todo-form').elements.stop.innerHTML = '<option value="">No city (anytime)</option>' + stops
    .filter((s) => s.depart >= t)
    .map((s) => `<option value="${s.id}"${s === here ? ' selected' : ''}>${escapeHTML(s.name)} · ${fmtDate(s.arrive)}</option>`).join('');
  todoDialog.showModal();
  $('#todo-form').elements.text.focus();
});
$('#todo-cancel').addEventListener('click', () => todoDialog.close());
$('#todo-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const text = f.text.value.trim();
  if (!text) return;
  state.todos.push({ id: uid(), text, due: f.due.value, stopId: f.stop.value || undefined, done: false });
  e.target.reset();
  todoDialog.close();
  save();
  render();
});

const openTodoGroups = new Set(); // groups whose done items are unfolded
let showLaterTodos = false;

let bookSoonAll = false;
function renderBookSoon(soon, next, t) {
  const el = $('#book-soon');
  el.hidden = !soon.length && !next;
  if (el.hidden) return;
  const stopName = (x) => { const st = state.stops.find((y) => y.id === x.stopId); return st ? (st.country && st.country !== st.name ? st.country : st.name) : ''; };
  el.innerHTML = `<div class="bs-head"><h2 class="serif">Book soon</h2><span class="muted">Any city, by date</span></div>
    <p class="muted bs-note">${soon.length ? 'Bookings that get pricier or sell out if you wait.' : 'Nothing to book in the next three weeks.'}</p>
    <ul class="bs-list"></ul>
    ${soon.length > 5 ? `<button type="button" class="link bs-more">${bookSoonAll ? 'Show fewer' : `Show all ${soon.length}`}</button>` : ''}
    ${next ? `<div class="bs-next"><span>Next up: <b>${escapeHTML(next.book.kind)} · ${escapeHTML(next.book.route)}</b></span><span>book by ${fmtDate(next.due)}</span></div>` : ''}`;
  const ul = el.querySelector('.bs-list');
  el.querySelector('.bs-more')?.addEventListener('click', () => { bookSoonAll = !bookSoonAll; renderTodos(); });
  (bookSoonAll ? soon : soon.slice(0, 5)).forEach((x) => {
    const d = daysBetween(t, x.due);
    const li = document.createElement('li');
    li.className = 'bs-item';
    li.innerHTML = `<button type="button" class="check" role="checkbox" aria-checked="false" aria-label="Done" ${readOnly ? 'disabled' : ''}></button>
      <div class="bs-body"><div><span class="bs-tag">${escapeHTML(x.book.kind)}</span>${escapeHTML(x.book.route)}</div>
        <div class="muted bs-meta">${escapeHTML([stopName(x), x.book.nights ? `${plural(x.book.nights, 'night')} from ${fmtDate(x.book.travel)}` : `travel ${fmtDate(x.book.travel)}`].filter(Boolean).join(' · '))}</div>
        <div class="bs-why" hidden>${escapeHTML(x.book.why)}</div></div>
      <span class="bs-due ${d <= 0 ? 'late' : d <= 7 ? 'soon' : ''}">${d < 0 ? 'Overdue' : d === 0 ? 'Book today' : `by ${fmtDate(x.due)}`}</span>`;
    li.querySelector('.check').addEventListener('click', () => setTodoDone(x, true));
    li.querySelector('.bs-body').addEventListener('click', () => { const w = li.querySelector('.bs-why'); w.hidden = !w.hidden; });
    ul.appendChild(li);
  });
}

function renderTodos() {
  const t = toISO(today());
  const all = allTodos();
  const skipped = notNeededTodos();
  const open = all.filter((x) => !x.done);
  const done = all.filter((x) => x.done);
  const total = all.length + skipped.length;
  const pct = total ? Math.round(((done.length + skipped.length) / total) * 100) : 100;

  // Header: ring and counts.
  $('#todo-ring').innerHTML = `${ring(pct / 100)}<span>${pct}%</span>`;
  $('#todo-stats').textContent = `${open.length} left · ${done.length} done · ${skipped.length} not needed`;

  // Book soon: bookings from any city that are due within three weeks (or late).
  const soonEnd = toISO(addDays(parseDate(t), 21));
  const bookable = open.filter((x) => x.book && x.due).sort(byDue);
  const soon = bookable.filter((x) => x.due <= soonEnd);
  const soonIds = new Set(soon.map((x) => x.id));
  renderBookSoon(soon, bookable.find((x) => x.due > soonEnd), t);

  // Group: before the trip, then each city in trip order, then anytime.
  const stops = sortedStops();
  const groups = [];
  const groupFor = (x) => (x.id.startsWith?.('auto:pre:') ? 'pre' : x.stopId && stops.some((s) => s.id === x.stopId) ? x.stopId : 'any');
  const keys = ['pre', ...stops.map((s) => s.id), 'any'];
  keys.forEach((k) => {
    const items = all.filter((x) => groupFor(x) === k && !soonIds.has(x.id));
    const nn = skipped.filter((x) => groupFor(x) === k);
    if (!items.length && !nn.length) return;
    const s = stops.find((y) => y.id === k);
    // Past cities only show while they still have open items.
    if (s && s.depart < t && !items.some((x) => !x.done)) return;
    groups.push({ key: k, stop: s, items, nn });
  });

  // Show what's close: everything up to and including the next three cities;
  // the rest waits under "Later".
  const firstFuture = groups.findIndex((g) => g.stop && g.stop.arrive > t);
  const cut = firstFuture < 0 ? groups.length : firstFuture + 3;
  const shown = showLaterTodos ? groups : groups.filter((g, i) => i < cut || g.key === 'any');
  const hiddenGroups = groups.length - shown.length;
  const el = $('#todo-route');
  el.innerHTML = '';
  shown.forEach((g) => {
    const openItems = g.items.filter((x) => !x.done).sort(byDue);
    const doneItems = g.items.filter((x) => x.done);
    const all2 = g.items.length + g.nn.length;
    const handled = doneItems.length + g.nn.length;
    const st = g.stop ? stopStatus(g.stop) : '';
    const sec = document.createElement('section');
    sec.className = `todo-group${st === 'current' ? ' now' : ''}`;
    sec.dataset.key = g.key;
    const title = g.key === 'pre' ? 'Before the trip' : g.key === 'any' ? 'Anytime' : escapeHTML(g.stop.name);
    const sub = g.key === 'pre' ? `Before ${fmtDate(state.trip.start)}` : g.key === 'any' ? 'Your own, no city'
      : st === 'current' ? `Now · until ${fmtDate(g.stop.depart)}`
        : `${parseDate(g.stop.arrive).toLocaleDateString(undefined, { weekday: 'short' })} · ${shortRange(g.stop.arrive, g.stop.depart)}`;
    sec.innerHTML = `
      <span class="route-dot"></span>
      <div class="todo-city">
        ${g.stop ? '<span class="thumb photo"><img alt="" /></span>' : `<span class="thumb icon-thumb">${icon(g.key === 'pre' ? 'plane' : 'pin')}</span>`}
        <div class="todo-city-text"><h3 class="serif">${title}</h3><span class="muted">${sub}</span></div>
        <span class="mini-bar" title="${handled} of ${all2} handled"><span style="width:${all2 ? (handled / all2) * 100 : 0}%"></span></span>
      </div>
      <div class="todo-card">
        <ul class="task-list"></ul>
        ${handled ? `<button type="button" class="fold">${[doneItems.length && `${doneItems.length} done`, g.nn.length && `${g.nn.length} not needed`].filter(Boolean).join(' · ')}</button>
        <ul class="task-list folded" hidden></ul>` : ''}
      </div>`;
    const ul = sec.querySelector('.task-list');
    openItems.forEach((x) => ul.appendChild(todoItem(x, { grouped: true })));
    if (!openItems.length) ul.innerHTML = '<li class="all-set">All set here.</li>';
    const folded = sec.querySelector('.folded');
    if (folded) {
      doneItems.forEach((x) => folded.appendChild(todoItem(x, { grouped: true })));
      g.nn.forEach((x) => {
        const li = document.createElement('li');
        li.className = 'task skipped';
        li.innerHTML = `<span class="check skip" aria-hidden="true"></span><div class="task-body"><div class="task-text">${escapeHTML(x.short || x.text)}</div></div><button type="button" class="link">Bring back</button>`;
        li.querySelector('button').addEventListener('click', () => restoreTodo(x));
        folded.appendChild(li);
      });
      folded.hidden = !openTodoGroups.has(g.key);
      sec.querySelector('.fold').classList.toggle('open', !folded.hidden);
      sec.querySelector('.fold').addEventListener('click', () => {
        if (openTodoGroups.has(g.key)) openTodoGroups.delete(g.key); else openTodoGroups.add(g.key);
        renderTodos();
      });
    }
    if (g.stop) Atlas.setPhoto(sec.querySelector('.thumb img'), g.stop, 330);
    el.appendChild(sec);
  });
  if (hiddenGroups) {
    const later = groups.filter((g) => !shown.includes(g));
    const n = later.reduce((k, g) => k + g.items.filter((x) => !x.done).length, 0);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'later-btn';
    btn.innerHTML = `<span class="route-dot"></span>Later · ${plural(later.length, 'city').replace('citys', 'cities')} · ${n} to do <span class="muted">Show</span>`;
    btn.addEventListener('click', () => { showLaterTodos = true; renderTodos(); });
    const anyIdx = [...el.children].findIndex((c) => c.dataset.key === 'any');
    el.insertBefore(btn, anyIdx >= 0 ? el.children[anyIdx] : null);
  }
  $('#todos-empty').hidden = groups.length > 0;

  // Badge on the tab: things overdue or due within two weeks.
  const urgent = open.filter((x) => x.due && daysBetween(t, x.due) <= 14).length;
  $('#todo-count').textContent = urgent;
  $('#todo-count').hidden = !urgent || readOnly;

  const sch = schengenStatus();
  const card = $('#schengen-card');
  card.hidden = !sch;
  if (sch) {
    const pct2 = Math.min(100, (sch.max / 90) * 100);
    const level = sch.max > 90 ? 'over' : sch.max > 80 ? 'close' : 'ok';
    card.innerHTML = `
      <div class="card-head"><h2>Schengen 90-day limit</h2><span class="pill ${level}">${sch.max} / 90 days</span></div>
      <div class="meter ${level}"><div style="width:${pct2}%"></div></div>
      <p class="muted">${sch.max > 90
        ? `Your plan has you in the Schengen area for ${sch.max} days in one 180-day window. US passport holders can stay 90. Shorten some Schengen stops or move them outside the area.`
        : `Your busiest 180-day window (ending ${fmtDate(sch.worstEnd)}) has ${sch.max} Schengen days, so you're within the 90-day limit for US passport holders.`}
        Counted from ${escapeHTML(sch.countries.join(', '))}. Entry and exit days both count.</p>`;
  }
}

// ---------- Home ----------
//
// One screen that follows the trip:
// - Before (until the first day): a countdown, the prep list, the first stops.
// - During: a photo card for the leg you're on (weather in °F, a bar of the
//   legs, three counts), the route map, then Next, To-Do and So far.
// - After: the same card says the trip is complete (the memory book comes later).

// The trip's legs in order: [{ name, title, stops, start, end }].
function tripLegs() {
  const legs = [];
  sortedStops().forEach((s) => {
    const name = s.leg || 'Trip';
    let leg = legs.find((l) => l.name === name);
    if (!leg) legs.push(leg = { name, stops: [] });
    leg.stops.push(s);
  });
  legs.forEach((l) => {
    l.title = l.name.includes('·') ? l.name.split('·').slice(1).join('·').trim() : l.name;
    l.start = l.stops[0].arrive;
    l.end = l.stops.at(-1).depart;
  });
  return legs;
}

function homePhase() {
  const t = toISO(today());
  if (t < state.trip.start) return 'before';
  if (t > state.trip.end) return 'after';
  return 'during';
}

function renderHome() {
  const t = toISO(today());
  const stops = sortedStops();
  const legs = tripLegs();
  const phase = homePhase();
  const { start, end } = state.trip;
  const total = Math.max(1, daysBetween(start, end));
  const day = Math.min(total, daysBetween(start, t) + 1);
  const current = stops.find((s) => stopStatus(s) === 'current');
  const next = stops.find((s) => s.arrive > t);
  const focus = current || next || stops[0];
  const legIdx = Math.max(0, legs.findIndex((l) => l.name === focus?.leg));
  const leg = legs[legIdx];

  // ----- hero card -----
  const eyebrow = $('#hero-eyebrow');
  const title = $('#trip-name');
  const sub = $('#trip-dates');
  if (!stops.length) {
    // Nothing here yet: usually a new device that isn't signed in.
    eyebrow.textContent = 'Getting started';
    title.textContent = state.trip.name;
    sub.textContent = user ? 'Add your first stop with the + button.' : 'Sign in with the cloud icon to load your trip, or add a first stop with +.';
  } else if (phase === 'before') {
    const left = daysBetween(t, start);
    eyebrow.textContent = `Starts ${fmtDate(start)}${stops[0] ? ` in ${stops[0].name}` : ''}`;
    title.textContent = state.trip.name;
    sub.innerHTML = `<span class="cd"><b>${left}</b> ${left === 1 ? 'day' : 'days'} to go</span>`;
  } else if (phase === 'after') {
    eyebrow.textContent = 'Trip complete';
    title.textContent = state.trip.name;
    sub.textContent = `${fmtDate(start)} – ${fmtDate(end)} · ${total} days`;
  } else {
    eyebrow.textContent = legs.length > 1 ? `Leg ${legIdx + 1} of ${legs.length} · Day ${day} of ${total}` : `Day ${day} of ${total}`;
    title.textContent = leg?.title || state.trip.name;
    if (current) {
      const nightsLeft = Math.max(0, daysBetween(t, current.depart));
      sub.textContent = `Now in ${current.name} · ${nightsLeft === 0 ? 'leaving today' : `${plural(nightsLeft, 'night')} left`}`;
    } else sub.textContent = next ? `On the way to ${next.name}` : '';
  }

  // Photo: the city you're in, else the next one.
  const photoStop = phase === 'before' ? stops[0] : focus;
  const img = $('#home-photo');
  if (photoStop) Atlas.setPhoto(img, photoStop, 1280);

  // Weather line (°F), for where you are now.
  const wx = $('#home-weather');
  wx.hidden = true;
  const wxStop = phase === 'during' ? (current || next) : null;
  if (wxStop) {
    Atlas.weather(wxStop).then((w) => {
      if (!w) return;
      const time = w.offset != null ? ` · ${localTime(w.offset)}` : '';
      wx.innerHTML = `<span class="dot"></span>${escapeHTML(wxStop.name)} · ${w.temp}°F · ${escapeHTML(w.text)}${time}`;
      wx.hidden = false;
    });
  }

  // Legs bar: one segment per leg, sized by days, filled as far as you've gone.
  const legsBar = $('#home-legs');
  if (legs.length > 1 && phase !== 'before') {
    legsBar.innerHTML = legs.map((l, i) => {
      const len = Math.max(1, daysBetween(l.start, l.end));
      const done = Math.min(1, Math.max(0, daysBetween(l.start, t) / len));
      const label = i === legIdx && phase === 'during' ? `Leg ${i + 1} · ${escapeHTML(l.title)}` : `Leg ${i + 1}`;
      return `<div class="leg-seg${i === legIdx && phase === 'during' ? ' now' : ''}" style="flex:${len}">
        <span class="bar"><span style="width:${(done * 100).toFixed(1)}%"></span></span><span class="leg-name">${label}</span></div>`;
    }).join('');
    legsBar.hidden = false;
  } else legsBar.hidden = true;

  // Three counts.
  const countries = [...new Set(stops.map((s) => s.country.trim().toLowerCase()))];
  const beenStops = stops.filter((s) => s.arrive <= t);
  const beenCountries = new Set(beenStops.map((s) => s.country.trim().toLowerCase()));
  const counts = phase === 'before'
    ? [[total, 'days'], [countries.length, plural(countries.length, 'country').replace(/^\d+ /, '').replace('countrys', 'countries')], [stops.length, 'cities']]
    : [[phase === 'after' ? total : day, `of ${total} days`], [beenCountries.size, `of ${countries.length} countries`], [beenStops.length, `of ${stops.length} cities`]];
  $('#home-counts').hidden = !stops.length;
  $('#home-counts').innerHTML = counts.map(([n, l]) => `<div class="count"><b>${n}</b><span>${l}</span></div>`).join('');

  // ----- map -----
  drawHomeMap();

  // ----- Next -----
  const nextEl = $('#home-next');
  if (next) {
    const days = daysBetween(t, next.arrive);
    const bookedTravel = sortedBookings().find((b) => b.stopId === next.id && b.type !== 'stay');
    const how = bookedTravel ? `${escapeHTML(bookedTravel.title)}` : escapeHTML(next.transport || '');
    const status = next.status === 'booked' ? '<span class="st booked">Booked</span>' : '<span class="st open">Not booked yet</span>';
    nextEl.innerHTML = `<button type="button" class="next-row" data-stop="${next.id}">
      <span class="thumb photo"><img alt="" /></span>
      <span class="next-body"><span class="next-city">${escapeHTML(next.name)}</span>
        <span class="muted">${parseDate(next.arrive).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}${how ? ` · ${how}` : ''} · ${status}</span></span>
      <span class="in-pill">${days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days`}</span></button>`;
    Atlas.setPhoto(nextEl.querySelector('img'), next, 330);
    nextEl.querySelector('.next-row').addEventListener('click', () => showStop(next.id));
  } else {
    nextEl.innerHTML = `<p class="empty">${phase === 'after' ? 'Welcome home.' : 'No more stops planned.'}</p>`;
  }

  // ----- To-Do -----
  const attention = $('#attention-list');
  attention.innerHTML = '';
  if (!readOnly) {
    const open = openTodos();
    $('#home-todo-title').innerHTML = phase === 'before' ? `Before you go <span class="n">${open.length}</span>` : `To-Do <span class="n">${open.length}</span>`;
    open.slice(0, 3).forEach((x) => attention.appendChild(todoItem(x, { compact: true })));
    if (!open.length) attention.innerHTML = '<li class="empty">All caught up.</li>';
  }

  // ----- So far (or the first stops, before the trip) -----
  const sofar = $('#home-sofar');
  const shown = phase === 'before' ? stops.slice(0, 4) : [...beenStops.slice(-3), ...stops.filter((s) => s.arrive > t).slice(0, 1)];
  $('#home-sofar-title').textContent = phase === 'before' ? 'First stops' : 'So far';
  sofar.innerHTML = shown.map((s) => {
    const been = s.arrive <= t;
    return `<button type="button" class="tile photo${been || phase === 'before' ? '' : ' ahead'}" data-stop="${s.id}">
      ${been || phase === 'before' ? '<img alt="" />' : ''}<span class="tile-name">${escapeHTML(s.name)}</span></button>`;
  }).join('') || '<p class="empty">Your cities will show up here.</p>';
  sofar.querySelectorAll('.tile').forEach((el) => {
    const s = stops.find((x) => x.id === el.dataset.stop);
    const im = el.querySelector('img');
    if (im) Atlas.setPhoto(im, s, 330);
    el.addEventListener('click', () => showStop(s.id));
  });
}

// Local time at a place, from its UTC offset in seconds.
function localTime(offsetSec) {
  const d = new Date(Date.now() + offsetSec * 1000);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).toLowerCase();
}

function drawHomeMap() {
  if ($('#view-home').hidden) return;
  Atlas.draw($('#home-map'), { focus: homePhase() === 'during' ? 'leg' : 'trip', compact: true, onCity: showStop });
}

// Redraw the Home map when its box changes size (rotation, window resize).
let homeMapW = 0;
new ResizeObserver(([e]) => {
  const w = Math.round(e.contentRect.width);
  if (w && w !== homeMapW) { homeMapW = w; drawHomeMap(); }
}).observe($('#home-map'));

// ---------- shared helpers: nights, months, rings, tooltips ----------

// Each night of the trip mapped to the stop you sleep at that night.
function nightMap() {
  const nights = new Map();
  sortedStops().forEach((s) => {
    for (let d = parseDate(s.arrive); toISO(d) < s.depart; d = addDays(d, 1)) nights.set(toISO(d), s);
  });
  return nights;
}

// The calendar months the trip touches, as { key: '2027-01', date }.
function tripMonths() {
  const { start, end } = state.trip;
  const out = [];
  let [y, m] = start.split('-').map(Number);
  while (`${y}-${String(m).padStart(2, '0')}` <= end.slice(0, 7) && out.length < 36) {
    out.push({ key: `${y}-${String(m).padStart(2, '0')}`, date: new Date(y, m - 1, 1) });
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
  return out;
}

function ring(pct, tone) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  const arc = p > 0
    ? `<circle cx="50" cy="50" r="${r}" class="ring-arc" stroke="url(#${tone === 'warn' ? 'warn' : 'neon'}-grad)"
        stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>`
    : '';
  return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="ring-track"/>${arc}</svg>`;
}

// Shared hover tooltip for the charts and calendar.
const chartTip = $('#chart-tip');
function showTip(e, html) {
  chartTip.innerHTML = html;
  chartTip.hidden = false;
  const r = chartTip.getBoundingClientRect();
  let x = e.clientX + 14;
  let y = e.clientY + 14;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = e.clientY - r.height - 14;
  chartTip.style.left = `${Math.max(8, x)}px`;
  chartTip.style.top = `${Math.max(8, y)}px`;
}
const hideTip = () => { chartTip.hidden = true; };
const stopNames = (stops) => [...new Set(stops)].map((s) => `${flagFor(s)}${escapeHTML(s.name)}`).join(', ');

// ---------- Budget: a predicted trip cost, plus what you actually spend ----------
//
// The estimate uses typical daily costs (US$ per person) for a student
// traveler: shared apartments or private hostel rooms, eating out most meals,
// local transport and paid sights. It's adjusted by the budget answer in the
// travel profile, plus an estimate for each journey between stops.

const COUNTRY_COST = {
  ES: 80, PT: 70, MA: 45, IT: 95, CZ: 65, AT: 95, HU: 60, SI: 75, HR: 80, ME: 60, AL: 45,
  VN: 35, KH: 35, LA: 32, PH: 45, FR: 110, DE: 95, NL: 115, BE: 100, GR: 80, TR: 50, PL: 55,
  SK: 60, BA: 50, RS: 50, MK: 45, CH: 160, GB: 120, IE: 110, TH: 40, JP: 100, KR: 80, IN: 28,
  ID: 40, MY: 45, SG: 120, MX: 55, US: 150, CN: 55,
};
const REGION_COST = { Europe: 85, Africa: 45, Asia: 40 };
const EURO_ZONE = ['AT', 'BE', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PT', 'SK', 'SI', 'ES', 'ME', 'XK', 'AD', 'MC', 'SM', 'VA'];
const COUNTRY_CURRENCY = {
  MA: 'MAD', CZ: 'CZK', HU: 'HUF', AL: 'ALL', VN: 'VND', KH: 'USD', LA: 'LAK', PH: 'PHP', TR: 'TRY',
  PL: 'PLN', BA: 'BAM', RS: 'RSD', MK: 'MKD', CH: 'CHF', GB: 'GBP', TH: 'THB', JP: 'JPY', KR: 'KRW',
  IN: 'INR', ID: 'IDR', MY: 'MYR', SG: 'SGD', MX: 'MXN', US: 'USD', CA: 'CAD', CN: 'CNY',
};
// Approximate units per US$, used only until live rates have loaded once.
const FALLBACK_RATES = {
  USD: 1, EUR: 0.92, MAD: 10, CZK: 23, HUF: 360, ALL: 93, VND: 25400, KHR: 4100, LAK: 21500, PHP: 57,
  TRY: 34, PLN: 4, BAM: 1.8, RSD: 108, MKD: 57, CHF: 0.88, GBP: 0.78, THB: 35, JPY: 150, KRW: 1370,
  INR: 84, IDR: 15800, MYR: 4.5, SGD: 1.35, MXN: 18, CAD: 1.37, CNY: 7.2,
};
const DAILY_SPLIT = { stay: 0.42, food: 0.3, local: 0.1, fun: 0.18 };
const usd = (n) => `${Math.round(n) < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const usdShort = (n) => `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`;
const styleFactor = () => ({ Shoestring: 0.75, 'Happy to splurge sometimes': 1.35 }[myProfile().budget] ?? 1);
const currencyFor = (s) => {
  const code = s ? countryCodeOf(s) : '';
  return EURO_ZONE.includes(code) ? 'EUR' : COUNTRY_CURRENCY[code] || 'USD';
};
const dailyCost = (s) => (COUNTRY_COST[countryCodeOf(s)] ?? REGION_COST[s.continent] ?? 70) * styleFactor();

function travelMode(from, to, transport) {
  const mode = noEmoji(transport).toLowerCase();
  if (['plane', 'train', 'bus', 'ferry', 'car'].includes(mode)) return mode;
  return haversine(from, to) > 500 ? 'plane' : 'bus';
}
function journeyCost(from, to, transport) {
  const km = haversine(from, to);
  const mode = travelMode(from, to, transport);
  if (mode === 'train') return Math.max(15, km * 0.13);
  if (mode === 'bus') return Math.max(8, km * 0.06);
  if (mode === 'ferry') return 45;
  if (mode === 'car') return km * 0.12;
  return Math.max(60, 45 + km * 0.075);
}

function predictCost(stops, from = state.trip.home, backTo = state.trip.home) {
  const byCat = { stay: 0, food: 0, local: 0, fun: 0, travel: 0 };
  const rows = stops.map((s, i) => {
    const nights = Math.max(0, s.nights ?? daysBetween(s.arrive, s.depart));
    const daily = dailyCost(s);
    const prev = i ? stops[i - 1] : from;
    const travel = prev ? journeyCost(prev, s, s.transport) : 0;
    Object.entries(DAILY_SPLIT).forEach(([k, f]) => { byCat[k] += daily * nights * f; });
    byCat.travel += travel;
    return { stop: s, nights, daily, travel, cost: daily * nights + travel };
  });
  if (backTo && stops.length) byCat.travel += journeyCost(stops.at(-1), backTo, 'plane');
  return { rows, byCat, total: Object.values(byCat).reduce((a, b) => a + b, 0) };
}

// The whole-trip estimate: stops and travel, plus your one-off costs.
function tripEstimate() {
  const est = predictCost(sortedStops());
  const extras = state.money.extras.reduce((n, x) => n + x.usd, 0);
  if (extras) {
    est.byCat.extras = extras;
    est.total += extras;
  }
  return est;
}

const RATES_KEY = 'wanderlog-rates';
let liveRates = null;
try { liveRates = JSON.parse(localStorage.getItem(RATES_KEY))?.rates ? JSON.parse(localStorage.getItem(RATES_KEY)) : null; } catch { liveRates = null; }
const rateFor = (cur) => liveRates?.rates?.[cur] ?? FALLBACK_RATES[cur] ?? null;
async function refreshRates() {
  if (liveRates && Date.now() - liveRates.at < 12 * 3600e3) return;
  try {
    const r = await (await fetch('https://open.er-api.com/v6/latest/USD')).json();
    if (r?.result !== 'success' || typeof r.rates !== 'object') return;
    const clean = {};
    Object.entries(r.rates).forEach(([k, v]) => { if (/^[A-Z]{3}$/.test(k) && Number(v) > 0) clean[k] = Number(v); });
    liveRates = { at: Date.now(), rates: clean };
    try { localStorage.setItem(RATES_KEY, JSON.stringify(liveRates)); } catch { /* private mode */ }
    updateExpensePreview();
  } catch { /* offline: keep the saved or built-in rates */ }
}

const stopOnDay = (day) => nightMap().get(day) ?? sortedStops().find((s) => s.depart === day) ?? null;
const expenseStop = (e) => state.stops.find((s) => s.id === e.stopId) ?? stopOnDay(e.date);

// ---------- Budget top: spending over time, by country, now, recent ----------
let budgetShowAll = false;
const pctOf = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');
function renderBudgetTop(pred, budget, spent, sheet) {
  const el = $('#budget-d');
  const ov = sheet?.kind === 'overview' ? sheet : null;
  const { start, end } = state.trip;
  const t = toISO(today());
  const total = Math.max(1, daysBetween(start, end));
  const before = t < start;
  const after = t > end;
  const ti = Math.min(total, Math.max(0, daysBetween(start, t)));
  const sheetUrl = state.planSync?.sheet ? `https://docs.google.com/spreadsheets/d/${state.planSync.sheet}/edit` : '';
  $('#budget-sub').textContent = ov ? `${before ? `Starts in ${plural(daysBetween(t, start), 'day')} · ${(total / 30.44).toFixed(1)} months` : after ? 'Trip finished' : `Day ${ti + 1} of ${total}`} · from your Google Sheet` : 'An estimate from your stops and travel style, plus what you log.';
  // The old hero and budget box: only needed without a sheet (to set a budget).
  $('#budget-hero').hidden = true;
  $('.budget-top .budget-card').hidden = !!ov;

  // Plan pace: the estimate spread over the days, scaled to the budget.
  // With the sheet: each place's budget is spread over the nights of the stops it
  // covers (by name, country or leg); whole-trip lines are spread over every day.
  const plan = new Array(total + 1).fill(0);
  const scale = pred.total ? budget / pred.total : 1;
  const spread = (amount, stops) => {
    const days = [];
    stops.forEach((st) => { const a = Math.max(0, daysBetween(start, st.arrive)); const b = Math.min(total, daysBetween(start, st.depart)); for (let i = a; i < Math.max(a + 1, b); i++) days.push(Math.min(total, i)); });
    if (!days.length) { for (let i = 0; i < total; i++) plan[i] += amount / total; return; }
    days.forEach((i) => { plan[i] += amount / days.length; });
  };
  if (ov) {
    const stops = sortedStops();
    const lc = (v) => str(v).trim().toLowerCase();
    ov.places.forEach((p) => {
      if (!p.budgeted) return;
      const w = lc(p.where);
      let hit = stops.filter((st) => lc(st.name) === w || lc(st.country) === w);
      if (!hit.length && /^leg\s*\d/i.test(p.leg) && !/flight|transport|buffer|before|insurance|gear/i.test(w)) hit = stops.filter((st) => lc(st.leg).startsWith(lc(p.leg)));
      if (!hit.length && /before/.test(w)) { plan[0] += p.budgeted; return; } // paid before you leave
      spread(p.budgeted, hit);
    });
    const placed = plan.reduce((a, v) => a + v, 0);
    if (budget > placed) for (let i = 0; i < total; i++) plan[i] += (budget - placed) / total; // buffer and anything untagged
  } else {
    let extra = budget;
    pred.rows.forEach((r) => {
      const a = Math.min(total, Math.max(0, daysBetween(start, r.stop.arrive)));
      plan[a] += r.travel * scale; extra -= r.travel * scale;
      for (let d = 0; d < r.nights; d++) { const i = Math.min(total, a + d); plan[i] += r.daily * scale; extra -= r.daily * scale; }
    });
    plan[0] += Math.max(0, extra); // one-off costs count from day one
  }
  for (let i = 1; i <= total; i++) plan[i] += plan[i - 1];

  // What you've spent, day by day (spending without a date counts from day one).
  const log = ov ? ov.log.map((e) => ({ date: e.date, usd: e.amount, note: e.note || e.category || 'Payment', meta: [e.category, e.where].filter(Boolean).join(' · ') }))
    : state.money.expenses.map((e) => ({ date: e.date, usd: e.usd, note: e.note || EXPENSE_CATS[e.category], meta: [EXPENSE_CATS[e.category], expenseStop(e)?.name].filter(Boolean).join(' · ') }));
  const daily = new Array(total + 1).fill(0);
  let dated = 0;
  log.forEach((e) => { if (!e.date) return; const i = Math.min(total, Math.max(0, daysBetween(start, e.date))); daily[i] += e.usd; dated += e.usd; });
  daily[0] += Math.max(0, spent - dated);
  const cum = []; daily.reduce((a, v, i) => (cum[i] = a + v), 0);

  const planNow = before ? 0 : plan[ti];
  const diff = spent - planNow;
  const left = budget - spent;
  const daysLeft = Math.max(1, daysBetween(before ? start : t, end));
  const head = before
    ? `<p class="bd-label">${spent ? 'Paid so far' : 'Budget'}</p><p class="bd-big">${usd(spent || budget)} <span class="bd-note">${spent ? `of ${usd(budget)} · ${pctOf(spent, budget)}` : 'nothing paid yet'}</span></p>`
    : `<p class="bd-label">Spent so far</p><p class="bd-big">${usd(spent)} <span class="bd-note">of ${usd(budget)} · ${pctOf(spent, budget)}</span></p>
       <p class="bd-pace ${diff > 0 ? 'warn' : 'good'}">${usd(Math.abs(diff))} ${diff > 0 ? 'over' : 'under'} the plan so far</p>`;

  // Chart
  const W = 600, H = 230, L = 8, R = 8, T = 22, B = 30;
  const x = (i) => L + (i / total) * (W - L - R);
  const top = Math.max(budget, spent) * 1.04 || 1;
  const y = (v) => H - B - (v / top) * (H - B - T);
  const path = (arr, n) => arr.slice(0, n + 1).map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const months = [];
  for (let d = parseDate(start); toISO(d) <= end; d = addDays(d, 1)) if (d.getDate() === 1 || toISO(d) === start) months.push([daysBetween(start, toISO(d)), d.toLocaleString('en-US', { month: 'short' })]);
  const n = before ? 0 : ti;
  const chart = `<svg class="bd-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Spending against the plan over the trip">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" class="axis"/>
    ${months.filter(([d], i, a) => !i || d - a[i - 1][0] > 8).map(([d, m]) => `<text x="${x(d) + 2}" y="${H - 10}" class="tick">${m}</text>`).join('')}
    <path d="${path(plan, total)}" class="plan"/>
    ${before ? (spent ? `<circle cx="${x(0)}" cy="${y(spent)}" r="5" class="dot"/>` : '') : `<path d="${path(cum, n)} L${x(n)},${H - B} L${x(0)},${H - B}Z" class="area"/><path d="${path(cum, n)}" class="spent"/>
    <line x1="${x(n)}" x2="${x(n)}" y1="${T}" y2="${H - B}" class="today"/><circle cx="${x(n)}" cy="${y(cum[n])}" r="5" class="dot"/>`}
  </svg>`;

  // By country
  const here = sortedStops().find((s) => stopStatus(s) === 'current');
  const hereKeys = here ? [here.name, here.country].map((v) => v.trim().toLowerCase()) : [];
  let rows;
  if (ov) {
    rows = ov.places.filter((p) => !(/not tagged/i.test(p.where) && !p.spent && !p.budgeted))
      .map((p) => ({ name: p.where, planned: p.budgeted ?? 0, spent: p.spent || 0, now: hereKeys.includes(p.where.trim().toLowerCase()) }));
  } else {
    const spentBy = new Map();
    state.money.expenses.forEach((e) => { const s = expenseStop(e); if (s) spentBy.set(s.id, (spentBy.get(s.id) || 0) + e.usd); });
    rows = [];
    pred.rows.forEach((r) => {
      const last = rows.at(-1);
      const row = last && last.country === r.stop.country.trim().toLowerCase() ? last : (rows.push({ name: r.stop.country, country: r.stop.country.trim().toLowerCase(), planned: 0, spent: 0, now: false }), rows.at(-1));
      row.planned += r.cost * scale; row.spent += spentBy.get(r.stop.id) || 0;
      if (here && r.stop.id === here.id) row.now = true;
    });
  }
  const places = rows.filter((r) => !/^transport/i.test(r.name));
  let i0 = places.findIndex((r) => r.now);
  if (i0 < 0) i0 = after ? places.length - 1 : 0;
  const from = Math.max(0, Math.min(i0 - (i0 > 0 ? 1 : 0), places.length - 4));
  // Transport (between places) is one whole-trip row; keep it visible under the four.
  const isTransport = (r) => /^transport/i.test(r.name);
  const transport = rows.find(isTransport);
  const shown = budgetShowAll ? [...(transport ? [transport] : []), ...rows.filter((r) => !isTransport(r))]
    : [...rows.filter((r) => !isTransport(r)).slice(from, from + 4), ...(transport ? [transport] : [])];
  const mx = Math.max(1, ...rows.map((r) => Math.max(r.planned, r.spent)));
  const bar = (r) => `<div class="bd-bar${r.spent ? '' : ' later'}${/^transport/i.test(r.name) ? ' bd-transport' : ''}"><div class="bd-bar-top"><span>${escapeHTML(r.name)}${r.now ? ' <b class="good">· NOW</b>' : ''}</span>
    <span class="muted">${r.spent ? `${usd(r.spent)} of ${usd(r.planned)} · <b class="${r.spent > r.planned ? 'warn' : ''}">${pctOf(r.spent, r.planned)}</b>` : `${usd(r.planned)} planned`}</span></div>
    <div class="bd-track"><i class="plan" style="width:${(r.planned / mx) * 100}%"></i>${r.spent ? `<i class="fill${r.spent > r.planned ? ' over' : ''}" style="width:${(r.spent / mx) * 100}%"></i>` : ''}</div></div>`;

  // Now
  const nowRow = rows.find((r) => r.now);
  const nowCard = nowRow && here ? `<section class="card bd-card"><div class="bd-now-head"><h3>Now in ${escapeHTML(nowRow.name)}</h3><span class="muted">day ${daysBetween(here.arrive, t) + 1} of ${Math.max(1, daysBetween(here.arrive, here.depart))}</span></div>
    <div class="bd-now-row"><b>${usd(nowRow.spent)} <span class="muted">of ${usd(nowRow.planned)} · ${pctOf(nowRow.spent, nowRow.planned)}</span></b><span class="${nowRow.spent > nowRow.planned ? 'warn' : 'good'}">${nowRow.spent > nowRow.planned ? 'Over' : 'On track'}</span></div>
    <div class="bd-mini"><i style="width:${Math.min(100, nowRow.planned ? (nowRow.spent / nowRow.planned) * 100 : 0)}%"></i></div></section>` : '';

  const recent = [...log].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 5);
  el.innerHTML = `
    <section class="card bd-card">${head}${chart}
      <div class="bd-legend"><span><i class="k-spent"></i>Spent</span><span><i class="k-plan"></i>Plan</span></div>
      <div class="bd-stats"><div><b>${usd(Math.abs(left))}</b><span>${left < 0 ? 'over budget' : `left · ${pctOf(left, budget)}`}</span></div>
        <div><b class="${left < 0 ? 'warn' : ''}">${usd(Math.abs(left) / daysLeft)}</b><span>${left < 0 ? 'a day over' : 'a day'}</span></div>
        <div><b>${before ? total : Math.max(0, daysBetween(t, end))}</b><span>${before ? 'nights' : 'days to go'}</span></div></div>
    </section>
    ${rows.length ? `<section class="card bd-card bd-country"><div class="bd-head"><h3>By country</h3>${rows.length > 5 ? `<button type="button" class="link" id="bd-more">${budgetShowAll ? 'Show less' : `Show all ${rows.length}`}</button>` : ''}</div>
      ${shown.map(bar).join('')}
      <div class="bd-legend"><span><i class="k-spent"></i>Spent</span><span><i class="k-planbox"></i>Planned</span><span><i class="k-over"></i>Over</span></div></section>` : ''}
    ${nowCard}
    ${sheetUrl ? `<a class="button primary bd-add" href="${escapeHTML(sheetUrl)}" target="_blank" rel="noopener noreferrer">+ Add spending in your sheet</a>`
      : `<button type="button" class="primary bd-add" id="bd-log">+ Log spending</button>`}
    ${recent.length ? `<section class="card bd-card"><div class="bd-head"><h3>Recent</h3>${sheetUrl ? `<a class="link" href="${escapeHTML(sheetUrl)}" target="_blank" rel="noopener noreferrer">Open sheet</a>` : ''}</div>
      ${recent.map((e) => `<div class="bd-row"><div>${escapeHTML(e.note)}<br><span class="muted">${escapeHTML([e.meta, e.date ? fmtDate(e.date) : ''].filter(Boolean).join(' · '))}</span></div><b>${usd(e.usd)}</b></div>`).join('')}</section>` : ''}`;
  el.querySelector('#bd-more')?.addEventListener('click', () => { budgetShowAll = !budgetShowAll; renderBudget(); });
  el.querySelector('#bd-log')?.addEventListener('click', () => { $('#expense-form').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('#expense-form').elements.amount.focus({ preventScroll: true }); });
}

function renderBudget() {
  if (readOnly) return;
  const pred = tripEstimate();
  const { money } = state;
  // With a connected spreadsheet, its target and actual spending are the source of truth.
  const sheet = money.sheet;
  const appSpent = money.expenses.reduce((n, e) => n + e.usd, 0);
  const ov = sheet?.kind === 'overview' ? sheet.totals : null;
  const budget = ov?.budget ?? sheet?.target ?? sheet?.plannedTotal ?? money.budget ?? Math.round(pred.total);
  const spent = ov ? (ov.spent ?? 0) : sheet ? (sheet.actualTotal ?? 0) : appSpent;
  $('#budget-stops-card').hidden = true; // the By country card at the top replaces it
  // With the sheet in charge, the app's estimate is just a comparison, and logging here is a converter.
  // With the spreadsheet connected, its numbers are the only ones shown.
  $('#budget-estimate-card').hidden = !!ov;
  $('.budget-top').classList.toggle('single', !!ov);
  $('#log-title').textContent = ov ? 'Convert spending' : 'Log spending';
  $('#log-hint').hidden = !ov;
  renderSheetCard(sheet, appSpent);
  renderBudgetTop(pred, budget, spent, sheet);
  $('#expense-log-card').hidden = !!ov && !money.expenses.length; // the sheet is the log
  const t = toISO(today());
  const { start, end } = state.trip;
  const before = t < start;
  const daysLeft = Math.max(0, daysBetween(before ? start : t, end));
  const left = budget - spent;
  const share = budget ? spent / budget : 0;
  const tip = left < 0
    ? `You're ${usd(-left)} over budget.`
    : daysLeft
      ? `That leaves about <strong>${usd(left / daysLeft)} a day</strong> for the ${before ? '' : 'remaining '}${daysLeft} days${before ? ' of the trip' : ''}.`
      : `${usd(left)} left.`;
  $('#budget-hero').innerHTML = `
    <span class="gauge-ring budget-ring">${ring(share, left < 0 ? 'warn' : '')}<span class="gauge-value">${Math.round(share * 100)}<small>%</small></span></span>
    <div class="budget-nums">
      <div class="budget-row"><span>Spent${before && spent ? ' (prepaid)' : ''}</span><strong>${usd(spent)}</strong></div>
      <div class="budget-row"><span>Budget</span><strong>${usd(budget)}</strong></div>
      <div class="budget-row ${left < 0 ? 'over' : ''}"><span>${left < 0 ? 'Over' : 'Left'}</span><strong>${usd(Math.abs(left))}</strong></div>
      <p class="budget-tip">${tip}</p>
    </div>`;
  const input = $('#budget-input');
  if (document.activeElement !== input) input.value = sheet ? budget : money.budget ?? '';
  input.placeholder = `${Math.round(pred.total)} (the estimate)`;
  input.disabled = !!sheet;
  $('#budget-input-note').textContent = ov ? 'Comes from your spreadsheet (Total budget on the Overview tab). Change it there.'
    : sheet ? 'Comes from your spreadsheet (Target per person). Change it there.' : 'Leave it empty to use the estimate.';

  $('#budget-estimate').textContent = usd(pred.total);
  $('#budget-style').innerHTML = `Based on <strong>${escapeHTML(myProfile().budget || 'Moderate')}</strong> spending (from your <button class="link" data-goto="profile">travel profile</button>).`;
  const catMax = Math.max(1, ...Object.values(pred.byCat));
  $('#budget-cats').innerHTML = Object.entries(pred.byCat).map(([k, v]) => `
    <div class="bar-row"><span class="bar-label">${EXPENSE_CATS[k]}</span>
      <span class="bar-track"><span class="bar neon" style="width:${(v / catMax) * 100}%"></span></span>
      <span class="bar-value wide">${usd(v)}</span></div>`).join('');

  // Each stop: the estimate (track) and what you've logged for it (fill).
  const spentBy = new Map();
  money.expenses.forEach((e) => { const s = expenseStop(e); if (s) spentBy.set(s.id, (spentBy.get(s.id) || 0) + e.usd); });
  const max = Math.max(1, ...pred.rows.map((r) => Math.max(r.cost, spentBy.get(r.stop.id) || 0)));
  $('#budget-stops').innerHTML = pred.rows.length ? pred.rows.map((r) => {
    const sp = spentBy.get(r.stop.id) || 0;
    return `<div class="bar-row stop-cost" title="${escapeHTML(r.stop.name)}: about ${usd(r.daily)}/day × ${r.nights} nights + ${usd(r.travel)} to get there">
      <span class="bar-label">${escapeHTML(r.stop.name)}</span>
      <span class="bar-track est" style="--est:${(r.cost / max) * 100}%"><span class="bar neon${sp > r.cost ? ' over' : ''}" style="width:${(sp / max) * 100}%"></span></span>
      <span class="bar-value wide">${sp ? `${usd(sp)} / ` : ''}${usd(r.cost)}</span></div>`;
  }).join('') : '<p class="empty">Add stops with dates to get an estimate.</p>';

  // The spending log, newest first.
  const list = $('#expense-list');
  const items = [...money.expenses].sort((a, b) => b.date.localeCompare(a.date) || 0);
  $('#expense-total').textContent = items.length ? `${items.length} item${items.length === 1 ? '' : 's'} · ${usd(appSpent)}` : '';
  // Only rebuild the log when it changed, so a tap on × isn't lost to a redraw.
  const listKey = JSON.stringify(items.map((e) => [e.id, e.usd, e.note, expenseStop(e)?.name]));
  if (list.dataset.key === listKey) return finishBudgetForm(t);
  list.dataset.key = listKey;
  list.innerHTML = items.length ? '' : '<li class="empty">Nothing logged yet. Add what you spend above, in any currency.</li>';
  items.slice(0, 200).forEach((e) => {
    const s = expenseStop(e);
    const li = document.createElement('li');
    li.className = 'task expense';
    const orig = e.currency === 'USD' ? '' : ` · ${e.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${e.currency}`;
    li.innerHTML = `<span class="exp-cat">${EXPENSE_CATS[e.category].split(' ')[0]}</span>
      <div><div class="task-text">${escapeHTML(e.note || EXPENSE_CATS[e.category])}</div>
      <div class="task-meta">${fmtDate(e.date)}${s ? ` · ${escapeHTML(s.name)}` : ''}${orig}</div></div>
      <span class="exp-amt">${usd(e.usd)}<button class="task-x" aria-label="Delete">×</button></span>`;
    li.querySelector('.task-x').addEventListener('click', () => {
      state.money.expenses = state.money.expenses.filter((x) => x.id !== e.id);
      save();
      render();
    });
    list.appendChild(li);
  });
  finishBudgetForm(t);
}

// Form choices: currencies on this trip and the stops.
function finishBudgetForm(t) {
  const form = $('#expense-form').elements;
  const curs = [...new Set(['USD', 'EUR', ...sortedStops().map(currencyFor)])];
  if (form.currency.dataset.list !== curs.join()) {
    const keep = form.currency.value;
    form.currency.innerHTML = curs.map((c) => `<option>${c}</option>`).join('');
    form.currency.dataset.list = curs.join();
    if (curs.includes(keep)) form.currency.value = keep;
  }
  const stopOpts = `<option value="">Stop on that date</option>${sortedStops().map((s) => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)} · ${fmtDate(s.arrive)}</option>`).join('')}`;
  if (form.stop.dataset.list !== stopOpts) {
    const keep = form.stop.value;
    form.stop.innerHTML = stopOpts;
    form.stop.dataset.list = stopOpts;
    form.stop.value = keep;
  }
  if (!form.date.value) form.date.value = t;
  // The currency follows the stop on the chosen date, unless you picked one.
  if (!form.currency.dataset.manual) setExpenseDate(form.date.value);
  $('#budget-sql-note').hidden = !(user && !vault.key && serverVersion < 3);
  updateExpensePreview();
  renderExtras();
}

function renderExtras() {
  const { extras } = state.money;
  $('#extras-total').textContent = extras.length ? usd(extras.reduce((n, x) => n + x.usd, 0)) : '';
  const list = $('#extras-list');
  const key = JSON.stringify(extras);
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.innerHTML = '';
  extras.forEach((x) => {
    const li = document.createElement('li');
    li.className = 'extra';
    li.innerHTML = `<span>${escapeHTML(x.name)}</span><span class="exp-amt">${usd(x.usd)}<button type="button" class="task-x" aria-label="Remove">×</button></span>`;
    li.querySelector('.task-x').addEventListener('click', () => {
      state.money.extras = state.money.extras.filter((y) => y.id !== x.id);
      save();
      render();
    });
    list.appendChild(li);
  });
}
$('#extras-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const amount = num(f.usd.value);
  if (!f.name.value.trim() || !(amount >= 0)) return;
  state.money.extras.push({ id: uid(), name: f.name.value.trim().slice(0, 80), usd: Math.round(amount * 100) / 100 });
  f.name.value = '';
  f.usd.value = '';
  save();
  render();
});

function setExpenseDate(day) {
  const form = $('#expense-form').elements;
  form.date.value = day;
  const cur = currencyFor(stopOnDay(day));
  if ([...form.currency.options].some((o) => o.value === cur)) form.currency.value = cur;
}
function updateExpensePreview() {
  const form = $('#expense-form')?.elements;
  if (!form) return;
  const amount = num(form.amount.value);
  const rate = rateFor(form.currency.value);
  $('#expense-preview').textContent = amount > 0 && form.currency.value !== 'USD' && rate
    ? `≈ ${usd(amount / rate)}${liveRates ? '' : ' (approximate rate until online)'}` : '';
}
$('#expense-form').addEventListener('input', (e) => {
  if (e.target.name === 'currency') e.target.dataset.manual = '1';
  if (e.target.name === 'date' && e.target.value) {
    delete e.target.form.elements.currency.dataset.manual;
    setExpenseDate(e.target.value);
  }
  updateExpensePreview();
});
$('#expense-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const amount = num(f.amount.value);
  const rate = rateFor(f.currency.value);
  if (!(amount > 0) || !rate) return;
  state.money.expenses.push({
    id: uid(), date: f.date.value || toISO(today()), amount, currency: f.currency.value,
    usd: Math.round((amount / rate) * 100) / 100, category: f.category.value, stopId: f.stop.value,
    note: f.note.value.trim().slice(0, 200),
  });
  f.amount.value = '';
  f.note.value = '';
  save();
  render();
  f.amount.focus();
});
$('#budget-input').addEventListener('change', (e) => {
  const v = e.target.value.trim();
  state.money.budget = v === '' ? null : Math.max(0, Math.round(num(v)));
  save();
  render();
});

// ---------- Asia leg planner ----------
//
// Try different routes for the Southeast Asia leg, see how the nights,
// travel and cost add up, then put the one you like on the trip.

const ASIA_PLACES = {
  China: [['Chengdu', 30.5728, 104.0668, 'Giant pandas, Sichuan food, teahouses'],
    ['Kunming', 25.0389, 102.7183, '"Spring City", Stone Forest, train to Laos'],
    ['Dali', 25.6065, 100.2676, 'Old town by Erhai Lake, cycling'],
    ['Lijiang', 26.8721, 100.2299, 'Old town, Tiger Leaping Gorge hikes'],
    ['Yangshuo', 24.7781, 110.4964, 'Li River karst scenery, cycling, rafting'],
    ['Shanghai', 31.2304, 121.4737, 'The Bund, food, big-city energy'],
    ['Beijing', 39.9042, 116.4074, 'Great Wall, Forbidden City']],
  Thailand: [['Bangkok', 13.7563, 100.5018, 'Temples, street food, markets, rooftop views'],
    ['Chiang Mai', 18.7883, 98.9853, 'Old-city temples, night markets, cooking classes'],
    ['Chiang Rai', 19.9105, 99.8406, 'White Temple, gateway to the Laos border'],
    ['Chiang Khong', 20.2614, 100.4044, 'Mekong border town; cross to Huay Xai'],
    ['Koh Samui', 9.512, 100.0136, 'Gulf island beaches'],
    ['Koh Tao', 10.0956, 99.8404, 'Snorkeling and diving']],
  Vietnam: [['Ho Chi Minh City', 10.7769, 106.7009, 'Street food, Cu Chi tunnels, Mekong Delta day trips'],
    ['Da Lat', 11.9404, 108.4583, 'Cool highlands, waterfalls, canyoning'],
    ['Hoi An', 15.8801, 108.338, 'Lantern-lit old town, tailors, beaches by bike'],
    ['Hue', 16.4637, 107.5909, 'Imperial citadel and royal tombs'],
    ['Ninh Binh', 20.2506, 105.9745, 'River boat rides through karst cliffs'],
    ['Hanoi', 21.0278, 105.8342, 'Old Quarter, egg coffee, base for Ha Long'],
    ['Ha Long Bay', 20.9101, 107.1839, 'Overnight boat among limestone islands'],
    ['Sapa', 22.3364, 103.8438, 'Rice terraces and mountain treks']],
  Cambodia: [['Stung Treng', 13.5259, 105.9683, 'Mekong town by the Laos border'],
    ['Phnom Penh', 11.5564, 104.9282, 'Royal Palace, history museums, riverside'],
    ['Siem Reap', 13.3633, 103.8564, 'Angkor Wat temples at sunrise'],
    ['Kampot', 10.6104, 104.1815, 'Riverside town, pepper farms, Bokor mountain'],
    ['Koh Rong', 10.7105, 103.2394, 'Island beaches, glowing plankton at night']],
  Laos: [['Huay Xai', 20.2763, 100.4128, 'Border town; slow boat down the Mekong'],
    ['Luang Prabang', 19.8856, 102.1347, 'Temples, Kuang Si waterfalls, night market'],
    ['Vang Vieng', 18.9235, 102.4478, 'Tubing, caves, hot-air balloons'],
    ['Vientiane', 17.9757, 102.6331, 'Laid-back capital, Mekong sunsets'],
    ['Si Phan Don', 13.9661, 105.9203, '"4000 Islands": hammocks, cycling, Mekong falls']],
  Philippines: [['Manila', 14.5995, 120.9842, 'Intramuros, food scene, main flight hub'],
    ['El Nido', 11.1956, 119.4075, 'Island-hopping, lagoons, beaches'],
    ['Coron', 11.9986, 120.2043, 'Shipwreck snorkeling, Kayangan Lake'],
    ['Siargao', 9.8482, 126.0458, 'Surfing and an easygoing island scene'],
    ['Cebu', 10.3157, 123.8854, 'Canyoneering, waterfalls, whale sharks'],
    ['Bohol', 9.85, 124.1435, 'Chocolate Hills, tarsiers, Panglao beaches']],
};
const placeInfo = (name) => {
  for (const [country, list] of Object.entries(ASIA_PLACES)) {
    const p = list.find(([n]) => n === name);
    if (p) return { name: p[0], country, lat: p[1], lng: p[2], blurb: p[3] };
  }
  return null;
};
const ASIA_SEASON = {
  Thailand: 'April is the hottest month. Songkran, the Thai New Year water festival (Apr 13–15), is a huge nationwide party: expect water fights everywhere, closures and packed transport, so book rooms and buses ahead.',
  China: 'Spring is mild and pleasant in Yunnan and Sichuan. Avoid the May Day holiday (May 1–5), when trains and sights are packed. US passport holders can usually visit visa-free for up to 10 days when passing through to a third country (for example arriving from Europe and leaving for Laos), within approved regions and ports. Check the current rules before booking.',
  Vietnam: 'April–May is dry and hot in the center (Hoi An, Hue), which is great beach time. The north is pleasant in April and humid by May; the south\'s rains start mid-May. Apr 30 – May 1 holidays make domestic travel busy.',
  Cambodia: 'The hottest time of year (35°C+): see Angkor at sunrise and rest at midday. Khmer New Year (mid-April) brings closures and full buses. Rains begin in May.',
  Laos: 'Hot season, and March–April can be hazy from field burning in the north. Lao New Year (mid-April) is a huge water festival, especially in Luang Prabang, so book rooms ahead.',
  Philippines: 'Dry season runs through May: the best island-hopping weather, but very hot. Domestic flights and island transfers fill up, so book ahead.',
};
const ASIA_PRESETS = [
  { name: 'Your plan', note: 'Thailand → overland through Laos, Cambodia, Vietnam → Philippines',
    stops: [['Bangkok', 7], ['Chiang Khong', 2], ['Huay Xai', 1], ['Luang Prabang', 2], ['Vientiane', 1], ['Si Phan Don', 1],
      ['Stung Treng', 1], ['Siem Reap', 2], ['Phnom Penh', 1], ['Ho Chi Minh City', 3], ['Hoi An', 4], ['Hanoi', 3],
      ['Manila', 2], ['El Nido', 8]] },
  { name: 'China first', note: 'China → train to Laos → Cambodia → Vietnam → Philippines',
    stops: [['Chengdu', 3], ['Kunming', 2], ['Dali', 3], ['Luang Prabang', 4], ['Vang Vieng', 3], ['Siem Reap', 3], ['Phnom Penh', 2],
      ['Ho Chi Minh City', 3], ['Hoi An', 4], ['Hanoi', 3], ['El Nido', 5], ['Coron', 3], ['Manila', 2]] },
  { name: 'Slower pace', note: 'Fewer moves, longer stays',
    stops: [['Ho Chi Minh City', 4], ['Hoi An', 6], ['Siem Reap', 4], ['Luang Prabang', 6], ['El Nido', 8], ['Manila', 3]] },
  { name: 'More island time', note: 'Shorter mainland, longer Philippines',
    stops: [['Hoi An', 5], ['Hanoi', 3], ['Siem Reap', 3], ['Luang Prabang', 4], ['Siargao', 6], ['Bohol', 4], ['El Nido', 5], ['Manila', 2]] },
];

const asiaStops = () => sortedStops().filter((s) => s.continent === 'Asia');
function planWindow() {
  const plan = state.asiaPlan;
  const first = asiaStops()[0];
  const start = plan?.start || first?.arrive || toISO(addDays(parseDate(state.trip.end), -36));
  const end = plan?.end || state.trip.end;
  return { start, end: end > start ? end : state.trip.end };
}
function currentPlan() {
  if (!state.asiaPlan) {
    state.asiaPlan = {
      start: '', end: '',
      stops: asiaStops().map((s) => ({ name: s.name, country: s.country, lat: s.lat, lng: s.lng, nights: Math.max(1, daysBetween(s.arrive, s.depart)) })),
    };
  }
  return state.asiaPlan;
}
const RAIL_LAOS = ['Luang Prabang', 'Vang Vieng', 'Vientiane'];
function planMode(a, b) {
  const pair = [a.name, b.name].sort().join('|');
  if (pair === 'Huay Xai|Luang Prabang') return 'Ferry'; // the two-day Mekong slow boat
  // China's high-speed rail and the China–Laos railway (Kunming ↔ Luang Prabang ↔ Vientiane).
  const rail = (x) => x.country === 'China' || RAIL_LAOS.includes(x.name);
  if (rail(a) && rail(b) && haversine(a, b) < 1500) return 'Train';
  // Neighboring countries on the mainland are usually crossed overland.
  const mainland = ['Thailand', 'Laos', 'Cambodia', 'Vietnam'];
  if (a.country !== b.country && mainland.includes(a.country) && mainland.includes(b.country) && haversine(a, b) < 700) return 'Bus';
  if (a.country === b.country && a.country === 'Philippines') return haversine(a, b) > 150 ? 'Plane' : 'Ferry';
  return a.country !== b.country || haversine(a, b) > 450 ? 'Plane' : 'Bus';
}
function fitPlan() {
  const plan = currentPlan();
  const { start, end } = planWindow();
  const avail = daysBetween(start, end);
  const total = plan.stops.reduce((n, p) => n + p.nights, 0);
  if (!plan.stops.length || !total || avail < plan.stops.length) return;
  const exact = plan.stops.map((p) => (p.nights / total) * avail);
  plan.stops.forEach((p, i) => { p.nights = Math.max(1, Math.floor(exact[i])); });
  let diff = avail - plan.stops.reduce((n, p) => n + p.nights, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; diff !== 0 && k < 500; k++) {
    const i = order[k % order.length][1];
    if (diff > 0) { plan.stops[i].nights++; diff--; } else if (plan.stops[i].nights > 1) { plan.stops[i].nights--; diff++; }
  }
}

function renderPlanner() {
  if (readOnly) return;
  const plan = currentPlan();
  const { start, end } = planWindow();
  const avail = daysBetween(start, end);
  const planned = plan.stops.reduce((n, p) => n + p.nights, 0);
  const f = $('#plan-window').elements;
  if (document.activeElement !== f.start) f.start.value = start;
  if (document.activeElement !== f.end) f.end.value = end;
  const diff = avail - planned;
  $('#plan-fit-note').innerHTML = `<strong>${avail}</strong> nights available · <strong>${planned}</strong> planned${diff ? ` · <span class="${diff < 0 ? 'over' : ''}">${diff < 0 ? `${-diff} too many` : `${diff} unplanned`}</span>` : ' · fits exactly'}`;
  $('#plan-fit').hidden = !diff || !plan.stops.length;

  $('#plan-presets').innerHTML = ASIA_PRESETS.map((p, i) => `
    <button type="button" class="preset" data-preset="${i}"><strong>${p.name}</strong><span>${p.note} · ${p.stops.length} stops</span></button>`).join('')
    + '<button type="button" class="preset" data-preset="current"><strong>Current trip</strong><span>Start from the stops on your trip now</span></button>';

  const list = $('#plan-list');
  let cursor = parseDate(start);
  list.innerHTML = plan.stops.length ? '' : '<li class="empty">No places yet. Pick a starting route above or add places below.</li>';
  plan.stops.forEach((p, i) => {
    if (i > 0) {
      const prev = plan.stops[i - 1];
      const mode = planMode(prev, p);
      const leg = document.createElement('li');
      leg.className = 'leg';
      leg.innerHTML = `${transportIcon(mode)} ${mode} · ${Math.round(haversine(prev, p)).toLocaleString()} km`;
      list.appendChild(leg);
    }
    const arrive = toISO(cursor);
    cursor = addDays(cursor, p.nights);
    const info = placeInfo(p.name);
    const li = document.createElement('li');
    li.className = 'plan-row';
    li.dataset.i = i;
    li.innerHTML = `
      <span class="num">${i + 1}</span>
      <div class="plan-body">
        <div class="title">${escapeHTML(p.name)} <span class="muted plan-country">${escapeHTML(p.country)}</span></div>
        <div class="meta">${fmtDate(arrive)} → ${fmtDate(toISO(cursor))}${info ? ` · ${escapeHTML(info.blurb)}` : ''}</div>
      </div>
      <div class="plan-ctrl">
        <div class="stepper"><button type="button" data-act="minus" aria-label="One night less">−</button><span>${p.nights}<small> n</small></span><button type="button" data-act="plus" aria-label="One night more">+</button></div>
        <button type="button" class="ghost" data-act="up" aria-label="Move earlier"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" class="ghost" data-act="down" aria-label="Move later"${i === plan.stops.length - 1 ? ' disabled' : ''}>↓</button>
        <button type="button" class="ghost" data-act="remove" aria-label="Remove">×</button>
      </div>`;
    list.appendChild(li);
  });

  const add = $('#plan-add-place');
  if (!add.options.length) {
    add.innerHTML = Object.entries(ASIA_PLACES).map(([country, places]) => `<optgroup label="${country}">${places.map(([n]) => `<option>${n}</option>`).join('')}</optgroup>`).join('');
  }

  const legs = plan.stops.map((p) => ({ ...p, continent: 'Asia' }));
  legs.forEach((p, i) => { p.transport = i ? planMode(plan.stops[i - 1], p) : 'Plane'; });
  const lastEurope = sortedStops().filter((s) => s.continent !== 'Asia' && s.depart <= start).at(-1);
  const cost = predictCost(legs, lastEurope ?? state.trip.home, state.trip.home);
  const flights = legs.filter((p, i) => i && p.transport === 'Plane').length;
  const countries = [...new Set(plan.stops.map((p) => p.country))];
  $('#plan-summary').innerHTML = plan.stops.length
    ? `<div><span class="muted">Estimated cost</span><strong>${usd(cost.total)}</strong></div>
       <div><span class="muted">Countries</span><strong>${countries.length}</strong></div>
       <div><span class="muted">Flights inside Asia</span><strong>${flights}</strong></div>
       <div><span class="muted">Stops</span><strong>${plan.stops.length}</strong></div>` : '';
  $('#plan-season').innerHTML = countries.filter((c) => ASIA_SEASON[c])
    .map((c) => `<div class="season"><strong>${c}</strong><p>${ASIA_SEASON[c]}</p></div>`).join('')
    || '<p class="muted">Add places to see what to expect in April and May.</p>';
  $('#plan-apply').disabled = !plan.stops.length || diff < 0;
  $('#plan-apply-note').textContent = diff < 0 ? `Trim ${-diff} night${diff === -1 ? '' : 's'} (or tap Fit to dates) before putting this on your trip.` : '';
}

$('#plan-list').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  const row = e.target.closest('.plan-row');
  if (!btn || !row) return;
  const stops = currentPlan().stops;
  const i = Number(row.dataset.i);
  const act = btn.dataset.act;
  if (act === 'plus') stops[i].nights = Math.min(60, stops[i].nights + 1);
  if (act === 'minus') stops[i].nights = Math.max(1, stops[i].nights - 1);
  if (act === 'up' && i > 0) [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
  if (act === 'down' && i < stops.length - 1) [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
  if (act === 'remove') stops.splice(i, 1);
  save();
  renderPlanner();
});
$('#plan-presets').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-preset]');
  if (!btn) return;
  const plan = currentPlan();
  if (btn.dataset.preset === 'current') {
    const { start, end } = plan;
    state.asiaPlan = null;
    Object.assign(currentPlan(), { start, end });
  } else {
    plan.stops = ASIA_PRESETS[Number(btn.dataset.preset)].stops.map(([name, nights]) => {
      const p = placeInfo(name);
      return { name: p.name, country: p.country, lat: p.lat, lng: p.lng, nights };
    });
    fitPlan();
  }
  save();
  renderPlanner();
});
$('#plan-add').addEventListener('click', () => {
  const p = placeInfo($('#plan-add-place').value);
  if (!p) return;
  currentPlan().stops.push({ name: p.name, country: p.country, lat: p.lat, lng: p.lng, nights: 3 });
  save();
  renderPlanner();
});
$('#plan-window').addEventListener('change', (e) => {
  const f = e.currentTarget.elements;
  if (!f.start.value || !f.end.value || f.end.value <= f.start.value) return;
  Object.assign(currentPlan(), { start: f.start.value, end: f.end.value });
  save();
  renderPlanner();
});
$('#plan-fit').addEventListener('click', () => { fitPlan(); save(); renderPlanner(); });
$('#plan-apply').addEventListener('click', () => {
  const plan = currentPlan();
  const { start } = planWindow();
  const old = asiaStops().filter((s) => s.depart > start);
  const keep = old.filter((s) => s.status === 'booked');
  const replaced = old.length - keep.length;
  if (!confirm(`Put this ${plan.stops.length}-stop route on your trip as tentative stops?${replaced ? ` It replaces ${replaced} tentative Asia stop${replaced === 1 ? '' : 's'}.` : ''}${keep.length ? ` Booked stops (${keep.map((s) => s.name).join(', ')}) stay as they are.` : ''}`)) return;
  placePlanOnTrip(plan.stops, start);
  save();
  render(true);
  goTo('trip');
});

// Replace the tentative Asia stops from `start` on with planned places (booked stops stay).
function placePlanOnTrip(planStops, start) {
  const old = asiaStops().filter((s) => s.depart > start);
  const leg = old.find((s) => s.leg)?.leg || 'Southeast Asia';
  state.stops = state.stops.filter((s) => !(s.continent === 'Asia' && s.depart > start && s.status !== 'booked' && !isIdea(s)));
  let cursor = parseDate(start);
  planStops.forEach((p, i) => {
    const arrive = toISO(cursor);
    cursor = addDays(cursor, p.nights);
    state.stops.push({
      id: uid(), name: p.name, country: p.country, lat: p.lat, lng: p.lng, arrive, depart: toISO(cursor),
      continent: 'Asia', transport: i ? planMode(planStops[i - 1], p) : 'Plane', status: 'tentative',
      rating: 0, notes: '', photo: '', leg,
    });
  });
}

// ---------- Discover: free recommendations from Wikivoyage ----------
//
// Wikivoyage is the free, traveler-written guide (CC BY-SA). Its city
// articles list places as templates like {{see | name=... | content=...}}
// under See / Do / Eat / Drink / Buy. We read those lists through the public
// MediaWiki API (no key, no account) and rank them with the travel profile.

const WV_API = 'https://en.wikivoyage.org/w/api.php';
const WV_CACHE_DAYS = 7;
const LISTING_TYPES = ['see', 'do', 'eat', 'drink', 'buy'];
const TYPE_LABEL = { see: 'See', do: 'Do', eat: 'Eat', drink: 'Drink', buy: 'Shop' };
const discover = { stopId: null, place: '', listings: [], cat: 'all', shown: 20, loading: false, error: '' };

async function wvFetch(titles) {
  const url = `${WV_API}?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1` +
    `&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(titles.join('|'))}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wikivoyage responded ${res.status}`);
  const data = await res.json();
  return (data.query?.pages ?? [])
    .filter((p) => !p.missing && p.revisions)
    .map((p) => ({ title: p.title, text: p.revisions[0].slots.main.content }));
}

// Split a template body on top-level "|" (ignoring ones inside {{ }} or [[ ]]).
function templateParams(body) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let k = 0; k < body.length; k++) {
    const two = body.slice(k, k + 2);
    if (two === '{{' || two === '[[') { depth++; cur += two; k++; continue; }
    if (two === '}}' || two === ']]') { depth--; cur += two; k++; continue; }
    if (body[k] === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += body[k];
  }
  parts.push(cur);
  const params = {};
  parts.slice(1).forEach((p) => {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
  });
  return params;
}

// Wiki markup → plain text.
function cleanWiki(s = '') {
  let out = s;
  for (let i = 0; i < 3; i++) out = out.replace(/\{\{[^{}]*\}\}/g, ''); // nested templates
  return out
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, '$1')
    .replace(/\[https?:\/\/[^\]\s]+\]/g, '')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseListings(text, source) {
  const out = [];
  let heading = '';
  const re = /^(={2,4})\s*([^=\n]+?)\s*\1\s*$|\{\{\s*(see|do|eat|drink|buy|listing)\s*(?=[\n|}])/gim;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) { heading = m[2]; continue; }
    // Find the matching "}}" for this template.
    let depth = 0;
    let j = m.index;
    for (; j < text.length - 1; j++) {
      if (text[j] === '{' && text[j + 1] === '{') { depth++; j++; }
      else if (text[j] === '}' && text[j + 1] === '}') { depth--; j++; if (depth === 0) break; }
    }
    const p = templateParams(text.slice(m.index + 2, j - 1));
    re.lastIndex = j + 1;
    let type = m[3].toLowerCase();
    if (type === 'listing') type = (p.type || '').toLowerCase();
    const name = cleanWiki(p.name);
    if (!LISTING_TYPES.includes(type) || !name) continue;
    out.push({
      type, name, source, origin: 'Wikivoyage',
      section: heading,
      content: cleanWiki(p.content || p.description),
      alt: cleanWiki(p.alt),
      price: cleanWiki(p.price),
      hours: cleanWiki(p.hours),
      address: cleanWiki(p.address),
      url: /^https?:\/\//.test(p.url || '') ? p.url.trim() : '',
      lat: parseFloat(p.lat) || null,
      lng: parseFloat(p.long ?? p.lon) || null,
    });
  }
  return out;
}

// Load a city's listings (and its district pages, for big cities that
// split their listings by neighborhood). Cached in this browser for a week.
async function loadGuide(place) {
  const key = `wv2:${place.toLowerCase()}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < WV_CACHE_DAYS * 86400000) return cached;
  } catch { /* no cache */ }

  const [page] = await wvFetch([place]);
  if (!page) return { title: place, listings: [], goNext: [], missing: true };
  let listings = parseListings(page.text, page.title);
  const goNext = parseGoNext(page.text);
  const core = listings.filter((l) => l.type !== 'buy').length;
  const escaped = page.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const districts = [...new Set([...page.text.matchAll(new RegExp(`\\[\\[(${escaped}/[^\\]|#]+)`, 'g'))]
    .map((d) => d[1].trim()))].slice(0, 12);
  if (core < 15 && districts.length) {
    const pages = await wvFetch(districts);
    pages.forEach((d) => { listings = listings.concat(parseListings(d.text, d.title)); });
  }
  // The same place can appear on the city page and a district page.
  const seen = new Set();
  listings = listings.filter((l) => {
    const k = `${l.type}:${l.name.toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const result = { at: Date.now(), title: page.title, listings, goNext };
  try { localStorage.setItem(key, JSON.stringify(result)); } catch { /* storage full: skip cache */ }
  return result;
}

// Which Wikivoyage article to use for a stop: the city in its name, else the
// city its notes say it's pinned at ("pinned at Lisbon", "Fly into Hanoi").
function guidePlaceFor(s) {
  if (s.guidePlace) return s.guidePlace;
  if (s.name.trim().toLowerCase() !== s.country.trim().toLowerCase()) return s.name;
  const m = (s.notes || '').match(/pinned at ([^).]+)/i) || (s.notes || '').match(/fly into ([A-Z][^.,]+)/i);
  return m ? m[1].trim() : s.name;
}

// ---- ranking by the travel profile ----

const INTEREST_MATCH = {
  'Food & restaurants': { types: ['eat'], words: ['restaurant', 'tapas', 'dish', 'cuisine', 'food', 'tasting'] },
  'Cafés': { words: ['café', 'cafe', 'coffee', 'bakery', 'pastry', 'pastéis', 'brunch'] },
  'Nightlife': { types: ['drink'], words: ['bar', 'club', 'nightlife', 'cocktail', 'party', 'late'] },
  'Live music': { words: ['music', 'jazz', 'fado', 'flamenco', 'concert', 'live band', 'dj', 'gig'] },
  'Festivals & events': { words: ['festival', 'carnival', 'fiesta', 'celebration', 'event', 'parade'] },
  'Museums & history': { words: ['museum', 'history', 'historic', 'castle', 'palace', 'ruins', 'fortress', 'archaeolog', 'medieval', 'roman'] },
  'Architecture': { words: ['cathedral', 'church', 'basilica', 'architecture', 'tower', 'mosque', 'temple', 'gaudí', 'gothic', 'baroque'] },
  'Art': { words: ['art', 'gallery', 'painting', 'mural', 'street art', 'exhibition'] },
  'Local culture': { words: ['traditional', 'local', 'craft', 'neighbourhood', 'neighborhood', 'souk', 'medina', 'cooking class'] },
  'Hiking & nature': { words: ['hike', 'hiking', 'trail', 'park', 'garden', 'mountain', 'nature', 'lake', 'waterfall', 'canyon', 'cave'] },
  'Beaches': { words: ['beach', 'coast', 'swim', 'island', 'bay'] },
  'Sports': { words: ['football', 'stadium', 'surf', 'bike', 'cycling', 'kayak', 'climb', 'dive', 'diving'] },
  'Markets & shopping': { types: ['buy'], words: ['market', 'shop', 'shopping', 'bazaar', 'souk', 'boutique'] },
  'Photography': { words: ['viewpoint', 'view', 'panoram', 'sunset', 'sunrise', 'miradouro', 'lookout', 'rooftop'] },
  'Wellness': { words: ['spa', 'bath', 'thermal', 'hammam', 'yoga', 'massage', 'hot spring'] },
};

function scoreListing(l, profile) {
  const text = `${l.name} ${l.alt} ${l.content} ${l.section}`.toLowerCase();
  const reasons = [];
  let score = l.type === 'see' || l.type === 'do' ? 1 : 0;
  if (l.content.length > 60) score += 0.5; // a real description usually means a notable place

  (profile.interests || []).forEach((interest) => {
    const rule = INTEREST_MATCH[interest];
    if (!rule) return;
    const hit = (rule.types || []).includes(l.type) || rule.words.some((w) => text.includes(w));
    if (hit) { score += 3; reasons.push(interest); }
  });
  if (profile.rhythm === 'Night owl' && (l.type === 'drink' || /\bnight|late\b/.test(text))) score += 1;
  if (profile.rhythm === 'Early bird' && /sunrise|morning|breakfast/.test(text)) score += 1;
  const tier = l.section.toLowerCase();
  if (profile.budget === 'Shoestring') {
    if (tier.includes('budget') || /\bfree\b/.test(text)) { score += 2; reasons.push('Budget-friendly'); }
    if (tier.includes('splurge')) score -= 2;
  }
  if (profile.budget === 'Happy to splurge sometimes' && tier.includes('splurge')) score += 1;
  if (profile.food === 'Try anything once' && l.type === 'eat' && /traditional|local|street food|market/.test(text)) score += 1;

  // Nightlife and outdoor style.
  if (profile.nightlife === 'Dinner and a drink, home by midnight' && (l.type === 'drink' || /nightclub|\bclub\b/.test(text))) score -= 2;
  if (profile.nightlife === 'Bars and live music' && (l.type === 'drink' || /live music|jazz|concert|\bbar\b|\bpub\b/.test(text)) && !/nightclub/.test(text)) {
    score += 1.5; reasons.push('Your nightlife');
  }
  if (profile.nightlife === 'Clubs until sunrise' && /nightclub|\bclubs?\b|dance|\bdj\b|late/.test(text)) { score += 2.5; reasons.push('Your nightlife'); }
  const outdoorish = /hike|hiking|trail|trek|mountain|nature|canyon|waterfall|gorge|national park/.test(text);
  const adventure = /dive|diving|snorkel|kayak|raft|climb|surf|zipline|zip line|paraglid|motorbike|canyoning/.test(text);
  if (profile.outdoors === 'Easy walks and parks' && /\bpark\b|garden|promenade|waterfront/.test(text)) score += 0.5;
  if (profile.outdoors === 'Day hikes' && outdoorish) { score += 2; reasons.push('Outdoors'); }
  if (/^Big adventures/.test(profile.outdoors || '') && (outdoorish || adventure)) { score += adventure ? 3 : 2; reasons.push('Adventure'); }
  if (profile.travelWith === 'A group of friends' && /group|pub crawl|hostel|tour|party/.test(text)) score += 0.5;
  if (profile.travelWith === 'Solo' && /walking tour|free tour|hostel|café|cafe|class/.test(text)) score += 0.5;
  // Things to avoid sink to the bottom.
  const avoid = str(profile.avoid).toLowerCase().split(/[^a-zà-ÿ]+/).filter((w) => w.length >= 5).map((w) => w.replace(/s$/, ''));
  if (avoid.some((w) => text.includes(w))) score -= 4;

  // Words from your goals and must-dos (e.g. "Sahara", "cooking class").
  (profile.afternoon || []).forEach((a) => { if (AFTERNOON[a]?.test(text)) { score += 1.5; reasons.push('Your afternoons'); } });
  if ((profile.music || []).some((m) => MUSIC[m]?.test(text)) && (l.type === 'drink' || /club|bar|venue|music/.test(text))) { score += 2; reasons.push('Your music'); }
  const splurge = profile.splurge || [];
  if (splurge.includes('Food') && l.type === 'eat' && tier.includes('splurge')) score += 1;
  if (splurge.includes('Experiences and tours') && /tour|class|experience|cruise|excursion/.test(text)) score += 1;
  const goalWords = `${profile.goals || ''} ${(profile.bucket || []).map((b) => b.text).join(' ')}`.toLowerCase()
    .split(/[^a-zà-ÿ]+/).filter((w) => w.length >= 5);
  if (goalWords.some((w) => text.includes(w))) { score += 3; reasons.push('Your goals'); }

  return { score, reasons: [...new Set(reasons)] };
}

// ---- wishlist ----

const wishlistFor = (stopId) => state.wishlist.filter((w) => w.stopId === stopId);
const isSaved = (stopId, name) => state.wishlist.some((w) => w.stopId === stopId && w.name === name);

function toggleSaved(l) {
  const id = discover.stopId;
  if (isSaved(id, l.name)) {
    state.wishlist = state.wishlist.filter((w) => !(w.stopId === id && w.name === l.name));
  } else {
    state.wishlist.push({
      id: uid(), stopId: id, done: false,
      name: l.name, type: l.type, content: l.content, lat: l.lat, lng: l.lng, url: l.url,
      place: discover.place,
    });
  }
  save();
  render();
}

const mapsLink = (l, place) => l.lat && l.lng
  ? `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.name}, ${place}`)}`;

// ---- rendering ----
//
// Tabs say when: Don't miss (dated things during your stay), Anytime (the
// best places, ranked for you), Day trips, Nearby (close to the centre).
// Sub-tabs say what, with counts. Cards stay light: a photo or icon, the
// type, the name, one line and two facts. Tap for the full sheet.

const DISC_TABS = [['dont', "Don't miss"], ['any', 'Anytime'], ['trips', 'Day trips'], ['near', 'Nearby']];
Object.assign(discover, { tab: 'any', sub: 'top', events: [] });

const OUTDOOR_RE = /\bpark\b|garden|beach|hike|hiking|trail|viewpoint|miradouro|lookout|nature|mountain|lake|waterfall|river walk|promenade|cliff|canyon/i;
const NIGHT_RE = /\bbar\b|\bpub\b|club|cocktail|nightlife|live music|jazz|fado|flamenco|rooftop/i;
const FREE_RE = /\bfree\b|no charge|free entry|admission free/i;
const MARKET_RE = /market|mercado|mercat|mercato|markt|feira|rastro|souk|bazaar|flea|marché/i;
const textOf = (l) => `${l.name} ${l.content || ''} ${l.section || ''}`;
const hideKey = (l) => `${discover.stopId}|${normName(l.name)}`;
const isHidden = (l) => state.notForMe.includes(hideKey(l));

function discoverStops() {
  return sortedStops().filter((s) => s.depart >= toISO(today()));
}

// Ranked, de-duplicated places for this stop (not counting ones you hid).
function rankedPicks() {
  return combinedListings().filter((l) => !isHidden(l)).map((l) => rankListing(l)).sort((a, b) => b.score - a.score);
}

// Sub-tabs for a tab: [key, label, items].
function discSubtabs(tab, ranked, stop) {
  const items = (fn) => ranked.filter(({ l }) => fn(l));
  if (tab === 'any') {
    const core = ranked.filter(({ l }) => l.type !== 'buy');
    const saved = wishlistFor(stop.id).map((w) => ({ l: { ...w, origins: [] }, reasons: [], score: 0, saved: true }));
    return [
      ['top', 'Top 10', core.slice(0, 10)],
      ['see', 'Sights', items((l) => l.type === 'see')],
      ['food', 'Food & drink', items((l) => l.type === 'eat' || (l.type === 'drink' && !/club/i.test(textOf(l))))],
      ['out', 'Outdoors', items((l) => OUTDOOR_RE.test(textOf(l)))],
      ['night', 'Nightlife', items((l) => l.type === 'drink' || NIGHT_RE.test(textOf(l)))],
      ['free', 'Free', items((l) => FREE_RE.test(textOf(l)) || /viewpoint|park|garden/i.test(l.content || ''))],
      ['saved', 'Saved', saved],
    ];
  }
  if (tab === 'dont') {
    const t = toISO(today());
    const ev = discover.events.filter((e) => e.weekly || (e.to || e.sort) >= t) // nothing that's already over
      .map((e) => ({ l: e, ...eventScore(e), event: true }));
    const markets = items((l) => MARKET_RE.test(l.name) || (l.type === 'buy' && MARKET_RE.test(l.content || ''))).slice(0, 12);
    const forYou = ev.filter((x) => x.score >= 2).sort((a, b) => b.score - a.score || a.l.sort.localeCompare(b.l.sort));
    const of = (...kinds) => ev.filter((x) => kinds.includes(x.l.kind));
    return [
      ...(forYou.length ? [['you', 'For you', forYou]] : []),
      ['all', 'All', [...ev, ...markets.slice(0, 4)]],
      ['fest', 'Festivals', of('Festival')],
      ['music', 'Concerts', of('Concert')],
      ['sport', 'Sports', of('Sports')],
      ['culture', 'Culture', of('Culture', 'Show', 'Food', 'Event')],
      ['hol', 'Holidays', of('Holiday')],
      ['market', 'Markets', markets],
    ];
  }
  if (tab === 'trips') {
    return [['all', 'All', (discover.goNext || []).map((g) => ({ l: { ...g, type: 'trip', wikiTitle: g.page, content: g.text ? g.text[0].toUpperCase() + g.text.slice(1) : '' }, reasons: [], score: 0, trip: true }))]];
  }
  // Nearby: within 2.5 km of the centre, closest first.
  const near = ranked.filter(({ l }) => l.lat && l.lng && l.type !== 'buy')
    .map((x) => ({ ...x, km: haversine(stop, { lat: x.l.lat, lng: x.l.lng }) }))
    .filter((x) => x.km <= 2.5).sort((a, b) => a.km - b.km);
  return [
    ['all', 'All', near],
    ['see', 'See & do', near.filter(({ l }) => l.type === 'see' || l.type === 'do')],
    ['food', 'Food & drink', near.filter(({ l }) => l.type === 'eat' || l.type === 'drink')],
  ];
}

const TILE_ICON = { see: 'pin', do: 'ticket', eat: 'stay', drink: 'users', buy: 'ticket', trip: 'train', Festival: 'users', Holiday: 'alert', Concert: 'ticket', Sports: 'ticket', Show: 'ticket', Event: 'ticket', Culture: 'pin', Food: 'stay' };
const typeLabel = (x) => x.event ? x.l.kind : x.trip ? 'Day trip' : (x.l.content || '').split(' · ')[0] && x.l.origins?.[0] === 'OpenStreetMap'
  ? (x.l.content || '').split(' · ')[0] : ({ see: 'Sight', do: 'Activity', eat: 'Food', drink: 'Drinks', buy: 'Shopping' }[x.l.type] || 'Place');

function cardFacts(x) {
  const l = x.l;
  if (x.event) return [l.when, l.confirm ? 'Dates to confirm' : l.where || l.price].filter(Boolean);
  if (x.trip) return [];
  const facts = [];
  if (x.km != null) facts.push(x.km < 1 ? `${Math.round(x.km * 1000 / 50) * 50} m` : `${x.km.toFixed(1)} km`);
  if (l.hours) facts.push(l.hours.length > 28 ? `${l.hours.slice(0, 26)}…` : l.hours);
  if (l.price) facts.push(l.price.length > 24 ? `${l.price.slice(0, 22)}…` : l.price);
  if ((l.origins || []).length > 1) facts.push(`${l.origins.length} sources`);
  if (x.reasons?.length && facts.length < 2) facts.push(x.reasons[0].replace(/^Recommended by \d+ sources$/, 'Well reviewed'));
  return facts.slice(0, 2);
}
const oneLine = (t = '') => {
  const clean = t.split(' · ').filter((p) => !/^[A-Z][a-z]+( [a-z]+)?$/.test(p) || t.indexOf(' · ') < 0).join(' · ') || t;
  const first = clean.split(/(?<=[.!?])\s/)[0];
  return first.length > 110 ? `${first.slice(0, 107)}…` : first;
};

function renderDiscover() {
  const stops = discoverStops().length ? discoverStops() : sortedStops();
  const select = $('#discover-stop');
  if (!stops.some((s) => s.id === discover.stopId)) discover.stopId = stops[0]?.id ?? null;
  const t = toISO(today());
  select.innerHTML = stops.map((s) =>
    `<option value="${s.id}">${escapeHTML(s.name)} · ${s.arrive <= t && t < s.depart ? 'Now' : fmtDate(s.arrive)}</option>`).join('');
  select.value = discover.stopId ?? '';
  const stop = state.stops.find((s) => s.id === discover.stopId);
  const status = $('#discover-status');
  const list = $('#discover-list');
  if (!stop) {
    status.hidden = false;
    status.textContent = 'Add some stops to your trip to get recommendations.';
    list.innerHTML = '';
    return;
  }
  if (document.activeElement !== $('#discover-place')) $('#discover-place').value = discover.place || guidePlaceFor(stop);
  loadEvents(stop);

  const ranked = discover.loading ? [] : rankedPicks();
  // Tabs, then sub-tabs with counts (empty ones hide, except the first and Saved).
  $('#disc-tabs').innerHTML = DISC_TABS.map(([k, label]) =>
    `<button type="button" role="tab" class="${discover.tab === k ? 'active' : ''}" aria-selected="${discover.tab === k}" data-tab="${k}">${label}</button>`).join('');
  const subs = discSubtabs(discover.tab, ranked, stop).filter(([k, , items], i) => i === 0 || items.length || k === 'saved');
  if (!subs.some(([k]) => k === discover.sub)) discover.sub = subs[0][0];
  $('#disc-subtabs').hidden = subs.length < 2;
  $('#disc-subtabs').innerHTML = subs.map(([k, label, items]) =>
    `<button type="button" class="chip${discover.sub === k ? ' active' : ''}" data-sub="${k}">${label} <span class="n">${items.length}</span></button>`).join('');

  list.innerHTML = '';
  $('#discover-more').hidden = true;
  if (discover.loading) {
    status.hidden = false;
    status.textContent = `Finding the good stuff in ${discover.place}…`;
    return;
  }
  const items = subs.find(([k]) => k === discover.sub)[2];
  status.hidden = items.length > 0;
  status.textContent = discover.tab === 'dont' ? `Nothing of this kind found for ${stop.name} during your stay yet. Try the links below or Ask Claude.`
    : discover.tab === 'trips' ? `No day trips listed for ${discover.place}. Ask Claude for ideas.`
    : discover.sub === 'saved' ? 'Tap the bookmark on anything to save it here.'
    : discover.error || 'Nothing here yet. Try another tab.';
  if (discover.error && items.length && discover.tab === 'any') { status.hidden = false; status.textContent = `${discover.error} Showing places from OpenStreetMap and Wikipedia instead.`; }

  // Must see: the top three that more than one source (or the travel guide) backs.
  const top = new Set(discover.tab === 'any' ? ranked.filter(({ l }) => (l.origins || []).length > 1 || (l.origins || []).includes('Wikivoyage')).slice(0, 3).map(({ l }) => l.name) : []);
  items.slice(0, discover.shown).forEach((x, i) => list.appendChild(discCard(x, stop, x.event ? !!x.l.big : top.has(x.l.name) || (x.l.origins || []).length > 2, discover.sub === 'top' ? i + 1 : 0)));
  $('#disc-blurb').textContent = discBlurb(stop, items.length);
  const mine = (myProfile().bucket || []).filter((b) => bucketStop(b)?.id === stop.id || (b.where && [stop.name, stop.country].some((x) => str(x).trim().toLowerCase() === b.where.trim().toLowerCase())));
  const bucketEl = $('#disc-bucket');
  bucketEl.hidden = !mine.length || discover.tab !== 'any';
  bucketEl.innerHTML = mine.length ? `<span class="disc-extra-label">On your bucket list here</span>${mine.map((b) => {
    const todo = state.todos.find((t) => t.id === b.todoId);
    return `<span class="pq-chip${todo?.done ? ' done' : ''}">${todo?.done ? 'Done · ' : ''}${escapeHTML(b.text)}</span>`;
  }).join('')}` : '';
  // What's on: links to each city's own event calendars (they open in the browser; nothing is sent from the app).
  const extra = $('#disc-extra');
  extra.hidden = discover.tab !== 'dont';
  if (!extra.hidden) {
    const city = guidePlaceFor(stop) || stop.name;
    const links = whatsOnLinks(city).map(([label, url]) => `<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)}</a>`);
    extra.innerHTML = `<span class="disc-extra-label">What’s on in ${escapeHTML(city)}</span>${links.join('')}`;
  }
  $('#discover-more').hidden = items.length <= discover.shown;
  $('#discover-source').href = `https://en.wikivoyage.org/wiki/${encodeURIComponent((discover.title || discover.place).replace(/ /g, '_'))}`;
  loadCardPhotos();
}

function discBlurb(stop, n) {
  const city = discover.place || stop.name;
  if (discover.tab === 'dont') {
    if (discover.sub === 'you') return `What's on while you're in ${city}, picked from your travel profile.`;
    return `Only happening while you're in ${city}, soonest first.`;
  }
  if (discover.tab === 'trips') return `Places worth a day out from ${city}. Tap one to see its guide.`;
  if (discover.tab === 'near') return `Within a short walk of central ${city}, closest first.`;
  if (discover.sub === 'top') return `If you only do ten things in ${city}. Mixed types, ranked for you.`;
  if (discover.sub === 'saved') return `Your saved places in ${city}.`;
  return `The ${n} best, ranked for you.`;
}

// Sights and activities usually have a Wikipedia article (with a photo) under the same name.
const hasWikiPhoto = (x) => !x.event && (x.l.wikiTitle || x.l.origins?.includes('Wikipedia') || ['see', 'do'].includes(x.l.type));

function discCard(x, stop, mustSee, rank = 0) {
  const l = x.l;
  const li = document.createElement('li');
  li.className = `disc-card${mustSee ? ' must' : ''}`;
  const saved = !x.event && !x.trip && isSaved(stop.id, l.name);
  const facts = cardFacts(x);
  const kindIcon = TILE_ICON[x.event ? l.kind : l.type] || 'pin';
  li.innerHTML = `
    <div class="disc-photo photo t-${escapeHTML(x.event ? l.kind : l.type || 'see')}"${hasWikiPhoto(x) ? ` data-wiki="${escapeHTML(l.wikiTitle || l.name)}"` : ''}><img alt="" /><span class="tile-icon">${icon(kindIcon)}</span>${rank ? `<span class="rank">#${rank}</span>` : ''}${x.event && !l.weekly ? `<span class="date-badge">${escapeHTML(parseDate(l.sort).toLocaleDateString(undefined, { month: 'short' }))}<b>${parseDate(l.sort).getDate()}</b></span>` : ''}</div>
    <div class="disc-body">
      <p class="disc-type">${mustSee ? `<span class="must-tag">${x.event ? (x.l.trip ? 'Worth the trip' : 'Headline') : 'Must see'}</span>` : ''}${escapeHTML(typeLabel(x))}</p>
      <h3 class="disc-name">${escapeHTML(l.name)}</h3>
      ${l.content || l.note ? `<p class="disc-line">${escapeHTML(oneLine(l.note || l.content))}</p>` : ''}
      ${facts.length ? `<p class="disc-facts">${facts.map(escapeHTML).join('<span>·</span>')}</p>` : ''}
    </div>
    ${x.event || x.trip ? '' : `<button type="button" class="bookmark${saved ? ' on' : ''}" aria-label="${saved ? 'Saved' : 'Save'}" aria-pressed="${saved}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4h11v16l-5.5-4-5.5 4z"/></svg></button>`}`;
  li.querySelector('.bookmark')?.addEventListener('click', (e) => { e.stopPropagation(); toggleSaved(l); });
  li.addEventListener('click', () => {
    if (x.trip) { discover.tab = 'any'; discover.sub = 'top'; $('#discover-place').value = l.page; loadDiscover(l.page); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    openPlace(x, stop);
  });
  // Swipe left: Not for me.
  if (!x.event && !x.trip && x.saved !== true) {
    let x0 = null; let y0 = 0;
    li.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    li.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = Math.abs(e.changedTouches[0].clientY - y0);
      x0 = null;
      if (dx < -70 && dy < 30) { li.classList.add('gone'); setTimeout(() => hidePick(l), 200); }
    });
  }
  return li;
}

function hidePick(l) {
  if (!isHidden(l)) state.notForMe.push(hideKey(l));
  if (isSaved(discover.stopId, l.name)) state.wishlist = state.wishlist.filter((w) => !(w.stopId === discover.stopId && w.name === l.name));
  save();
  renderDiscover();
  toast(`Hidden: ${l.name}`, 'Undo', () => {
    state.notForMe = state.notForMe.filter((k) => k !== hideKey(l));
    save();
    renderDiscover();
  });
}

// Photos for cards that have a Wikipedia article (one request for the batch).
async function loadCardPhotos() {
  const boxes = [...document.querySelectorAll('#discover-list .disc-photo[data-wiki]')];
  if (!boxes.length) return;
  const urls = await Atlas.wikiPhotos(boxes.map((b) => b.dataset.wiki));
  boxes.forEach((b) => {
    const url = urls[b.dataset.wiki];
    if (!url) return;
    const img = b.querySelector('img');
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => b.classList.add('has-photo');
    img.src = url;
  });
}

// The full sheet for one place.
const placeDialog = $('#place-dialog');
let placeOpen = null;
let placeOpenEvent = null;
function openPlace(x, stop) {
  const l = x.l;
  placeOpen = l;
  $('#place-type').textContent = [typeLabel(x), l.source || (l.origins || []).join(' · ')].filter(Boolean).join(' · ');
  placeOpenEvent = x.event ? x : null;
  $('#place-name').textContent = l.name;
  $('#place-text').textContent = l.content || l.note || '';
  $('#place-facts').innerHTML = [
    x.event && ['When', l.confirm ? `${l.when} (dates to confirm)` : l.when], l.where && ['Where', l.where.replace(/^In /, '')],
    l.hours && ['Hours', l.hours], l.price && ['Price', l.price], l.address && ['Address', l.address],
    x.km != null && ['From the centre', `${x.km.toFixed(1)} km`], x.reasons?.length && ['Why it’s here', x.reasons.join(', ')],
  ].filter(Boolean).map(([k, v]) => `<div><span class="k">${k}</span><span>${escapeHTML(String(v))}</span></div>`).join('');
  const saved = isSaved(stop.id, l.name);
  $('#place-save').textContent = saved ? 'Saved' : 'Save';
  $('#place-save').classList.toggle('on', saved);
  $('#place-map').href = mapsLink(l, discover.place);
  $('#place-web').hidden = !l.url;
  if (l.url) $('#place-web').href = l.url;
  $('#place-web').textContent = x.event && ['Concert', 'Sports', 'Show', 'Event'].includes(l.kind) ? 'Tickets' : 'Website';
  $('#place-save').hidden = !!x.event;
  $('#place-hide').hidden = !!x.event;
  $('#place-ask').href = askClaudeUrl(stop, x.event
    ? `Tell me about ${l.name} in ${discover.place} (${l.when}): is it worth it, how to get tickets or a good spot, what it costs, and anything to know before going.`
    : `Tell me about ${l.name} in ${discover.place}: is it worth it, the best time to go, how long to spend, and anything to know before going.`);
  const box = placeDialog.querySelector('.city-photo');
  box.classList.remove('has-photo');
  box.querySelector('.tile-icon').innerHTML = icon(TILE_ICON[x.event ? l.kind : l.type] || 'pin');
  const img = box.querySelector('img');
  img.removeAttribute('src');
  if (hasWikiPhoto(x)) {
    Atlas.wikiPhotos([l.wikiTitle || l.name], 960).then((u) => {
      const url = u[l.wikiTitle || l.name];
      if (!url || placeOpen !== l) return;
      img.crossOrigin = 'anonymous';
      img.onload = () => box.classList.add('has-photo');
      img.src = url;
    });
  }
  placeDialog.showModal();
}
$('#place-close').addEventListener('click', () => placeDialog.close());
placeDialog.addEventListener('click', (e) => { if (e.target === placeDialog) placeDialog.close(); });
$('#place-save').addEventListener('click', () => { if (placeOpen) toggleSaved(placeOpen); placeDialog.close(); });
$('#place-hide').addEventListener('click', () => { const l = placeOpen; placeDialog.close(); if (l) hidePick(l); });
$('#place-todo').addEventListener('click', () => {
  const l = placeOpen;
  if (!l) return;
  const ev = placeOpenEvent?.l === l ? l : null;
  const day = ev && !ev.weekly && isDayStr(ev.from || ev.sort) ? (ev.from || ev.sort) : '';
  state.todos.push({ id: uid(), text: ev && ev.url ? `Get tickets: ${l.name}` : `Go to ${l.name}`, due: day, stopId: discover.stopId, done: false });
  save();
  render();
  placeDialog.close();
  toast(`Added to To-Do: ${l.name}`);
});

// A small message at the bottom of the screen, with an optional action.
function toast(text, action, fn) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span>${escapeHTML(text)}</span>${action ? `<button type="button" class="link">${escapeHTML(action)}</button>` : ''}`;
  el.querySelector('button')?.addEventListener('click', () => { el.hidden = true; fn?.(); });
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4500);
}

// Dated things during the stay: the researched trip list, live concert and
// sports listings (Ticketmaster, when a key is set in config.js), then public holidays.
let eventsFor = '';
const fmtRange = (from, to) => (from === to ? fmtDate(from)
  : from.slice(0, 7) === to.slice(0, 7) ? `${fmtDate(from)}–${parseDate(to).getDate()}` : `${fmtDate(from)} – ${fmtDate(to)}`);
// City event calendars. Only pages that exist for that city; Songkick works everywhere.
const WHATS_ON = {
  Barcelona: [['Time Out', 'https://www.timeout.com/barcelona']],
  Madrid: [['Madrid tourism calendar', 'https://www.esmadrid.com/agenda'], ['Time Out', 'https://www.timeout.com/madrid']],
  Lisbon: [['Time Out', 'https://www.timeout.com/lisbon']],
  Porto: [['Time Out', 'https://www.timeout.com/porto']],
  Rome: [['Rome tourism: music', 'https://www.turismoroma.it/en/tipo-evento/music'], ['Time Out', 'https://www.timeout.com/rome']],
  Florence: [['Florence tourism calendar', 'https://www.feelflorence.it/en/events']],
  Prague: [['Prague concerts calendar', 'https://prague.eu/en/akce-kategorie/concerts'], ['Time Out', 'https://www.timeout.com/prague']],
  Vienna: [['Vienna tourism calendar', 'https://www.wien.info/en/now-on/events'], ['Time Out', 'https://www.timeout.com/vienna']],
  Budapest: [['Time Out', 'https://www.timeout.com/budapest']],
  Ljubljana: [['Ljubljana tourism calendar', 'https://www.visitljubljana.com/en/visitors/events/events-in-ljubljana/']],
  Bangkok: [['Time Out', 'https://www.timeout.com/bangkok']],
};
// For a stop named after a country, the cities it most likely means.
const WHATS_ON_COUNTRY = {
  Portugal: ['Lisbon', 'Porto'], Italy: ['Rome', 'Florence'], Czechia: ['Prague'], 'Czech Republic': ['Prague'],
  Austria: ['Vienna'], Hungary: ['Budapest'], Slovenia: ['Ljubljana'], Thailand: ['Bangkok'],
};
function whatsOnLinks(city) {
  const cities = WHATS_ON[city] ? [city] : WHATS_ON_COUNTRY[city];
  if (!cities) return [['Songkick (gigs)', `https://www.songkick.com/search?query=${encodeURIComponent(city)}&type=locations`]];
  const named = cities.length > 1 || cities[0] !== city;
  return cities.flatMap((c) => [
    ...WHATS_ON[c].map(([label, url]) => [named ? `${c}: ${label}` : label, url]),
    [named ? `${c}: Songkick` : 'Songkick (gigs)', `https://www.songkick.com/search?query=${encodeURIComponent(c)}&type=locations`],
  ]);
}

// Where headline events happen, to work out which stops are within reach.
const EVENT_PLACES = {
  Barcelona: [41.39, 2.17], Madrid: [40.42, -3.70], Valencia: [39.47, -0.38], Lisbon: [38.72, -9.14], Porto: [41.15, -8.61],
  Rome: [41.90, 12.50], Venice: [45.44, 12.33], Vienna: [48.21, 16.37], Budapest: [47.50, 19.04], Prague: [50.08, 14.44],
  Ljubljana: [46.06, 14.51], 'Alpe d’Huez': [45.09, 6.07], Amsterdam: [52.37, 4.90], Bangkok: [13.76, 100.50],
  'Luang Prabang': [19.89, 102.13], Manila: [14.60, 120.98], Marrakech: [31.63, -7.98], 'Siem Reap': [13.36, 103.86],
};
const REACH_KM = 1500; // about a short flight
const kmBetween = (a, b) => {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

async function loadEvents(stop) {
  const key = `${stop.id}:${stop.arrive}:${stop.depart}`;
  if (eventsFor === key) return;
  eventsFor = key;
  discover.events = [];
  if (isIdea(stop)) return;
  const cc = countryCodeOf(stop);
  const inStop = (from, to) => from <= stop.depart && to >= stop.arrive;
  const place = `${stop.name} ${stop.guidePlace || ''}`.toLowerCase();
  // A stop named after its country ("Italy") covers all of that country's cities.
  const countryStop = stop.name.trim().toLowerCase() === (stop.country || '').trim().toLowerCase();
  const cityOk = (e) => !e.city || place.includes(e.city.toLowerCase()) || (e.match || []).some((m) => place.includes(m)) || countryStop;
  // Weekdays the stay covers (0 = Sunday), for things that only happen on some days.
  const stayDays = new Set();
  for (let d = parseDate(stop.arrive); toISO(d) <= stop.depart && stayDays.size < 7; d = addDays(d, 1)) stayDays.add(d.getDay());
  const daysOk = (e) => !e.days || e.days.some((d) => stayDays.has(d));
  const curated = TRIP_EVENTS.filter((e) => e.cc === cc && cityOk(e) && daysOk(e) && (e.weekly || inStop(e.from, e.to)))
    .map((e) => {
      const from = e.weekly ? stop.arrive : e.from;
      const where = [e.where, e.city && countryStop ? `${e.where ? '' : 'In '}${e.city}` : ''].filter(Boolean).join(', ');
      return {
        ...e, kind: e.kind || 'Festival', type: e.kind || 'Festival', sort: e.weekly ? `${stop.arrive}~` : from,
        when: e.weekly ? weeklyWhen(e) : fmtRange(e.from, e.to), where,
      };
    });
  // Big events elsewhere that are within reach during the stay.
  const here = [stop.lat, stop.lng];
  // Skip ones another stop on the trip already puts you at.
  const atOtherStop = (e) => sortedStops().some((o) => o.id !== stop.id && o.arrive <= e.to && o.depart >= e.from && countryCodeOf(o) === e.cc
    && (o.name.trim().toLowerCase() === (o.country || '').trim().toLowerCase() || `${o.name} ${o.guidePlace || ''}`.toLowerCase().includes(e.city.toLowerCase())));
  const nearby = !stop.lat ? [] : TRIP_EVENTS.filter((e) => e.big && !e.weekly && EVENT_PLACES[e.city] && inStop(e.from, e.to) && !curated.some((c) => c.name === e.name) && !atOtherStop(e))
    .map((e) => ({ e, km: kmBetween(here, EVENT_PLACES[e.city]) }))
    .filter(({ e, km }) => km > 40 && km <= REACH_KM && myProfile().eventsTravel !== 'No' && (myProfile().eventsTravel !== 'Within the country' || e.cc === cc))
    .map(({ e, km }) => ({
      ...e, type: e.kind, sort: e.from, trip: true, when: fmtRange(e.from, e.to),
      where: `${e.city} · ${km < 400 ? `about ${Math.round(km / 10) * 10} km away` : 'a short flight away'}`, confirm: false,
      note: `${e.note}${e.confirm ? ' Date still to be confirmed.' : ''}`,
    }));
  curated.push(...nearby);
  discover.events = curated;
  const [ticketed, holidays] = await Promise.all([loadTicketed(stop), cc ? loadStayHolidays(stop, cc) : []]);
  if (eventsFor !== key) return;
  const dupe = (h) => curated.some((f) => f.name.toLowerCase().includes(h.name.toLowerCase()) || h.name.toLowerCase().includes(f.name.toLowerCase().split(' (')[0]));
  discover.events = [...curated, ...ticketed, ...holidays.filter((h) => !dupe(h))].sort((a, b) => a.sort.localeCompare(b.sort));
  if (!$('#view-discover').hidden) renderDiscover();
}

const DAY_NAMES = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
function weeklyWhen(e) {
  if (!e.days) return e.kind === 'Sports' ? 'Most weekends' : 'Most days';
  if (e.days.length === 2 && e.days.includes(6) && e.days.includes(0)) return 'Weekends';
  return e.days.map((d) => DAY_NAMES[d]).join(' and ');
}

async function loadStayHolidays(stop, cc) {
  const years = [...new Set([stop.arrive.slice(0, 4), stop.depart.slice(0, 4)])];
  const lists = await Promise.all(years.map((y) => loadHolidays(cc, y)));
  return lists.flat().filter((h) => h.global && h.date >= stop.arrive && h.date <= stop.depart)
    .map((h) => ({ when: fmtDate(h.date), sort: h.date, name: h.name, note: `Public holiday${h.local && h.local !== h.name ? ` (${h.local})` : ''}: banks, many shops and some sights close.`, kind: 'Holiday', type: 'Holiday' }));
}

// Concerts, games and shows near the stop during the stay, from Ticketmaster's
// free Discovery API. Only the place and dates are sent; cached for 12 hours.
async function loadTicketed(stop) {
  const apiKey = str((window.WANDERLOG_CONFIG || {}).ticketmasterKey).trim();
  if (!apiKey || !stop.lat || !stop.lng) return [];
  const cacheKey = `tm:${stop.lat.toFixed(2)},${stop.lng.toFixed(2)}:${stop.arrive}:${stop.depart}`;
  try {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.at < 12 * 3600000) return cached.list;
  } catch { /* no cache */ }
  const params = new URLSearchParams({
    apikey: apiKey, latlong: `${stop.lat.toFixed(4)},${stop.lng.toFixed(4)}`, radius: '30', unit: 'km',
    startDateTime: `${stop.arrive}T00:00:00Z`, endDateTime: `${stop.depart}T23:59:59Z`, size: '100', sort: 'date,asc', locale: '*',
  });
  let data;
  try {
    const res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return [];
    data = await res.json();
  } catch { return []; } // offline: try again later
  const seen = new Set();
  const list = (data?._embedded?.events || []).map((ev) => {
    const date = ev?.dates?.start?.localDate;
    if (!isDayStr(date) || date < stop.arrive || date > stop.depart) return null;
    const name = str(ev.name).slice(0, 120);
    const k = `${name.toLowerCase()}|${date}`; // the same show is often listed once per ticket type
    if (!name || seen.has(k)) return null;
    seen.add(k);
    const c = (ev.classifications || [])[0] || {};
    const seg = str(c.segment?.name);
    const genre = [c.genre?.name, c.subGenre?.name].map(str).find((g) => g && g !== 'Undefined' && g !== 'Other') || '';
    const kind = seg === 'Music' ? 'Concert' : seg === 'Sports' ? 'Sports' : seg === 'Arts & Theatre' ? 'Show' : 'Event';
    const venue = str(ev._embedded?.venues?.[0]?.name).slice(0, 80);
    const time = str(ev.dates.start.localTime).slice(0, 5);
    const p = (ev.priceRanges || [])[0];
    const price = p && Number.isFinite(p.min) ? `From ${Math.round(p.min)} ${str(p.currency)}`.trim() : '';
    const url = /^https:\/\/[^\s"]+$/.test(str(ev.url)) ? ev.url : '';
    return {
      kind, type: kind, name, sort: date, when: `${fmtDate(date)}${time ? `, ${time}` : ''}`, genre, price, url,
      note: [genre, venue && `at ${venue}`].filter(Boolean).join(' ') || 'Tickets on Ticketmaster.',
      where: venue, source: 'Ticketmaster',
      tags: kind === 'Concert' ? ['Live music'] : kind === 'Sports' ? ['Sports'] : kind === 'Show' ? ['Art', 'Local culture'] : [],
    };
  }).filter(Boolean).slice(0, 60);
  try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), list })); } catch { /* storage full */ }
  return list;
}

// How well an event suits the travel profile (for "For you").
const EVENT_INTERESTS = {
  Concert: ['Live music'], Sports: ['Sports'], Festival: ['Festivals & events'], Food: ['Food & restaurants'],
  Culture: ['Art', 'Museums & history'], Show: ['Art'], Market: ['Markets & shopping'],
};
function eventScore(e, profile = myProfile() || {}) {
  const want = profile.interests || [];
  const reasons = [...new Set([...(EVENT_INTERESTS[e.kind] || []), ...(e.tags || [])])].filter((t) => want.includes(t));
  let score = reasons.length * 2 + (e.big ? 1 : 0);
  if (e.kind === 'Concert' && profile.nightlife === 'Bars and live music') score += 1;
  if (e.kind === 'Concert' && profile.nightlife === 'Clubs until sunrise' && /electronic|dance|house|techno/i.test(`${e.genre} ${e.note}`)) {
    score += 2; reasons.push('Your nightlife');
  }
  if (e.kind === 'Concert' && profile.nightlife === 'Dinner and a drink, home by midnight' && !want.includes('Live music')) score -= 1;
  if ((profile.music || []).some((m) => MUSIC[m]?.test(`${e.genre || ''} ${e.name} ${e.note || ''}`.toLowerCase()))) { score += 3; reasons.push('Your music'); }
  if (/crowd/i.test(profile.avoid || '') && e.big && e.kind === 'Festival') score -= 1;
  if (e.free && profile.budget === 'Shoestring') { score += 1; reasons.push('Free'); }
  if (e.kind === 'Holiday') score = 0;
  return { score, reasons };
}

async function loadDiscover(place) {
  if (!place) return;
  Object.assign(discover, { place, loading: true, error: '', listings: [], goNext: [], extra: [], shown: 24 });
  renderDiscover();
  loadExtras(place); // OpenStreetMap and Wikipedia, alongside the guide
  try {
    const guide = await loadGuide(place);
    if (discover.place !== place) return; // a newer search started meanwhile
    discover.title = guide.title;
    discover.listings = guide.listings;
    discover.goNext = guide.goNext ?? [];
    if (guide.missing) discover.error = `Wikivoyage doesn't have a guide called "${place}". Try a nearby city's name.`;
    else if (!guide.listings.length) discover.error = `The ${guide.title} guide doesn't list specific places yet. Try a nearby city.`;
  } catch (e) {
    console.warn(e);
    discover.error = "Couldn't reach Wikivoyage. Check your connection and try again.";
  }
  discover.loading = false;
  renderDiscover();
}

function openDiscover() {
  const stops = discoverStops().length ? discoverStops() : sortedStops();
  if (!stops.some((s) => s.id === discover.stopId)) discover.stopId = stops[0]?.id ?? null;
  const stop = state.stops.find((s) => s.id === discover.stopId);
  // Reload when the stop's city changed, or retry if the last attempt failed.
  if (stop && (discover.place !== guidePlaceFor(stop) || discover.error)) loadDiscover(guidePlaceFor(stop));
  else renderDiscover();
}
// From a city popup: "Things to do".
function openDiscoverFor(stopId) {
  discover.stopId = stopId;
  discover.tab = 'any';
  discover.sub = 'top';
  goTo('discover');
  openDiscover();
}

$('#discover-stop').addEventListener('change', (e) => {
  discover.stopId = e.target.value;
  const stop = state.stops.find((s) => s.id === discover.stopId);
  loadDiscover(guidePlaceFor(stop));
});
function searchDiscoverPlace() {
  const place = $('#discover-place').value.trim();
  const stop = state.stops.find((s) => s.id === discover.stopId);
  if (!place || !stop) return;
  // Remember the chosen city for this stop (e.g. "Porto" for Portugal).
  if (place !== guidePlaceFor(stop)) {
    stop.guidePlace = place;
    save();
  }
  loadDiscover(place);
}
$('#discover-go').addEventListener('click', searchDiscoverPlace);
$('#discover-place').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); searchDiscoverPlace(); }
});
$('#disc-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  discover.tab = b.dataset.tab;
  discover.sub = '';
  discover.shown = 24;
  renderDiscover();
});
$('#disc-subtabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sub]');
  if (!b) return;
  discover.sub = b.dataset.sub;
  discover.shown = 24;
  renderDiscover();
});
$('#discover-more').addEventListener('click', () => {
  discover.shown += 24;
  renderDiscover();
});

// Ask Claude, broadly: your own question, or a starter, for this stop.
const askDialog = $('#ask-dialog');
const ASK_STARTERS = [
  ["What's on", (s) => `What events, concerts, markets or games are on in ${s.name} while I'm there? Give dates and how to get tickets.`],
  ['Day trip', (s) => `What's the single best day trip from ${s.name} for me, and how do I do it cheaply?`],
  ['Where locals eat', (s) => `Where do locals actually eat in ${s.name}? A few places at different prices, and what to order.`],
  ['Hidden gems', (s) => `What are three hidden gems in ${s.name} that most visitors miss?`],
  ['Plan a day', (s) => `Plan one great day in ${s.name} for me, morning to night, with rough costs.`],
  ['Nights out', (s) => `Where should I go out at night in ${s.name}, given my style?`],
];
$('#btn-ask').addEventListener('click', () => {
  const stop = state.stops.find((s) => s.id === discover.stopId);
  if (!stop) return;
  $('#ask-where').textContent = `${stop.name}, ${stop.country}${isIdea(stop) ? '' : ` · ${shortRange(stop.arrive, stop.depart)}`}`;
  $('#ask-prompts').innerHTML = ASK_STARTERS.map(([label], i) => `<button type="button" class="chip" data-i="${i}">${label}</button>`).join('');
  $('#ask-form').elements.q.value = '';
  askDialog.showModal();
});
$('#ask-prompts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  const stop = state.stops.find((s) => s.id === discover.stopId);
  if (!b || !stop) return;
  $('#ask-form').elements.q.value = ASK_STARTERS[+b.dataset.i][1](stop);
});
$('#ask-cancel').addEventListener('click', () => askDialog.close());
$('#ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const stop = state.stops.find((s) => s.id === discover.stopId);
  const q = e.target.elements.q.value.trim();
  window.open(askClaudeUrl(stop, q || null), '_blank', 'noopener');
  askDialog.close();
});

// ---------- Discover: more sources (OpenStreetMap, Wikipedia) ----------
//
// Wikivoyage is the main guide. OpenStreetMap (the open, community-built map)
// and Wikipedia's "nearby" articles add places it misses. Neither sells
// placement. Places mentioned by more than one source rank higher, and every
// card says where it came from.

const EXTRA_CACHE_DAYS = 7;
function cached(key, days) {
  try {
    const c = JSON.parse(localStorage.getItem(key) || 'null');
    return c && Date.now() - c.at < days * 86400000 ? c.data : null;
  } catch { return null; }
}
function remember(key, data) {
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch { /* storage full */ }
}
const normName = (n) => str(n).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/^(the|el|la|le|il|los|las)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function placeCoords(place) {
  const stop = state.stops.find((s) => s.id === discover.stopId);
  if (stop && (stop.lat || stop.lng) && [guidePlaceFor(stop), stop.name].map((x) => x.toLowerCase()).includes(place.toLowerCase())) {
    return { lat: stop.lat, lng: stop.lng };
  }
  const key = `geo:${place.toLowerCase()}`;
  const hit = cached(key, 90);
  if (hit) return hit;
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`);
  const [first] = await res.json();
  if (!first) return null;
  const c = { lat: Number(first.lat), lng: Number(first.lon) };
  remember(key, c);
  return c;
}

const OSM_TYPES = [
  [/^(museum|gallery|attraction|viewpoint|artwork)$/, 'tourism', 'see'],
  [/^(zoo|theme_park|aquarium)$/, 'tourism', 'do'],
  [/^(castle|monument|ruins|archaeological_site|fort|palace|city_gate|memorial)$/, 'historic', 'see'],
  [/^(restaurant|cafe|food_court|marketplace)$/, 'amenity', 'eat'],
  [/^(bar|pub|nightclub|biergarten)$/, 'amenity', 'drink'],
  [/^(theatre|arts_centre)$/, 'amenity', 'do'],
  [/^(park|garden|nature_reserve|beach_resort)$/, 'leisure', 'do'],
];
const OSM_LABEL = { museum: 'Museum', gallery: 'Gallery', attraction: 'Attraction', viewpoint: 'Viewpoint', artwork: 'Public art',
  castle: 'Castle', monument: 'Monument', ruins: 'Ruins', archaeological_site: 'Archaeological site', fort: 'Fort', palace: 'Palace',
  city_gate: 'City gate', memorial: 'Memorial', restaurant: 'Restaurant', cafe: 'Café', food_court: 'Food hall', marketplace: 'Market',
  bar: 'Bar', pub: 'Pub', nightclub: 'Nightclub', biergarten: 'Beer garden', theatre: 'Theatre', arts_centre: 'Arts centre',
  park: 'Park', garden: 'Garden', nature_reserve: 'Nature reserve', zoo: 'Zoo', theme_park: 'Theme park', aquarium: 'Aquarium', beach_resort: 'Beach' };

async function loadOsm({ lat, lng }) {
  const key = `osm:${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cached(key, EXTRA_CACHE_DAYS);
  if (hit) return hit;
  const at = `(around:2500,${lat},${lng})`;
  const q = `[out:json][timeout:20];(
    nwr${at}["name"]["tourism"~"^(museum|gallery|attraction|viewpoint|zoo|theme_park|aquarium)$"];
    nwr${at}["name"]["historic"~"^(castle|monument|ruins|archaeological_site|fort|palace|city_gate)$"];
    nwr${at}["name"]["amenity"~"^(restaurant|cafe|bar|pub|nightclub|biergarten|food_court|marketplace|theatre|arts_centre)$"][!"brand"];
    nwr${at}["name"]["leisure"~"^(park|garden|nature_reserve)$"]["wikidata"];
  );out center tags 400;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
  if (!res.ok) throw new Error(`OpenStreetMap responded ${res.status}`);
  const data = await res.json();
  const list = [];
  (data.elements || []).forEach((el) => {
    const t = el.tags || {};
    const match = OSM_TYPES.find(([re, k]) => re.test(t[k] || ''));
    if (!match || !t.name) return;
    const [, k, type] = match;
    const kind = t[k];
    const notable = !!(t.wikidata || t.wikipedia);
    // Plain restaurants and bars are everywhere; keep the ones with real details.
    if ((type === 'eat' || type === 'drink') && !notable && !(t.website && (t.opening_hours || t.cuisine))) return;
    const cuisine = str(t.cuisine).split(';').map((c) => c.replace(/_/g, ' ')).filter(Boolean).slice(0, 3).join(', ');
    const wiki = /^en:/.test(t.wikipedia || '') ? `https://en.wikipedia.org/wiki/${encodeURIComponent(t.wikipedia.slice(3).replace(/ /g, '_'))}` : '';
    list.push({
      type, name: str(t['name:en'] || t.name).slice(0, 120), origin: 'OpenStreetMap', notable,
      wikidata: /^Q\d+$/.test(t.wikidata || '') ? t.wikidata : '',
      section: '', alt: '', address: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '),
      content: [OSM_LABEL[kind] || '', cuisine && `${cuisine} food`, str(t.description).slice(0, 160)].filter(Boolean).join(' · '),
      price: '', hours: str(t.opening_hours).slice(0, 80),
      url: /^https?:\/\//.test(t.website || '') ? t.website : wiki,
      lat: el.lat ?? el.center?.lat ?? null, lng: el.lon ?? el.center?.lon ?? null,
    });
  });
  const byType = { see: 30, do: 15, eat: 25, drink: 20 };
  const counts = {};
  const out = list.sort((a, b) => Number(b.notable) - Number(a.notable))
    .filter((l) => (counts[l.type] = (counts[l.type] || 0) + 1) <= (byType[l.type] ?? 10));
  remember(key, out);
  return out;
}

// Wikipedia articles near the stop, minus streets, stations, schools and the like.
const WP_SKIP = /\b(list of|stock exchange|police|military|academy|civil parish|parish|former|taifa|ministry|court|bank|newspaper|station|metro|railway|airport|school|college|university|hospital|street|road|avenue|square in|district|neighbou?rhood|quarter of|municipality|village|town|city|province|region|electoral|constituency|company|football club|hotel|embassy|office|building in|apartment)\b/i;
async function loadWikipedia({ lat, lng }) {
  const key = `wp:${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cached(key, EXTRA_CACHE_DAYS);
  if (hit) return hit;
  const url = 'https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggsradius=10000&ggslimit=40' +
    `&ggscoord=${lat}|${lng}&prop=description|extracts|coordinates|pageprops&ppprop=wikibase_item&exintro=1&explaintext=1&exsentences=2&exlimit=40` +
    '&format=json&formatversion=2&origin=*';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Wikipedia responded ${res.status}`);
  const data = await res.json();
  const out = (data.query?.pages ?? [])
    .filter((p) => p.title && !WP_SKIP.test(`${p.description || ''}`) && !WP_SKIP.test(p.title))
    .map((p) => ({
      type: /park|garden|beach|mountain|lake|waterfall|zoo|aquarium/i.test(p.description || '') ? 'do' : 'see',
      name: p.title.slice(0, 120), origin: 'Wikipedia', notable: true,
      wikidata: /^Q\d+$/.test(p.pageprops?.wikibase_item || '') ? p.pageprops.wikibase_item : '',
      section: '', alt: '', address: '', price: '', hours: '',
      // Drop the pronunciation and translation asides from the first line.
      content: str(p.extract || p.description).replace(/\s*\([^()]*(pronunciation|Portuguese|Spanish|Italian|French|German|Arabic|English|[\[\]ˈ])[^()]*\)/g, '').slice(0, 300),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
      lat: p.coordinates?.[0]?.lat ?? null, lng: p.coordinates?.[0]?.lon ?? null,
    }))
    .slice(0, 25);
  remember(key, out);
  return out;
}

async function loadExtras(place) {
  try {
    const coords = await placeCoords(place);
    if (!coords || discover.place !== place) return;
    const results = await Promise.allSettled([loadOsm(coords), loadWikipedia(coords)]);
    if (discover.place !== place) return; // a newer search started meanwhile
    discover.extra = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (!discover.loading) renderDiscover();
  } catch (e) {
    console.warn('Extra sources unavailable', e);
  }
}

// One list across sources: the same place found twice becomes one card with
// both sources, and the guide's description wins.
function combinedListings() {
  // Match by name, or by Wikidata id (OpenStreetMap and Wikipedia both have it,
  // so "Prado Museum" and "Museo del Prado" become one card).
  const byName = new Map();
  const byWikidata = new Map();
  const out = [];
  [...discover.listings, ...(discover.extra || [])].forEach((l) => {
    const k = normName(l.name);
    const origin = l.origin || 'Wikivoyage';
    const seen = (l.wikidata && byWikidata.get(l.wikidata)) || byName.get(k);
    if (!seen) {
      const card = { ...l, origins: [origin] };
      out.push(card);
      byName.set(k, card);
      if (l.wikidata) byWikidata.set(l.wikidata, card);
      return;
    }
    byName.set(k, seen);
    if (l.wikidata && !seen.wikidata) { seen.wikidata = l.wikidata; byWikidata.set(l.wikidata, seen); }
    if (!seen.origins.includes(origin)) seen.origins.push(origin);
    // Keep the guide's words; otherwise the fuller description.
    if (!seen.origins.slice(0, -1).includes('Wikivoyage') && str(l.content).length > str(seen.content).length) seen.content = l.content;
    seen.url ||= l.url;
    seen.hours ||= l.hours;
    seen.lat ??= l.lat;
    seen.lng ??= l.lng;
  });
  return out;
}
function rankListing(l) {
  const { score, reasons } = scoreListing({ ...l, alt: l.alt || '', content: l.content || '', section: l.section || '' }, myProfile());
  let s = score;
  const n = (l.origins || []).length;
  if (n > 1) { s += 2 * (n - 1); reasons.unshift(`Recommended by ${n} sources`); }
  if (n === 1 && l.origins[0] === 'OpenStreetMap' && !l.notable) s -= 1;
  return { l, score: s, reasons };
}

// ---------- Discover extras: dates, day trips, Ask Claude ----------

// "Go next" in a Wikivoyage city guide lists nearby places and day trips.
function parseGoNext(text = '') {
  const m = text.match(/^==\s*Go next\s*==[^\n]*\n([\s\S]*?)(?=^==[^=]|(?![\s\S]))/m);
  if (!m) return [];
  const seen = new Set();
  return m[1].split('\n').filter((l) => /^\*+\s*\S/.test(l)).map((line) => {
    const link = line.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/);
    if (!link) return null;
    const page = link[1].trim();
    const name = (link[2] || page).trim();
    if (/^(File|Image|Category):/i.test(page) || seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    const text = cleanWiki(line.replace(/^\*+\s*/, '')).replace(name, '').replace(/^[\s:–—,.\-]+/, '').trim();
    return { name, page, text: text.length > 220 ? `${text.slice(0, 217)}…` : text };
  }).filter(Boolean).slice(0, 10);
}

// Festivals and other dates worth planning around, for this trip's route and
// beyond. Dates marked "expected" follow the moon and can shift by a day or two.
// Dated things worth planning around, researched for this trip's stops and
// dates. kind: Festival, Concert, Sports, Food, Culture. tags: travel-profile
// interests it suits (for "For you"). confirm: organisers hadn't published
// final dates yet. big: a headline event. weekly: happens most weeks of a stay
// (clubs' home games, nightly shows), so it's shown for the whole stay.
const TRIP_EVENTS = [
  // Spain
  { cc: 'ES', city: 'Barcelona', from: '2027-01-15', to: '2027-01-24', name: 'Festa Major de Sant Antoni and the Tres Tombs parade', kind: 'Festival', tags: ['Local culture', 'Festivals & events'], big: true, confirm: true, note: 'Neighborhood festival with bonfires, the blessing of the animals and the horse-drawn Tres Tombs parade (usually the Saturday).' },
  { cc: 'ES', city: 'Barcelona', weekly: true, name: 'FC Barcelona at Spotify Camp Nou', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'Home league games most other weekends. Fixtures are set a few weeks ahead.', url: 'https://www.fcbarcelona.com/en/tickets' },
  { cc: 'ES', city: 'Madrid', from: '2027-02-01', to: '2027-02-03', name: 'Madrid Fusión', kind: 'Food', tags: ['Food & restaurants'], note: "One of the world's big chef congresses, at IFEMA. Mostly for the trade, but the city's restaurants run special menus around it." },
  { cc: 'ES', city: 'Madrid', from: '2027-02-06', to: '2027-02-07', name: 'Chinese New Year in Usera', kind: 'Festival', tags: ['Local culture', 'Festivals & events', 'Food & restaurants'], big: true, confirm: true, note: 'Fireworks on the 6th and a dragon and lion parade on the 7th in Pradolongo Park, plus street food in Madrid’s Chinatown. Programme out late January.' },
  { cc: 'ES', from: '2027-02-04', to: '2027-02-10', name: 'Carnival', kind: 'Festival', tags: ['Festivals & events', 'Nightlife'], big: true, note: "Parades and costumes across Spain (Cádiz has the biggest). Madrid ends it with the 'Burial of the Sardine' on Ash Wednesday, Feb 10." },
  { cc: 'ES', city: 'Madrid', weekly: true, name: 'Real Madrid or Atlético at home', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'One of the two usually plays at home each weekend (Bernabéu or Metropolitano).', url: 'https://www.realmadrid.com/en-US/tickets' },
  { cc: 'ES', city: 'Madrid', from: '2027-03-03', to: '2027-03-07', name: 'ARCOmadrid', kind: 'Culture', tags: ['Art'], note: 'Big contemporary art fair at IFEMA; public days at the end.' },
  { cc: 'ES', city: 'Valencia', from: '2027-03-15', to: '2027-03-19', name: 'Las Fallas', kind: 'Festival', tags: ['Festivals & events'], big: true, note: 'Giant sculptures, fireworks and bonfires, all week.' },
  { cc: 'ES', from: '2027-03-21', to: '2027-03-28', name: 'Semana Santa (Holy Week)', kind: 'Festival', tags: ['Local culture'], note: 'Processions in every town, biggest in Andalusia. Easter Sunday is Mar 28.' },
  // Portugal
  { cc: 'PT', city: 'Lisbon', weekly: true, name: 'Benfica or Sporting at home', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'Lisbon’s two big clubs; one is usually at home on the weekend.', url: 'https://www.slbenfica.pt/en-us/bilhetes' },
  { cc: 'PT', city: 'Porto', weekly: true, name: 'FC Porto at the Dragão', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'Home league games most other weekends.', url: 'https://www.fcporto.pt/en' },
  // Morocco
  { cc: 'MA', from: '2027-02-08', to: '2027-03-09', name: 'Ramadan (expected)', kind: 'Festival', tags: ['Local culture'], big: true, note: 'Many cafés and restaurants close in daytime and some sights keep shorter hours. Evenings come alive after sunset (iftar). Be discreet eating and drinking in public during the day.' },
  // Italy
  { cc: 'IT', city: 'Rome', from: '2027-03-06', to: '2027-03-06', name: 'Six Nations rugby: Italy v France', kind: 'Sports', tags: ['Sports'], big: true, note: 'At the Stadio Olimpico, 3:10 pm. It’s your travel day to Prague, so it needs a later flight.', url: 'https://www.sixnationsrugby.com/en/m6n/fixtures' },
  { cc: 'IT', city: 'Rome', weekly: true, name: 'Roma or Lazio at the Olimpico', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'They share the stadium, so there’s usually a home game each weekend.', url: 'https://www.asroma.com/en/tickets' },
  { cc: 'IT', city: 'Florence', weekly: true, name: 'Fiorentina at home', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'Home league games most other weekends.', url: 'https://www.acffiorentina.com/en' },
  // Central Europe and the Balkans
  { cc: 'CZ', city: 'Prague', from: '2027-02-27', to: '2027-04-18', name: 'Matějská pouť funfair', kind: 'Festival', tags: ['Festivals & events'], confirm: true, note: 'Prague’s big spring funfair at Výstaviště: rides, lights and gingerbread hearts.' },
  { cc: 'CZ', city: 'Prague', from: '2027-03-10', to: '2027-03-18', name: 'One World film festival', kind: 'Culture', tags: ['Art', 'Local culture'], note: 'Documentary festival in cinemas around the city, many films with English subtitles.' },
  { cc: 'AT', city: 'Vienna', weekly: true, name: 'Standing-room tickets at the State Opera', kind: 'Culture', tags: ['Art', 'Live music', 'Museums & history'], big: true, note: 'Cheap standing places go on sale shortly before most performances. One of the best-value nights in Europe.', url: 'https://www.wiener-staatsoper.at/en/' },
  { cc: 'HU', city: 'Budapest', from: '2027-03-15', to: '2027-03-15', name: 'National Day (1848 Revolution)', kind: 'Festival', tags: ['Local culture', 'Museums & history'], big: true, note: 'Flags and cockades everywhere, speeches and re-enactments at the National Museum, and free entry to some museums. Shops close.' },
  { cc: 'HU', city: 'Budapest', weekly: true, name: 'Ferencváros at home', kind: 'Sports', days: [6, 0], tags: ['Sports'], note: 'Hungary’s biggest club; loud crowds and cheap tickets.', url: 'https://www.fradi.hu/en' },
  { cc: 'HR', from: '2027-03-25', to: '2027-03-26', name: 'Za Križen procession on Hvar', kind: 'Festival', tags: ['Local culture'], big: true, note: 'An all-night Holy Thursday procession linking six villages on Hvar, on UNESCO’s list. A ferry from Split.' },
  { cc: 'HR', city: 'Split', weekly: true, name: 'Hajduk Split at Poljud', kind: 'Sports', tags: ['Sports'], note: 'Famous fans (Torcida). Home league games most other weekends.', url: 'https://hajduk.hr/en' },
  { cc: 'HR', from: '2027-03-28', to: '2027-03-29', name: 'Easter', kind: 'Festival', tags: ['Local culture'], note: 'Easter Sunday and Monday: many shops and some sights close.' },
  { cc: 'SI', from: '2027-03-28', to: '2027-03-29', name: 'Easter', kind: 'Festival', tags: ['Local culture'], note: 'Easter Sunday and Monday: many shops close.' },
  { cc: 'ME', from: '2027-03-20', to: '2027-04-15', name: 'Camellia Days around the Bay of Kotor', kind: 'Festival', tags: ['Local culture', 'Festivals & events'], confirm: true, note: 'Flower shows, concerts and small events in Kotor and Stoliv.' },
  // Southeast Asia
  { cc: 'TH', from: '2027-04-13', to: '2027-04-15', name: 'Songkran (Thai New Year)', kind: 'Festival', tags: ['Festivals & events', 'Nightlife', 'Local culture'], big: true, note: 'Nationwide water fights and street parties. Expect closures and packed transport; keep your phone in a waterproof pouch.' },
  { cc: 'LA', city: 'Luang Prabang', from: '2027-04-11', to: '2027-04-20', name: 'Pi Mai in Luang Prabang', kind: 'Festival', tags: ['Festivals & events', 'Local culture'], big: true, confirm: true, note: 'The most traditional Lao New Year: sand stupas, processions, the Miss New Year parade and water blessings. Rooms fill up, so book ahead.' },
  { cc: 'LA', from: '2027-04-14', to: '2027-04-16', name: 'Pi Mai (Lao New Year)', kind: 'Festival', tags: ['Festivals & events'], note: 'Public holiday with water festivities everywhere; transport and rooms fill up.' },
  { cc: 'KH', from: '2027-04-14', to: '2027-04-16', name: 'Khmer New Year', kind: 'Festival', tags: ['Local culture'], note: 'Many businesses close and cities empty out as people head home.' },
  { cc: 'VN', city: 'Hoi An', from: '2027-04-20', to: '2027-04-20', name: 'Full-moon lantern night', kind: 'Festival', tags: ['Local culture', 'Photography'], note: 'Electric lights go off in the old town and lanterns float on the river, every lunar month.' },
  { cc: 'VN', from: '2027-04-30', to: '2027-05-01', name: 'Reunification Day and Labour Day', kind: 'Festival', tags: ['Local culture'], big: true, note: 'Big holiday weekend with parades and fireworks in Ho Chi Minh City. Trains, buses and flights sell out.' },
  { cc: 'PH', from: '2027-05-01', to: '2027-05-31', name: 'Flores de Mayo and Santacruzan', kind: 'Festival', tags: ['Local culture', 'Festivals & events'], note: 'Flower festivals and evening processions in towns all month.' },
  // Concerts already announced for these dates (from venue and ticket listings; check before buying)
  { cc: 'ES', city: 'Barcelona', from: '2027-01-09', to: '2027-01-09', name: 'Carlos Ares', kind: 'Concert', genre: 'Spanish pop', where: 'Sant Jordi Club', note: 'Spanish singer-songwriter.' },
  { cc: 'ES', city: 'Barcelona', from: '2027-01-16', to: '2027-01-16', name: 'Viva Suecia', kind: 'Concert', genre: 'Indie rock', where: 'Palau Sant Jordi', note: 'One of Spain’s biggest indie rock bands, on their new-album tour.' },
  { cc: 'ES', city: 'Barcelona', from: '2027-01-21', to: '2027-01-21', name: 'Ferran Palau', kind: 'Concert', genre: 'Catalan pop', where: 'La Paloma', note: 'Dreamy Catalan pop in a historic old dance hall.' },
  { cc: 'ES', city: 'Madrid', from: '2027-01-23', to: '2027-01-23', name: 'Barry B', kind: 'Concert', genre: 'Spanish hip hop', note: 'Madrid rapper, big with a young crowd.' },
  { cc: 'ES', city: 'Madrid', from: '2027-01-26', to: '2027-01-28', name: 'TINI', kind: 'Concert', genre: 'Latin pop', where: 'Movistar Arena', note: 'Argentine pop star, three nights.' },
  { cc: 'ES', city: 'Madrid', from: '2027-01-27', to: '2027-01-27', name: 'Los Enemigos', kind: 'Concert', genre: 'Spanish rock', note: 'Classic Madrid rock band.' },
  { cc: 'ES', city: 'Madrid', from: '2027-01-29', to: '2027-01-29', name: 'Sidecars', kind: 'Concert', genre: 'Spanish rock', note: 'Madrid pop-rock band.' },
  { cc: 'ES', city: 'Madrid', from: '2027-01-30', to: '2027-01-30', name: 'Carlos Ares', kind: 'Concert', genre: 'Spanish pop', note: 'Spanish singer-songwriter.' },
  { cc: 'ES', city: 'Madrid', from: '2027-02-05', to: '2027-02-05', name: 'El Barrio', kind: 'Concert', genre: 'Flamenco pop', note: 'Flamenco-pop from Cádiz; a very Spanish night out.' },
  { cc: 'ES', city: 'Madrid', from: '2027-02-13', to: '2027-02-13', name: 'Circoloco Madrid', kind: 'Concert', genre: 'House, techno', where: 'IFEMA', tags: ['Nightlife', 'Festivals & events'], big: true, confirm: true, note: 'The Ibiza party’s big Madrid night.' },
  // Headline events off the route, shown as "Worth the trip" from stops within reach
  { cc: 'IT', city: 'Venice', from: '2027-01-30', to: '2027-02-09', name: 'Carnival of Venice', kind: 'Festival', tags: ['Festivals & events', 'Photography', 'Local culture'], big: true, note: 'Masks, costumes and balls across the city; busiest on the last weekend.' },
  { cc: 'FR', city: 'Alpe d’Huez', from: '2027-03-20', to: '2027-03-27', name: 'Tomorrowland Winter', kind: 'Concert', genre: 'EDM, house, techno', tags: ['Nightlife', 'Festivals & events', 'Nature & hikes'], big: true, note: 'The Belgian festival’s week of DJs on a ski mountain in the French Alps. Sells out early.' },
  { cc: 'NL', city: 'Amsterdam', from: '2027-03-26', to: '2027-03-28', name: 'DGTL Amsterdam', kind: 'Concert', genre: 'Techno, house', tags: ['Nightlife', 'Festivals & events'], big: true, note: 'One of Europe’s best-known techno and house festivals, at the old NDSM shipyard.' },
  { cc: 'TH', city: 'Bangkok', from: '2027-04-24', to: '2027-04-25', name: 'Bruno Mars: The Romantic Tour', kind: 'Concert', genre: 'Pop', where: 'Rajamangala Stadium', big: true, note: 'Two stadium nights in Bangkok.' },
  { cc: 'PT', city: 'Porto', from: '2027-02-14', to: '2027-02-14', name: 'Mariza', kind: 'Concert', genre: 'Fado', where: 'Coliseu do Porto', big: true, note: 'The best-known fado singer alive, 9:30 pm on Valentine’s night. Tickets from about €85.' },
  { cc: 'IT', city: 'Rome', from: '2027-03-04', to: '2027-03-05', name: 'Santa Cecilia orchestra', kind: 'Concert', genre: 'Classical', where: 'Auditorium Parco della Musica', tags: ['Art'], note: 'Rome’s great symphony orchestra in Renzo Piano’s concert halls.' },
  { cc: 'CZ', city: 'Prague', from: '2027-03-03', to: '2027-04-13', name: 'Spectaculare festival', kind: 'Concert', genre: 'Electronic and audiovisual', tags: ['Nightlife', 'Art'], note: 'Concerts mixing music and visuals at venues around the city.' },
  { cc: 'AT', city: 'Vienna', from: '2027-03-11', to: '2027-03-11', name: 'Vienna Symphony: The Firebird', kind: 'Concert', genre: 'Classical', where: 'Musikverein', tags: ['Art'], big: true, note: 'Stravinsky in the Golden Hall, one of the best-sounding rooms in the world. 7:30 pm.' },
  { cc: 'AT', city: 'Vienna', from: '2027-03-12', to: '2027-03-12', name: 'Brahms Symphony No. 4', kind: 'Concert', genre: 'Classical', where: 'Konzerthaus', tags: ['Art'], note: '7:30 pm.' },
  { cc: 'AT', city: 'Vienna', from: '2027-03-14', to: '2027-03-14', name: 'Beethoven Triple Concerto (matinee)', kind: 'Concert', genre: 'Classical', where: 'Konzerthaus', tags: ['Art'], note: '10:30 am, before you leave for Budapest.' },
  { cc: 'TH', city: 'Bangkok', from: '2027-04-13', to: '2027-04-15', name: 'Songkran in Silom and Khao San Road', kind: 'Festival', tags: ['Festivals & events', 'Nightlife'], big: true, note: 'Bangkok’s two biggest water-fight street parties, day and night.' },
  { cc: 'PH', city: 'Manila', from: '2027-05-15', to: '2027-05-16', name: 'Bruno Mars: The Romantic Tour', kind: 'Concert', genre: 'Pop', where: 'Philippine Arena', confirm: true, note: 'It’s your flight-home day, so this only works if you move the flight.' },
  // Other dated things
  { cc: 'IT', city: 'Rome', from: '2027-02-28', to: '2027-02-28', name: 'Free Sunday at the Vatican Museums', kind: 'Culture', tags: ['Museums & history', 'Art'], free: true, note: 'Free entry on the last Sunday of the month, 9 am to 2 pm (last entry 12:30). Lines are long, so go very early.' },
  { cc: 'IT', city: 'Florence', from: '2027-02-24', to: '2027-03-07', name: 'Victor Man at Museo Novecento', kind: 'Culture', tags: ['Art'], note: 'Exhibition by the Romanian painter; closes Mar 7.' },
  { cc: 'SI', city: 'Ljubljana', from: '2027-03-19', to: '2027-03-19', name: 'Open Kitchen (Odprta kuhna) opens', kind: 'Food', tags: ['Food & restaurants', 'Local culture'], big: true, confirm: true, note: 'Ljubljana’s Friday street-food market by the river usually opens on a Friday in mid-to-late March.' },
  // Every week (or every night) while you're there
  { cc: 'ES', city: 'Madrid', weekly: true, name: 'Free evenings at the Prado', kind: 'Culture', tags: ['Art', 'Museums & history'], free: true, big: true, note: 'Free for the last two hours: 6–8 pm Monday to Saturday, 5–7 pm Sunday.' },
  { cc: 'ES', city: 'Madrid', weekly: true, name: 'Flamenco at a tablao', kind: 'Concert', genre: 'Flamenco', tags: ['Local culture'], note: 'Corral de la Morería or Las Carboneras, most nights. Book a day or two ahead.' },
  { cc: 'ES', city: 'Madrid', weekly: true, name: 'Jazz at Café Central', kind: 'Concert', genre: 'Jazz', note: 'Live jazz every night in a small Art Deco café.' },
  { cc: 'ES', city: 'Madrid', weekly: true, days: [0], name: 'El Rastro flea market', kind: 'Market', tags: ['Markets & shopping', 'Local culture'], free: true, note: 'Huge Sunday-morning street market in La Latina. Go before 11, then tapas nearby.' },
  { cc: 'ES', city: 'Barcelona', weekly: true, name: 'Flamenco or jazz nights', kind: 'Concert', genre: 'Flamenco, jazz', tags: ['Local culture'], note: 'Tablao Cordobés for flamenco, Jamboree in Plaça Reial for jazz, most nights.' },
  { cc: 'ES', city: 'Barcelona', weekly: true, days: [0], name: 'Sant Antoni Sunday market', kind: 'Market', tags: ['Markets & shopping'], free: true, note: 'Books, comics and old coins around the Sant Antoni market hall, Sunday mornings.' },
  { cc: 'PT', city: 'Lisbon', weekly: true, name: 'Fado in Alfama', kind: 'Concert', genre: 'Fado', tags: ['Local culture'], big: true, note: 'Small taverns with live fado most nights. Try Tasca do Chico, or skip dinner-show prices and go late.' },
  { cc: 'PT', city: 'Lisbon', weekly: true, days: [2, 6], name: 'Feira da Ladra flea market', kind: 'Market', tags: ['Markets & shopping'], free: true, note: 'Tuesday and Saturday mornings by the National Pantheon.' },
  { cc: 'MA', city: 'Marrakech', weekly: true, name: 'Jemaa el-Fnaa after dark', kind: 'Culture', tags: ['Local culture', 'Food & restaurants'], free: true, big: true, note: 'The square fills with food stalls, musicians and storytellers every night (from after sunset in Ramadan).' },
  { cc: 'IT', city: 'Rome', weekly: true, days: [0], name: 'Porta Portese flea market', kind: 'Market', tags: ['Markets & shopping'], free: true, note: 'Rome’s big Sunday-morning market in Trastevere.' },
  { cc: 'IT', city: 'Rome', weekly: true, days: [3], name: 'Papal audience', kind: 'Culture', tags: ['Local culture', 'Museums & history'], free: true, note: 'Wednesday mornings in St Peter’s Square. Tickets are free but needed; ask a few weeks ahead.' },
  { cc: 'CZ', city: 'Prague', weekly: true, name: 'Jazz at Reduta or AghaRTA', kind: 'Concert', genre: 'Jazz', note: 'Two classic cellar jazz clubs with live sets most nights.' },
  { cc: 'CZ', city: 'Prague', weekly: true, days: [6], name: 'Náplavka farmers’ market', kind: 'Market', tags: ['Food & restaurants', 'Markets & shopping'], free: true, note: 'Saturday-morning food market on the riverbank.' },
  { cc: 'CZ', city: 'Prague', weekly: true, days: [6, 0], name: 'Sparta or Slavia at home', kind: 'Sports', tags: ['Sports'], note: 'Prague’s two big football clubs; one is usually at home on the weekend.' },
  { cc: 'AT', city: 'Vienna', weekly: true, days: [6], name: 'Naschmarkt flea market', kind: 'Market', tags: ['Markets & shopping'], free: true, note: 'Saturdays, at the end of the food market.' },
  { cc: 'HU', city: 'Budapest', weekly: true, name: 'Ruin bars and live music', kind: 'Concert', genre: 'Live music', tags: ['Nightlife'], note: 'Szimpla Kert and the Jewish Quarter bars have bands and DJs most nights.' },
  { cc: 'HU', city: 'Budapest', weekly: true, days: [0], name: 'Szimpla Sunday farmers’ market', kind: 'Market', tags: ['Food & restaurants', 'Markets & shopping'], free: true, note: 'Sunday-morning market inside the most famous ruin bar.' },
  { cc: 'HU', city: 'Budapest', weekly: true, name: 'Hungarian State Opera', kind: 'Concert', genre: 'Opera and ballet', tags: ['Art'], note: 'One of Europe’s grandest opera houses, with cheap upper-tier seats.' },
  { cc: 'HR', city: 'Split', weekly: true, name: 'Holy Week in Split', kind: 'Festival', tags: ['Local culture'], note: 'Processions through Diocletian’s Palace in the days before Easter (Mar 28).' },
  // Club nights and electronic music (for the nightlife answer in your profile)
  { cc: 'ES', city: 'Barcelona', weekly: true, days: [5, 6], name: 'Club night at Razzmatazz', kind: 'Concert', genre: 'Electronic, indie', tags: ['Nightlife'], note: 'Five rooms in an old warehouse; the big Friday and Saturday night in the city. Starts after 1 am.' },
  { cc: 'ES', city: 'Barcelona', weekly: true, days: [5, 6], name: 'Techno at Input or Moog', kind: 'Concert', genre: 'Techno, house', tags: ['Nightlife'], note: 'Input (Montjuïc) for bigger DJs, Moog for a tiny sweaty room off the Rambla.' },
  { cc: 'ES', city: 'Madrid', weekly: true, days: [6], name: 'Techno at Fabrik', kind: 'Concert', genre: 'Techno', tags: ['Nightlife'], note: 'Spain’s best-known techno club, outside the city in Humanes; special buses on big nights.' },
  { cc: 'ES', city: 'Madrid', weekly: true, days: [4, 5, 6], name: 'House at Mondo Disko or Teatro Kapital', kind: 'Concert', genre: 'House, techno', tags: ['Nightlife'], note: 'Mondo for underground DJs, Kapital for seven floors of a big-night-out.' },
  { cc: 'PT', city: 'Lisbon', weekly: true, days: [4, 5, 6], name: 'Lux Frágil', kind: 'Concert', genre: 'Electronic', tags: ['Nightlife'], big: true, note: 'One of Europe’s great clubs, on the river with a rooftop at sunrise. Thursday to Saturday.' },
  { cc: 'IT', city: 'Rome', weekly: true, days: [5, 6], name: 'Club night in Testaccio or at Goa', kind: 'Concert', genre: 'Electronic', tags: ['Nightlife'], note: 'Testaccio’s bars and clubs; Goa for techno.' },
  { cc: 'CZ', city: 'Prague', weekly: true, name: 'Cross Club', kind: 'Concert', genre: 'Electronic, drum and bass', tags: ['Nightlife', 'Art'], note: 'A club built out of scrap-metal sculptures, with DJs most nights.' },
  { cc: 'AT', city: 'Vienna', weekly: true, days: [4, 5, 6], name: 'Techno at Grelle Forelle', kind: 'Concert', genre: 'Techno, house', tags: ['Nightlife'], note: 'Vienna’s best club, on the Danube Canal.' },
  { cc: 'HU', city: 'Budapest', weekly: true, days: [5, 6], name: 'Club night at Akvárium', kind: 'Concert', genre: 'Electronic, live', tags: ['Nightlife'], note: 'Under a glass-bottomed pool in the city centre, with gigs and DJs.' },
  { cc: 'TH', city: 'Koh Phangan', match: ['phangan', 'island', 'samui', 'koh tao'], weekly: true, name: 'Koh Phangan party nights', kind: 'Concert', genre: 'Electronic', tags: ['Nightlife'], big: true, note: 'Jungle and beach parties most nights, and the Half Moon Festival about a week either side of each full moon. Your stay misses the Full Moon Party (Apr 21).' },
  { cc: 'TH', city: 'Bangkok', weekly: true, name: 'Muay Thai at Rajadamnern Stadium', kind: 'Sports', tags: ['Sports', 'Local culture'], big: true, note: 'The oldest Thai boxing stadium; fight nights most evenings.' },
  { cc: 'LA', city: 'Luang Prabang', weekly: true, name: 'Night market and morning alms', kind: 'Culture', tags: ['Local culture', 'Markets & shopping', 'Photography'], free: true, note: 'Crafts market every evening on the main street. Monks collect alms at dawn: watch quietly from a distance, no flash.' },
  { cc: 'VN', city: 'Hanoi', weekly: true, name: 'Water puppet show', kind: 'Culture', tags: ['Local culture'], note: 'Traditional puppets on water at Thang Long theatre, several shows a night.' },
  { cc: 'VN', city: 'Hoi An', weekly: true, name: 'Night market and lantern boats', kind: 'Culture', tags: ['Local culture', 'Photography', 'Food & restaurants'], free: true, note: 'Every evening on An Hoi islet; float a paper lantern on the river.' },
  { cc: 'KH', city: 'Siem Reap', weekly: true, name: 'Sunrise at Angkor Wat', kind: 'Culture', tags: ['Museums & history', 'Photography', 'Nature & hikes'], big: true, note: 'Be at the reflecting pools by about 5:15 am. The pass is sold at the official ticket office only.' },
  { cc: 'KH', city: 'Siem Reap', weekly: true, name: 'Pub Street at night', kind: 'Concert', genre: 'Bars and live music', tags: ['Nightlife'], note: 'Cheap bars, street food and live bands every night.' },
  { cc: 'VN', city: 'Hanoi', weekly: true, name: 'Ta Hien beer street', kind: 'Concert', genre: 'Street bars', tags: ['Nightlife', 'Food & restaurants'], note: 'Tiny plastic stools and fresh bia hoi in the Old Quarter, every night.' },
  { cc: 'VN', city: 'Ho Chi Minh City', weekly: true, name: 'Bui Vien walking street', kind: 'Concert', genre: 'Bars and clubs', tags: ['Nightlife'], note: 'The city’s loudest backpacker strip, every night.' },
  { cc: 'VN', city: 'Ho Chi Minh City', weekly: true, name: 'Ben Thanh night market', kind: 'Market', tags: ['Food & restaurants', 'Markets & shopping'], note: 'Street food stalls outside the old market hall each evening.' },
  { cc: 'AL', city: 'Tirana', weekly: true, name: 'Blloku nights', kind: 'Concert', genre: 'Bars and clubs', tags: ['Nightlife'], note: 'Tirana’s café and bar district, busiest Thursday to Saturday.' },
  { cc: 'KH', city: 'Siem Reap', weekly: true, name: 'Phare, the Cambodian Circus', kind: 'Show', tags: ['Art', 'Local culture'], big: true, note: 'Acrobatics and theatre by a social-enterprise school, nightly. Book a day ahead.' },
  { cc: 'CN', from: '2027-05-01', to: '2027-05-05', name: 'May Day Golden Week', kind: 'Festival', tags: [], note: 'One of the busiest travel weeks of the year: book trains early and expect crowds.' },
];
const HOLIDAY_KEY = (cc, year) => `holidays:${cc}:${year}`;
const holidayCache = {};
async function loadHolidays(cc, year) {
  const key = HOLIDAY_KEY(cc, year);
  if (holidayCache[key]) return holidayCache[key];
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < 30 * 86400000) return (holidayCache[key] = cached.list);
  } catch { /* no cache */ }
  let list = [];
  try {
    const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${cc}`, { credentials: 'omit' });
    if (res.ok && res.status !== 204) {
      const data = await res.json();
      list = (Array.isArray(data) ? data : []).filter((h) => isDayStr(h?.date)).map((h) => ({
        date: h.date, name: str(h.name).slice(0, 100), local: str(h.localName).slice(0, 100), global: h.global !== false,
      }));
    }
  } catch { return []; } // offline: try again later
  holidayCache[key] = list;
  try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), list })); } catch { /* storage full */ }
  return list;
}

// Opens Claude with this stop, the dates and the travel profile filled in.
// Nothing is sent until you tap it, and notes or bookings are never included.
function askClaudeUrl(stop, question = null) {
  if (!stop) return 'https://claude.ai/new';
  const nights = isIdea(stop) ? 0 : daysBetween(stop.arrive, stop.depart);
  const about = PROFILE_QUESTIONS.filter((q) => q.type !== 'textarea' || myProfile()[q.key])
    .map((q) => {
      const a = myProfile()[q.key];
      const v = q.type === 'bucket' ? (a || []).map((b) => `${b.text}${b.where ? ` (${b.where})` : ''}`).join('; ') : Array.isArray(a) ? a.join(', ') : str(a).trim();
      return v ? `- ${q.label.replace(/\?$/, '')}: ${v.slice(0, 300)}` : '';
    }).filter(Boolean);
  const where = stop.guidePlace && stop.guidePlace !== stop.name ? `${stop.guidePlace} (${stop.name}, ${stop.country})` : `${stop.name}, ${stop.country}`;
  const when = isIdea(stop) ? 'sometime on my trip (dates not set yet)' : `from ${fmtDate(stop.arrive)} to ${fmtDate(stop.depart)}, ${stop.arrive.slice(0, 4)} (${nights} night${nights === 1 ? '' : 's'})`;
  if (question) {
    const short = [
      `I'm a student on a gap semester and I'll be in ${where} ${when}.`,
      about.length ? `About me:\n${about.join('\n')}` : '',
      question,
      'Search the web for current information, prefer independent sources (locals, forums, official sites) over sponsored listings, and cite them.',
    ].filter(Boolean).join('\n\n');
    return `https://claude.ai/new?q=${encodeURIComponent(short)}`;
  }
  const prompt = [
    `I'm a student on a gap semester and I'll be in ${where} ${when}.`,
    about.length ? `About me:\n${about.join('\n')}` : '',
    'Please suggest, for those exact dates:',
    '1. Festivals, events, markets or concerts happening while I am there',
    '2. The best day trips, with how to get there and roughly how long',
    "3. Food and drinks I shouldn't miss, and good areas to eat",
    '4. Nightlife that fits me',
    '5. Two or three hidden gems most visitors miss',
    'Keep it practical, with rough prices in US dollars, and say which days or times work best.',
    'Search the web for current information. Compare several independent sources (locals and travel forums like Reddit, independent blogs, official tourism sites), skip sponsored or paid listings, and cite the source for each suggestion.',
  ].filter(Boolean).join('\n\n');
  return `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
}

// ---------- Profile: the travel-preferences quiz ----------

// Whose answers to use: the trip owner's, or a travel partner's own when they
// are signed in to their account (so each of you gets your own suggestions).
function myProfile() {
  let me = null;
  try { if (user && trip?.owner_id && trip.owner_id !== user.id) me = user.id; } catch { /* sync not set up yet */ }
  if (!me) return state.profile;
  state.profiles ??= {};
  return (state.profiles[me] ??= {});
}

// Six short steps. The first time it runs one step at a time (only the steps
// with something new to answer); after that the page shows the same steps as
// sections you can open and change.
const PROFILE_STEPS = [
  ['style', 'Travel style', 'Who you travel with and how you like to move.'],
  ['days', 'Your days', 'What fills a good day, so Discover ranks the right places first.'],
  ['nights', 'Your nights', 'So Discover finds the right bars, clubs and concerts.'],
  ['food', 'Food and money', 'What you eat and what is worth spending on.'],
  ['moving', 'Stays and getting around', 'Used when you ask Claude to plan a stop.'],
  ['bucket', 'Bucket list', 'Things you have to do. Each one becomes a to-do at that stop, and Discover shows it first.'],
];
const MUSIC = {
  House: /\bhouse\b/, Techno: /techno/, 'Reggaeton & Latin': /reggaeton|latin|salsa|bachata|cumbia/,
  'Hip-hop': /hip ?hop|\brap\b|trap/, Pop: /\bpop\b/, 'Indie & rock': /indie|rock|punk/, Jazz: /jazz|blues|swing/,
  'Local & traditional': /fado|flamenco|folk|traditional|tango|gypsy|rebetiko/,
};
const AFTERNOON = {
  'Wander a neighborhood': /neighbou?rhood|quarter|old town|district|street|square/,
  'A museum or gallery': /museum|gallery|art/,
  'A hike or viewpoint': /hike|trail|viewpoint|mirador|lookout|summit|hill/,
  'The beach': /beach|playa|praia|bay|coast/,
  'A food market or tour': /market|food tour|street food|tasting/,
  'A class or workshop': /class|workshop|course|lesson/,
};
const PROFILE_QUESTIONS = [
  { key: 'travelWith', step: 'style', label: 'Who are you traveling with?', type: 'single',
    options: ['Solo', 'A friend or partner', 'A group of friends'] },
  { key: 'rhythm', step: 'style', label: 'Early bird or night owl?', type: 'single',
    options: ['Early bird', 'Somewhere in between', 'Night owl'] },
  { key: 'pace', step: 'style', label: 'What pace do you like?', type: 'single',
    options: ['Slow and deep', 'Balanced', 'See as much as possible'] },
  { key: 'goals', step: 'style', label: 'What do you want to get out of this trip?', type: 'textarea', optional: true,
    placeholder: 'e.g. get comfortable speaking Spanish, make friends from other countries' },
  { key: 'interests', step: 'days', label: 'What do you love doing when you travel?', hint: 'Pick any', type: 'multi',
    options: ['Food & restaurants', 'Cafés', 'Nightlife', 'Live music', 'Festivals & events', 'Museums & history',
      'Architecture', 'Art', 'Local culture', 'Hiking & nature', 'Beaches', 'Sports', 'Markets & shopping',
      'Photography', 'Wellness'] },
  { key: 'afternoon', step: 'days', label: 'A perfect free afternoon', hint: 'Pick up to two', type: 'multi', max: 2, options: Object.keys(AFTERNOON) },
  { key: 'outdoors', step: 'days', label: 'How adventurous are you outdoors?', type: 'single',
    options: ['Easy walks and parks', 'Day hikes', 'Big adventures (treks, diving, motorbikes)'] },
  { key: 'nightlife', step: 'nights', label: 'A great night out looks like', type: 'single',
    options: ['Dinner and a drink, home by midnight', 'Bars and live music', 'Clubs until sunrise'] },
  { key: 'music', step: 'nights', label: "Music you'd go out for", hint: 'Pick any', type: 'multi', options: Object.keys(MUSIC) },
  { key: 'eventsTravel', step: 'nights', label: 'Big events worth traveling for?', type: 'single',
    options: ['No', 'Within the country', 'Yes, a short flight away'] },
  { key: 'food', step: 'food', label: 'How adventurous are you with food?', type: 'single',
    options: ['Keep it familiar', 'Open to new things', 'Try anything once'] },
  { key: 'diet', step: 'food', label: 'Any dietary needs or allergies?', type: 'text', optional: true, placeholder: 'e.g. vegetarian, no shellfish' },
  { key: 'budget', step: 'food', label: 'Day-to-day budget?', type: 'single',
    options: ['Shoestring', 'Moderate', 'Happy to splurge sometimes'] },
  { key: 'splurge', step: 'food', label: 'Worth spending more on', hint: 'Pick any', type: 'multi',
    options: ['Food', 'Nightlife', 'Experiences and tours', 'Stays', 'Shopping'] },
  { key: 'stay', step: 'moving', label: 'Where do you like to stay?', type: 'single',
    options: ['Hostels', 'Budget rooms and Airbnbs', 'Nicer hotels now and then'] },
  { key: 'transport', step: 'moving', label: 'How do you like to get around between places?', type: 'single',
    options: ['Cheapest, even if slow', 'A balance', 'Fastest'] },
  { key: 'languages', step: 'moving', label: 'Which languages do you speak?', type: 'text', optional: true, placeholder: 'e.g. English, some Spanish' },
  { key: 'bucket', step: 'bucket', label: 'Your bucket list', type: 'bucket' },
  { key: 'avoid', step: 'bucket', label: "Anything you'd rather skip?", type: 'text', optional: true, placeholder: 'e.g. tourist traps, long queues, big crowds' },
];
// Answers from the earlier version of the quiz.
const OLD_NIGHTLIFE = { 'Not really my thing': 'Dinner and a drink, home by midnight', 'Clubs and late nights': 'Clubs until sunrise' };
function migrateProfile(p) {
  if (OLD_NIGHTLIFE[p.nightlife]) p.nightlife = OLD_NIGHTLIFE[p.nightlife];
  if (!Array.isArray(p.bucket)) p.bucket = [];
  p.bucket = p.bucket.filter((b) => b && typeof b === 'object' && str(b.text).trim()).slice(0, 60)
    .map((b) => ({ id: str(b.id) || uid(), text: str(b.text).slice(0, 140), where: str(b.where).slice(0, 60), todoId: str(b.todoId) }));
  if (str(p.mustDos).trim() && !p.bucket.length) {
    str(p.mustDos).split(/\n|;|,(?![^(]*\))/).map((t) => t.trim()).filter(Boolean).slice(0, 10)
      .forEach((text) => p.bucket.push({ id: uid(), text, where: '', todoId: '' }));
  }
  delete p.mustDos;
  return p;
}
const answered = (q, p = myProfile()) => { const v = p[q.key]; return Array.isArray(v) ? v.length > 0 : !!str(v).trim(); };
const profileAnswered = () => PROFILE_QUESTIONS.filter((q) => answered(q)).length;
const qOf = (step) => PROFILE_QUESTIONS.filter((q) => q.step === step);
const stepDone = (step) => qOf(step).every((q) => q.optional || answered(q));
const quiz = { step: 0, steps: null };
const bucketPlaces = () => [...new Set(sortedStops().flatMap((s) => [s.country, s.name !== s.country ? s.name : '']).filter(Boolean))];
// The stop a bucket-list item belongs to: matched by city or country, the first one on the trip.
const bucketStop = (b) => {
  const w = str(b.where).trim().toLowerCase();
  return w ? sortedStops().find((s) => s.name.trim().toLowerCase() === w || str(s.country).trim().toLowerCase() === w) : null;
};
// Each bucket-list item with a place gets a to-do on the first day there.
function syncBucketTodos() {
  const p = myProfile();
  let changed = false;
  (p.bucket || []).forEach((b) => {
    const st = bucketStop(b);
    const todo = b.todoId && state.todos.find((t) => t.id === b.todoId);
    if (!st) return;
    if (!todo) { const id = uid(); state.todos.push({ id, text: b.text, due: st.arrive, stopId: st.id, done: false }); b.todoId = id; changed = true; }
    else if (!todo.done && (todo.text !== b.text || todo.stopId !== st.id)) { Object.assign(todo, { text: b.text, stopId: st.id, due: st.arrive }); changed = true; }
  });
  return changed;
}

function fieldHTML(q) {
  const v = myProfile()[q.key];
  if (q.type === 'text') return `<input class="pq-text" name="${q.key}" placeholder="${escapeHTML(q.placeholder)}" value="${escapeHTML(v || '')}" />`;
  if (q.type === 'textarea') return `<textarea class="pq-text" name="${q.key}" rows="2" placeholder="${escapeHTML(q.placeholder)}">${escapeHTML(v || '')}</textarea>`;
  if (q.type === 'bucket') {
    const places = bucketPlaces();
    return `<ul class="pq-bucket">${(v || []).map((b) => `<li><select class="pq-where" data-where="${b.id}" aria-label="Where">${['', ...places, ...(b.where && !places.includes(b.where) ? [b.where] : [])].map((c) => `<option value="${escapeHTML(c)}"${c === (b.where || '') ? ' selected' : ''}>${escapeHTML(c || 'Anywhere')}</option>`).join('')}</select><span>${escapeHTML(b.text)}</span>
        <button type="button" class="link pq-del" data-del="${b.id}" aria-label="Remove ${escapeHTML(b.text)}">Remove</button></li>`).join('')}</ul>
      <div class="pq-add"><input name="bucketText" maxlength="140" placeholder="e.g. Sleep in the Sahara" aria-label="Something you have to do" />
        <select name="bucketWhere" aria-label="Where"><option value="">Anywhere</option>${places.map((c) => `<option>${escapeHTML(c)}</option>`).join('')}</select>
        <button type="button" class="small" data-add-bucket>Add</button></div>`;
  }
  return `<div class="opts">${q.options.map((o) => `
    <label class="opt"><input type="${q.type === 'multi' ? 'checkbox' : 'radio'}" name="${q.key}" value="${escapeHTML(o)}"${(Array.isArray(v) ? v.includes(o) : v === o) ? ' checked' : ''} /><span>${escapeHTML(o)}</span></label>`).join('')}</div>`;
}
const questionHTML = (q) => q.type === 'bucket' ? `<div class="q">${fieldHTML(q)}</div>` : `<fieldset class="q">
  <legend>${escapeHTML(q.label)}${q.hint ? ` <span class="muted">${escapeHTML(q.hint)}</span>` : ''}</legend>${fieldHTML(q)}</fieldset>`;
const stepSummary = (step) => {
  if (step === 'bucket') { const n = (myProfile().bucket || []).length; return n ? plural(n, 'thing') : 'Nothing yet'; }
  return qOf(step).filter((q) => !q.optional && answered(q)).map((q) => { const v = myProfile()[q.key]; return Array.isArray(v) ? v.slice(0, 3).join(', ') + (v.length > 3 ? '…' : '') : v; }).join(' · ') || 'Not answered yet';
};

function buildProfileForm() {
  const form = $('#profile-form');
  const p = myProfile();
  const head = $('#profile-sub');
  if (quiz.for !== p) Object.assign(quiz, { for: p, step: 0, steps: null }); // signed in as someone else
  if (!p.quizDone) {
    // Step by step: only the steps that still have something to answer.
    quiz.steps ||= PROFILE_STEPS.filter(([k]) => !stepDone(k)).map(([k]) => k);
    if (!quiz.steps.length) { p.quizDone = true; save(); return buildProfileForm(); }
    quiz.step = Math.min(quiz.step, quiz.steps.length - 1);
    const key = quiz.steps[quiz.step];
    const [, title, sub] = PROFILE_STEPS.find(([k]) => k === key);
    const n = quiz.steps.length;
    head.textContent = profileAnswered() > 3 ? 'A few new questions so the picks get more personal. Your earlier answers are kept.' : 'How you like to travel, in a few short steps.';
    form.className = 'card profile-form pq-wizard';
    form.innerHTML = `<div class="pq-prog">${quiz.steps.map((_, i) => `<i class="${i <= quiz.step ? 'on' : ''}"></i>`).join('')}</div>
      <p class="pq-step">Step ${quiz.step + 1} of ${n}</p><h3 class="pq-title">${escapeHTML(title)}</h3><p class="muted pq-sub">${escapeHTML(sub)}</p>
      ${qOf(key).map(questionHTML).join('')}
      <div class="pq-foot">${quiz.step ? '<button type="button" data-quiz="back">Back</button>' : '<button type="button" data-quiz="skip">Later</button>'}
        <button type="button" class="primary" data-quiz="next">${quiz.step === n - 1 ? 'Done' : 'Next'}</button></div>`;
    return;
  }
  head.textContent = `${myProfile() !== state.profile ? 'Your own answers, separate from the trip owner\'s. ' : ''}How you like to travel. It shapes Discover, events and what Ask Claude suggests. Changes save automatically.`;
  form.className = 'card profile-form pq-sections';
  const open = [...form.querySelectorAll('details[open]')].map((d) => d.dataset.step);
  form.innerHTML = PROFILE_STEPS.map(([k, title, sub]) => `<details class="pq-sec" data-step="${k}"${open.includes(k) ? ' open' : ''}>
    <summary><span><b>${escapeHTML(title)}</b><small>${escapeHTML(stepSummary(k))}</small></span><span class="${stepDone(k) ? 'pq-ok' : 'pq-todo'}">${stepDone(k) ? 'Done' : 'To answer'}</span></summary>
    <p class="muted pq-sub">${escapeHTML(sub)}</p>${qOf(k).map(questionHTML).join('')}</details>`).join('');
}

function readProfileForm() {
  const form = $('#profile-form');
  const p = myProfile();
  PROFILE_QUESTIONS.forEach((q) => {
    if (q.type === 'bucket') return;
    const inputs = form.querySelectorAll(`[name="${q.key}"]`);
    if (!inputs.length) return; // not on this step
    if (q.type === 'multi') {
      let picked = [...inputs].filter((i) => i.checked).map((i) => i.value);
      if (q.max && picked.length > q.max) { // keep the newest picks
        const prev = p[q.key] || [];
        picked = [...picked.filter((x) => !prev.includes(x)), ...prev.filter((x) => picked.includes(x))].slice(0, q.max);
        inputs.forEach((i) => { i.checked = picked.includes(i.value); });
      }
      p[q.key] = picked;
    } else if (q.type === 'single') p[q.key] = [...inputs].find((i) => i.checked)?.value ?? '';
    else p[q.key] = inputs[0].value;
  });
}
let profileSavedTimer;
function profileChanged(rebuild = false) {
  syncBucketTodos();
  save();
  renderHome();
  $('#profile-saved').hidden = false;
  clearTimeout(profileSavedTimer);
  profileSavedTimer = setTimeout(() => { $('#profile-saved').hidden = true; }, 1500);
  if (rebuild) buildProfileForm();
  else if (myProfile().quizDone) $('#profile-form').querySelectorAll('.pq-sec').forEach((d) => {
    const k = d.dataset.step;
    d.querySelector('summary small').textContent = stepSummary(k);
    const tag = d.querySelector('summary > span:last-child');
    tag.className = stepDone(k) ? 'pq-ok' : 'pq-todo'; tag.textContent = stepDone(k) ? 'Done' : 'To answer';
  });
}
(() => {
  const form = $('#profile-form');
  form.addEventListener('input', (e) => {
    if (['bucketText', 'bucketWhere'].includes(e.target.name)) return;
    if (e.target.dataset.where) {
      const b = (myProfile().bucket || []).find((x) => x.id === e.target.dataset.where);
      if (b) { b.where = e.target.value; const t = b.todoId && state.todos.find((x) => x.id === b.todoId); if (t && !t.done && !bucketStop(b)) state.todos = state.todos.filter((x) => x !== t); }
      return profileChanged();
    }
    readProfileForm(); profileChanged();
  });
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.name === 'bucketText') { e.preventDefault(); form.querySelector('[data-add-bucket]').click(); } });
  form.addEventListener('click', (e) => {
    const p = myProfile();
    const add = e.target.closest('[data-add-bucket]');
    const del = e.target.closest('[data-del]');
    const nav = e.target.closest('[data-quiz]');
    if (add) {
      const text = form.elements.bucketText.value.trim();
      if (!text) return form.elements.bucketText.focus();
      p.bucket = [...(p.bucket || []), { id: uid(), text: text.slice(0, 140), where: form.elements.bucketWhere.value, todoId: '' }];
      profileChanged(true);
      form.querySelector('details[data-step="bucket"]')?.setAttribute('open', '');
      form.elements.bucketText?.focus();
    } else if (del) {
      const b = (p.bucket || []).find((x) => x.id === del.dataset.del);
      if (b?.todoId) state.todos = state.todos.filter((t) => t.id !== b.todoId || t.done);
      p.bucket = (p.bucket || []).filter((x) => x.id !== del.dataset.del);
      profileChanged(true);
    } else if (nav) {
      readProfileForm();
      const a = nav.dataset.quiz;
      if (a === 'back') quiz.step--;
      else if (a === 'skip' || quiz.step === quiz.steps.length - 1) { p.quizDone = true; quiz.steps = null; }
      else quiz.step++;
      profileChanged(true);
      $('#view-profile').scrollIntoView({ block: 'start' });
    }
  });
})();

// Refresh the quiz from saved answers (e.g. after syncing from another device),
// unless you're typing in it.
function renderProfile() {
  migrateProfile(myProfile());
  if ($('#profile-form').contains(document.activeElement)) return;
  buildProfileForm();
}
renderProfile();

// ---------- add / edit booking dialog ----------

const bookingDialog = $('#booking-dialog');
const bookingForm = $('#booking-form');
let editingBookingId = null;

function syncBookingLabels() {
  const t = BOOKING_TYPES[bookingForm.elements.type.value];
  $('#booking-start-label').textContent = t.start;
  $('#booking-end-label').textContent = t.end;
}
bookingForm.elements.type.addEventListener('change', syncBookingLabels);

function openBookingDialog(b) {
  if (readOnly) return;
  editingBookingId = b?.id ?? null;
  bookingForm.reset();
  $('#booking-dialog-title').textContent = b ? 'Edit booking' : 'Add booking';
  $('#btn-delete-booking').hidden = !b;
  bookingForm.elements.stopId.innerHTML =
    '<option value="">Auto (match by date)</option>' +
    sortedStops().map((s, i) =>
      `<option value="${s.id}">${i + 1}. ${escapeHTML(s.name)} (${fmtDate(s.arrive)} – ${fmtDate(s.depart)})</option>`
    ).join('');
  const data = b ?? { type: 'flight' };
  for (const [k, v] of Object.entries(data)) {
    if (bookingForm.elements[k]) bookingForm.elements[k].value = v ?? '';
  }
  syncBookingLabels();
  bookingDialog.showModal();
}

$('#btn-add-booking').addEventListener('click', () => openBookingDialog(null));
$('#btn-cancel-booking').addEventListener('click', () => bookingDialog.close());

$('#btn-delete-booking').addEventListener('click', () => {
  if (!confirm('Delete this booking?')) return;
  state.bookings = state.bookings.filter((b) => b.id !== editingBookingId);
  save();
  bookingDialog.close();
  render();
});

bookingForm.addEventListener('submit', (e) => {
  const f = bookingForm.elements;
  if (f.end.value && f.end.value < f.start.value) {
    e.preventDefault();
    alert(`${$('#booking-end-label').textContent} must be after ${$('#booking-start-label').textContent.toLowerCase()}.`);
    return;
  }
  const field = (k) => f[k].value.trim();
  const booking = {
    id: editingBookingId ?? uid(),
    type: f.type.value,
    title: field('title'),
    start: f.start.value,
    end: f.end.value,
    provider: field('provider'),
    confirmation: field('confirmation'),
    details: field('details'),
    address: field('address'),
    link: field('link'),
    notes: field('notes'),
    stopId: f.stopId.value || autoStopId(f.type.value, f.start.value, f.end.value),
  };
  const idx = state.bookings.findIndex((b) => b.id === booking.id);
  if (idx >= 0) state.bookings[idx] = booking;
  else state.bookings.push(booking);
  save();
  render();
});

// ---------- add / edit stop dialog ----------

const stopDialog = $('#stop-dialog');
const stopForm = $('#stop-form');
let editingId = null;

function setStars(n) {
  stopForm.elements.rating.value = n;
  document.querySelectorAll('#star-input button').forEach((b, i) =>
    b.classList.toggle('on', i < n)
  );
}

$('#star-input').innerHTML = [1, 2, 3, 4, 5]
  .map((n) => `<button type="button" data-n="${n}" aria-label="${n} stars">★</button>`)
  .join('');
$('#star-input').addEventListener('click', (e) => {
  const n = Number(e.target.dataset.n);
  if (n) setStars(Number(stopForm.elements.rating.value) === n ? 0 : n);
});

function openStopDialog(stop, preset = {}) {
  if (readOnly) return;
  editingId = stop?.id ?? null;
  stopForm.reset();
  $('#search-results').innerHTML = '';
  $('#stop-dialog-title').textContent = stop ? 'Edit stop' : 'Add stop';
  $('#btn-delete').hidden = !stop;

  const last = sortedStops().at(-1);
  const data = stop ?? {
    status: 'tentative',
    leg: last?.leg ?? '',
    continent: last?.continent ?? 'Europe',
    ...defaultDates(),
    ...preset,
  };
  if (!stop && preset.lng != null) data.continent = guessContinent(preset.lat, preset.lng);

  for (const [k, v] of Object.entries(data)) {
    if (stopForm.elements[k] && k !== 'rating') stopForm.elements[k].value = v ?? '';
  }
  setStars(data.rating || 0);
  syncDateFields();
  // Shortening or lengthening a stop can push the rest of the trip along with it.
  $('#shift-later-row').hidden = !(stop && !isIdea(stop) && sortedStops().some((s) => s.id !== stop.id && s.arrive >= stop.depart));
  stopForm.elements.shiftLater.checked = true;
  stopDialog.showModal();
  if (!stop && preset.lat == null) $('#place-search').focus();
}

// New stops start where the last dated stop ended.
function defaultDates() {
  const last = sortedStops().at(-1);
  const arrive = last ? last.depart : state.trip.start;
  return { arrive, depart: toISO(addDays(parseDate(arrive), 3)) };
}

// Ideas don't need dates, so hide the date fields for them.
function syncDateFields() {
  const f = stopForm.elements;
  const idea = f.status.value === 'idea';
  document.querySelectorAll('.date-field').forEach((el) => { el.hidden = idea; });
  f.arrive.required = f.depart.required = !idea;
  if (!idea && !f.arrive.value) {
    const d = defaultDates();
    f.arrive.value = d.arrive;
    f.depart.value = d.depart;
  }
}
stopForm.elements.status.addEventListener('change', syncDateFields);

$('#btn-add').addEventListener('click', () => openStopDialog(null));
$('#btn-cancel').addEventListener('click', () => stopDialog.close());

$('#btn-delete').addEventListener('click', () => {
  if (!confirm('Delete this stop?')) return;
  state.stops = state.stops.filter((s) => s.id !== editingId);
  save();
  stopDialog.close();
  render();
});

stopForm.addEventListener('submit', (e) => {
  const f = stopForm.elements;
  const idea = f.status.value === 'idea';
  if (!idea && f.depart.value < f.arrive.value) {
    e.preventDefault();
    alert('Depart date must be on or after arrive date.');
    return;
  }
  const stop = {
    id: editingId ?? uid(),
    name: f.name.value.trim(),
    country: f.country.value.trim(),
    lat: Number(f.lat.value),
    lng: Number(f.lng.value),
    status: f.status.value,
    leg: f.leg.value.trim(),
    arrive: idea ? '' : f.arrive.value,
    depart: idea ? '' : f.depart.value,
    continent: f.continent.value,
    transport: f.transport.value,
    rating: Number(f.rating.value),
    notes: f.notes.value.trim(),
    photo: f.photo.value.trim(),
    countryCode: f.countryCode.value,
  };
  const idx = state.stops.findIndex((s) => s.id === stop.id);
  const before = idx >= 0 ? state.stops[idx] : null;
  if (before && !isIdea(before) && !idea && !$('#shift-later-row').hidden && f.shiftLater.checked) {
    shiftStopsAfter(before.depart, daysBetween(before.depart, stop.depart), stop.id);
  }
  if (idx >= 0) state.stops[idx] = stop;
  else state.stops.push(stop);
  save();
  render(idx < 0);
});

// Move every dated stop that starts on/after `from` by `delta` days.
function shiftStopsAfter(from, delta, exceptId) {
  if (!delta) return;
  state.stops.forEach((s) => {
    if (s.id === exceptId || isIdea(s) || s.arrive < from) return;
    s.arrive = toISO(addDays(parseDate(s.arrive), delta));
    s.depart = toISO(addDays(parseDate(s.depart), delta));
  });
}

// ---------- place search (OpenStreetMap Nominatim, free, no key) ----------

async function searchPlaces() {
  const q = $('#place-search').value.trim();
  const results = $('#search-results');
  if (!q) return;
  results.innerHTML = '<li class="muted">Searching…</li>';
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=${encodeURIComponent(q)}`;
    const data = await (await fetch(url)).json();
    if (!data.length) {
      results.innerHTML = '<li class="muted">No matches — try another spelling, or click the map.</li>';
      return;
    }
    results.innerHTML = '';
    data.forEach((place) => {
      const li = document.createElement('li');
      li.textContent = place.display_name;
      li.addEventListener('click', () => applyPlace(place));
      results.appendChild(li);
    });
  } catch {
    results.innerHTML = '<li class="muted">Search unavailable — enter coordinates or click the map.</li>';
  }
}

function applyPlace(place) {
  const a = place.address || {};
  stopForm.elements.name.value = a.city || a.town || a.village || a.state || place.name || place.display_name.split(',')[0];
  stopForm.elements.country.value = a.country || '';
  stopForm.elements.countryCode.value = a.country_code || '';
  stopForm.elements.lat.value = Number(place.lat).toFixed(4);
  stopForm.elements.lng.value = Number(place.lon).toFixed(4);
  stopForm.elements.continent.value = guessContinent(Number(place.lat), Number(place.lon));
  $('#search-results').innerHTML = '';
}

async function reverseGeocode(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${lat}&lon=${lng}`;
    const place = await (await fetch(url)).json();
    if (place && !place.error) applyPlace({ ...place, lat, lon: lng });
  } catch { /* user can type it in */ }
}

$('#btn-search').addEventListener('click', searchPlaces);
$('#place-search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); searchPlaces(); }
});

// ---------- "⋯" menu (trip settings, export, import) ----------

const moreMenu = $('#more-menu');
function setMenu(open) {
  moreMenu.hidden = !open;
  $('#btn-more').setAttribute('aria-expanded', String(open));
}
$('#btn-more').addEventListener('click', (e) => {
  e.stopPropagation();
  setMenu(moreMenu.hidden);
});
moreMenu.addEventListener('click', (e) => { if (e.target.closest('button')) setMenu(false); });
$('#file-import').addEventListener('change', () => setMenu(false));
document.addEventListener('click', (e) => { if (!e.target.closest('.more')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

// ---------- trip settings ----------

const settingsDialog = $('#settings-dialog');
const settingsForm = $('#settings-form');

$('#btn-settings').addEventListener('click', () => {
  settingsForm.elements.name.value = state.trip.name;
  settingsForm.elements.start.value = state.trip.start;
  settingsForm.elements.end.value = state.trip.end;
  const home = state.trip.home;
  settingsForm.elements.homeName.value = home?.name ?? '';
  settingsForm.elements.homeLat.value = home?.lat ?? '';
  settingsForm.elements.homeLng.value = home?.lng ?? '';
  settingsDialog.showModal();
});
$('#btn-settings-cancel').addEventListener('click', () => settingsDialog.close());
settingsForm.addEventListener('submit', () => {
  const f = settingsForm.elements;
  // Home is optional: the route starts and ends there when it's set.
  const hasHome = f.homeName.value.trim() && f.homeLat.value !== '' && f.homeLng.value !== '';
  state.trip = {
    name: f.name.value.trim(),
    start: f.start.value,
    end: f.end.value,
    home: hasHome
      ? { name: f.homeName.value.trim(), lat: Number(f.homeLat.value), lng: Number(f.homeLng.value) }
      : null,
  };
  save();
  render();
});

// Swap in a new itinerary (trip dates + stops) but keep everything else:
// bookings, budget, to-dos, profile and wishlist. Things that pointed at an
// old stop are re-attached to the matching new one (same id, else same name
// and overlapping dates, else by date for bookings).
const isItineraryOnly = (d) => d && d.trip && Array.isArray(d.stops) &&
  !['bookings', 'todos', 'todoState', 'profile', 'profiles', 'wishlist', 'money'].some((k) => k in d);
function mergeItinerary(data) {
  const fresh = migrate({ trip: data.trip, stops: data.stops });
  const oldStops = state.stops;
  const byId = new Map(fresh.stops.map((s) => [s.id, s]));
  const remap = (id) => {
    if (!id || byId.has(id)) return id;
    const old = oldStops.find((s) => s.id === id);
    if (!old) return '';
    const same = fresh.stops.filter((s) => s.name.toLowerCase() === old.name.toLowerCase());
    const overlap = same.find((s) => !isIdea(s) && s.arrive < old.depart && old.arrive < s.depart);
    return (overlap ?? same[0])?.id ?? '';
  };
  const next = { ...state, trip: fresh.trip, stops: fresh.stops };
  const keep = state;
  state = next; // autoStopId reads the new stops
  try {
    next.bookings = keep.bookings.map((b) => ({ ...b, stopId: remap(b.stopId) || autoStopId(b.type, b.start || '', b.end || '') }));
  } finally {
    state = keep;
  }
  next.wishlist = keep.wishlist.map((w) => ({ ...w, stopId: remap(w.stopId) || w.stopId }));
  next.money = { ...keep.money, expenses: keep.money.expenses.map((e) => ({ ...e, stopId: remap(e.stopId) })) };
  next.asiaPlan = null; // the planner starts again from the new stops
  return migrate(next);
}
function itinerarySummary(d) {
  const stops = migrate({ trip: d.trip, stops: d.stops }).stops.filter((s) => !isIdea(s));
  const countries = new Set(stops.map((s) => s.country.trim().toLowerCase())).size;
  return `${stops.length} stops in ${countries} countries, ${fmtDate(d.trip.start)} – ${fmtDate(d.trip.end)}`;
}

function replaceTrip(newState, label) {
  if (state.stops.length && !confirm(`Replace your current stops with ${label}?`)) return;
  state = migrate(newState);
  save();
  settingsDialog.close();
  render(true);
}
$('#btn-demo').addEventListener('click', () => replaceTrip(sampleTrip(), 'the sample trip'));

// ---------- export / import ----------

$('#btn-export').addEventListener('click', () => {
  if (encryptionOn() && !confirm('This backup file is NOT encrypted: anyone who opens it can read your trip. Keep it somewhere private. Download it?')) return;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `wanderlog-${toISO(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

$('#file-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data.trip || !Array.isArray(data.stops)) throw new Error('bad format');
    if (isItineraryOnly(data) && state.stops.length) {
      // An itinerary file (e.g. an updated plan): update the stops, keep the rest.
      if (!confirm(`Update your itinerary from this file? ${itinerarySummary(data)}. Your bookings, budget, to-dos and profile stay as they are.`)) {
        e.target.value = '';
        return;
      }
      state = mergeItinerary(data);
    } else {
      if (state.stops.length && !confirm('Replace your whole trip with this backup? Everything on this device is swapped for what\'s in the file.')) {
        e.target.value = '';
        return;
      }
      state = migrate(data);
    }
    save();
    render(true);
  } catch {
    alert("That file doesn't look like an Open Atlas backup.");
  }
  e.target.value = '';
});

// ---------- sample data ----------

function sampleTrip() {
  // Start 40 days ago so the demo shows a trip in progress.
  const start = addDays(today(), -40);
  let cursor = start;
  const leg = (name, country, lat, lng, nights, continent, transport, extra = {}) => {
    const arrive = toISO(cursor);
    cursor = addDays(cursor, nights);
    return { id: uid(), name, country, lat, lng, arrive, depart: toISO(cursor), continent, transport, status: 'booked', rating: 0, notes: '', photo: '', ...extra };
  };
  const stops = [
      leg('Lisbon', 'Portugal', 38.7223, -9.1393, 5, 'Europe', 'Plane', { rating: 5, notes: 'Pastéis de nata every morning. Sunset at Miradouro da Senhora do Monte.' }),
      leg('Barcelona', 'Spain', 41.3874, 2.1686, 5, 'Europe', 'Plane', { rating: 4, notes: 'Sagrada Família blew my mind.' }),
      leg('Paris', 'France', 48.8566, 2.3522, 4, 'Europe', 'Train', { rating: 4 }),
      leg('Amsterdam', 'Netherlands', 52.3676, 4.9041, 4, 'Europe', 'Train', { rating: 4, notes: 'Biked everywhere.' }),
      leg('Berlin', 'Germany', 52.52, 13.405, 5, 'Europe', 'Train', { rating: 5 }),
      leg('Prague', 'Czechia', 50.0755, 14.4378, 4, 'Europe', 'Bus', { rating: 4 }),
      leg('Vienna', 'Austria', 48.2082, 16.3738, 3, 'Europe', 'Train', { rating: 3 }),
      leg('Budapest', 'Hungary', 47.4979, 19.0402, 5, 'Europe', 'Train', { notes: 'Thermal baths tomorrow!' }),
      leg('Istanbul', 'Türkiye', 41.0082, 28.9784, 6, 'Europe', 'Plane'),
      leg('Delhi', 'India', 28.6139, 77.209, 4, 'Asia', 'Plane'),
      leg('Jaipur', 'India', 26.9124, 75.7873, 3, 'Asia', 'Train'),
      leg('Bangkok', 'Thailand', 13.7563, 100.5018, 6, 'Asia', 'Plane'),
      leg('Chiang Mai', 'Thailand', 18.7883, 98.9853, 6, 'Asia', 'Train'),
      leg('Hanoi', 'Vietnam', 21.0278, 105.8342, 5, 'Asia', 'Plane'),
      leg('Hoi An', 'Vietnam', 15.8801, 108.338, 5, 'Asia', 'Train'),
      leg('Seoul', 'South Korea', 37.5665, 126.978, 7, 'Asia', 'Plane'),
      leg('Tokyo', 'Japan', 35.6762, 139.6503, 8, 'Asia', 'Plane'),
      leg('Kyoto', 'Japan', 35.0116, 135.7681, 5, 'Asia', 'Train'),
  ];
  const istanbul = stops[8];
  const delhi = stops[9];
  const booking = (type, title, startTime, endTime, stop, extra) => ({
    id: uid(), type, title, start: startTime, end: endTime, stopId: stop.id,
    provider: '', confirmation: '', details: '', address: '', link: '', notes: '', ...extra,
  });
  return {
    trip: { name: 'Sample: Europe & Asia', start: toISO(start), end: toISO(addDays(start, 137)), home: null },
    stops,
    bookings: [
      booking('stay', 'Hostel in Sultanahmet', `${istanbul.arrive}T15:00`, `${istanbul.depart}T11:00`, istanbul, {
        provider: 'Hostelworld', confirmation: 'HW-48213', address: 'Sultanahmet, Istanbul',
      }),
      booking('flight', 'Istanbul → Delhi', `${istanbul.depart}T14:10`, `${delhi.arrive}T22:55`, delhi, {
        provider: 'Turkish Airlines', confirmation: 'TK7Q2P', details: 'TK 716 · Seat 31A · Istanbul Airport (IST)',
        notes: '1 checked bag included. Online check-in opens 24h before.',
      }),
    ],
  };
}

// ---------- cloud sync (Supabase, optional) ----------

const PENDING_KEY = 'wanderlog-pending'; // set while this device has edits the cloud hasn't seen
const TRIP_ID_KEY = 'wanderlog-trip-id';
const cfg = window.WANDERLOG_CONFIG || {};
const sb = cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase
  ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
  : null;

let user = null;
let turningOff = false; // the user chose to turn encryption off, so a readable upload may replace the encrypted copy
let serverVersion = 0; // which supabase/*-update.sql files the database has
let serverReady = false; // the database has the encryption update (share_data column)
async function checkServer() {
  try {
    const { data: version } = await sb.rpc('wanderlog_schema_version');
    serverVersion = Number(version) || 0;
    serverReady = serverVersion >= 2;
  } catch {
    serverReady = false; // offline: checked again on the next sign-in or reload
  }
}
let trip = null;         // { id, owner_id, share_token } of the cloud trip this device follows
let busy = false;        // a sync is in flight
let editVersion = 0;     // bumps on every local edit
let lastCloudUpdate = null;
let uploadTimer = null;

function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function storageSet(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* nothing to do */ }
}
const hasPending = () => storageGet(PENDING_KEY) === '1';
const setPending = (on) => storageSet(PENDING_KEY, on ? '1' : null);

function rememberTrip(t) {
  trip = t;
  storageSet(TRIP_ID_KEY, t?.id ?? null);
}

// The database may reorder object keys, so compare trips with sorted keys.
function sameTrip(a, b) {
  const canon = (v) => Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]))
      : v;
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}

const SYNC_LABELS = {
  'signed-out': ['Sign in to sync', ''],
  saving: ['Saving…', ''],
  synced: ['Synced', 'synced'],
  offline: ['Offline — will sync', 'problem'],
  error: ['Sync problem', 'problem'],
};

function setSyncState(name) {
  const [label, cls] = SYNC_LABELS[name];
  const btn = $('#btn-sync');
  // Icon stays visible on phones; the words hide on narrow screens.
  btn.innerHTML = `${icon(name === 'error' ? 'alert' : 'cloud')} <span class="label">${label}</span>`;
  btn.title = label;
  btn.className = `ghost ${cls}`;
  $('#btn-share').hidden = !user;
  $('#auth-status').textContent = {
    saving: 'Saving your latest changes…',
    synced: 'All changes are saved to your account.',
    offline: "You're offline. Changes are saved on this device and will upload when you're back online.",
    error: "Couldn't reach the server. Changes are saved on this device; try Sync now.",
  }[name] ?? '';
}

function syncFailed(e) {
  console.warn('Sync failed', e);
  setSyncState(navigator.onLine ? 'error' : 'offline');
}

// The trip this account follows: the one used last on this device, otherwise
// the most recently updated trip it owns or was added to as an editor.
async function fetchCloudTrip() {
  const { data, error } = await sb.from('trips')
    .select('id, owner_id, share_token, data, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw error;
  const lastUsed = storageGet(TRIP_ID_KEY);
  return data.find((t) => t.id === lastUsed) ?? data[0] ?? null;
}

async function uploadTrip() {
  if (isLocked()) return; // nothing to upload until the trip is unlocked
  const version = editVersion;
  const row = { data: state, updated_at: new Date().toISOString() };
  if (vault.key) {
    row.data = await sealTrip(state);
    row.share_data = state.shareKey
      ? await sealWith(await shareCryptoKey(state.shareKey), familySnapshot(state))
      : null;
  } else if (serverReady) {
    row.share_data = null; // the database filters the readable trip for the family link
  }
  setSyncState('saving');
  const cols = 'id, owner_id, share_token';
  // After a reload only the trip's id is known, so fall back to the saved one.
  const id = trip?.id ?? storageGet(TRIP_ID_KEY);
  // Safety: if the trip in the cloud is encrypted and this device isn't
  // unlocked, never replace it with a readable copy.
  if (!vault.key && id && !turningOff) {
    const { data: current } = await sb.from('trips').select('enc:data->enc').eq('id', id).maybeSingle();
    if (current?.enc) {
      setPending(false); // the encrypted cloud copy wins; it opens once unlocked
      return 'cloud-sealed';
    }
  }
  let result = id
    ? await sb.from('trips').update(row).eq('id', id).select(cols).single()
    : null;
  // No trip yet, or it's gone (deleted, or no longer shared with us): start one.
  if (!result || result.error?.code === 'PGRST116') {
    result = await sb.from('trips').insert(row).select(cols).single();
  }
  const { data, error } = result;
  if (error) throw error;
  rememberTrip(data);
  lastCloudUpdate = row.updated_at;
  if (!vault.key) turningOff = false; // the readable copy is now in the cloud
  // Only clear the flag if nothing changed while we were uploading.
  if (version === editVersion) {
    setPending(false);
    setSyncState('synced');
  }
}

// Called after every edit: upload shortly after the user stops typing.
function queueUpload() {
  if (!user) return;
  editVersion++;
  setPending(true);
  setSyncState('saving');
  clearTimeout(uploadTimer);
  uploadTimer = setTimeout(async () => {
    if (busy) return queueUpload();
    busy = true;
    let result;
    try { result = await uploadTrip(); } catch (e) { syncFailed(e); } finally { busy = false; }
    if (result === 'cloud-sealed') reconcile(); // fetch and open (or ask to unlock) the encrypted copy
  }, 800);
}

// Make this device and the cloud agree. Unsynced edits here win; otherwise
// the cloud copy (possibly edited on another device or by a travel partner)
// replaces this one.
async function reconcile({ justSignedIn = false } = {}) {
  if (!user || busy) return;
  busy = true;
  try {
    if (hasPending() && !isLocked() && (await uploadTrip()) !== 'cloud-sealed') return;

    const cloud = await fetchCloudTrip();
    if (!cloud) {
      rememberTrip(null);
      if (state.stops.length) await uploadTrip();
      else setSyncState('synced');
      return;
    }
    rememberTrip(cloud);
    if (lastCloudUpdate && Date.parse(cloud.updated_at) === Date.parse(lastCloudUpdate)) {
      return setSyncState('synced');
    }
    const cloudTrip = await openCloudTrip(cloud.data);
    if (!cloudTrip) return setSyncState('synced'); // encrypted: waiting for the passphrase
    if (!sameTrip(cloudTrip, state)) {
      const keepThisDevice = justSignedIn && state.stops.length && !confirm(
        `Your account already has a trip ("${cloudTrip.trip.name}", ${cloudTrip.stops.length} stops).\n\n` +
        `OK: show that trip on this device.\n` +
        `Cancel: replace it with the trip on this device ("${state.trip.name}", ${state.stops.length} stops).`
      );
      if (keepThisDevice) return await uploadTrip();
      state = migrate(cloudTrip);
      saveLocal();
      render(justSignedIn);
    }
    lastCloudUpdate = cloud.updated_at;
    setSyncState('synced');
  } catch (e) {
    syncFailed(e);
  } finally {
    busy = false;
  }
}

// ---------- sign in / out ----------

const authDialog = $('#auth-dialog');
const authForm = $('#auth-form');

function showError(id, msg) {
  $(id).textContent = msg;
  $(id).hidden = !msg;
}

$('#btn-sync').addEventListener('click', () => {
  $('#auth-signed-out').hidden = !!user;
  $('#auth-signed-in').hidden = !user;
  $('#auth-email').textContent = user?.email ?? '';
  showError('#auth-error', '');
  authDialog.showModal();
});
$('#btn-auth-cancel').addEventListener('click', () => authDialog.close());
$('#btn-auth-close').addEventListener('click', () => authDialog.close());
$('#btn-sync-now').addEventListener('click', () => reconcile());

async function signIn(create) {
  const email = authForm.elements.email.value.trim();
  const password = authForm.elements.password.value;
  if (!email || !password) return showError('#auth-error', 'Enter your email and a password.');
  if (create && password.length < 8) return showError('#auth-error', 'Use a password of at least 8 characters.');
  showError('#auth-error', '');
  try {
    const { data, error } = create
      ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
      : await sb.auth.signInWithPassword({ email, password });
    if (error) return showError('#auth-error', error.message);
    if (!data.session) {
      return showError('#auth-error', 'Almost done: check your email and click the confirmation link. It brings you back here signed in.');
    }
    user = data.session.user;
    authForm.elements.password.value = '';
    authDialog.close();
    await checkServer();
    await reconcile({ justSignedIn: true });
    window.syncScrapbook?.(true);
  } catch (e) {
    showError('#auth-error', "Couldn't reach the server. Check your connection and try again.");
  }
}

authForm.addEventListener('submit', (e) => {
  e.preventDefault();
  signIn(false);
});
$('#btn-signup').addEventListener('click', () => signIn(true));

$('#btn-signout').addEventListener('click', async () => {
  if (hasPending() && !confirm("Some changes haven't uploaded yet and will be lost. Sign out anyway?")) return;
  try { await sb.auth.signOut(); } catch { /* still clear this device */ }
  user = null;
  lastCloudUpdate = null;
  rememberTrip(null);
  setPending(false);
  Object.assign(vault, { salt: null, key: null, box: null, iter: KDF_ROUNDS });
  await forgetKey();
  state = defaultState();
  saveLocal();
  closeLockScreen();
  authDialog.close();
  render(true);
  setSyncState('signed-out');
});

// ---------- sharing ----------

const shareDialog = $('#share-dialog');
const shareUrl = (token) => {
  const keys = [vault.key && state.shareKey && `k=${state.shareKey}`, state.scrapKey && `s=${state.scrapKey}`].filter(Boolean);
  return `${location.origin}${location.pathname}?view=${token}` + (keys.length ? `#${keys.join('&')}` : '');
};

async function renderShareDialog() {
  const isOwner = trip?.owner_id === user.id;
  $('#share-owner').hidden = !isOwner;
  $('#share-not-owner').hidden = isOwner;
  if (!isOwner) return;

  $('#share-link-on').hidden = !trip.share_token;
  $('#btn-make-link').hidden = !!trip.share_token;
  $('#share-link').value = trip.share_token ? shareUrl(trip.share_token) : '';

  const { data, error } = await sb.from('trip_editors').select('email').eq('trip_id', trip.id).order('email');
  if (error) throw error;
  const list = $('#editor-list');
  list.innerHTML = data.length ? '' : '<li class="muted">No travel partners added yet.</li>';
  data.forEach(({ email }) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHTML(email)}</span>`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => shareAction(async () => {
      if (!confirm(`Stop sharing this trip with ${email}?`)) return;
      const { error } = await sb.from('trip_editors').delete().eq('trip_id', trip.id).eq('email', email);
      if (error) throw error;
    }));
    li.appendChild(remove);
    list.appendChild(li);
  });
}

// Run a sharing change, then refresh the dialog; show any error inline.
async function shareAction(fn) {
  showError('#share-error', '');
  try {
    await fn();
    await renderShareDialog();
  } catch (e) {
    console.warn(e);
    showError('#share-error', e.message || "Couldn't reach the server. Try again.");
  }
}

$('#btn-share').addEventListener('click', () => {
  shareDialog.showModal();
  shareAction(async () => {
    // A brand-new trip may not be in the cloud yet.
    if (!trip) await uploadTrip();
  });
});
$('#btn-share-close').addEventListener('click', () => shareDialog.close());

$('#btn-add-editor').addEventListener('click', () => shareAction(async () => {
  const email = $('#editor-email').value.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter your travel partner\'s email address.');
  const { error } = await sb.from('trip_editors').insert({ trip_id: trip.id, email });
  if (error) throw new Error(error.code === '23505' ? `${email} is already added.` : error.message);
  $('#editor-email').value = '';
}));

async function makeShareLink() {
  const { data, error } = await sb.rpc('new_share_link', { trip: trip.id });
  if (error) throw error;
  trip.share_token = data;
  if (vault.key) {
    // A fresh key too, so the old link can't read new snapshots.
    state.shareKey = newShareKey();
    saveLocal();
    await uploadTrip();
  }
}
$('#btn-make-link').addEventListener('click', () => shareAction(makeShareLink));
$('#btn-reset-link').addEventListener('click', () => shareAction(async () => {
  if (confirm('Make a new link? The current link will stop working.')) await makeShareLink();
}));
$('#btn-stop-link').addEventListener('click', () => shareAction(async () => {
  if (!confirm('Turn off the family link? Anyone using it will no longer see the trip.')) return;
  const { error } = await sb.rpc('stop_share_link', { trip: trip.id });
  if (error) throw error;
  trip.share_token = null;
  if (state.shareKey) {
    delete state.shareKey;
    save();
  }
}));
$('#btn-copy-link').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#share-link').value);
    $('#btn-copy-link').textContent = 'Copied!';
  } catch {
    $('#share-link').select();
    $('#btn-copy-link').textContent = 'Press Ctrl/Cmd+C';
  }
  setTimeout(() => { $('#btn-copy-link').textContent = 'Copy'; }, 2000);
});

// ---------- encryption: unlock screen and settings ----------

const lockDialog = $('#lock-dialog');
const lockForm = $('#lock-form');
lockDialog.addEventListener('cancel', (e) => e.preventDefault()); // Esc can't skip the lock

function showLockScreen() {
  document.body.classList.add('locked');
  showError('#lock-error', '');
  if (!lockDialog.open) lockDialog.showModal();
  lockForm.elements.pass.focus();
}
function closeLockScreen() {
  document.body.classList.remove('locked');
  if (lockDialog.open) lockDialog.close();
}

// Open a trip from the cloud. Returns the readable trip, or null when it's
// sealed with a passphrase this device doesn't have yet (then asks for it).
async function openCloudTrip(data) {
  if (!isSealed(data)) {
    if (vault.key) { // encryption was turned off on another device
      Object.assign(vault, { salt: null, key: null, box: null, iter: KDF_ROUNDS });
      await forgetKey();
    }
    return data;
  }
  if (vault.key && toB64(vault.salt) === data.salt) {
    try { return await openWith(vault.key, data); } catch { /* the passphrase changed elsewhere */ }
  }
  Object.assign(vault, { salt: fromB64(data.salt), iter: data.iter, key: null, box: data });
  await forgetKey();
  // Replace any readable copy on this device with the sealed one right away.
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* storage full */ }
  state = defaultState();
  render(true);
  showLockScreen();
  return null;
}

async function unlockWith(key, remember) {
  const box = vault.box;
  const plain = await openWith(key, box); // throws if the passphrase is wrong
  Object.assign(vault, { key, salt: fromB64(box.salt), iter: box.iter, box: null });
  if (remember) await rememberKey(key, vault.salt);
  state = migrate(plain);
  saveLocal();
  closeLockScreen();
  render(true);
  if (user) reconcile();
  planCheckedAt = 0;
  setTimeout(() => checkPlanSync(), 1500); // after the cloud copy has been checked
}

lockForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = lockForm.querySelector('[type=submit]');
  btn.disabled = true;
  btn.textContent = 'Unlocking…';
  try {
    const key = await deriveKey(lockForm.elements.pass.value, fromB64(vault.box.salt), vault.box.iter);
    await unlockWith(key, lockForm.elements.remember.checked);
    lockForm.elements.pass.value = '';
  } catch {
    showError('#lock-error', "That passphrase didn't unlock the trip. Check it and try again.");
  }
  btn.disabled = false;
  btn.textContent = 'Unlock';
});

// Opening the app on a device that remembers the key: unlock silently.
async function autoUnlock() {
  const saved = await rememberedKey();
  if (saved && saved.salt === vault.box.salt) {
    try { return await unlockWith(saved.key, false); } catch { await forgetKey(); }
  }
  showLockScreen();
}

$('#btn-lock-reset').addEventListener('click', async () => {
  if (!confirm('Remove the encrypted trip from this device? You can sign in again later, but without the passphrase the trip stays unreadable.')) return;
  if (user) {
    $('#btn-signout').click();
  } else {
    Object.assign(vault, { salt: null, key: null, box: null, iter: KDF_ROUNDS });
    await forgetKey();
    state = defaultState();
    saveLocal();
    closeLockScreen();
    render(true);
  }
});

async function lockNow() {
  if (!vault.key) return;
  if (user && hasPending()) await uploadTrip().catch(() => {});
  const box = await sealTrip(state);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(box)); } catch { /* storage full */ }
  await forgetKey();
  Object.assign(vault, { key: null, box });
  state = defaultState();
  cryptoDialog.close();
  render(true);
  showLockScreen();
}

const cryptoDialog = $('#crypto-dialog');
const cryptoForm = $('#crypto-form');
const PASS_MIN = 10;

function checkNewPassphrase(a, b) {
  if (a.length < PASS_MIN) throw new Error(`Use at least ${PASS_MIN} characters. Four random words works well.`);
  if (a !== b) throw new Error("The two passphrases don't match.");
}

function renderCryptoDialog() {
  $('#crypto-off').hidden = encryptionOn();
  $('#crypto-on').hidden = !encryptionOn();
  $('#crypto-change').hidden = true;
  showError('#crypto-error', '');
  cryptoForm.reset();
}

$('#btn-crypto').addEventListener('click', () => {
  renderCryptoDialog();
  cryptoDialog.showModal();
});
$('#btn-crypto-cancel').addEventListener('click', () => cryptoDialog.close());
$('#btn-crypto-close').addEventListener('click', () => cryptoDialog.close());
$('#btn-crypto-lock').addEventListener('click', lockNow);
$('#btn-lock').addEventListener('click', lockNow);

async function cryptoAction(btn, fn) {
  showError('#crypto-error', '');
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Working…';
  try {
    await fn();
  } catch (e) {
    showError('#crypto-error', e.message);
  }
  btn.disabled = false;
  btn.textContent = label;
}

async function setPassphrase(pass, remember) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(pass, salt, KDF_ROUNDS);
  Object.assign(vault, { salt, key, iter: KDF_ROUNDS, box: null });
  if (remember) await rememberKey(key, salt);
  else await forgetKey();
}

$('#btn-crypto-on').addEventListener('click', (e) => cryptoAction(e.target, async () => {
  const f = cryptoForm.elements;
  checkNewPassphrase(f.pass1.value, f.pass2.value);
  if (user && !serverReady) {
    throw new Error('Your Supabase project needs the encryption update first (supabase/encryption-update.sql). Run it, refresh this page, then try again.');
  }
  await setPassphrase(f.pass1.value, f.remember.checked);
  if (trip?.share_token) state.shareKey = newShareKey(); // keep the family link working
  save();
  render();
  renderCryptoDialog();
}));

$('#btn-crypto-change').addEventListener('click', () => { $('#crypto-change').hidden = false; });
$('#btn-crypto-save').addEventListener('click', (e) => cryptoAction(e.target, async () => {
  const f = cryptoForm.elements;
  checkNewPassphrase(f.newpass1.value, f.newpass2.value);
  await setPassphrase(f.newpass1.value, true);
  save(); // re-sealed with the new passphrase; other devices will ask for it
  renderCryptoDialog();
}));

$('#btn-crypto-off').addEventListener('click', (e) => cryptoAction(e.target, async () => {
  if (!confirm('Turn off encryption? Your trip will be stored readable again on this device and in Supabase.')) return;
  Object.assign(vault, { salt: null, key: null, box: null, iter: KDF_ROUNDS });
  await forgetKey();
  turningOff = true;
  delete state.shareKey;
  save();
  render();
  renderCryptoDialog();
}));

function renderCryptoStatus() {
  $('#btn-lock').hidden = readOnly || !vault.key;
  $('#crypto-status').textContent = encryptionOn() ? 'On' : 'Off';
}

// ---------- startup ----------

async function startSync() {
  if (!sb) return; // sync not configured: the app works on this device only
  $('#btn-sync').hidden = false;
  try {
    const { data } = await sb.auth.getSession();
    user = data.session?.user ?? null;
  } catch {
    user = null;
  }
  setSyncState(user ? 'saving' : 'signed-out');
  if (user) {
    await checkServer();
    await reconcile();
    window.syncScrapbook?.(true); // the scrapbook's backup and family copy
  }

  // Pick up changes made elsewhere when coming back to the app.
  const refresh = () => { if (user && !document.hidden) reconcile(); };
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', refresh);
}

// Family link (?view=…): show the shared trip read-only, without touching
// this browser's own saved trip.
async function startViewOnly() {
  document.body.classList.add('readonly');
  const banner = $('#view-banner');
  banner.hidden = false;
  let first = true;
  const load = async () => {
    try {
      if (!sb) throw new Error('not configured');
      let { data, error } = await sb.rpc('get_shared_trip', { token: viewToken });
      if (error) throw error;
      if (!data) {
        banner.textContent = 'This link is no longer active. Ask for a new one.';
        return;
      }
      if (isSealed(data)) {
        if (!shareKeyFromUrl) {
          banner.textContent = 'This link is missing its key. Ask for the full link (it ends with #k=…).';
          return;
        }
        try {
          data = await openWith(await shareCryptoKey(shareKeyFromUrl), data);
        } catch {
          banner.textContent = "This link's key doesn't match. Ask for a new link.";
          return;
        }
      }
      banner.textContent = 'View only — this trip was shared with you.';
      if (first || !sameTrip(data, state)) {
        state = migrate(data);
        render(first);
        first = false;
      }
    } catch (e) {
      console.warn(e);
      banner.textContent = "Couldn't load the trip. Check your connection and refresh.";
    }
  };
  await load();
  const refresh = () => { if (!document.hidden) load(); };
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
}

// ---------- go ----------

showView(hashView());
render(true);
(async () => {
  if (vault.box) await autoUnlock(); // encrypted trip on this device
  if (readOnly) startViewOnly();
  else {
    await startSync();
    checkPlanSync();
  }
})();

// ---------- works offline: installable app ----------
// The service worker keeps the app's files (and map tiles you've viewed) so
// it opens without a connection; your trip itself is already saved on the
// device. Skipped on localhost so local development always loads fresh files.
if ('serviceWorker' in navigator && window.isSecureContext && location.hostname !== 'localhost') {
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // Look for a newer version whenever the app comes back into view.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  // A new version replaced the old one: reload once so it's actually used.
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || document.querySelector('dialog[open]')) return;
    reloaded = true;
    location.reload();
  });
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
});
const installDialog = $('#install-dialog');
$('#btn-install').addEventListener('click', () => {
  setMenu(false);
  $('#btn-install-now').hidden = !installPrompt;
  installDialog.showModal();
});
$('#btn-install-now').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  installDialog.close();
});
$('#btn-install-close').addEventListener('click', () => installDialog.close());

// ---------- Paste changes ----------
//
// A block of changes (written by you, or by Claude in a chat) that the app
// previews and then applies on this device. Nothing is sent anywhere until
// you tap Apply; then it syncs like any other edit (encrypted if that's on).
//
// {"wanderlog-changes": 1,
//  "stops": [{"find": "Italy", "depart": "2027-03-02", "shiftLater": true}],
//  "asiaRoute": "Your plan",
//  "budget": 10000,
//  "extras": [{"name": "Visas", "usd": 60}],
//  "expenses": [{"date": "2027-01-10", "amount": 25, "currency": "EUR", "category": "food", "note": "Dinner"}]}

const sortedStopsOf = (st) => st.stops.filter((s) => !isIdea(s)).sort((a, b) => a.arrive.localeCompare(b.arrive));
const isDayStr = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(parseDate(d).getTime());

function parseChanges(text) {
  let data;
  try {
    data = JSON.parse(text.trim().replace(/^```(?:json)?|```$/g, ''));
  } catch {
    throw new Error("That doesn't look like a changes block. Copy the whole thing, from the first { to the last }.");
  }
  if (!data || typeof data !== 'object' || data['wanderlog-changes'] !== 1) throw new Error("That isn't an Open Atlas changes block.");
  return data;
}

// Work out the changes on a copy of the trip, so they can be previewed first.
function planChanges(data) {
  const draft = migrate(JSON.parse(JSON.stringify(state)));
  const lines = [];
  const real = state;
  state = draft; // the helpers below work on `state`
  try {
    (Array.isArray(data.stops) ? data.stops : []).slice(0, 50).forEach((c) => {
      if (!c || typeof c !== 'object') return;
      const name = str(c.find).trim().toLowerCase();
      const matches = sortedStops().filter((s) => s.name.toLowerCase() === name && (!c.arrivedOn || s.arrive === c.arrivedOn));
      const s = matches[Math.max(0, Math.round(num(c.nth)) - 1)] ?? matches[0];
      if (!s) { lines.push(`Skipped: no stop called "${str(c.find)}"`); return; }
      const was = `${fmtDate(s.arrive)} → ${fmtDate(s.depart)}`;
      const [oldArrive, oldDepart] = [s.arrive, s.depart];
      if (isDayStr(c.arrive)) s.arrive = c.arrive;
      if (isDayStr(c.depart)) s.depart = c.depart;
      if (s.depart < s.arrive) {
        lines.push(`Skipped ${s.name}: depart would be before arrive`);
        [s.arrive, s.depart] = [oldArrive, oldDepart];
        return;
      }
      if (STOP_STATUSES.includes(c.status) && c.status !== 'idea') s.status = c.status;
      let note = '';
      if (c.shiftLater && s.depart !== oldDepart) {
        const delta = daysBetween(oldDepart, s.depart);
        shiftStopsAfter(oldDepart, delta, s.id);
        note = ` (later stops move ${Math.abs(delta)} day${Math.abs(delta) === 1 ? '' : 's'} ${delta < 0 ? 'earlier' : 'later'})`;
      }
      const now = `${fmtDate(s.arrive)} → ${fmtDate(s.depart)}`;
      if (now !== was || c.status) lines.push(`${s.name}: ${was} becomes ${now}${c.status ? ` · ${s.status}` : ''}${note}`);
    });

    if (data.itinerary && typeof data.itinerary === 'object') {
      if (!data.itinerary.trip || !Array.isArray(data.itinerary.stops)) lines.push('Skipped the itinerary: it needs "trip" and "stops"');
      else {
        const sig = (st) => JSON.stringify([st.trip.start, st.trip.end, sortedStopsOf(st).map((s) => [s.name, s.arrive, s.depart, s.transport, s.notes])]);
        const merged = mergeItinerary(data.itinerary);
        if (sig(merged) === sig(state)) lines.push('Already set: itinerary');
        else {
          const before = sortedStops().map((s) => s.name);
          const after = sortedStopsOf(merged).map((s) => s.name);
          const added = after.filter((n) => !before.includes(n));
          const removed = before.filter((n) => !after.includes(n));
          lines.push(`Itinerary: ${itinerarySummary(data.itinerary)}`);
          if (added.length) lines.push(`New stops: ${[...new Set(added)].join(', ')}`);
          if (removed.length) lines.push(`Removed stops: ${[...new Set(removed)].join(', ')}`);
          const moved = sortedStopsOf(merged).filter((n) => sortedStops().some((o) => o.name === n.name && (o.arrive !== n.arrive || o.depart !== n.depart))
            && !sortedStops().some((o) => o.name === n.name && o.arrive === n.arrive && o.depart === n.depart));
          if (moved.length) lines.push(`New dates: ${moved.map((n) => `${n.name} ${fmtDate(n.arrive)} → ${fmtDate(n.depart)}`).join(', ')}`);
          Object.assign(state, merged);
        }
      }
    }

    if (typeof data.asiaRoute === 'string') {
      const preset = ASIA_PRESETS.find((p) => p.name.toLowerCase() === data.asiaRoute.toLowerCase());
      const first = asiaStops()[0];
      if (!preset) lines.push(`Skipped: no Asia route called "${data.asiaRoute}"`);
      else if (!first) lines.push('Skipped the Asia route: there are no Asia stops to start from');
      else {
        const start = isDayStr(data.asiaStart) ? data.asiaStart : first.arrive;
        state.asiaPlan = {
          start, end: state.trip.end,
          stops: preset.stops.map(([n, nights]) => { const p = placeInfo(n); return { name: p.name, country: p.country, lat: p.lat, lng: p.lng, nights }; }),
        };
        fitPlan();
        const sig = () => JSON.stringify(asiaStops().map((s) => [s.name, s.arrive, s.depart]));
        const beforeAsia = sig();
        placePlanOnTrip(state.asiaPlan.stops, start);
        const countries = [...new Set(state.asiaPlan.stops.map((p) => p.country))].join(', ');
        lines.push(sig() === beforeAsia ? `Already set: "${preset.name}" Asia route`
          : `Asia: "${preset.name}" route, ${state.asiaPlan.stops.length} stops from ${fmtDate(start)} to ${fmtDate(state.trip.end)} (${countries})`);
      }
    }

    if (data.budget != null && num(data.budget) > 0) {
      const was = state.money.budget;
      state.money.budget = Math.round(num(data.budget));
      lines.push(was === state.money.budget ? `Already set: budget ${usd(was)}` : `Budget: ${usd(state.money.budget)}`);
    }
    (Array.isArray(data.extras) ? data.extras : []).slice(0, 50).forEach((x) => {
      const name = str(x?.name).trim().slice(0, 80);
      if (!name || !(num(x.usd) >= 0)) return;
      if (state.money.extras.some((y) => y.name.toLowerCase() === name.toLowerCase())) { lines.push(`Already listed: ${name}`); return; }
      state.money.extras.push({ id: uid(), name, usd: Math.round(num(x.usd) * 100) / 100 });
      lines.push(`One-off cost: ${name} ${usd(num(x.usd))}`);
    });
    (Array.isArray(data.expenses) ? data.expenses : []).slice(0, 200).forEach((e) => {
      const amount = num(e?.amount);
      const currency = /^[A-Z]{3}$/.test(str(e?.currency)) ? e.currency : 'USD';
      const rate = rateFor(currency);
      if (!(amount > 0) || !rate) return;
      const date = isDayStr(e.date) ? e.date : toISO(today());
      const note = str(e.note).slice(0, 200);
      if (state.money.expenses.some((x) => x.date === date && x.amount === amount && x.note === note)) { lines.push(`Already logged: ${note || 'expense'} on ${fmtDate(date)}`); return; }
      state.money.expenses.push({
        id: uid(), date, amount, currency, usd: Math.round((amount / rate) * 100) / 100,
        category: Object.hasOwn(EXPENSE_CATS, e.category) ? e.category : 'other', stopId: '', note,
      });
      lines.push(`Spent: ${note || EXPENSE_CATS[e.category] || 'expense'} · ${amount.toLocaleString('en-US')} ${currency} on ${fmtDate(date)}`);
    });
  } finally {
    state = real;
  }
  return { draft, lines };
}

const changesDialog = $('#changes-dialog');
let pendingChanges = null;
$('#btn-changes').addEventListener('click', () => {
  setMenu(false);
  $('#changes-text').value = '';
  $('#changes-preview').innerHTML = '';
  $('#btn-changes-apply').hidden = true;
  showError('#changes-error', '');
  pendingChanges = null;
  changesDialog.showModal();
});
$('#btn-changes-close').addEventListener('click', () => changesDialog.close());
$('#btn-changes-preview').addEventListener('click', () => {
  showError('#changes-error', '');
  try {
    if (isLocked()) throw new Error('Unlock your trip first.');
    pendingChanges = planChanges(parseChanges($('#changes-text').value));
    const { lines } = pendingChanges;
    $('#changes-preview').innerHTML = lines.length
      ? `<p class="muted">This will change:</p><ul>${lines.map((l) => `<li>${escapeHTML(l)}</li>`).join('')}</ul>`
      : '<p class="muted">Nothing to change: it all matches already.</p>';
    $('#btn-changes-apply').hidden = !lines.some((l) => !/^(Skipped|Already)/.test(l));
  } catch (err) {
    pendingChanges = null;
    $('#btn-changes-apply').hidden = true;
    $('#changes-preview').innerHTML = '';
    showError('#changes-error', err.message);
  }
});
$('#btn-changes-apply').addEventListener('click', () => {
  if (!pendingChanges) return;
  state = pendingChanges.draft;
  pendingChanges = null;
  save();
  render(true);
  changesDialog.close();
});

// ---------- Drive plan: update the itinerary when the plan file changes ----------
//
// A small Google Apps Script (made in the Connect dialog, run in your own
// Google account) reads the newest plan file in one Drive folder and serves it
// at a private address. The app checks that address when it opens; if the
// plan changed it shows what changed and asks before updating. The address
// and its key are kept in your trip (encrypted when encryption is on) and are
// never part of the family link.

const PLAN_CHECK_MINUTES = 15;
let planCheckedAt = 0;
let planOffer = null; // { data, modified, name }

function planScript(key, folderId, prefix, sheetId) {
  return `// Open Atlas: lets your Open Atlas app read your newest plan file.
// It only reads one folder and only answers when the app sends this key.
const KEY = ${JSON.stringify(key)};
const FOLDER_ID = ${JSON.stringify(folderId)};
const NAME_STARTS_WITH = ${JSON.stringify(prefix)};
const BUDGET_SHEET_ID = ${JSON.stringify(sheetId || '')}; // optional: your budget spreadsheet

function doGet(e) {
  if (!e || !e.parameter || e.parameter.key !== KEY) return send({ ok: false, error: 'wrong key' });
  let newest = null;
  const files = DriveApp.getFolderById(FOLDER_ID).getFiles();
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    if (!/\\.json$/i.test(name) || name.indexOf(NAME_STARTS_WITH) !== 0) continue;
    if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
  }
  if (!newest) return send({ ok: false, error: 'no plan file found in the folder' });
  let plan;
  try { plan = JSON.parse(newest.getBlob().getDataAsString()); } catch (err) {
    return send({ ok: false, error: newest.getName() + ' is not valid JSON' });
  }
  return send({ ok: true, name: newest.getName(), modified: newest.getLastUpdated().toISOString(), trip: plan.trip, stops: plan.stops, budget: readBudget() });
}

// The spreadsheet's budget tabs (Overview, Budget, Spending Log…; not the
// day-by-day Timeline), read with the Sheets API so read-only access is enough.
function readBudget() {
  if (!BUDGET_SHEET_ID) return null;
  try {
    const meta = Sheets.Spreadsheets.get(BUDGET_SHEET_ID, { fields: 'properties.title,sheets.properties.title' });
    const names = meta.sheets.map(function (t) { return t.properties.title; })
      .filter(function (n) { return /overview|budget|spend|log/i.test(n); });
    const res = Sheets.Spreadsheets.Values.batchGet(BUDGET_SHEET_ID, {
      ranges: names.map(function (n) { return "'" + n.replace(/'/g, "''") + "'!A1:L400"; }),
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING',
    });
    const tabs = {};
    (res.valueRanges || []).forEach(function (vr, i) {
      tabs[names[i]] = (vr.values || []).filter(function (row) {
        return row.some(function (v) { return v !== '' && v !== null; });
      });
    });
    return { name: meta.properties.title, modified: DriveApp.getFileById(BUDGET_SHEET_ID).getLastUpdated().toISOString(), tabs: tabs };
  } catch (err) {
    return { error: String(err && err.message || err) };
  }
}

function send(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
const PLAN_MANIFEST = `{
  "timeZone": "America/Denver",
  "runtimeVersion": "V8",
  "dependencies": { "enabledAdvancedServices": [{ "userSymbol": "Sheets", "serviceId": "sheets", "version": "v4" }] },
  "oauthScopes": ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/spreadsheets.readonly"],
  "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
}
`;

async function fetchPlan(url, key) {
  const res = await fetch(`${url}?key=${encodeURIComponent(key)}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  const data = await res.json();
  if (!data || data.ok !== true) throw new Error(data?.error ? `Drive says: ${data.error}` : 'No answer from your Drive script.');
  if (!data.trip || !Array.isArray(data.stops)) throw new Error(`${data.name || 'The plan file'} has no "trip" and "stops".`);
  return data;
}

async function checkPlanSync({ manual = false } = {}) {
  const sync = state.planSync;
  if (readOnly || isLocked() || !sync || !navigator.onLine) return;
  if (!manual && Date.now() - planCheckedAt < PLAN_CHECK_MINUTES * 60e3) return;
  planCheckedAt = Date.now();
  try {
    const plan = await fetchPlan(sync.url, sync.key);
    applySheet(plan.budget);
    if (!manual && plan.modified === sync.seen) return;
    const { draft, lines } = planChanges({ 'wanderlog-changes': 1, itinerary: { trip: plan.trip, stops: plan.stops } });
    const changes = lines.filter((l) => !/^(Skipped|Already)/.test(l));
    if (!changes.length) {
      if (sync.seen !== plan.modified) { state.planSync.seen = plan.modified; save(); }
      if (manual) showPlanStatus(`Up to date with ${plan.name}.`);
      return;
    }
    planOffer = { draft, modified: plan.modified };
    $('#plan-update-when').textContent = `${plan.name} · changed ${new Date(plan.modified).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    $('#plan-update-list').innerHTML = changes.map((l) => `<li>${escapeHTML(l)}</li>`).join('');
    $('#plan-sync-dialog').open && $('#plan-sync-dialog').close();
    $('#plan-update-dialog').showModal();
  } catch (err) {
    if (manual) showPlanStatus(err.message || "Couldn't reach your Drive script.", true);
  }
}
const showPlanStatus = (text, bad = false) => {
  const el = $('#plan-sync-status');
  el.textContent = text;
  el.classList.toggle('error', bad);
};

$('#btn-plan-update').addEventListener('click', () => {
  if (!planOffer) return;
  const seen = planOffer.modified;
  state = planOffer.draft;
  state.planSync = { ...state.planSync, seen };
  planOffer = null;
  save();
  render(true);
  $('#plan-update-dialog').close();
});
$('#btn-plan-later').addEventListener('click', () => { planOffer = null; $('#plan-update-dialog').close(); });

// Check again when coming back to the app.
const planRefresh = () => { if (!document.hidden) checkPlanSync(); };
window.addEventListener('focus', planRefresh);
document.addEventListener('visibilitychange', planRefresh);

// Connect dialog
const planDialog = $('#plan-sync-dialog');
const newPlanKey = () => toB64url(crypto.getRandomValues(new Uint8Array(24)));
function folderIdFrom(text) {
  const t = text.trim();
  return t.match(/folders\/([\w-]{10,})/)?.[1] ?? (/^[\w-]{10,}$/.test(t) ? t : '');
}
function renderPlanDialog() {
  const sync = state.planSync;
  $('#plan-sync-off').hidden = !!sync;
  $('#plan-sync-on').hidden = !sync;
  showPlanStatus('');
  showError('#plan-sync-error', '');
}
$('#btn-plan-sync').addEventListener('click', () => {
  setMenu(false);
  const f = $('#plan-sync-form').elements;
  if (!f.key.value) f.key.value = newPlanKey();
  renderPlanDialog();
  planDialog.showModal();
});
$('#btn-plan-close').addEventListener('click', () => planDialog.close());
$('#btn-plan-close2').addEventListener('click', () => planDialog.close());
$('#btn-plan-copy-script').addEventListener('click', async (e) => {
  const f = $('#plan-sync-form').elements;
  const folderId = folderIdFrom(f.folder.value);
  if (!folderId) return showError('#plan-sync-error', 'Paste the link to your Drive folder first (open the folder in Drive and copy the address).');
  showError('#plan-sync-error', '');
  await navigator.clipboard.writeText(planScript(f.key.value, folderId, f.prefix.value.trim(), ''));
  e.target.textContent = 'Copied ✓';
  setTimeout(() => { e.target.textContent = 'Copy the script'; }, 2000);
});
$('#btn-plan-copy-manifest').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText(PLAN_MANIFEST);
  e.target.textContent = 'Copied ✓';
  setTimeout(() => { e.target.textContent = 'Copy the settings'; }, 2000);
});
$('#btn-plan-connect').addEventListener('click', async (e) => {
  const f = $('#plan-sync-form').elements;
  const url = f.url.value.trim();
  showError('#plan-sync-error', '');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
    return showError('#plan-sync-error', 'Paste the Web app URL from the Deploy step. It starts with https://script.google.com/macros/s/ and ends with /exec.');
  }
  e.target.disabled = true;
  e.target.textContent = 'Checking…';
  try {
    const plan = await fetchPlan(url, f.key.value);
    state.planSync = { url, key: f.key.value, seen: '', folder: folderIdFrom(f.folder.value), prefix: f.prefix.value.trim(), sheet: '' };
    applySheet(plan.budget);
    save();
    renderPlanDialog();
    showPlanStatus(`Connected: found ${plan.name} (${plan.stops.length} stops).`);
    checkPlanSync({ manual: true });
  } catch (err) {
    showError('#plan-sync-error', `${err.message || "Couldn't reach it."} Check that the deployment's access is "Anyone" and that you pasted the newest Web app URL.`);
  }
  e.target.disabled = false;
  e.target.textContent = 'Connect';
});
$('#btn-plan-check').addEventListener('click', () => checkPlanSync({ manual: true }));
$('#btn-plan-disconnect').addEventListener('click', () => {
  if (!confirm('Stop checking your Drive plan? You can also delete the script in Google Apps Script so the link stops working.')) return;
  state.planSync = null;
  save();
  $('#plan-sync-form').elements.key.value = newPlanKey();
  renderPlanDialog();
});

// ---------- Budget spreadsheet: read through the same Drive script ----------
//
// The sheet has a "Category | Estimated" block, a "Category | Actual" block,
// a TOTAL row and a "Target" row. Finding those by their labels (not fixed
// cells) means rows can be added or moved in the sheet.

const sheetIdFrom = (text) => str(text).trim().match(/spreadsheets\/d\/([\w-]{20,})/)?.[1] ?? (/^[\w-]{20,100}$/.test(str(text).trim()) ? str(text).trim() : '');
const cellNum = (v) => {
  if (typeof v === 'number') return v;
  const t = str(v).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null;
};
function parseBudgetGrid(values) {
  if (!Array.isArray(values)) return null;
  const grid = values.map((r) => (Array.isArray(r) ? r : []).map((v) => (v == null ? '' : v)));
  const lc = (v) => str(v).trim().toLowerCase();
  const hr = grid.findIndex((r) => r.some((v) => lc(v) === 'category') && r.some((v) => /estimat|planned/.test(lc(v))));
  if (hr < 0) return null;
  const head = grid[hr].map(lc);
  const catCols = head.map((v, i) => (v === 'category' ? i : -1)).filter((i) => i >= 0);
  const estCol = head.findIndex((v) => /estimat|planned/.test(v));
  const actCol = head.findIndex((v) => /^actual/.test(v));
  const planCat = catCols.filter((i) => i < estCol).pop() ?? catCols[0];
  const actCat = actCol >= 0 ? catCols.filter((i) => i < actCol).pop() ?? planCat : -1;
  const rows = [];
  let plannedTotal = null;
  let actualTotal = null;
  let r = hr + 1;
  for (; r < grid.length; r++) {
    const name = str(grid[r][planCat]).trim();
    if (/^total$/i.test(name)) {
      plannedTotal = cellNum(grid[r][estCol]);
      const t = actCat >= 0 && /^total$/i.test(str(grid[r][actCat]).trim()) ? cellNum(grid[r][actCol]) : null;
      actualTotal = t;
      break;
    }
    if (!name) continue;
    const actRow = actCat >= 0 ? grid.slice(hr + 1).find((g) => lc(g[actCat]) === name.toLowerCase()) : null;
    rows.push({ name, planned: cellNum(grid[r][estCol]), actual: actRow ? cellNum(actRow[actCol]) : null });
  }
  const sum = (k) => rows.reduce((n, x) => n + (x[k] ?? 0), 0);
  if (plannedTotal == null) plannedTotal = sum('planned');
  if (actualTotal == null || (actualTotal === 0 && sum('actual'))) actualTotal = sum('actual');
  let target = null;
  for (let i = hr; i < grid.length; i++) {
    const j = grid[i].findIndex((v) => /target/.test(lc(v)));
    if (j >= 0) { target = grid[i].slice(j + 1).map(cellNum).find((v) => v != null) ?? null; break; }
  }
  return { rows, plannedTotal, actualTotal, target };
}

let sheetProblem = '';
function applySheet(budget) {
  if (!budget) {
    if (state.planSync?.sheet === '' && state.money.sheet) { state.money.sheet = null; save(); render(); }
    return;
  }
  if (budget.error) { sheetProblem = `Couldn't read it: ${budget.error}`; renderSheetSetup(); return; }
  sheetProblem = '';
  const tabs = budget.tabs && typeof budget.tabs === 'object' ? budget.tabs : null;
  const parsed = (tabs && parseBudgetTabs(tabs)) || parseBudgetGrid(budget.values ?? (tabs ? Object.values(tabs)[0] : null));
  if (!parsed) { sheetProblem = 'Found the spreadsheet, but not the tables the app looks for.'; renderSheetSetup(); return; }
  const next = cleanSheet({ ...parsed, name: budget.name, at: budget.modified });
  const same = JSON.stringify(next) === JSON.stringify(state.money.sheet);
  if (!same) { state.money.sheet = next; save(); render(); }
  renderSheetSetup();
}

function renderSheetCard(sheet, appSpent) {
  const card = $('#budget-sheet-card');
  card.hidden = !sheet;
  if (!sheet) return;
  if (sheet.kind === 'overview') return renderOverviewCard(sheet, appSpent);
  const when = sheet.at ? new Date(sheet.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  $('#budget-sheet-when').textContent = `${sheet.name}${when ? ` · edited ${when}` : ''}`;
  const money = (v) => (v == null ? '—' : usd(v));
  const rows = sheet.rows.map((r) => {
    const diff = r.actual != null && r.planned != null ? r.actual - r.planned : null;
    return `<div class="sheet-row"><span class="sheet-name">${escapeHTML(r.name)}</span><span>${money(r.planned)}</span>
      <span>${money(r.actual)}</span><span class="${diff > 0 ? 'over' : diff < 0 ? 'under' : ''}">${diff == null ? '' : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${usd(Math.abs(diff))}`}</span></div>`;
  }).join('');
  const vsTarget = sheet.target != null && sheet.plannedTotal != null ? sheet.plannedTotal - sheet.target : null;
  $('#budget-sheet-table').innerHTML = `
    <div class="sheet-row sheet-head"><span class="sheet-name">Category</span><span>Planned</span><span>Actual</span><span>Diff</span></div>
    ${rows}
    <div class="sheet-row sheet-total"><span class="sheet-name">Total</span><span>${money(sheet.plannedTotal)}</span><span>${money(sheet.actualTotal)}</span><span></span></div>
    ${sheet.target != null ? `<p class="sheet-target">Target: <strong>${usd(sheet.target)}</strong>${vsTarget != null ? ` · your plan is ${usd(Math.abs(vsTarget))} ${vsTarget <= 0 ? 'under' : 'over'} it` : ''}</p>` : ''}`;
  $('#budget-sheet-app').hidden = !appSpent;
  $('#budget-sheet-app').textContent = appSpent ? `You've also logged ${usd(appSpent)} in the app below. It isn't counted here: add it to your spreadsheet so everything stays in one place.` : '';
}

// Connect dialog: add the budget spreadsheet to the existing script.
$('#btn-sheet-copy').addEventListener('click', async (e) => {
  const sync = state.planSync;
  const f = $('#plan-sync-form').elements;
  const folder = sync?.folder || folderIdFrom(f.sheetFolder.value);
  const sheet = sheetIdFrom(f.sheet.value);
  showError('#plan-sync-error', '');
  if (!sync) return;
  if (!folder) return showError('#plan-sync-error', 'Paste the link to your plan folder in Drive first (the same one as before).');
  if (!sheet) return showError('#plan-sync-error', 'Paste the link to your budget spreadsheet (open it in Google Sheets and copy the address).');
  const prefix = sync.folder ? sync.prefix : f.sheetPrefix.value.trim();
  state.planSync = { ...sync, folder, prefix, sheet };
  save();
  await navigator.clipboard.writeText(planScript(sync.key, folder, prefix, sheet));
  e.target.textContent = 'Copied ✓';
  setTimeout(() => { e.target.textContent = 'Copy the updated script'; }, 2000);
});
$('#btn-sheet-copy-manifest').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText(PLAN_MANIFEST);
  e.target.textContent = 'Copied ✓';
  setTimeout(() => { e.target.textContent = 'Copy the settings'; }, 2000);
});
function renderSheetSetup() {
  const sync = state.planSync;
  if (!sync) return;
  const f = $('#plan-sync-form').elements;
  $('#sheet-folder-fields').hidden = !!sync.folder;
  if (sync.sheet && !f.sheet.value) f.sheet.value = `https://docs.google.com/spreadsheets/d/${sync.sheet}/edit`;
  const sheet = state.money.sheet;
  $('#sheet-status').classList.toggle('error', !!sheetProblem);
  $('#sheet-status').textContent = sheetProblem ? sheetProblem : !sheet ? 'Not connected yet.'
    : sheet.kind === 'overview' ? `Reading ${sheet.name}: ${sheet.places.length} places, budget ${usd(sheet.totals.budget ?? 0)}.`
      : `Reading ${sheet.name}: ${sheet.rows.length} categories, target ${sheet.target != null ? usd(sheet.target) : 'not found'}.`;
}
$('#btn-plan-sync').addEventListener('click', renderSheetSetup);

// ---------- Budget spreadsheet with Overview / Budget / Spending Log tabs ----------
//
// Overview: a "Total budget | Spent so far | …" header with the numbers
// below it, then "Leg | Where | Budgeted $ | Spent $ | Remaining $" (by
// place), "Category | Budgeted $ | …" and "Paid with | Spent $" tables.
// Budget: per place, Nights, Per day $ and "How it was estimated".
// Spending Log: Date | Where | Category | Amount $ | Paid with | Note.
// Everything is found by its header labels, so rows can move.

// "2027-01-06…", "1/6/2027" or "Jan 6" → "2027-01-06" (a missing year comes from the trip).
function sheetDate(v) {
  const t = str(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${pad(m[1])}-${pad(m[2])}`;
  m = t.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/);
  const mon = m && ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase());
  if (!m || mon < 0) return '';
  let year = Number(m[3]) || Number(state.trip.start.slice(0, 4));
  if (!m[3] && mon + 1 < Number(state.trip.start.slice(5, 7))) year += 1; // e.g. "Jan 6" on a trip starting in December
  return `${year}-${pad(mon + 1)}-${pad(m[2])}`;
}
function parseBudgetTabs(tabs) {
  const names = Object.keys(tabs);
  const tab = (re) => tabs[names.find((n) => re.test(n))] ?? null;
  const overview = tab(/overview/i);
  if (!Array.isArray(overview)) return null;
  const lc = (v) => str(v).trim().toLowerCase();
  const rowsOf = (g) => (Array.isArray(g) ? g : []).map((r) => (Array.isArray(r) ? r : []).map((v) => (v == null ? '' : v)));
  const ov = rowsOf(overview);
  // header row → column index by label
  const cols = (row, labels) => Object.fromEntries(Object.entries(labels).map(([k, re]) => [k, row.findIndex((v) => re.test(lc(v)))]));
  const findHeader = (grid, must) => grid.findIndex((r) => must.every((re) => r.some((v) => re.test(lc(v)))));

  // Totals
  const th = findHeader(ov, [/^total budget/, /^spent/]);
  const totals = {};
  if (th >= 0 && ov[th + 1]) {
    const c = cols(ov[th], { budget: /^total budget/, spent: /^spent/, remaining: /remaining/, have: /money you have/, beyond: /beyond/ });
    Object.entries(c).forEach(([k, i]) => { totals[k] = i >= 0 ? cellNum(ov[th + 1][i]) : null; });
  }
  // A table: rows after its header until a "Total" row or a blank label
  const table = (grid, must, labels, label) => {
    const h = findHeader(grid, must);
    if (h < 0) return [];
    const c = cols(grid[h], labels);
    const out = [];
    for (let r = h + 1; r < grid.length; r++) {
      const row = grid[r];
      const name = str(row[c[label]]).trim();
      if (!name || /^total$/i.test(name)) break;
      const nums = Object.fromEntries(Object.entries(c).map(([k, i]) => [k, i >= 0 ? row[i] : '']));
      if (Object.entries(nums).every(([k, v]) => k === label || k === 'leg' || cellNum(v) == null)) break; // a note line
      out.push(nums);
    }
    return out;
  };
  const places = table(ov, [/^leg$/, /^where$/, /^budgeted/], { leg: /^leg$/, where: /^where$/, budgeted: /^budgeted/, spent: /^spent/, remaining: /^remaining/ }, 'where')
    .map((r) => ({ leg: str(r.leg), where: str(r.where), budgeted: cellNum(r.budgeted), spent: cellNum(r.spent) ?? 0, remaining: cellNum(r.remaining) }));
  const categories = table(ov, [/^category$/, /^budgeted/], { name: /^category$/, budgeted: /^budgeted/, spent: /^spent/, remaining: /^remaining/ }, 'name')
    .map((r) => ({ name: str(r.name), budgeted: cellNum(r.budgeted), spent: cellNum(r.spent) ?? 0, remaining: cellNum(r.remaining) }));
  const methods = table(ov, [/^paid with$/, /^spent/], { name: /^paid with$/, spent: /^spent/ }, 'name')
    .map((r) => ({ name: str(r.name), spent: cellNum(r.spent) ?? 0 }));

  // Budget tab: nights, per day and the reasoning, matched by place name
  const bg = rowsOf(tab(/^budget/i));
  const bh = findHeader(bg, [/^where$/, /^total/]);
  if (bh >= 0) {
    const c = cols(bg[bh], { where: /^where$/, nights: /^nights/, perDay: /^per day/, note: /how it was estimated|note/ });
    places.forEach((p) => {
      const hit = bg.slice(bh + 1).find((r) => lc(r[c.where]) === p.where.toLowerCase())
        // whole-trip lines like "Transport: long-haul flights" sit under the same Where column
        ?? null;
      if (!hit) return;
      p.nights = c.nights >= 0 ? cellNum(hit[c.nights]) : null;
      p.perDay = c.perDay >= 0 ? cellNum(hit[c.perDay]) : null;
      p.note = c.note >= 0 ? str(hit[c.note]) : '';
    });
    // Notes for the whole-trip lines (e.g. "Transport: getting around", "Before the trip", "Buffer")
    places.filter((p) => !p.note).forEach((p) => {
      const word = p.where.toLowerCase().split(/[\s(]/)[0];
      const hits = bg.slice(bh + 1).filter((r) => lc(r[c.where]).startsWith(word) && c.note >= 0 && str(r[c.note]));
      if (hits.length) p.note = hits.map((r) => `${str(r[c.where])}: ${str(r[c.note])}`).join(' · ');
    });
  }

  // Spending Log
  const sl = rowsOf(tab(/spend|log/i));
  const sh = findHeader(sl, [/^date$/, /^amount/]);
  const log = [];
  if (sh >= 0) {
    const c = cols(sl[sh], { date: /^date$/, where: /^where$/, category: /^category$/, amount: /^amount/, paidWith: /paid with/, note: /^note/ });
    for (let r = sh + 1; r < sl.length; r++) {
      const row = sl[r];
      const amount = cellNum(row[c.amount]);
      if (amount == null) continue;
      log.push({ date: sheetDate(row[c.date]), where: str(row[c.where]), category: str(row[c.category]), amount, paidWith: c.paidWith >= 0 ? str(row[c.paidWith]) : '', note: c.note >= 0 ? str(row[c.note]) : '' });
    }
  }
  if (!places.length && totals.budget == null) return null;
  return { kind: 'overview', totals, places, categories, methods, log };
}

function renderOverviewCard(sheet, appSpent) {
  const when = sheet.at ? new Date(sheet.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  $('#budget-sheet-when').textContent = `${sheet.name}${when ? ` · edited ${when}` : ''}`;
  const t = sheet.totals;
  const here = sortedStops().find((s) => stopStatus(s) === 'current');
  const hereKeys = here ? [here.name, here.country].map((x) => x.toLowerCase()) : [];
  const pct = (spent, budgeted) => (budgeted ? Math.min(100, (Math.max(0, spent) / budgeted) * 100) : 0);
  const row = (p, i) => {
    const over = p.budgeted != null && p.spent > p.budgeted;
    const isHere = hereKeys.includes(p.where.toLowerCase());
    const detail = [p.nights ? `${p.nights} nights` : '', p.perDay ? `about ${usd(p.perDay)} a day` : '', p.note].filter(Boolean).join(' · ');
    return `<details class="place-row${isHere ? ' here' : ''}${over ? ' over' : ''}" data-i="${i}">
      <summary>
        <span class="place-name">${escapeHTML(p.where)}${isHere ? ' <span class="badge">Now</span>' : ''}</span>
        <span class="place-bar"><span style="width:${pct(p.spent, p.budgeted)}%"></span></span>
        <span class="place-nums">${p.spent ? usd(p.spent) : '–'} <span class="muted">of ${p.budgeted != null ? usd(p.budgeted) : '–'}</span></span>
      </summary>
      ${detail ? `<p class="place-note">${escapeHTML(detail)}</p>` : ''}
    </details>`;
  };
  const legs = [];
  sheet.places.forEach((p, i) => {
    // "Not tagged to a place" should stay at $0; only show it when it isn't.
    if (/not tagged/i.test(p.where) && !p.spent && !p.budgeted) return;
    const leg = p.leg || 'Other';
    let g = legs.find((x) => x.leg === leg);
    if (!g) legs.push((g = { leg, items: [] }));
    g.items.push(row(p, i));
  });
  $('#budget-sheet-table').innerHTML = `
    ${t.have != null ? `<p class="sheet-have">Money you have: <strong>${usd(t.have)}</strong>${t.beyond != null ? ` · <strong>${usd(t.beyond)}</strong> beyond the budget` : ''}</p>` : ''}
    ${legs.map((g) => `<h3 class="leg-head">${escapeHTML(g.leg)}</h3>${g.items.join('')}`).join('')}
    ${sheet.categories.length ? `<h3 class="leg-head">By category</h3>${sheet.categories.map((c) => `
      <div class="place-row flat"><div class="place-sum"><span class="place-name">${escapeHTML(c.name)}</span>
        <span class="place-bar"><span style="width:${pct(c.spent, c.budgeted)}%"></span></span>
        <span class="place-nums">${c.spent ? usd(c.spent) : '–'} <span class="muted">of ${c.budgeted != null ? usd(c.budgeted) : '–'}</span></span></div></div>`).join('')}` : ''}
    ${sheet.methods.some((m) => m.spent) ? `<p class="sheet-methods">Paid with: ${sheet.methods.filter((m) => m.spent).map((m) => `${escapeHTML(m.name)} ${usd(m.spent)}`).join(' · ')}</p>` : ''}`;
  $('#budget-sheet-app').hidden = !appSpent;
  $('#budget-sheet-app').textContent = appSpent
    ? `The ${usd(appSpent)} logged in the app below isn't in your sheet's totals. Copy those US$ amounts into your Spending Log so everything stays in one place.` : '';
}

// Replace the script's secret key (e.g. after it showed up in a screenshot).
$('#btn-key-rotate').addEventListener('click', async (e) => {
  const sync = state.planSync;
  showError('#plan-sync-error', '');
  if (!sync) return;
  if (!sync.folder) {
    return showError('#plan-sync-error', 'First fill in the plan folder under "Budget spreadsheet" and copy that script once, so the app knows your folder.');
  }
  if (!confirm('Make a new secret key? Updates stop until you paste the new script and deploy a new version.')) return;
  const key = newPlanKey();
  state.planSync = { ...sync, key };
  save();
  await navigator.clipboard.writeText(planScript(key, sync.folder, sync.prefix, sync.sheet));
  e.target.textContent = 'New key made, script copied ✓';
  setTimeout(() => { e.target.textContent = 'Make a new key and copy the script'; }, 4000);
});
