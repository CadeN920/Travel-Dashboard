// Open Atlas: the trip drawn in-app as an atlas, plus place photos and weather.
//
// The map is plain SVG built from Natural Earth country shapes
// (data/countries-110m.json, from the world-atlas package), so it needs no map
// service, works offline and never tells anyone where you are looking.
// Trip countries are filled green with a glowing border, countries you have
// been to are deeper, and the rest fade back. Routes curve between stops:
// solid where you've been, dashed for the leg you're on, faded for later.
//
// Photos come from Wikipedia's page image for a place (skipping collages),
// with Wikivoyage's banner as a fallback; a stop's own photo field wins.
// Weather comes from Open-Meteo in °F and sends only the city's coordinates.
//
// This file runs after app.js and uses its helpers (sortedStops, stopStatus,
// escapeHTML, toISO, today, fmtDate).

(() => {
  // ---------- country shapes ----------

  const NAME_ALIASES = {
    'united states': 'United States of America', usa: 'United States of America', us: 'United States of America',
    'czech republic': 'Czechia', türkiye: 'Turkey', turkiye: 'Turkey', 'bosnia and herzegovina': 'Bosnia and Herz.',
    'north macedonia': 'Macedonia', 'dominican republic': 'Dominican Rep.', uk: 'United Kingdom',
    'great britain': 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom',
    'ivory coast': "Côte d'Ivoire", eswatini: 'eSwatini', 'the netherlands': 'Netherlands', holland: 'Netherlands',
    korea: 'South Korea', 'republic of korea': 'South Korea', 'viet nam': 'Vietnam', burma: 'Myanmar',
  };
  const shapeName = (country = '') => {
    const k = country.trim().toLowerCase();
    return NAME_ALIASES[k] || country.trim();
  };

  let worldPromise = null;
  function loadWorld() {
    worldPromise ??= fetch('data/countries-110m.json').then((r) => r.json()).then(decodeTopo)
      .catch((e) => { worldPromise = null; throw e; });
    return worldPromise;
  }

  // Minimal TopoJSON decoder: delta-encoded, quantized arcs -> [lng, lat] rings.
  function decodeTopo(topo) {
    const [sx, sy] = topo.transform.scale;
    const [tx, ty] = topo.transform.translate;
    const arcs = topo.arcs.map((arc) => {
      let x = 0; let y = 0;
      return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
    });
    const ring = (ids) => {
      const out = [];
      ids.forEach((i) => {
        const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
        a.forEach((p, j) => { if (j || !out.length) out.push(p); });
      });
      return out;
    };
    // Rings that cross the date line (Russia, Fiji) are unwrapped so they
    // don't streak across the whole map; Antarctica is left out.
    const unwrap = (r) => {
      const jumps = r.some((p, i) => i && Math.abs(p[0] - r[i - 1][0]) > 180);
      return jumps ? r.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : r;
    };
    return topo.objects.countries.geometries.filter((g) => g.properties?.name !== 'Antarctica').map((g) => {
      const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
      return { name: g.properties?.name || '', polys: polys.map((p) => p.map((r) => unwrap(ring(r)))) };
    });
  }

  // ---------- projection: equirectangular, squeezed by the latitude ----------

  function makeProjection(points, width, height, pad) {
    const lats = points.map((p) => p[1]);
    const lngs = points.map((p) => p[0]);
    let [minX, maxX, minY, maxY] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    // Give single points and tight clusters some room around them.
    const minSpan = 6;
    if (maxX - minX < minSpan) { const c = (minX + maxX) / 2; minX = c - minSpan / 2; maxX = c + minSpan / 2; }
    if (maxY - minY < minSpan * 0.6) { const c = (minY + maxY) / 2; minY = c - minSpan * 0.3; maxY = c + minSpan * 0.3; }
    const k = Math.cos(((minY + maxY) / 2) * Math.PI / 180);
    const spanX = (maxX - minX) * k;
    const spanY = maxY - minY;
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
    const ox = (width - spanX * scale) / 2;
    const oy = (height - spanY * scale) / 2;
    return ([lng, lat]) => [ox + (lng - minX) * k * scale, oy + (maxY - lat) * scale];
  }

  const pathOf = (rings, proj) => rings.map((r) => {
    let d = '';
    r.forEach((p, i) => { const [x, y] = proj(p); d += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; });
    return `${d}Z`;
  }).join('');

  // Label point for a country: the centre of its largest polygon's box.
  function labelPoint(country) {
    let best = null; let bestArea = -1;
    country.polys.forEach((poly) => {
      const r = poly[0];
      const xs = r.map((p) => p[0]); const ys = r.map((p) => p[1]);
      const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      if (area > bestArea) { bestArea = area; best = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2]; }
    });
    return best;
  }

  // ---------- the map ----------

  const NS = 'http://www.w3.org/2000/svg';
  let uidN = 0;

  // opts: { focus: 'trip' | 'leg' | <leg name>, compact, onCity(id), showNext, highlight }
  async function draw(el, opts = {}) {
    const world = await loadWorld().catch(() => null);
    if (!world) { el.innerHTML = '<p class="empty">The map could not load.</p>'; return; }
    const real = sortedStops().filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng) && (s.lat || s.lng));
    // Same rows as the Trip list: unbooked stretches in one country become one
    // numbered country pin (at the middle of its cities).
    const stops = stopRows(real).map((r, i) => {
      const f = r.stops[0];
      const base = { ...f, num: i + 1 };
      if (!r.group) return base;
      const avg = (k) => r.stops.reduce((a, x) => a + x[k], 0) / r.stops.length;
      return { ...base, name: f.country, lat: avg('lat'), lng: avg('lng'), depart: r.stops.at(-1).depart, status: 'tentative', group: true };
    });
    if (!stops.length) { el.innerHTML = '<p class="empty">Add stops to see your route.</p>'; return; }
    const t = toISO(today());
    const status = (s) => stopStatus(s); // past | current | upcoming
    const current = stops.find((s) => status(s) === 'current');
    const next = stops.find((s) => s.arrive > t);
    const curLeg = (current || next || stops[0]).leg;

    // Which stops the view frames.
    let framed = stops;
    if (opts.focus === 'leg' && curLeg) framed = stops.filter((s) => s.leg === curLeg);
    else if (opts.focus && opts.focus !== 'trip' && opts.focus !== 'leg') framed = stops.filter((s) => s.leg === opts.focus);
    if (!framed.length) framed = stops;

    const W = Math.round(el.clientWidth) || 600;
    const H = Math.round(el.clientHeight) || Math.round(W * 0.62);
    const pad = opts.compact ? 34 : 52;
    // Leave room at the top for the view buttons on the full map.
    const top = opts.compact ? 0 : 40;
    const proj0 = makeProjection(framed.map((s) => [s.lng, s.lat]), W, H - top, pad);
    const proj = (p) => { const [x, y] = proj0(p); return [x, y + top]; };

    const tripNames = new Set(stops.map((s) => shapeName(s.country)));
    const visitedNames = new Set(stops.filter((s) => status(s) !== 'upcoming').map((s) => shapeName(s.country)));
    const id = `atlas${++uidN}`;

    const parts = [];
    parts.push(`<defs>
      <filter id="${id}-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <radialGradient id="${id}-sea" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#0f1714"/><stop offset="1" stop-color="#0a0f0d"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-sea)"/>`);

    // Countries: others first (faded), then trip countries on top with a glow.
    const others = []; const trip = [];
    world.forEach((c) => {
      const d = c.polys.map((p) => pathOf(p, proj)).join('');
      if (!d) return;
      if (tripNames.has(c.name)) trip.push({ c, d });
      else others.push(`<path d="${d}" class="land"/>`);
    });
    parts.push(`<g class="lands">${others.join('')}</g>`);
    parts.push(`<g class="trip-lands">${trip.map(({ c, d }) =>
      `<path d="${d}" class="trip-land${visitedNames.has(c.name) ? ' visited' : ''}"/>`).join('')}</g>`);
    parts.push(`<g class="trip-borders" filter="url(#${id}-glow)">${trip.map(({ d }) => `<path d="${d}" class="trip-border"/>`).join('')}</g>`);

    // Country names in italic Fraunces, for trip countries in view.
    if (!opts.compact) {
      const pinned = new Set(stops.filter((s) => s.group).map((s) => shapeName(s.country)));
      const labels = trip.filter(({ c }) => !pinned.has(c.name)).map(({ c }) => {
        const p = labelPoint(c);
        if (!p) return '';
        const [x, y] = proj(p);
        if (x < 30 || x > W - 30 || y < 16 || y > H - 10) return '';
        return `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" class="country-label">${escapeHTML(c.name.replace(/ of America$/, ''))}</text>`;
      });
      parts.push(`<g>${labels.join('')}</g>`);
    }

    // Routes: a gentle curve between consecutive stops.
    const routeParts = [];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1]; const b = stops[i];
      const [x1, y1] = proj([a.lng, a.lat]); const [x2, y2] = proj([b.lng, b.lat]);
      const mx = (x1 + x2) / 2; const my = (y1 + y2) / 2;
      const dx = x2 - x1; const dy = y2 - y1;
      const bend = 0.18;
      const cx = mx - dy * bend; const cy = my + dx * bend;
      const cls = b.arrive <= t ? 'done' : b.leg === curLeg ? 'this' : 'later';
      routeParts.push(`<path d="M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" class="route ${cls}"/>`);
      // Transport icon at the middle of routes in view (full map only): green booked, amber not.
      if (!opts.compact && Math.hypot(dx, dy) > 54) {
        const booked = b.status === 'booked';
        const tx = 0.25 * x1 + 0.5 * cx + 0.25 * x2; const ty = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
        routeParts.push(`<g class="mode ${booked ? 'booked' : 'open'}${cls === 'later' ? ' faint' : ''}" transform="translate(${tx.toFixed(1)},${ty.toFixed(1)})"><title>${escapeHTML(b.transport || 'Travel')} to ${escapeHTML(b.name)} · ${booked ? 'booked' : 'not booked yet'}</title><circle r="9"/>${modeGlyph(b.transport)}</g>`);
      }
    }
    parts.push(`<g class="routes">${routeParts.join('')}</g>`);

    // Stops: photo pins for where you've been and are; dots for later.
    const pins = [];
    stops.forEach((s) => {
      const [x, y] = proj([s.lng, s.lat]);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) return;
      const st = status(s);
      const name = escapeHTML(s.name);
      const hl = opts.highlight === s.id ? ' highlight' : '';
      if (st === 'upcoming') {
        pins.push(opts.compact
          ? `<g class="apin later${hl}" data-id="${s.id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="4.5"/><text y="-9" class="pin-label">${name}</text></g>`
          : `<g class="apin later numbered${hl}" data-id="${s.id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="8"/><text y="3.2" class="pin-num">${s.num}</text><text y="-12" class="pin-label">${name}</text></g>`);
      } else {
        const r = st === 'current' ? 13 : 9;
        pins.push(`<g class="apin ${st}${hl}" data-id="${s.id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
          ${st === 'current' ? `<circle r="${r + 7}" class="pulse"/>` : ''}
          <clipPath id="${id}-c-${s.id}"><circle r="${r}"/></clipPath>
          <circle r="${r + 2}" class="pin-ring"/>
          <circle r="${r}" class="fill"/>
          <image data-photo="${s.id}" x="${-r}" y="${-r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}-c-${s.id})"/>
          <text y="${-r - 7}" class="pin-label${st === 'current' ? ' now' : ''}">${opts.compact ? '' : `${s.num} · `}${name}</text></g>`);
      }
    });
    parts.push(`<g class="pins">${pins.join('')}</g>`);

    // "Next" tag on the next stop.
    if (next && opts.showNext !== false) {
      const [x, y] = proj([next.lng, next.lat]);
      if (x > 0 && x < W && y > 0 && y < H) {
        const label = `Next · ${escapeHTML(next.name)} · ${fmtDate(next.arrive)}`;
        const w = label.length * 6.1 + 20;
        const left = Math.min(Math.max(x - w / 2, 6), W - w - 6);
        const top = y + 12 + 22 > H ? y - 46 : y + 12;
        parts.push(`<g class="next-tag" transform="translate(${left.toFixed(1)},${top.toFixed(1)})"><rect width="${w.toFixed(0)}" height="22" rx="11"/><text x="${(w / 2).toFixed(0)}" y="15">${label}</text></g>`);
      }
    }

    el.innerHTML = `<svg xmlns="${NS}" class="atlas-svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" role="img" aria-label="Map of the trip route">${parts.join('')}</svg>`;

    hideCrowdedLabels(el);

    // Fill photo pins as photos arrive.
    el.querySelectorAll('image[data-photo]').forEach((img) => {
      const s = stops.find((x) => x.id === img.dataset.photo);
      placePhoto(s, 330).then((url) => {
        if (!url) return;
        const probe = new Image(); // set the pin's photo only once it loads
        probe.onload = () => img.setAttribute('href', url);
        probe.src = url;
      });
    });
    if (opts.onCity) {
      el.querySelectorAll('.apin').forEach((g) => g.addEventListener('click', () => opts.onCity(g.dataset.id)));
    }
  }

  // Keep labels readable: the current stop wins, then stops you've been to,
  // then later ones; a label that would overlap one already shown is hidden.
  function hideCrowdedLabels(el) {
    const order = ['.apin.current', '.apin.past', '.apin.later']; // then country names
    const placed = [];
    const tag = el.querySelector('.next-tag');
    const hit = (a, b) => !(a.right < b.left - 2 || a.left > b.right + 2 || a.bottom < b.top - 1 || a.top > b.bottom + 1);
    const labels = (sel) => el.querySelectorAll(sel === '.country-label' ? sel : `${sel} .pin-label`);
    [...order, '.country-label'].forEach((sel, i) => labels(sel).forEach((t) => {
      if (i === 1 && tag && !placed.tagged) { placed.push(tag.getBoundingClientRect()); placed.tagged = true; }
      const r = t.getBoundingClientRect();
      if (placed.some((p) => hit(p, r))) t.style.display = 'none';
      else placed.push(r);
    }));
  }

  function modeGlyph(transport = '') {
    const m = transport.toLowerCase();
    const p = m.includes('train') || m.includes('rail') ? '<path d="M-4,-5h8v7h-8z M-3,3l-2,3 M3,3l2,3 M-4,-1h8"/>'
      : m.includes('bus') || m.includes('car') ? '<path d="M-5,-5h10v8h-10z M-5,0h10 M-3,3v2 M3,3v2"/>'
      : m.includes('ferry') || m.includes('boat') ? '<path d="M-6,1h12l-2,4h-8z M-3,1v-5h5l2,5"/>'
      : '<path d="M0,-6l1,4l5,2v1.5l-5-1v3l2,1.5v1l-3-.8l-3,.8v-1l2-1.5v-3l-5,1V0l5-2z"/>';
    return `<g class="glyph">${p}</g>`;
  }

  // ---------- place photos ----------
  //
  // One request per place, cached on this device for 30 days. Wikipedia's
  // lead image for many cities is a collage; those are skipped in favour of
  // the Wikivoyage page image. Images are loaded with CORS so the service
  // worker can keep them for offline use.

  const PHOTO_KEY = 'openatlas-photos-v1';
  const PHOTO_DAYS = 30;
  const COLLAGE = /montage|collage|collag|composite|mosaic|compilation|montaje|montagem|infobox|_map|locator|flag_of|coat_of_arms/i;
  let photoCache = {};
  try { photoCache = JSON.parse(localStorage.getItem(PHOTO_KEY) || '{}'); } catch { photoCache = {}; }
  const inflight = new Map();

  function savePhotos() {
    try { localStorage.setItem(PHOTO_KEY, JSON.stringify(photoCache)); } catch { /* storage full: skip */ }
  }

  async function lookup(api, title, width) {
    const url = `${api}?action=query&format=json&origin=*&redirects=1&prop=pageimages&piprop=thumbnail|name&pithumbsize=${width}&titles=${encodeURIComponent(title)}`;
    const r = await fetch(url).then((x) => x.json());
    const page = Object.values(r?.query?.pages || {})[0];
    return page?.thumbnail?.source ? { url: page.thumbnail.source, file: page.pageimage || '' } : null;
  }

  async function findPhoto(title, width) {
    const wp = await lookup('https://en.wikipedia.org/w/api.php', title, width);
    if (wp && !COLLAGE.test(wp.file)) return wp.url;
    const wv = await lookup('https://en.wikivoyage.org/w/api.php', title, width).catch(() => null);
    if (wv && !COLLAGE.test(wv.file)) return wv.url;
    return wp?.url || '';
  }

  // A place's photo URL, or '' when none could be found.
  function placePhoto(stop, width = 960) {
    if (!stop) return Promise.resolve('');
    if (/^https:\/\//.test(stop.photo || '')) return Promise.resolve(stop.photo);
    const key = `${stop.name}|${stop.country}|${width}`;
    const hit = photoCache[key];
    if (hit && Date.now() - hit.at < PHOTO_DAYS * 864e5) return Promise.resolve(hit.url);
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      let url = '';
      try {
        url = await findPhoto(stop.name, width);
        if (!url && stop.country) url = await findPhoto(`${stop.name}, ${stop.country}`, width);
      } catch { inflight.delete(key); return hit?.url || ''; }
      photoCache[key] = { url, at: Date.now() };
      savePhotos();
      return url;
    })();
    inflight.set(key, p);
    return p;
  }

  // Put a place's photo on an <img> (with CORS, so it can be kept offline).
  function setPhoto(img, stop, width = 960) {
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const box = img.closest('.photo');
    box?.classList.remove('has-photo');
    return placePhoto(stop, width).then((url) => {
      if (!url) return '';
      // Show it only once it has loaded; a failed image leaves the plain card.
      img.onload = () => box?.classList.add('has-photo');
      img.onerror = () => { img.removeAttribute('src'); box?.classList.remove('has-photo'); };
      img.src = url;
      return url;
    });
  }

  // Photos for many Wikipedia articles in one request (Discover cards).
  // Returns { title: url }. Cached with the place photos.
  async function wikiPhotos(titles, width = 480) {
    const out = {};
    const need = [];
    titles.forEach((t) => {
      const hit = photoCache[`wp:${t}|${width}`];
      if (hit && Date.now() - hit.at < PHOTO_DAYS * 864e5) out[t] = hit.url;
      else need.push(t);
    });
    for (let i = 0; i < need.length; i += 40) {
      const chunk = need.slice(i, i + 40);
      try {
        const url = `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&redirects=1&prop=pageimages&piprop=thumbnail|name&pithumbsize=${width}&titles=${encodeURIComponent(chunk.join('|'))}`;
        const r = await fetch(url).then((x) => x.json());
        const back = {};
        (r?.query?.redirects || []).concat(r?.query?.normalized || []).forEach((m) => { back[m.to] = m.from; });
        (r?.query?.pages || []).forEach((p) => {
          const asked = back[p.title] ? (back[back[p.title]] || back[p.title]) : p.title;
          const good = p.thumbnail?.source && !COLLAGE.test(p.pageimage || '');
          photoCache[`wp:${asked}|${width}`] = { url: good ? p.thumbnail.source : '', at: Date.now() };
          if (good) out[asked] = p.thumbnail.source;
        });
        chunk.forEach((t) => { photoCache[`wp:${t}|${width}`] ??= { url: '', at: Date.now() }; });
      } catch { /* offline: icons stand in */ }
    }
    savePhotos();
    return out;
  }

  // ---------- weather (°F) ----------

  const WEATHER_KEY = 'openatlas-weather-v1';
  const CODES = [[0, 'Clear'], [1, 'Mostly clear'], [2, 'Partly cloudy'], [3, 'Cloudy'], [45, 'Fog'], [48, 'Fog'],
    [51, 'Drizzle'], [53, 'Drizzle'], [55, 'Drizzle'], [61, 'Light rain'], [63, 'Rain'], [65, 'Heavy rain'],
    [71, 'Light snow'], [73, 'Snow'], [75, 'Heavy snow'], [80, 'Showers'], [81, 'Showers'], [82, 'Heavy showers'],
    [95, 'Thunderstorms'], [96, 'Thunderstorms'], [99, 'Thunderstorms']];
  const describe = (code) => (CODES.find(([c]) => c === code) || [0, ''])[1];

  async function weather(stop) {
    if (!stop) return null;
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(WEATHER_KEY) || '{}'); } catch { cache = {}; }
    const key = `${stop.lat.toFixed(2)},${stop.lng.toFixed(2)}`;
    const hit = cache[key];
    if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.w;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${stop.lat.toFixed(3)}&longitude=${stop.lng.toFixed(3)}`
        + '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1'
        + '&temperature_unit=fahrenheit&timezone=auto';
      // Only the city's coordinates are sent; nothing about you.
      const r = await fetch(url).then((x) => x.json());
      const w = {
        temp: Math.round(r.current.temperature_2m),
        hi: Math.round(r.daily.temperature_2m_max[0]),
        lo: Math.round(r.daily.temperature_2m_min[0]),
        text: describe(r.current.weather_code),
        offset: r.utc_offset_seconds,
      };
      cache[key] = { w, at: Date.now() };
      localStorage.setItem(WEATHER_KEY, JSON.stringify(cache));
      return w;
    } catch {
      return hit?.w || null;
    }
  }

  window.Atlas = { draw, placePhoto, setPhoto, weather, shapeName, wikiPhotos };
})();
