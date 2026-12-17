/**
 * Melbourne Field Guide — Shared Trip Planner
 * Zero-build modular JS with localStorage persistence, canonical JSON sync,
 * compressed #trip= URL sharing, native <dialog> & <popover> top-layer handling,
 * View Transitions, and progressive-enhancement fallbacks.
 */

const STORAGE_KEY = 'melbourne_trip_planner_2026_v2';
const LEGACY_STORAGE_KEY = 'melbourne_trip_planner_2026_v1';
const THEME_STORAGE_KEY = 'melbourne_theme';
const WEATHER_CACHE_KEY = 'melbourne_weather_v1';
const WEATHER_TTL_MS = 30 * 60 * 1000;
const WEATHER_BATCH_URL = 'https://api.open-meteo.com/v1/forecast?latitude=-37.8136,-37.9219,-37.9096,-38.4806&longitude=144.9631,144.6645,145.3547,145.2398&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Australia%2FMelbourne&forecast_days=14';
const WEATHER_LOC_INDEX = { 1: 0, 2: 0, 3: 1, 4: 2, 5: 3, 6: 0, 7: 0 };

let weatherByDayNum = {};

const VALID_MAIN_TABS = ['schedule', 'dining', 'map', 'checklist'];
const VALID_SIDE_TABS = ['map', 'checklist', 'info'];

function isDesktopCockpit() {
  return window.matchMedia('(min-width: 1040px)').matches;
}

function renderCockpitTabs() {
  const desktop = isDesktopCockpit();
  const day = state.days[state.selectedDay];
  const stopCount = day ? day.items.length : 0;
  const dining = day ? getDiningForDay(day, state.selectedDay) : { lunch: [], dinner: [] };
  const diningCount = (dining.lunch?.length || 0) + (dining.dinner?.length || 0);
  const cDone = state.checklist.filter((c) => c.done).length;
  const cTotal = state.checklist.length;

  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setText('tab-lbl-schedule', uiLabel('tabSchedule', 'Schedule'));
  setText('tab-lbl-dining', uiLabel('tabDining', 'Dining'));
  setText('tab-lbl-mobile-map', uiLabel('tabMap', 'Map'));
  setText('tab-lbl-mobile-checklist', uiLabel('tabChecklistShort', 'Checklist'));
  setText('tab-lbl-side-map', uiLabel('tabMap', 'Map'));
  setText('tab-lbl-side-checklist', uiLabel('tabChecklist', 'Checklist'));
  setText('tab-lbl-side-info', uiLabel('tabInfo', 'Base & Car'));

  setText('tab-count-schedule', String(stopCount));
  setText('tab-count-dining', String(diningCount));
  setText('tab-count-side-checklist', `${cDone}/${cTotal}`);
  setText('tab-count-mobile-checklist', `${cDone}/${cTotal}`);

  // If on desktop while state holds a mobile-only main tab, display 'schedule' without clobbering saved mobile state
  const effectiveMainTab = (desktop && (state.activeMainTab === 'map' || state.activeMainTab === 'checklist'))
    ? 'schedule'
    : state.activeMainTab;

  document.querySelectorAll('[data-main-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.mainTab === effectiveMainTab));
  });
  document.querySelectorAll('[data-side-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.sideTab === state.activeSideTab));
  });

  const panelSchedule = document.getElementById('panel-schedule');
  const panelDining = document.getElementById('panel-dining');
  const sideMap = document.getElementById('side-panel-map');
  const sideChecklist = document.getElementById('side-panel-checklist');
  const sideInfo = document.getElementById('side-panel-info');

  const prevMapHidden = sideMap?.hidden;

  if (desktop) {
    if (panelSchedule) panelSchedule.hidden = effectiveMainTab !== 'schedule';
    if (panelDining) panelDining.hidden = effectiveMainTab !== 'dining';
    if (sideMap) sideMap.hidden = state.activeSideTab !== 'map';
    if (sideChecklist) sideChecklist.hidden = state.activeSideTab !== 'checklist';
    if (sideInfo) sideInfo.hidden = state.activeSideTab !== 'info';
  } else {
    if (panelSchedule) panelSchedule.hidden = effectiveMainTab !== 'schedule';
    if (panelDining) panelDining.hidden = effectiveMainTab !== 'dining';
    if (sideMap) sideMap.hidden = effectiveMainTab !== 'map';
    if (sideChecklist) sideChecklist.hidden = effectiveMainTab !== 'checklist';
    if (sideInfo) sideInfo.hidden = effectiveMainTab !== 'checklist';
  }

  const nowMapVisible = sideMap && !sideMap.hidden && state.viewMode !== 'week';
  if (nowMapVisible && prevMapHidden) {
    requestAnimationFrame(() => renderDayMap());
  }
}

function getZh() {
  return window.MELBOURNE_ZH || {
    ui: {},
    times: {},
    monthsShort: {},
    toasts: {},
    categories: {},
    meta: {},
    days: {},
    stops: {},
    day6Options: [],
    checklist: {},
    dining: {}
  };
}

function interpolateLabel(template, vars) {
  let out = template || '';
  if (!vars) return out;
  Object.entries(vars).forEach(([k, v]) => {
    out = out.replaceAll(`{${k}}`, String(v));
  });
  return out;
}

function uiLabel(key, enFallback, vars = null) {
  const zhStr = interpolateLabel(getZh().ui?.[key] || '', vars);
  const enStr = interpolateLabel(enFallback || '', vars);
  return zhStr && zhStr !== enStr ? `${zhStr} ${enStr}` : (zhStr || enStr);
}

function toastLabel(key, enFallback, vars = null) {
  const zhStr = interpolateLabel(getZh().toasts?.[key] || '', vars);
  const enStr = interpolateLabel(enFallback || '', vars);
  return zhStr && zhStr !== enStr ? `${zhStr} ${enStr}` : (zhStr || enStr);
}

function biText(en, zh) {
  const e = en || '';
  const z = zh || '';
  if (!z) return e;
  if (!e || z === e) return z;
  return `${z} ${e}`;
}

function biInline(en, zh) {
  const e = escapeHtml(en || '');
  const z = escapeHtml(zh || '');
  if (!z) return e;
  if (!e || z === e) return z;
  return `${z} <span class="bi-inline-en">&bull; ${e}</span>`;
}

function biStack(en, zh) {
  const e = escapeHtml(en || '');
  const z = escapeHtml(zh || '');
  if (!z) return e;
  if (!e || z === e) return z;
  return `<span class="bi-zh">${z}</span><span class="bi-en">${e}</span>`;
}

function biTime(timeStr) {
  const t = timeStr || '';
  const zhT = getZh().times?.[t];
  return zhT && zhT !== t ? `${zhT} ${t}` : t;
}

function formatBilingualDate(day, style = 'short') {
  if (!day) return '';
  const zh = getZh();
  const dayZh = zh.days?.[day.id];
  const wkZh = dayZh?.weekday || '';
  const wkEn = day.weekday || '';
  const dateShort = day.dateShort || '';
  const [mAbbr, dNum] = dateShort.split(/\s+/);
  const mZh = zh.monthsShort?.[mAbbr];
  const dateZh = mZh && dNum ? `${mZh}${dNum}日` : dateShort;
  const dateCompact = dateShort.replace(/^Dec\s+/, '12/');

  if (style === 'ribbon') {
    return `${wkZh ? `${wkZh} ` : ''}${wkEn} ${dateCompact}`.trim();
  }
  if (style === 'dateOnly') {
    return dateZh && dateZh !== dateShort ? `${dateZh} ${dateShort}` : dateShort;
  }
  const wkCombined = wkZh && wkZh !== wkEn ? `${wkZh} ${wkEn}` : wkEn;
  const dateCombined = dateZh && dateZh !== dateShort ? `${dateZh} ${dateShort}` : dateShort;
  return `${wkCombined} • ${dateCombined}`;
}

function getWeatherIconSvg(code) {
  const base = 'class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  if (code === 0) {
    return `<svg ${base}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
  }
  if (code >= 1 && code <= 3) {
    return `<svg ${base}><path d="M17.5 19H9a5 5 0 1 1 .9-9.92 6 6 0 0 1 11.45 2.42A4 4 0 0 1 17.5 19z"/></svg>`;
  }
  if (code === 45 || code === 48) {
    return `<svg ${base}><path d="M4 14h16M6 18h12M3 10h18M7 6h10"/></svg>`;
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return `<svg ${base}><path d="M16 13v8M8 13v8M12 15v8M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>`;
  }
  if (code >= 95 && code <= 99) {
    return `<svg ${base}><path d="M19 16.9A5 5 0 0 0 18 7h-1.26a8 8 0 1 0-11.62 9"/><polyline points="13 11 9 17 15 17 11 23"/></svg>`;
  }
  return `<svg ${base}><path d="M17.5 19H9a5 5 0 1 1 .9-9.92 6 6 0 0 1 11.45 2.42A4 4 0 0 1 17.5 19z"/></svg>`;
}

function renderWeatherPillHtml(dayNum, variant = 'hero') {
  const w = weatherByDayNum[dayNum];
  if (!w) return '';
  const svg = getWeatherIconSvg(w.code);
  if (variant === 'ribbon') {
    return `<span class="weather-pill weather-pill--ribbon">${svg}<span>${w.max}&deg;</span></span>`;
  }
  const cls = variant === 'week' ? 'weather-pill weather-pill--week' : 'weather-pill';
  return `<span class="${cls}">${svg}<span>${w.min}&ndash;${w.max}&deg;C &middot; ${w.rain}%</span></span>`;
}

async function fetchTripWeather() {
  try {
    const cachedRaw = sessionStorage.getItem(WEATHER_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached && Number.isFinite(cached.ts) && (Date.now() - cached.ts) < WEATHER_TTL_MS && cached.byDay) {
        weatherByDayNum = cached.byDay;
        renderDayNavs();
        renderActiveDay();
        renderWeekBoard();
        return;
      }
    }
  } catch (_) {}

  try {
    const res = await fetch(WEATHER_BATCH_URL);
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data) ? data : [data];
    const next = {};

    state.days.forEach((day) => {
      const locIdx = WEATHER_LOC_INDEX[day.dayNum] ?? 0;
      const daily = list[locIdx]?.daily;
      if (!daily || !Array.isArray(daily.time)) return;
      const targetDate = `2026-12-${String(18 + day.dayNum).padStart(2, '0')}`;
      const idx = daily.time.indexOf(targetDate);
      if (idx === -1) return;

      const code = Number(daily.weather_code?.[idx]);
      const max = Math.round(Number(daily.temperature_2m_max?.[idx]));
      const min = Math.round(Number(daily.temperature_2m_min?.[idx]));
      const rain = Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0));
      if (!Number.isFinite(max) || !Number.isFinite(min)) return;

      next[day.dayNum] = {
        code: Number.isFinite(code) ? code : 0,
        min,
        max,
        rain: Number.isFinite(rain) ? rain : 0
      };
    });

    if (Object.keys(next).length === 0) return;
    weatherByDayNum = next;
    try {
      sessionStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ ts: Date.now(), byDay: next }));
    } catch (_) {}

    renderDayNavs();
    renderActiveDay();
    renderWeekBoard();
  } catch (_) {}
}

const CATEGORIES = {
  drive: {
    label: 'Drive & Transit',
    cls: 'cat-badge--drive',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14v-5l-2-5H7l-2 5v5z"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/></svg>'
  },
  stay: {
    label: 'Hotel & Logistics',
    cls: 'cat-badge--stay',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>'
  },
  market: {
    label: 'Market & Shop',
    cls: 'cat-badge--market',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>'
  },
  sightseeing: {
    label: 'Sightseeing',
    cls: 'cat-badge--sightseeing',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>'
  },
  wildlife: {
    label: 'Wildlife & Nature',
    cls: 'cat-badge--wildlife',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>'
  },
  food: {
    label: 'Food & Dining',
    cls: 'cat-badge--food',
    icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7"/></svg>'
  }
};

/**
 * Fallback canonical dataset (mirrors data/itinerary.json so file:// also works)
 */
const EMBEDDED_DEFAULT = {
  version: 3,
  meta: {
    accommodation: {
      name: 'The Marker Apartments',
      address: '94 Stanley Street, West Melbourne VIC 3003',
      copyText: 'The Marker Apartments Melbourne, 94 Stanley Street, West Melbourne VIC 3003',
      hours: 'Check-in: 2:00 PM • Check-out: 10:00 AM',
      lat: -37.8091,
      lng: 144.9502
    },
    carRental: {
      name: 'MEL Airport Car Rental',
      location: 'Ground Floor, T123 Car Park (Avis, Budget, Europcar, Hertz, Redspot, SIXT).',
      requirements: 'Bring: UK driving licence (no IDP), passport & credit card.',
      lat: -37.6690,
      lng: 144.8410
    }
  },
  day6Options: [
    {
      title: 'Yarra Valley Wineries Day Trip',
      time: '10:30 AM – 4:00 PM',
      category: 'food',
      desc: 'Scenic ~1 hr drive to Yarra Valley for wine tastings and winery lunch (e.g., TarraWarra or Riverstone Estate).',
      tip: 'Pre-book winery lunch early—Christmas Eve hours are reduced.',
      map: 'Yarra Valley Wineries VIC'
    },
    {
      title: 'SEA LIFE Melbourne Aquarium',
      time: '10:30 AM – 1:00 PM',
      category: 'wildlife',
      desc: 'Explore underwater oceanariums, penguin playground, and interactive marine zones in the CBD.',
      tip: 'Check Christmas Eve closing time and pre-book online.',
      map: 'SEA LIFE Melbourne Aquarium'
    },
    {
      title: 'Luna Park Melbourne (St Kilda)',
      time: '11:00 AM – 2:30 PM',
      category: 'sightseeing',
      desc: 'Ride the historic Scenic Railway wooden roller coaster and classic carnival rides by the beach.',
      tip: 'Confirm Christmas Eve opening hours before heading down.',
      map: 'Luna Park Melbourne St Kilda'
    },
    {
      title: 'Relaxed CBD Shopping & Christmas Lights',
      time: '1:00 PM – 6:00 PM',
      category: 'market',
      desc: 'Browse Bourke Street Mall, Myer Christmas Windows, Federation Square, and festive laneway cafes.',
      tip: 'Many restaurants close early on Dec 24; reserve dinner ahead.',
      map: 'Bourke Street Mall Melbourne'
    }
  ],
  days: [
    {
      id: 'day-1',
      dayNum: 1,
      dateShort: 'Dec 19',
      weekday: 'Sat',
      fullDate: 'Saturday, Dec 19, 2026',
      title: 'Arrival, Car Pickup & Queen Victoria Market',
      subtitle: 'Touch down at MEL, settle in at The Marker Apartments, and explore the CBD.',
      driveSummary: '~30 min airport drive',
      items: [
        {
          id: 'd1-1',
          time: '10:00 AM – 11:30 AM',
          title: 'Land at MEL & Pick Up Rental Car',
          category: 'drive',
          desc: 'Clear customs at Melbourne Airport (MEL) and head to Ground Floor of T123 Car Park (on-site: Avis, Budget, Europcar, Hertz, Redspot, SIXT).',
          tip: 'Bring your valid UK driving licence (no IDP needed), passport, and credit card in the driver’s name.',
          map: 'Melbourne Airport T123 Car Park',
          done: false
        },
        {
          id: 'd1-2',
          time: '11:30 AM – 12:00 PM',
          title: 'Drive to The Marker Apartments & Drop Bags',
          category: 'stay',
          desc: 'Drive ~30 min to 94 Stanley Street, West Melbourne. Park and drop bags (early arrival requested; standard check-in from 2:00 PM).',
          tip: 'Confirm car parking access with reception on arrival.',
          map: 'The Marker Apartments Melbourne 94 Stanley Street',
          done: false
        },
        {
          id: 'd1-3',
          time: '12:00 PM – 3:00 PM',
          title: 'Queen Victoria Market Lunch & Browsing',
          category: 'market',
          desc: 'Short walk from the apartment. Open 6:00 AM–3:00 PM with free entry—grab fresh market lunch, coffee, and local produce.',
          tip: 'Market closes promptly at 3:00 PM on Saturdays.',
          map: 'Queen Victoria Market Melbourne',
          done: false
        },
        {
          id: 'd1-4',
          time: 'Afternoon',
          title: 'Check-In & Melbourne CBD Arcades / Laneways',
          category: 'sightseeing',
          desc: 'Settle into your 1 Bedroom Premier Apartment, then stroll through Royal Arcade, Block Arcade, and Hosier Lane.',
          tip: '',
          map: 'Block Arcade Melbourne',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: 'American Doughnut Kitchen', area: 'Queen St • QVM', mustTry: 'Hot Jam Donuts (molten raspberry plum jam)', note: 'Iconic vintage van outside the market; eaten piping hot.', map: 'American Doughnut Kitchen Queen Victoria Market' },
          { name: 'The Borek Shop', area: 'Dairy Produce Hall • QVM', mustTry: 'Cheese & Spinach Börek', note: 'Flaky, crisp Turkish pastry baked fresh all morning.', map: 'The Borek Shop Queen Victoria Market' },
          { name: 'Bratwurst Shop & Co', area: 'Dairy Produce Hall • QVM', mustTry: 'Traditional Bratwurst Roll with Sauerkraut', note: 'Grilled to order with spicy mustard and fried onions.', map: 'Bratwurst Shop Queen Victoria Market' }
        ],
        dinner: [
          { name: 'Tipo 00', area: 'Little Bourke St • CBD', mustTry: 'Tagliolini al Nero (squid ink pasta) & Tipomisù', note: 'Celebrated Melbourne pasta bar; book ahead or try bar seating.', map: 'Tipo 00 Melbourne' },
          { name: 'Chin Chin', area: 'Flinders Lane • CBD', mustTry: 'Kingfish Sashimi & Caramelised Sticky Pork', note: 'Lively Southeast Asian diner right in the laneway precinct.', map: 'Chin Chin Melbourne' },
          { name: "Pellegrini's Espresso Bar", area: 'Bourke St • CBD', mustTry: 'Spaghetti Bolognese & House Watermelon Granita', note: '1954 Melbourne heritage icon; casual, quick, and nostalgic.', map: "Pellegrini's Espresso Bar Melbourne" }
        ]
      }
    },
    {
      id: 'day-2',
      dayNum: 2,
      dateShort: 'Dec 20',
      weekday: 'Sun',
      fullDate: 'Sunday, Dec 20, 2026',
      title: 'Sunday Market, Albert Park & St Kilda',
      subtitle: 'Bayside market morning, lakeside stroll, Southbank culture, and pier sunset.',
      driveSummary: 'Short city/bayside drives',
      items: [
        {
          id: 'd2-1',
          time: '10:00 AM – 12:30 PM',
          title: 'St Kilda Esplanade Market',
          category: 'market',
          desc: 'Browse local art, handmade crafts, and stalls along the scenic bayside esplanade (Sundays 10:00 AM–4:00 PM).',
          tip: 'Great spot for brunch nearby on Acland Street.',
          map: 'St Kilda Esplanade Market',
          done: false
        },
        {
          id: 'd2-2',
          time: '1:30 PM – 4:30 PM',
          title: 'Albert Park Lake & Southbank Cultural Precinct',
          category: 'sightseeing',
          desc: 'Take a relaxing stroll around Albert Park Lake (famous F1 circuit views), then head up to Southbank riverside promenade.',
          tip: '',
          map: 'Albert Park Lake Melbourne',
          done: false
        },
        {
          id: 'd2-3',
          time: 'Sunset / Evening',
          title: 'St Kilda Pier Sunset (& Little Penguins)',
          category: 'wildlife',
          desc: 'Catch golden-hour sunset views over Port Phillip Bay from St Kilda Pier.',
          tip: 'Optional: Book a free penguin viewing slot at penguins.org.au (opens Tuesdays at 10:00 AM AEDT for the following week).',
          map: 'St Kilda Pier Melbourne',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: 'Radio Mexico', area: 'Carlisle St • St Kilda', mustTry: 'Baja Beer-Battered Fish Tacos & House Guacamole', note: 'Vibrant cantina steps from the Sunday market and Acland St.', map: 'Radio Mexico St Kilda' },
          { name: 'Stokehouse', area: 'St Kilda Foreshore', mustTry: 'Saltbush & Vinegar Potato Cake + Local Grilled Fish', note: 'Floor-to-ceiling Port Phillip Bay views right on the sand.', map: 'Stokehouse St Kilda' },
          { name: 'Monarch Cakes', area: 'Acland St • St Kilda', mustTry: 'Baked Polish Cheesecake & Plum Kugelhopf', note: 'Historic European cake shop open since 1934 for sweet treats.', map: 'Monarch Cakes St Kilda' }
        ],
        dinner: [
          { name: 'Cicciolina', area: 'Acland St • St Kilda', mustTry: 'Handmade Squid Ink Linguine & Blackboard Pasta', note: 'Classic cosy Italian institution right near St Kilda Pier.', map: 'Cicciolina St Kilda' },
          { name: 'Hotel Esplanade (Mya Tiger)', area: 'Upper Esplanade • St Kilda', mustTry: 'Roast Duck Pancakes & Crispy Skin Chicken', note: 'Upstairs Cantonese share-plates inside the iconic Espy.', map: 'Hotel Esplanade St Kilda' },
          { name: 'Yarra Botanica', area: 'Southbank Promenade', mustTry: 'Victorian Woodfired Sourdough Pizza & Grazing Board', note: 'Floating two-level river bar with skyline views.', map: 'Yarra Botanica Southbank' }
        ]
      }
    },
    {
      id: 'day-3',
      dayNum: 3,
      dateShort: 'Dec 21',
      weekday: 'Mon',
      fullDate: 'Monday, Dec 21, 2026',
      title: 'Parliament House & Werribee Open Range Zoo',
      subtitle: 'Historic civic stop in the morning followed by an open-range African safari.',
      driveSummary: '~35–40 min drive west',
      items: [
        {
          id: 'd3-1',
          time: '9:30 AM – 10:15 AM',
          title: 'Parliament House (Exterior & Grounds)',
          category: 'sightseeing',
          desc: 'Quick morning stop to admire the grand architecture and gardens on Spring Street (open Mon–Fri 8:30 AM–5:30 PM).',
          tip: 'Note: Free public interior tours have ended for 2026, so plan for a brief exterior/grounds visit.',
          map: 'Parliament House Melbourne',
          done: false
        },
        {
          id: 'd3-2',
          time: '11:00 AM – 4:30 PM',
          title: 'Werribee Open Range Zoo',
          category: 'wildlife',
          desc: 'Experience the safari bus tour across open savannah plains with rhinos, giraffes, zebras, and lions (open 9:00 AM–5:00 PM).',
          tip: 'Last entry is 3:30 PM. Pre-book tickets online at zoo.org.au.',
          map: 'Werribee Open Range Zoo',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: 'Shadowfax Wines', area: 'K Rd • Werribee Park (next to Zoo)', mustTry: 'Wood-Fired Sourdough Pizza & Burrata Share Plates', note: 'Stylish estate winery dining 2 minutes from the Zoo entrance.', map: 'Shadowfax Wines Werribee' },
          { name: 'Meerkat Bistro', area: 'Inside Werribee Open Range Zoo', mustTry: 'Chargrilled Aussie Beef Burger & Sweet Potato Fries', note: 'Easy mid-safari lunch overlooking the meerkat enclosure.', map: 'Werribee Open Range Zoo' },
          { name: 'Wolf on Watton', area: 'Watton St • Werribee', mustTry: 'Slow-Braised Lamb Shoulder & Crispy Polenta Chips', note: 'Modern Australian dining overlooking the Werribee River.', map: 'Wolf on Watton Werribee' }
        ],
        dinner: [
          { name: 'Amiconi Restaurant', area: 'Victoria St • North Melbourne', mustTry: 'Veal Saltimbocca & House-Made Fettuccine', note: 'Old-school neighbourhood Italian a 5-minute walk from The Marker.', map: 'Amiconi Restaurant North Melbourne' },
          { name: 'Don Tojo', area: 'Victoria St • North Melbourne', mustTry: 'Aburi Salmon Nigiri & Pork Belly Karaage', note: 'Cosy local Japanese izakaya right around the corner from Stanley St.', map: 'Don Tojo North Melbourne' },
          { name: 'The Town Hall Hotel', area: 'Errol St • North Melbourne', mustTry: 'Classic Aussie Chicken Parma & Cold Pint', note: 'Friendly corner pub on Errol Street, 6 minutes from the apartment.', map: 'Town Hall Hotel North Melbourne' }
        ]
      }
    },
    {
      id: 'day-4',
      dayNum: 4,
      dateShort: 'Dec 22',
      weekday: 'Tue',
      fullDate: 'Tuesday, Dec 22, 2026',
      title: 'Dandenong Ranges & Puffing Billy Railway',
      subtitle: 'Historic steam train through fern gullies and charming mountain villages.',
      driveSummary: '~47 min drive (52.4 km)',
      items: [
        {
          id: 'd4-1',
          time: 'Morning',
          title: 'Drive to Belgrave Station',
          category: 'drive',
          desc: 'Drive ~47 minutes (52.4 km) east from The Marker Apartments into the lush Dandenong Ranges.',
          tip: 'Arrive at least 60 minutes before your scheduled train departure for check-in and boarding.',
          map: 'Puffing Billy Railway Belgrave Station',
          done: false
        },
        {
          id: 'd4-2',
          time: 'Late Morning – Early Afternoon',
          title: 'Puffing Billy Historic Steam Train',
          category: 'sightseeing',
          desc: 'Ride Australia’s iconic century-old steam railway winding through towering mountain ash forests and over timber trestle bridges.',
          tip: 'Must pre-book online at puffingbillyrailway.org.au—Christmas week sells out fast!',
          map: 'Puffing Billy Railway Belgrave',
          done: false
        },
        {
          id: 'd4-3',
          time: 'Afternoon',
          title: 'Sassafras, Olinda & Alfred Nicholas Gardens',
          category: 'wildlife',
          desc: 'Explore charming mountain villages for boutique shops, scones & tea rooms, or wander the tranquil lakeside gardens.',
          tip: 'Cooler up in the hills—pack a light layer.',
          map: 'Alfred Nicholas Memorial Gardens',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: "Babaji's Kerala Kitchen", area: 'Main St • Belgrave', mustTry: 'Crispy Masala Dosa & Coconut Fish Curry', note: 'Acclaimed South Indian kitchen 2 minutes from Belgrave Station.', map: "Babaji's Kerala Kitchen Belgrave" },
          { name: "Miss Marple's Tearoom", area: 'Sassafras Village', mustTry: 'Devonshire Tea (Warm Scones, Jam & Cream)', note: 'Beloved Tudor-style mountain tearoom in Sassafras.', map: "Miss Marple's Tearoom Sassafras" },
          { name: 'Olinda Tea House', area: 'Olinda', mustTry: 'Three-Tier Botanical High Tea & Bento Lunch', note: 'Set on tranquil forest grounds near Alfred Nicholas Gardens.', map: 'Olinda Tea House' }
        ],
        dinner: [
          { name: 'Pig & Whistle Tavern', area: 'Olinda • Dandenong Ranges', mustTry: 'Traditional Steak & Ale Pie & Garden Deck Mains', note: 'Cosy English-style mountain pub tucked beneath tall gums.', map: 'Pig & Whistle Tavern Olinda' },
          { name: 'House of Fras', area: 'Sassafras', mustTry: 'Seasonal Victorian Lamb & Wood-Roasted Cauliflower', note: 'Refined modern Australian dinner in the hills before driving back.', map: 'House of Fras Sassafras' },
          { name: 'MoVida', area: 'Hosier Lane • CBD (back in town)', mustTry: 'Anchoa on Crouton with Smoked Tomato Sorbet & Beef Cheek', note: 'Iconic Melbourne Spanish tapas if dining back in the city.', map: 'MoVida Hosier Lane Melbourne' }
        ]
      }
    },
    {
      id: 'day-5',
      dayNum: 5,
      dateShort: 'Dec 23',
      weekday: 'Wed',
      fullDate: 'Wednesday, Dec 23, 2026',
      title: 'Phillip Island (Full Day Adventure)',
      subtitle: 'Coastal cliffs, treetop koalas, sunset at The Nobbies, and the Penguin Parade.',
      driveSummary: '~1h 45m–2h each way',
      items: [
        {
          id: 'd5-1',
          time: '10:00 AM – 11:45 AM',
          title: 'Depart Melbourne for Phillip Island',
          category: 'drive',
          desc: 'Head south from The Marker Apartments across the bridge to Phillip Island (~1 hr 45 min–2 hrs).',
          tip: 'Pack warm windproof jackets in the car for the evening Penguin Parade.',
          map: 'Phillip Island VIC',
          done: false
        },
        {
          id: 'd5-2',
          time: '12:00 PM – 1:15 PM',
          title: 'Lunch in San Remo or Cowes',
          category: 'food',
          desc: 'Stop for fresh seafood or casual café lunch in San Remo (just before the bridge) or in Cowes.',
          tip: '',
          map: 'Cowes Phillip Island',
          done: false
        },
        {
          id: 'd5-3',
          time: '1:30 PM – 3:00 PM',
          title: 'Koala Conservation Reserve',
          category: 'wildlife',
          desc: 'Stroll the elevated treetop boardwalks to spot wild koalas up close in natural bushland (open until 5:00 PM).',
          tip: 'Consider a 3 Parks Pass on penguins.org.au if combining with Churchill Island & Penguin Parade.',
          map: 'Koala Conservation Reserve Phillip Island',
          done: false
        },
        {
          id: 'd5-4',
          time: '3:15 PM – 4:30 PM',
          title: 'Churchill Island or Cape Woolamai (Optional)',
          category: 'sightseeing',
          desc: 'Visit Churchill Island Heritage Farm (last entry 4:00 PM) or enjoy dramatic coastal views at Cape Woolamai.',
          tip: '',
          map: 'Churchill Island Heritage Farm',
          done: false
        },
        {
          id: 'd5-5',
          time: '5:00 PM – 6:15 PM',
          title: 'Early Dinner in Cowes',
          category: 'food',
          desc: 'Eat early in town before heading out to the western tip of the island.',
          tip: 'Recommended—dinner spots get busy and The Nobbies café is closed.',
          map: 'Thompson Avenue Cowes',
          done: false
        },
        {
          id: 'd5-6',
          time: '6:30 PM – 7:15 PM',
          title: 'The Nobbies & Seal Rocks Boardwalks',
          category: 'sightseeing',
          desc: 'Walk the free coastal boardwalks for dramatic sunset cliff views and Seal Rocks lookout.',
          tip: 'Note: The Nobbies Centre building and toilets are closed.',
          map: 'The Nobbies Phillip Island',
          done: false
        },
        {
          id: 'd5-7',
          time: '7:30 PM – 9:45 PM',
          title: 'Phillip Island Penguin Parade',
          category: 'wildlife',
          desc: 'Arrive by 7:30 PM to get good seating before little penguins waddle ashore around 8:30–8:45 PM.',
          tip: 'Pre-book tickets at penguins.org.au. Bring a warm windproof jacket—it gets chilly by the ocean!',
          map: 'Phillip Island Penguin Parade',
          done: false
        },
        {
          id: 'd5-8',
          time: '9:45 PM – 11:45 PM',
          title: 'Drive Back to Melbourne',
          category: 'drive',
          desc: 'Allow ~2 hours with post-parade exit traffic back to The Marker Apartments.',
          tip: 'Drive carefully and watch for wildlife on island roads after dark.',
          map: 'The Marker Apartments Melbourne',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: "San Remo Fisherman's Co-Op", area: 'San Remo Pier (before bridge)', mustTry: 'Fresh-Caught Flake & Chips + Salt & Pepper Calamari', note: 'Straight off the trawlers; eat by the jetty at noon.', map: "San Remo Fisherman's Co-Op" },
          { name: 'The Waterboy Cafe', area: 'Chapel St • Cowes', mustTry: 'Smashed Avo with Whipped Feta & Crispy Halloumi Bowl', note: 'Island favourite for specialty coffee and fresh coastal brunch.', map: 'The Waterboy Cafe Cowes' },
          { name: 'Saltwater Phillip Island', area: 'Newhaven Pier', mustTry: 'Bass Strait Seafood Chowder & Grilled Snapper', note: '270-degree water views right across the San Remo bridge.', map: 'Saltwater Phillip Island Newhaven' }
        ],
        dinner: [
          { name: 'Beach HQ', area: 'The Esplanade • Cowes', mustTry: 'Chargrilled Porterhouse & Crispy Skin Barramundi', note: 'Overlooks Cowes pier; ideal for a 5:00 PM early seating.', map: 'Beach HQ Cowes' },
          { name: 'Rusty Water Brewery', area: 'Phillip Island Rd • Cowes', mustTry: 'Beer-Battered Fish & Chips + Slow-Cooked Pork Ribs', note: 'Local craft micro-brewery on the route out toward The Nobbies.', map: 'Rusty Water Brewery Phillip Island' },
          { name: "Pino's Trattoria", area: 'Thompson Ave • Cowes', mustTry: 'Wood-Fired Capricciosa Pizza & Garlic Prawn Pasta', note: 'Fast, family-friendly Italian right on Cowes main strip.', map: "Pino's Trattoria Cowes" }
        ]
      }
    },
    {
      id: 'day-6',
      dayNum: 6,
      dateShort: 'Dec 24',
      weekday: 'Thu',
      fullDate: 'Thursday, Dec 24, 2026 (Christmas Eve)',
      title: 'Flexible Christmas Eve Day',
      subtitle: 'Keep it relaxed or pick one of the ideas below to lock in your plan.',
      driveSummary: 'Flexible / Optional',
      items: [
        {
          id: 'd6-1',
          time: 'Flexible',
          title: 'Open Christmas Eve Slot (Pick an Option Above)',
          category: 'sightseeing',
          desc: 'Choose between Yarra Valley wineries (~1 hr drive), SEA LIFE Melbourne Aquarium, Luna Park (St Kilda), or relaxed CBD shopping.',
          tip: 'Christmas Eve alert: Many shops, attractions, and restaurants close early—pre-book lunch or dinner if dining out.',
          map: 'Melbourne CBD',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: 'TarraWarra Estate', area: 'Yarra Glen • Yarra Valley', mustTry: 'Estate Pinot Noir Flight & Wood-Roasted Duck Breast', note: 'Architectural hillside cellar door (~1 hr drive from CBD).', map: 'TarraWarra Estate Yarra Valley' },
          { name: 'Hardware Société', area: 'Katherine Place • CBD', mustTry: 'Baked Eggs with Chorizo & Brioche French Toast', note: 'Signature Melbourne laneway brunch; arrive early on Dec 24.', map: 'Hardware Societe Katherine Place Melbourne' },
          { name: 'Lune Croissanterie', area: 'Russell St • CBD', mustTry: 'Twice-Baked Almond Croissant & Kouign-Amann', note: 'World-famous laminated pastries; grab & go before shopping.', map: 'Lune Croissanterie Melbourne CBD' }
        ],
        dinner: [
          { name: 'Rockpool Bar & Grill', area: 'Crown • Southbank', mustTry: 'Woodfired Dry-Aged Rib-Eye & Wagyu Fat Potatoes', note: 'Reliable Christmas Eve open hours inside Crown; book early.', map: 'Rockpool Bar & Grill Melbourne' },
          { name: 'Spice Temple', area: 'Crown • Southbank', mustTry: 'Yu Xiang Fried Eggplant & Spicy Numbed Wontons', note: 'Moody, bold regional Chinese dining open over the holidays.', map: 'Spice Temple Melbourne' },
          { name: 'Cumulus Inc.', area: 'Flinders Lane • CBD', mustTry: 'Slow-Roasted Lamb Shoulder & Tuna Tartare', note: 'Quintessential Flinders Lane dining room; check Dec 24 closing.', map: 'Cumulus Inc Melbourne' }
        ]
      }
    },
    {
      id: 'day-7',
      dayNum: 7,
      dateShort: 'Dec 25',
      weekday: 'Fri',
      fullDate: 'Friday, Dec 25, 2026 (Christmas Day)',
      title: 'Check-Out & Departure',
      subtitle: 'Wrap up your Melbourne trip and return the rental car at MEL Airport.',
      driveSummary: '~30 min airport drive',
      items: [
        {
          id: 'd7-1',
          time: 'Before 10:00 AM',
          title: 'Check Out of The Marker Apartments',
          category: 'stay',
          desc: 'Pack up, double-check passports & chargers, and check out before 10:00 AM.',
          tip: 'Refuel the rental car before returning (check fuel station hours on Christmas morning).',
          map: 'The Marker Apartments Melbourne',
          done: false
        },
        {
          id: 'd7-2',
          time: 'Morning',
          title: 'Return Rental Car & Depart MEL Airport',
          category: 'drive',
          desc: 'Drive ~30 min to Melbourne Airport (MEL), drop off the rental car at T123 Car Park, and head to your departure terminal.',
          tip: 'Safe travels home and Merry Christmas!',
          map: 'Melbourne Airport MEL',
          done: false
        }
      ],
      dining: {
        lunch: [
          { name: 'Crown Riverwalk Cafés', area: 'Southbank (Open Christmas Day)', mustTry: 'Barista Flat White, Dim Sum & Woodfired Sandwiches', note: 'One of the few precincts guaranteed open on Christmas morning.', map: 'Crown Melbourne Southbank' },
          { name: 'Brunetti Classico', area: 'Flinders Lane • CBD', mustTry: 'Artisanal Pistachio Cannoli & Traditional Panettone', note: 'Confirm holiday hours on Dec 24; ideal for a sweet farewell.', map: 'Brunetti Classico Flinders Lane' },
          { name: 'QVM Day-Before Picnic Prep', area: 'The Marker Apartments (bought Dec 24)', mustTry: 'Fresh Croissants, Summer Stone Fruit & Cold Brew', note: 'Most Stanley St cafés close Dec 25—stock up the day before.', map: 'The Marker Apartments Melbourne' }
        ],
        dinner: [
          { name: 'MoVida Aqui / Urban Providore', area: 'MEL Airport • Terminal 2', mustTry: 'Spanish Tapas Bocadillos & Jamón Ibérico Plate', note: 'Airside international terminal spot for a proper final meal.', map: 'Melbourne Airport Terminal 2' },
          { name: 'Two Johns Taphouse', area: 'MEL Airport • Terminal 2/3', mustTry: 'Aussie Angus Beef Burger & Victorian Pale Ale', note: 'Relaxed pub-style dining open Christmas Day inside MEL.', map: 'Two Johns Taphouse Melbourne Airport' },
          { name: 'Axil Coffee Roasters', area: 'MEL Airport • Terminal 2', mustTry: 'Melbourne Flat White & Warm Chicken Avocado Toastie', note: 'One last specialty Melbourne coffee before boarding.', map: 'Axil Coffee Roasters Melbourne Airport' }
        ]
      }
    }
  ],
  checklist: [
    { id: 'c1', text: 'Airport Car Rental (MEL T123 Car Park)', note: 'Day 1 pickup, Day 7 return', link: '', done: false },
    { id: 'c2', text: 'Werribee Open Range Zoo Tickets', note: 'Day 3 • Pre-book online', link: 'https://www.zoo.org.au/werribee', done: false },
    { id: 'c3', text: 'Puffing Billy Railway Tickets', note: 'Day 4 • Books out fast pre-Christmas', link: 'https://puffingbillyrailway.org.au', done: false },
    { id: 'c4', text: 'Phillip Island Penguin Parade / 3 Parks Pass', note: 'Day 5 • General or upgraded viewing', link: 'https://www.penguins.org.au', done: false },
    { id: 'c5', text: 'St Kilda Pier Little Penguins (Optional)', note: 'Day 2 • Free slot opens Tue 10 AM AEDT', link: 'https://www.penguins.org.au', done: false },
    { id: 'c6', text: 'Christmas Eve Dining / Activity Booking', note: 'Day 6 • Early holiday closures', link: '', done: false }
  ]
};

let canonicalData = structuredClone(EMBEDDED_DEFAULT);
let state = loadLocalState();
let pendingSharedPayload = null;
let pendingRemotePayload = null;
let toastTimer = null;

/* ==================== COORDINATES & LEAFLET MAPS ==================== */
const COORD_LOOKUP = {
  'Melbourne Airport T123 Car Park': { lat: -37.6690, lng: 144.8410 },
  'Melbourne Airport MEL': { lat: -37.6690, lng: 144.8410 },
  'The Marker Apartments Melbourne 94 Stanley Street': { lat: -37.8091, lng: 144.9502 },
  'The Marker Apartments Melbourne': { lat: -37.8091, lng: 144.9502 },
  'Queen Victoria Market Melbourne': { lat: -37.8076, lng: 144.9568 },
  'Block Arcade Melbourne': { lat: -37.8156, lng: 144.9646 },
  'St Kilda Esplanade Market': { lat: -37.8669, lng: 144.9746 },
  'Albert Park Lake Melbourne': { lat: -37.8467, lng: 144.9702 },
  'St Kilda Pier Melbourne': { lat: -37.8648, lng: 144.9658 },
  'Parliament House Melbourne': { lat: -37.8110, lng: 144.9738 },
  'Werribee Open Range Zoo': { lat: -37.9219, lng: 144.6645 },
  'Puffing Billy Railway Belgrave Station': { lat: -37.9096, lng: 145.3547 },
  'Puffing Billy Railway Belgrave': { lat: -37.9096, lng: 145.3547 },
  'Alfred Nicholas Memorial Gardens': { lat: -37.8825, lng: 145.3542 },
  'Phillip Island VIC': { lat: -38.5180, lng: 145.3600 },
  'Cowes Phillip Island': { lat: -38.4496, lng: 145.2398 },
  'Koala Conservation Reserve Phillip Island': { lat: -38.4806, lng: 145.2636 },
  'Churchill Island Heritage Farm': { lat: -38.5008, lng: 145.3372 },
  'Thompson Avenue Cowes': { lat: -38.4493, lng: 145.2402 },
  'The Nobbies Phillip Island': { lat: -38.5204, lng: 145.1157 },
  'Phillip Island Penguin Parade': { lat: -38.5105, lng: 145.1489 },
  'Melbourne CBD': { lat: -37.8136, lng: 144.9655 },
  'Yarra Valley Wineries VIC': { lat: -37.6696, lng: 145.4426 },
  'SEA LIFE Melbourne Aquarium': { lat: -37.8206, lng: 144.9584 },
  'Luna Park Melbourne St Kilda': { lat: -37.8677, lng: 144.9769 },
  'Bourke Street Mall Melbourne': { lat: -37.8136, lng: 144.9655 },
  'American Doughnut Kitchen Queen Victoria Market': { lat: -37.8078, lng: 144.9574 },
  'The Borek Shop Queen Victoria Market': { lat: -37.8071, lng: 144.9562 },
  'Bratwurst Shop Queen Victoria Market': { lat: -37.8073, lng: 144.9565 },
  'Tipo 00 Melbourne': { lat: -37.8135, lng: 144.9619 },
  'Chin Chin Melbourne': { lat: -37.8156, lng: 144.9704 },
  "Pellegrini's Espresso Bar Melbourne": { lat: -37.8119, lng: 144.9706 },
  'Radio Mexico St Kilda': { lat: -37.8683, lng: 144.9806 },
  'Stokehouse St Kilda': { lat: -37.8677, lng: 144.9736 },
  'Monarch Cakes St Kilda': { lat: -37.8682, lng: 144.9793 },
  'Cicciolina St Kilda': { lat: -37.8685, lng: 144.9798 },
  'Hotel Esplanade St Kilda': { lat: -37.8642, lng: 144.9740 },
  'Yarra Botanica Southbank': { lat: -37.8204, lng: 144.9628 },
  'Shadowfax Wines Werribee': { lat: -37.9293, lng: 144.6695 },
  'Wolf on Watton Werribee': { lat: -37.9016, lng: 144.6612 },
  'Amiconi Restaurant North Melbourne': { lat: -37.8058, lng: 144.9482 },
  'Don Tojo North Melbourne': { lat: -37.8065, lng: 144.9532 },
  'Town Hall Hotel North Melbourne': { lat: -37.8047, lng: 144.9495 },
  "Babaji's Kerala Kitchen Belgrave": { lat: -37.9091, lng: 145.3556 },
  "Miss Marple's Tearoom Sassafras": { lat: -37.8669, lng: 145.3522 },
  'Olinda Tea House': { lat: -37.8548, lng: 145.3742 },
  'Pig & Whistle Tavern Olinda': { lat: -37.8576, lng: 145.3679 },
  'House of Fras Sassafras': { lat: -37.8673, lng: 145.3531 },
  'MoVida Hosier Lane Melbourne': { lat: -37.8166, lng: 144.9691 },
  "San Remo Fisherman's Co-Op": { lat: -38.5194, lng: 145.3688 },
  'The Waterboy Cafe Cowes': { lat: -38.4508, lng: 145.2385 },
  'Saltwater Phillip Island Newhaven': { lat: -38.5166, lng: 145.3596 },
  'Beach HQ Cowes': { lat: -38.4487, lng: 145.2409 },
  'Rusty Water Brewery Phillip Island': { lat: -38.4731, lng: 145.2435 },
  "Pino's Trattoria Cowes": { lat: -38.4493, lng: 145.2402 },
  'TarraWarra Estate Yarra Valley': { lat: -37.6696, lng: 145.4426 },
  'Hardware Societe Katherine Place Melbourne': { lat: -37.8172, lng: 144.9558 },
  'Lune Croissanterie Melbourne CBD': { lat: -37.8124, lng: 144.9672 },
  'Rockpool Bar & Grill Melbourne': { lat: -37.8226, lng: 144.9586 },
  'Spice Temple Melbourne': { lat: -37.8223, lng: 144.9594 },
  'Cumulus Inc Melbourne': { lat: -37.8149, lng: 144.9731 },
  'Crown Melbourne Southbank': { lat: -37.8232, lng: 144.9581 },
  'Brunetti Classico Flinders Lane': { lat: -37.8175, lng: 144.9609 },
  'Melbourne Airport Terminal 2': { lat: -37.6695, lng: 144.8420 },
  'Two Johns Taphouse Melbourne Airport': { lat: -37.6698, lng: 144.8426 },
  'Axil Coffee Roasters Melbourne Airport': { lat: -37.6692, lng: 144.8414 }
};

let dayMapInstance = null;
let dayMapLayer = null;
let dayRouteLayer = null;
let weekMapInstance = null;
let weekMapLayer = null;
let weekRouteLayer = null;
let dayRouteRequestId = 0;
let weekRouteRequestId = 0;
let stopMarkersById = new Map();
let diningMarkersByKey = new Map();
let mapCollapsed = (() => {
  try { return localStorage.getItem('melbourne_map_collapsed') === '1'; } catch (_) { return false; }
})();

const routeCache = new Map();

function formatDriveDuration(totalMinutes) {
  const mins = Math.max(1, Math.round(totalMinutes));
  const ui = getZh().ui || {};
  if (mins < 60) {
    return {
      zh: interpolateLabel(ui.durMin || '{m} 分鐘', { m: mins }),
      en: `${mins} min`
    };
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) {
    return {
      zh: interpolateLabel(ui.durHour || '{h} 小時', { h }),
      en: `${h}h`
    };
  }
  return {
    zh: interpolateLabel(ui.durHourMin || '{h} 小時 {m} 分', { h, m }),
    en: `${h}h ${m}m`
  };
}

function getHomeCoords() {
  const home = getActiveMeta().accommodation;
  return {
    lat: home.lat ?? -37.8091,
    lng: home.lng ?? 144.9502,
    name: home.name || 'The Marker Apartments'
  };
}

function isNearPoint(a, b) {
  return Math.abs(a.lat - b.lat) < 0.006 && Math.abs(a.lng - b.lng) < 0.006;
}

function getDayRouteWaypoints(day, dayIdx) {
  const home = getHomeCoords();
  const airport = { lat: -37.6690, lng: 144.8410 };
  const mappedStops = day.items
    .map((item, idx) => ({ item, idx, coords: resolveStopCoords(item, dayIdx) }))
    .filter((entry) => entry.coords !== null);

  const rawPoints = [];
  if (mappedStops.length > 0) {
    const first = mappedStops[0].coords;
    if (!isNearPoint(first, home) && !isNearPoint(first, airport)) {
      rawPoints.push({ lat: home.lat, lng: home.lng, stopId: null });
    }
  }
  mappedStops.forEach(({ item, coords }) => {
    rawPoints.push({ lat: coords.lat, lng: coords.lng, stopId: item.id });
  });

  // Deduplicate consecutive identical coordinates while tracking stopId->leg mapping
  const waypoints = [];
  const legStopTargets = [];
  rawPoints.forEach((pt) => {
    const prev = waypoints[waypoints.length - 1];
    if (prev && Math.abs(prev.lat - pt.lat) < 0.0002 && Math.abs(prev.lng - pt.lng) < 0.0002) {
      if (pt.stopId) legStopTargets[legStopTargets.length - 1] = pt.stopId;
      return;
    }
    waypoints.push({ lat: pt.lat, lng: pt.lng });
    legStopTargets.push(pt.stopId);
  });

  return { mappedStops, waypoints, legStopTargets };
}

async function fetchDrivingRoute(waypoints) {
  if (!waypoints || waypoints.length < 2) return null;
  const key = waypoints.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';');
  if (routeCache.has(key)) return routeCache.get(key);

  try {
    const cachedRaw = sessionStorage.getItem(`osrm_${key}`);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw);
      routeCache.set(key, parsed);
      return parsed;
    }
  } catch (_) {}

  const coordStr = waypoints.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route?.geometry?.coordinates?.length) return null;

  const result = {
    coords: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: Math.round((route.distance / 1000) * 10) / 10,
    durationMin: Math.round(route.duration / 60),
    legs: (route.legs || []).map((leg) => ({
      distanceKm: Math.round((leg.distance / 1000) * 10) / 10,
      durationMin: Math.round(leg.duration / 60)
    }))
  };

  routeCache.set(key, result);
  try {
    sessionStorage.setItem(`osrm_${key}`, JSON.stringify(result));
  } catch (_) {}
  return result;
}

function drawRoadPolyline(layerGroup, latLngs, color, isPreview = false) {
  if (!latLngs || latLngs.length < 2) return;
  if (isPreview) {
    window.L.polyline(latLngs, {
      color,
      weight: 3,
      opacity: 0.55,
      dashArray: '6 8'
    }).addTo(layerGroup);
    return;
  }
  window.L.polyline(latLngs, {
    color: '#faf6ee',
    weight: 7,
    opacity: 0.85,
    lineCap: 'round',
    lineJoin: 'round'
  }).addTo(layerGroup);
  window.L.polyline(latLngs, {
    color,
    weight: 4,
    opacity: 0.92,
    lineCap: 'round',
    lineJoin: 'round'
  }).addTo(layerGroup);
}

function resolveStopCoords(item, dayIdx) {
  if (item && Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
    return { lat: item.lat, lng: item.lng };
  }
  const canonicalStop = canonicalData.days?.[dayIdx]?.items?.find((s) => s.id === item?.id);
  if (canonicalStop && Number.isFinite(canonicalStop.lat) && Number.isFinite(canonicalStop.lng)) {
    return { lat: canonicalStop.lat, lng: canonicalStop.lng };
  }
  if (item?.map && COORD_LOOKUP[item.map]) {
    return COORD_LOOKUP[item.map];
  }
  return null;
}

function resolveDiningCoords(spot, dayIdx, mealKey, spotIdx) {
  if (spot && Number.isFinite(spot.lat) && Number.isFinite(spot.lng)) {
    return { lat: spot.lat, lng: spot.lng };
  }
  const canonicalSpot = canonicalData.days?.[dayIdx]?.dining?.[mealKey]?.[spotIdx];
  if (canonicalSpot && Number.isFinite(canonicalSpot.lat) && Number.isFinite(canonicalSpot.lng)) {
    return { lat: canonicalSpot.lat, lng: canonicalSpot.lng };
  }
  if (spot?.map && COORD_LOOKUP[spot.map]) {
    return COORD_LOOKUP[spot.map];
  }
  return null;
}

function buildGoogleRouteUrl(day, dayIdx) {
  const { waypoints } = getDayRouteWaypoints(day, dayIdx);
  const pts = waypoints.length > 0
    ? waypoints.map((w) => `${w.lat},${w.lng}`)
    : day.items.map((item) => item.map || '').filter(Boolean);

  if (pts.length === 0) {
    return 'https://www.google.com/maps/search/?api=1&query=Melbourne+VIC';
  }
  if (pts.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pts[0])}`;
  }
  const origin = encodeURIComponent(pts[0]);
  const destination = encodeURIComponent(pts[pts.length - 1]);
  const via = pts.slice(1, -1).map((p) => encodeURIComponent(p)).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}${via ? `&waypoints=${via}` : ''}&travelmode=driving`;
}

function ensureLeafletMap(containerId, existingMap) {
  const container = document.getElementById(containerId);
  if (!container) return null;
  if (typeof window.L === 'undefined') {
    container.innerHTML = `<div class="map-fallback"><p>${escapeHtml(uiLabel('mapOffline', 'Interactive map tiles are offline right now. Use Drive Route above or Open in Maps on any stop.'))}</p></div>`;
    return null;
  }
  if (existingMap) return existingMap;

  const map = window.L.map(container, {
    scrollWheelZoom: false,
    attributionControl: true
  }).setView([-37.8136, 144.9631], 12);

  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  return map;
}

function createPinIcon(label, modifierClass) {
  return window.L.divIcon({
    className: '',
    html: `<div class="map-pin ${modifierClass || ''}">${escapeHtml(label)}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14]
  });
}

function renderDayMap() {
  const dayIdx = state.selectedDay;
  const day = state.days[dayIdx];
  if (!day) return;

  const titleEl = document.getElementById('day-map-title');
  const countEl = document.getElementById('day-map-count');
  const routeBtn = document.getElementById('btn-google-route');
  const bodyEl = document.getElementById('day-map-body');
  const toggleMapBtn = document.getElementById('btn-toggle-map');
  const foodToggleBtn = document.getElementById('btn-toggle-food-pins');

  const zh = getZh();
  const routeLabelEl = document.getElementById('lbl-google-route');
  const foodLabelEl = document.getElementById('lbl-food-pins');
  if (titleEl) titleEl.innerHTML = biInline(`Day ${day.dayNum} Route Map`, `第 ${day.dayNum} 日${zh.ui.routeMap || '路線圖'}`);
  if (routeBtn) {
    routeBtn.href = buildGoogleRouteUrl(day, dayIdx);
    routeBtn.title = uiLabel('driveRoute', 'Open driving route in Google Maps');
    if (routeLabelEl) routeLabelEl.textContent = uiLabel('routeBtn', 'Route');
  }
  if (foodToggleBtn) {
    foodToggleBtn.setAttribute('aria-pressed', String(state.showFoodPins));
    foodToggleBtn.title = state.showFoodPins ? uiLabel('hideFoodPins', 'Hide Food Pins') : uiLabel('showFoodPins', 'Show Food Pins');
    if (foodLabelEl) {
      foodLabelEl.textContent = state.showFoodPins ? uiLabel('hideFoodBtn', 'Hide Food') : uiLabel('foodBtn', 'Food');
    }
  }
  if (bodyEl && toggleMapBtn) {
    bodyEl.hidden = mapCollapsed;
    toggleMapBtn.setAttribute('aria-expanded', String(!mapCollapsed));
    toggleMapBtn.title = mapCollapsed ? uiLabel('showMap', 'Show Map') : uiLabel('hideMap', 'Hide Map');
    toggleMapBtn.setAttribute('aria-label', toggleMapBtn.title);
  }

  const { mappedStops, waypoints, legStopTargets } = getDayRouteWaypoints(day, dayIdx);

  if (countEl) {
    countEl.textContent = uiLabel('mappedStops', `${mappedStops.length} mapped ${mappedStops.length === 1 ? 'stop' : 'stops'}`, { n: mappedStops.length });
  }

  if (mapCollapsed || state.viewMode === 'week' || document.getElementById('side-panel-map')?.hidden) return;

  dayMapInstance = ensureLeafletMap('day-map', dayMapInstance);
  if (!dayMapInstance) return;

  if (!dayRouteLayer) {
    dayRouteLayer = window.L.layerGroup().addTo(dayMapInstance);
  }
  if (!dayMapLayer) {
    dayMapLayer = window.L.layerGroup().addTo(dayMapInstance);
  }
  dayRouteLayer.clearLayers();
  dayMapLayer.clearLayers();
  stopMarkersById.clear();
  diningMarkersByKey.clear();

  const boundsPts = [];

  // Base Camp: The Marker Apartments
  const home = getActiveMeta().accommodation;
  const homeLat = home.lat ?? -37.8091;
  const homeLng = home.lng ?? 144.9502;
  const homeMarker = window.L.marker([homeLat, homeLng], {
    icon: createPinIcon('H', 'map-pin--home'),
    zIndexOffset: -50
  }).addTo(dayMapLayer);
  homeMarker.bindPopup(`
    <div class="map-popup__kicker">${escapeHtml(uiLabel('baseCamp', 'BASE CAMP'))}</div>
    <div class="map-popup__title">${biInline(home.name, zh.meta.hotelName)}</div>
    <div class="map-popup__note">${escapeHtml(home.address)}</div>
    <div class="map-popup__actions">
      <a class="map-link" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(home.copyText)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiLabel('openInMaps', 'Open in Maps'))} &nearr;</a>
    </div>
  `);
  boundsPts.push([homeLat, homeLng]);

  // Draw dashed preview immediately while road geometry loads
  if (waypoints.length > 1) {
    drawRoadPolyline(
      dayRouteLayer,
      waypoints.map((w) => [w.lat, w.lng]),
      '#b54826',
      true
    );
  }

  const buildStopPopupHtml = (item, idx, coords, legInfo = null) => {
    const mapUrl = item.map
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.map)}`
      : `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`;
    const stopZh = zh.stops?.[item.id];
    const dur = legInfo ? formatDriveDuration(legInfo.durationMin) : null;
    const durText = dur ? `${dur.zh} (${dur.en})` : '';
    return `
      <div class="map-popup__kicker">${escapeHtml(uiLabel('stopPrefix', `Stop ${idx + 1}`, { n: idx + 1 }))} &bull; ${escapeHtml(biTime(item.time))}</div>
      <div class="map-popup__title">${biInline(item.title, stopZh?.title)}</div>
      ${legInfo ? `<div class="map-popup__leg">${escapeHtml(uiLabel('driveLeg', 'Drive leg'))}: ${legInfo.distanceKm} km &bull; ${escapeHtml(durText)}</div>` : ''}
      ${item.desc ? `<div class="map-popup__note">${biStack(item.desc, stopZh?.desc)}</div>` : ''}
      <div class="map-popup__actions">
        <a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiLabel('openInMaps', 'Open in Maps'))} &nearr;</a>
      </div>
    `;
  };

  // Stop markers
  mappedStops.forEach(({ item, idx, coords }) => {
    const marker = window.L.marker([coords.lat, coords.lng], {
      icon: createPinIcon(String(idx + 1), item.done ? 'map-pin--done' : ''),
      zIndexOffset: 100
    }).addTo(dayMapLayer);

    marker.bindPopup(buildStopPopupHtml(item, idx, coords));
    stopMarkersById.set(item.id, marker);
    boundsPts.push([coords.lat, coords.lng]);
  });

  // Optional Nearby Lunch & Dinner markers
  if (state.showFoodPins) {
    const dining = getDiningForDay(day, dayIdx);
    ['lunch', 'dinner'].forEach((mealKey) => {
      (dining[mealKey] || []).forEach((spot, spotIdx) => {
        const coords = resolveDiningCoords(spot, dayIdx, mealKey, spotIdx);
        if (!coords) return;
        const badge = mealKey === 'lunch' ? 'L' : 'D';
        const marker = window.L.marker([coords.lat, coords.lng], {
          icon: createPinIcon(badge, 'map-pin--food'),
          zIndexOffset: 60
        }).addTo(dayMapLayer);

        const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(spot.map || spot.name)}`;
        const spotZh = zh.dining?.[spot.name];
        const mealLabel = escapeHtml(biTime(mealKey === 'lunch' ? 'Lunch' : 'Dinner'));
        const popupEl = document.createElement('div');
        popupEl.innerHTML = `
          <div class="map-popup__kicker">${mealLabel} &bull; ${biInline(spot.area, spotZh?.area)}</div>
          <div class="map-popup__title">${escapeHtml(spot.name)}</div>
          <div class="map-popup__note"><strong>${escapeHtml(uiLabel('mustTry', 'Must try'))}:</strong> ${biInline(spot.mustTry, spotZh?.mustTry)}</div>
          <div class="map-popup__actions">
            <a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiLabel('openInMaps', 'Maps'))} &nearr;</a>
            <button type="button" class="text-btn js-popup-add-food">+ ${escapeHtml(uiLabel('addToDayN', `Add to Day ${day.dayNum}`, { n: day.dayNum }))}</button>
          </div>
        `;
        popupEl.querySelector('.js-popup-add-food')?.addEventListener('click', () => {
          addDiningToDay(dayIdx, mealKey, spotIdx);
          dayMapInstance?.closePopup();
        });
        marker.bindPopup(popupEl);
        diningMarkersByKey.set(`${mealKey}:${spotIdx}`, marker);
        boundsPts.push([coords.lat, coords.lng]);
      });
    });
  }

  dayMapInstance.invalidateSize();
  if (boundsPts.length === 1) {
    dayMapInstance.setView(boundsPts[0], 13);
  } else if (boundsPts.length > 1) {
    dayMapInstance.fitBounds(boundsPts, { padding: [36, 36], maxZoom: 14 });
  }

  // Fetch & render real road-following driving route
  if (waypoints.length > 1) {
    const reqId = ++dayRouteRequestId;
    if (countEl) {
      countEl.textContent = uiLabel('stopsLoadingRoad', `${mappedStops.length} stops • loading road route...`, { n: mappedStops.length });
    }
    fetchDrivingRoute(waypoints)
      .then((route) => {
        if (!route || reqId !== dayRouteRequestId || state.selectedDay !== dayIdx || mapCollapsed) return;
        dayRouteLayer.clearLayers();
        drawRoadPolyline(dayRouteLayer, route.coords, '#b54826', false);

        if (countEl) {
          const dur = formatDriveDuration(route.durationMin);
          const zhSum = interpolateLabel(zh.ui?.stopsRouteSummary || '{n} 站 • {km} km • {dur}車程', {
            n: mappedStops.length,
            km: route.distanceKm,
            dur: dur.zh
          });
          const enSum = `${mappedStops.length} ${mappedStops.length === 1 ? 'stop' : 'stops'} • ${route.distanceKm} km • ${dur.en} drive`;
          countEl.textContent = `${zhSum} • ${enSum}`;
        }

        // Attach per-leg distance & drive time to each stop marker popup
        route.legs.forEach((leg, legIdx) => {
          const targetStopId = legStopTargets[legIdx + 1];
          if (!targetStopId) return;
          const entry = mappedStops.find((s) => s.item.id === targetStopId);
          const marker = stopMarkersById.get(targetStopId);
          if (entry && marker) {
            marker.setPopupContent(buildStopPopupHtml(entry.item, entry.idx, entry.coords, leg));
          }
        });
      })
      .catch(() => {
        if (reqId === dayRouteRequestId && countEl) {
          countEl.textContent = uiLabel('mappedStops', `${mappedStops.length} mapped ${mappedStops.length === 1 ? 'stop' : 'stops'}`, { n: mappedStops.length });
        }
      });
  }
}

function renderWeekMap() {
  weekMapInstance = ensureLeafletMap('week-map', weekMapInstance);
  if (!weekMapInstance) return;
  if (!weekRouteLayer) {
    weekRouteLayer = window.L.layerGroup().addTo(weekMapInstance);
  }
  if (!weekMapLayer) {
    weekMapLayer = window.L.layerGroup().addTo(weekMapInstance);
  }
  weekRouteLayer.clearLayers();
  weekMapLayer.clearLayers();

  const dayColors = ['#b54826', '#2d6a4f', '#3b5998', '#8b5e34', '#9e2a2b', '#6d597a', '#355070'];
  const boundsPts = [];
  const previewLines = new Map();
  const routeJobs = [];

  state.days.forEach((day, dayIdx) => {
    const color = dayColors[dayIdx % dayColors.length];
    const { mappedStops, waypoints } = getDayRouteWaypoints(day, dayIdx);
    const pts = mappedStops.map((s) => [s.coords.lat, s.coords.lng]);
    pts.forEach((p) => boundsPts.push(p));

    if (waypoints.length > 1) {
      const preview = window.L.polyline(
        waypoints.map((w) => [w.lat, w.lng]),
        { color, weight: 2.5, opacity: 0.45, dashArray: '4 6' }
      ).addTo(weekRouteLayer);
      previewLines.set(dayIdx, preview);
      routeJobs.push({ dayIdx, color, waypoints });
    }

    if (pts.length > 0) {
      // Pick representative non-home point if available so all days don't stack on West Melbourne
      const rep = pts.find((p) => Math.abs(p[0] - (-37.8091)) > 0.004 || Math.abs(p[1] - 144.9502) > 0.004) || pts[0];
      const marker = window.L.marker(rep, {
        icon: window.L.divIcon({
          className: '',
          html: `<div class="map-pin" style="background:${color};">D${day.dayNum}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        })
      }).addTo(weekMapLayer);

      const dayZh = getZh().days?.[day.id];
      const popupEl = document.createElement('div');
      popupEl.innerHTML = `
        <div class="map-popup__kicker">${escapeHtml(uiLabel('dayPrefix', `Day ${day.dayNum}`, { n: day.dayNum }))} &bull; ${escapeHtml(formatBilingualDate(day, 'dateOnly'))}</div>
        <div class="map-popup__title">${biInline(day.title, dayZh?.title)}</div>
        <div class="map-popup__actions">
          <button type="button" class="text-btn js-jump-day">${escapeHtml(uiLabel('openDay', `Open Day ${day.dayNum}`))} &rarr;</button>
        </div>
      `;
      popupEl.querySelector('.js-jump-day')?.addEventListener('click', () => {
        selectDay(dayIdx, true);
      });
      marker.bindPopup(popupEl);
    }
  });

  weekMapInstance.invalidateSize();
  if (boundsPts.length > 0) {
    weekMapInstance.fitBounds(boundsPts, { padding: [36, 36], maxZoom: 12 });
  }

  const reqId = ++weekRouteRequestId;
  routeJobs.forEach(({ dayIdx, color, waypoints }) => {
    fetchDrivingRoute(waypoints)
      .then((route) => {
        if (!route || reqId !== weekRouteRequestId || state.viewMode !== 'week') return;
        const preview = previewLines.get(dayIdx);
        if (preview) weekRouteLayer.removeLayer(preview);
        window.L.polyline(route.coords, {
          color,
          weight: 3,
          opacity: 0.85,
          lineCap: 'round',
          lineJoin: 'round'
        }).addTo(weekRouteLayer);
      })
      .catch(() => {});
  });
}

function focusStopOnMap(stopId) {
  if (isDesktopCockpit()) {
    state.activeSideTab = 'map';
  } else {
    state.activeMainTab = 'map';
  }
  if (mapCollapsed) {
    mapCollapsed = false;
    try { localStorage.setItem('melbourne_map_collapsed', '0'); } catch (_) {}
  }
  saveState({ isNavigationOnly: true });
  renderCockpitTabs();
  renderDayMap();
  requestAnimationFrame(() => {
    const marker = stopMarkersById.get(stopId);
    if (!marker || !dayMapInstance) return;
    if (!isDesktopCockpit()) {
      document.getElementById('day-map-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    dayMapInstance.flyTo(marker.getLatLng(), Math.max(dayMapInstance.getZoom(), 14), { duration: 0.45 });
    setTimeout(() => marker.openPopup(), 250);
  });
}

function focusDiningOnMap(dayIdx, mealKey, spotIdx) {
  if (isDesktopCockpit()) {
    state.activeSideTab = 'map';
  } else {
    state.activeMainTab = 'map';
  }
  if (mapCollapsed) {
    mapCollapsed = false;
    try { localStorage.setItem('melbourne_map_collapsed', '0'); } catch (_) {}
  }
  if (!state.showFoodPins) {
    state.showFoodPins = true;
  }
  saveState({ isNavigationOnly: true });
  renderCockpitTabs();
  renderDayMap();
  requestAnimationFrame(() => {
    const marker = diningMarkersByKey.get(`${mealKey}:${spotIdx}`);
    if (!marker || !dayMapInstance) return;
    if (!isDesktopCockpit()) {
      document.getElementById('day-map-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    dayMapInstance.flyTo(marker.getLatLng(), Math.max(dayMapInstance.getZoom(), 14), { duration: 0.45 });
    setTimeout(() => marker.openPopup(), 250);
  });
}

async function geocodeAndAttachStop(dayIdx, itemId, query) {
  if (!query) return;
  if (COORD_LOOKUP[query]) {
    const item = state.days[dayIdx]?.items.find((i) => i.id === itemId);
    if (item) {
      item.lat = COORD_LOOKUP[query].lat;
      item.lng = COORD_LOOKUP[query].lng;
      saveState();
      renderAll();
    }
    return;
  }
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=au&viewbox=144.2,-38.6,145.9,-37.4&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return;
    const rows = await res.json();
    const hit = rows?.[0];
    if (!hit) return;
    const lat = Number(hit.lat);
    const lng = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const item = state.days[dayIdx]?.items.find((i) => i.id === itemId);
    if (item) {
      item.lat = lat;
      item.lng = lng;
      saveState();
      renderAll();
    }
  } catch (_) {}
}

function normalizeState(raw, fallbackVersion = EMBEDDED_DEFAULT.version || 1) {
  const days = Array.isArray(raw?.days) ? raw.days : structuredClone(EMBEDDED_DEFAULT.days);
  const checklist = Array.isArray(raw?.checklist) ? raw.checklist : structuredClone(EMBEDDED_DEFAULT.checklist);
  const maxDayIdx = Math.max(0, days.length - 1);
  const selectedDay = Number.isInteger(raw?.selectedDay)
    ? Math.max(0, Math.min(maxDayIdx, raw.selectedDay))
    : 0;
  return {
    baseVersion: Number.isFinite(raw?.baseVersion) ? raw.baseVersion : fallbackVersion,
    selectedDay,
    viewMode: raw?.viewMode === 'week' ? 'week' : 'day',
    activeMainTab: VALID_MAIN_TABS.includes(raw?.activeMainTab) ? raw.activeMainTab : 'schedule',
    activeSideTab: VALID_SIDE_TABS.includes(raw?.activeSideTab) ? raw.activeSideTab : 'map',
    showFoodPins: Boolean(raw?.showFoodPins),
    days,
    checklist
  };
}

function createStateFromCanonical(data) {
  return {
    baseVersion: data.version || 1,
    selectedDay: 0,
    viewMode: 'day',
    activeMainTab: 'schedule',
    activeSideTab: 'map',
    showFoodPins: false,
    days: structuredClone(data.days),
    checklist: structuredClone(data.checklist)
  };
}

function getShareableSnapshot(s) {
  const normalized = normalizeState(s);
  return {
    days: normalized.days,
    checklist: normalized.checklist,
    selectedDay: normalized.selectedDay,
    viewMode: normalized.viewMode,
    activeMainTab: normalized.activeMainTab,
    activeSideTab: normalized.activeSideTab,
    showFoodPins: normalized.showFoodPins
  };
}

function stableStringify(val) {
  if (val === undefined) return undefined;
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return '[' + val.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',') + ']';
  }
  const keys = Object.keys(val).sort();
  const parts = [];
  for (const k of keys) {
    if (val[k] === undefined) continue;
    parts.push(JSON.stringify(k) + ':' + stableStringify(val[k]));
  }
  return '{' + parts.join(',') + '}';
}

function snapshotsEqual(a, b) {
  return stableStringify(getShareableSnapshot(a)) === stableStringify(getShareableSnapshot(b));
}

function isDefaultState(s) {
  if (snapshotsEqual(s, createStateFromCanonical(EMBEDDED_DEFAULT))) return true;
  if (typeof canonicalData !== 'undefined' && canonicalData && snapshotsEqual(s, createStateFromCanonical(canonicalData))) {
    return true;
  }
  return false;
}

function isDirtyFromDefault(s) {
  return !isDefaultState(s);
}

function hasSavedLocalState() {
  try {
    return Boolean(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY));
  } catch (_) {
    return false;
  }
}

function loadLocalState() {
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2);
      if (parsed && Array.isArray(parsed.days) && Array.isArray(parsed.checklist)) {
        return normalizeState(parsed);
      }
    }
    const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawV1) {
      const parsedV1 = JSON.parse(rawV1);
      if (parsedV1 && Array.isArray(parsedV1.days)) {
        return normalizeState({
          ...parsedV1,
          baseVersion: 1,
          checklist: parsedV1.checklist || structuredClone(EMBEDDED_DEFAULT.checklist)
        }, 1);
      }
    }
  } catch (err) {
    console.warn('Could not parse local trip state, using default:', err);
  }
  return createStateFromCanonical(EMBEDDED_DEFAULT);
}

function updateSaveStatusText() {
  const status = document.getElementById('save-status');
  if (!status) return;
  status.textContent = pendingSharedPayload
    ? uiLabel('previewingShared', 'Previewing shared link')
    : uiLabel('savedLocally', 'Auto-saved to browser & URL');
}

let hashSyncInFlight = false;
let hashSyncPending = false;
let hashSyncSeq = 0;

function syncUrlHash() {
  hashSyncSeq += 1;
  if (hashSyncInFlight) {
    hashSyncPending = true;
    return;
  }
  runUrlHashSync();
}

async function runUrlHashSync() {
  hashSyncInFlight = true;
  try {
    do {
      hashSyncPending = false;
      const mySeq = hashSyncSeq;
      if (pendingSharedPayload) {
        break;
      }
      if (!isDirtyFromDefault(state)) {
        if (window.location.hash.startsWith('#trip=')) {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        continue;
      }
      const hash = await encodeShareHash(state);
      if (mySeq === hashSyncSeq && !pendingSharedPayload && window.location.hash !== hash) {
        history.replaceState(null, '', hash);
      }
    } while (hashSyncPending);
  } catch (err) {
    console.warn('Failed to sync URL hash:', err);
  } finally {
    hashSyncInFlight = false;
    if (hashSyncPending) {
      runUrlHashSync();
    }
  }
}

function saveState(options = {}) {
  const { isNavigationOnly = false } = options;
  if (pendingSharedPayload) {
    if (isNavigationOnly) {
      // Allow browsing tabs/days/food pins while previewing without clobbering localStorage
      return;
    }
    pendingSharedPayload = null;
    const banner = document.getElementById('sync-banner');
    if (banner) banner.hidden = true;
  }

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    updateSaveStatusText();
    syncUrlHash();
  } catch (err) {
    console.warn('Failed to save itinerary:', err);
  }
}

/* ==================== SANITIZATION & HELPERS ==================== */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url, window.location.href);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch (_) {}
  return '';
}

function getActiveMeta() {
  return canonicalData.meta || EMBEDDED_DEFAULT.meta;
}

function getDay6Options() {
  return canonicalData.day6Options || EMBEDDED_DEFAULT.day6Options;
}

/* ==================== VIEW TRANSITIONS ==================== */
function withViewTransition(updateDomFn, focusId) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduced) {
    updateDomFn();
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
    return;
  }
  const transition = document.startViewTransition(() => {
    updateDomFn();
  });
  transition.finished.finally(() => {
    if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  });
}

/* ==================== TOP-LAYER DIALOG EXIT & FALLBACKS ==================== */
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function closeTopLayer(dialog) {
  if (!dialog || !dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations ? dialog.getAnimations({ subtree: true }) : [];
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 400))
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

function initDialogBehaviors() {
  const dialogs = document.querySelectorAll('dialog');
  const needsClosedByFallback = !('closedBy' in HTMLDialogElement.prototype);

  for (const dialog of dialogs) {
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayer(dialog);
    });

    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });

    if (needsClosedByFallback && dialog.getAttribute('closedby') === 'any') {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) closeTopLayer(dialog);
      });
    }
  }

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeDialog);
      closeTopLayer(target);
    });
  });
}

/* ==================== ACCESSIBLE POPOVER TOAST ==================== */
function showToast(msg) {
  if (document.querySelector('dialog[open]')) return;

  const toast = document.getElementById('toast-popover');
  const msgEl = document.getElementById('toast-message');
  const srEl = document.getElementById('sr-announcer');
  if (!toast || !msgEl) return;

  msgEl.textContent = msg;
  if (typeof document.ariaNotify === 'function') {
    document.ariaNotify(msg);
  } else if (srEl) {
    srEl.textContent = '';
    requestAnimationFrame(() => {
      srEl.textContent = msg;
    });
  }

  if (typeof toast.showPopover === 'function') {
    try {
      if (!toast.matches(':popover-open')) toast.showPopover();
    } catch (_) {}
  } else {
    toast.classList.add(':popover-open');
  }

  scheduleToastDismiss();
}

function scheduleToastDismiss() {
  clearTimeout(toastTimer);
  const toast = document.getElementById('toast-popover');
  if (!toast) return;
  toastTimer = setTimeout(() => {
    if (toast.matches(':hover') || toast.contains(document.activeElement)) {
      scheduleToastDismiss();
      return;
    }
    hideToast();
  }, 2600);
}

function hideToast() {
  const toast = document.getElementById('toast-popover');
  if (!toast) return;
  if (typeof toast.hidePopover === 'function') {
    try {
      if (toast.matches(':popover-open')) toast.hidePopover();
    } catch (_) {}
  } else {
    toast.classList.remove(':popover-open');
  }
}

/* ==================== THEME SWITCHER ==================== */
function getThemePreference() {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'dark') return 'dark';
  } catch (_) {}
  return 'light';
}

function updateThemeButton() {
  const mode = getThemePreference();
  const iconEl = document.getElementById('theme-icon');
  const btn = document.getElementById('btn-theme-toggle');
  if (!iconEl || !btn) return;

  const icons = {
    light: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    dark: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
  };

  iconEl.innerHTML = icons[mode];
  btn.title = mode === 'light'
    ? uiLabel('themeLightTitle', 'Warm Paper (click for Dark Ink)')
    : uiLabel('themeDarkTitle', 'Dark Ink (click for Warm Paper)');
  btn.setAttribute('aria-label', btn.title);
}

function cycleTheme() {
  const next = getThemePreference() === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (_) {}
  updateThemeButton();
  showToast(next === 'light'
    ? toastLabel('themeLight', 'Switched to Warm Paper')
    : toastLabel('themeDark', 'Switched to Dark Ink'));
}

/* ==================== URL SHARE ENCODING / DECODING ==================== */
function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function encodeShareHash(payload) {
  const json = JSON.stringify(getShareableSnapshot(payload));
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    return `#trip=gz.${toBase64Url(compressed)}`;
  }
  return `#trip=b64.${toBase64Url(bytes)}`;
}

async function decodeShareHash(hash) {
  if (!hash || !hash.startsWith('#trip=')) return null;
  const raw = hash.slice('#trip='.length);
  let bytes;
  if (raw.startsWith('gz.') && typeof DecompressionStream === 'function') {
    const compressed = fromBase64Url(raw.slice(3));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  } else if (raw.startsWith('b64.')) {
    bytes = fromBase64Url(raw.slice(4));
  } else {
    return null;
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || !Array.isArray(parsed.days) || !Array.isArray(parsed.checklist)) {
    return null;
  }
  return normalizeState(parsed, state?.baseVersion || EMBEDDED_DEFAULT.version || 1);
}

function showSyncBanner(mode, msg) {
  const banner = document.getElementById('sync-banner');
  const badge = document.getElementById('sync-banner-badge');
  const text = document.getElementById('sync-banner-msg');
  const acceptBtn = document.getElementById('btn-sync-accept');
  const dismissBtn = document.getElementById('btn-sync-dismiss');
  if (!banner || !badge || !text) return;

  if (mode === 'shared') {
    badge.textContent = uiLabel('syncSharedBadge', 'Shared Trip');
    text.textContent = msg || uiLabel('syncSharedMsg', 'Previewing a shared Melbourne itinerary link.');
    acceptBtn.textContent = uiLabel('syncSaveBtn', 'Save to This Device');
    dismissBtn.textContent = uiLabel('syncDismissBtn', 'Keep Local Copy');
  } else {
    badge.textContent = uiLabel('syncRemoteBadge', 'Update Ready');
    text.textContent = msg || uiLabel('syncRemoteMsg', 'A newer default itinerary is available from GitHub.', { v: '' });
    acceptBtn.textContent = uiLabel('syncLoadRepoBtn', 'Load Repo Update');
    dismissBtn.textContent = uiLabel('syncRemoteDismissBtn', 'Dismiss');
  }
  banner.hidden = false;
}

/* ==================== RENDERING ==================== */
function renderChromeText() {
  document.documentElement.lang = 'zh-Hant-HK';
  const zh = getZh();

  const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };

  setText('skip-link', uiLabel('skipLink', 'Skip to itinerary'));
  setText('brand-eyebrow', `${zh.ui.brandEyebrow} • VICTORIA, AUSTRALIA`);
  setText('brand-duration', `${zh.ui.brandDuration} • 7D/6N`);
  setHtml('brand-title', `<span class="brand-title__full">${escapeHtml(zh.ui.brandTitle)}</span><span class="brand-title__short">墨爾本</span> <span class="brand-title__en">Melbourne Field Journal</span>`);

  setText('lbl-view-day', uiLabel('viewDay', 'Day'));
  setText('lbl-view-week', uiLabel('viewWeek', 'Week'));
  const viewDayBtn = document.getElementById('btn-view-day');
  if (viewDayBtn) viewDayBtn.title = uiLabel('viewDay', 'Day Folio');
  const viewWeekBtn = document.getElementById('btn-view-week');
  if (viewWeekBtn) viewWeekBtn.title = uiLabel('viewWeek', 'Week Board');
  setText('lbl-share', uiLabel('share', 'Share'));
  setText('lbl-add-stop', uiLabel('addStop', 'Add'));
  const shareBtn = document.getElementById('btn-share-open');
  if (shareBtn) {
    const t = uiLabel('shareTitle', 'Share or export trip');
    shareBtn.title = t;
    shareBtn.setAttribute('aria-label', t);
  }
  const addBtn = document.getElementById('btn-add-stop');
  if (addBtn) {
    const t = uiLabel('dialogAddTitle', 'Add Stop');
    addBtn.title = t;
    addBtn.setAttribute('aria-label', t);
  }

  setText('checklist-heading-text', uiLabel('checklistHeading', 'Pre-Booking Checklist'));
  setText('logistics-heading-text', uiLabel('logisticsHeading', 'Base Camp & Wheels'));
  setText('btn-reset-open', uiLabel('resetDefault', 'Reset Default'));
  setText('week-view-heading', uiLabel('weekTitle', '7-Day Trip Overview'));
  setText('week-view-sub', uiLabel('weekSub', 'Select any day sheet to view its full schedule and driving notes.'));
  setText('btn-back-day', uiLabel('backToDay', 'Back to Day Folio'));
  setText('week-map-title', uiLabel('weekMapTitle', 'Melbourne 7-Day Area Map'));
  setText('week-map-sub', uiLabel('weekMapSub', 'Click any marker to jump to that day'));

  setText('leg-home', uiLabel('legHome', 'The Marker (Base)'));
  setText('leg-stop', uiLabel('legStop', 'Planned Stops'));
  setText('leg-done', uiLabel('legDone', 'Completed'));
  setText('leg-food', uiLabel('legFood', 'Lunch / Dinner'));

  const chkLbl = document.getElementById('new-checklist-label');
  if (chkLbl) chkLbl.textContent = uiLabel('checklistPlaceholder', 'Add booking or packing item');
  const chkInput = document.getElementById('new-checklist-input');
  if (chkInput) chkInput.placeholder = uiLabel('checklistPlaceholder', 'Add booking or packing item...');
  const chkBtn = document.getElementById('btn-add-checklist') || document.querySelector('#add-checklist-form button[type="submit"]');
  if (chkBtn) chkBtn.textContent = uiLabel('addChecklistBtn', 'Add');

  updateSaveStatusText();

  // Activity Dialog static fields & category options
  setText('lbl-form-day', uiLabel('lblDay', 'Day'));
  setText('lbl-form-category', uiLabel('lblCategory', 'Category'));
  const catSelect = document.getElementById('form-category');
  if (catSelect) {
    Array.from(catSelect.options).forEach((opt) => {
      const cat = CATEGORIES[opt.value];
      const catZh = zh.categories?.[opt.value];
      if (cat) opt.textContent = biText(cat.label, catZh);
    });
  }
  setText('lbl-form-time', uiLabel('lblTime', 'Time Slot'));
  setText('lbl-form-title', uiLabel('lblTitle', 'Activity Title'));
  setText('lbl-form-desc', uiLabel('lblDesc', 'Details / Notes'));
  setText('lbl-form-tip', uiLabel('lblTip', 'Field Note / Tip (Optional)'));
  setText('lbl-form-map', uiLabel('lblMap', 'Google Maps Location (Optional)'));
  const setPh = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.placeholder = txt;
  };
  setPh('form-time', uiLabel('phTime', 'e.g., 10:00 AM – 11:30 AM'));
  setPh('form-title', uiLabel('phTitle', 'e.g., Brunch at Hardware Société'));
  setPh('form-desc', uiLabel('phDesc', 'Opening hours, directions, or reminders...'));
  setPh('form-tip', uiLabel('phTip', 'e.g., Pre-book online or bring a jacket'));
  setPh('form-map', uiLabel('phMap', 'e.g., Queen Victoria Market Melbourne'));
  setText('btn-activity-cancel', uiLabel('cancelBtn', 'Cancel'));
  setText('btn-activity-save', uiLabel('saveActivityBtn', 'Save Activity'));

  // Share Dialog
  setText('share-dialog-title', uiLabel('shareTitle', 'Share & Export Trip'));
  setText('share-dialog-intro', uiLabel('shareIntro', 'Everyone visiting the live page gets the baseline itinerary. Copy a Shareable Link after editing to send your exact stops and checkmarks to travel companions.'));
  setText('lbl-share-link-title', uiLabel('shareLinkTitle', 'Copy Shareable Link'));
  setText('lbl-share-link-sub', uiLabel('shareLinkSub', 'Encodes your custom edits & checkmarks into the URL'));
  setText('lbl-share-md-title', uiLabel('shareMdTitle', 'Copy Markdown Summary'));
  setText('lbl-share-md-sub', uiLabel('shareMdSub', 'Paste cleanly into Notes, WhatsApp, or Notion'));
  setText('lbl-share-print-title', uiLabel('sharePrintTitle', 'Print / Save PDF Field Sheet'));
  setText('lbl-share-print-sub', uiLabel('sharePrintSub', 'Clean printable itinerary with logistics & checklist'));
  setText('btn-export-json', uiLabel('exportJsonBtn', 'Export JSON'));
  setText('lbl-import-json', uiLabel('importJsonBtn', 'Import JSON'));

  // Reset Dialog
  setText('reset-dialog-title', uiLabel('resetTitle', 'Reset to Default Itinerary?'));
  setText('reset-dialog-intro', uiLabel('resetIntro', 'This restores the default 7-day Melbourne schedule and checklist, clearing custom edits saved in this browser.'));
  setText('btn-reset-cancel', uiLabel('cancelBtn', 'Cancel'));
  setText('btn-confirm-reset', uiLabel('resetConfirmBtn', 'Yes, Reset'));

  // Close buttons & theme button
  const closeLbl = uiLabel('closeDialog', 'Close dialog');
  document.querySelectorAll('[data-close-dialog].dialog-close').forEach((btn) => {
    btn.setAttribute('aria-label', closeLbl);
  });
  updateThemeButton();
}

function renderAll() {
  renderChromeText();
  renderCockpitTabs();
  renderViewMode();
  renderLogistics();
  renderDayNavs();
  renderActiveDay();
  renderChecklist();
  renderWeekBoard();
}

function renderViewMode() {
  const isDay = state.viewMode !== 'week';
  const dayContainer = document.getElementById('day-view-container');
  const ribbonWrap = document.getElementById('day-ribbon-wrap');
  const weekContainer = document.getElementById('week-view-container');

  dayContainer.hidden = !isDay;
  ribbonWrap.hidden = !isDay;
  weekContainer.hidden = isDay;

  document.getElementById('btn-view-day').setAttribute('aria-pressed', String(isDay));
  document.getElementById('btn-view-week').setAttribute('aria-pressed', String(!isDay));

  requestAnimationFrame(() => {
    if (isDay) {
      renderDayMap();
    } else {
      renderWeekMap();
    }
  });
}

function renderLogistics() {
  const meta = getActiveMeta();
  const zh = getZh().meta;
  const html = `
    <div class="logistics-box">
      <div class="logistics-box__head">
        <span class="logistics-box__title">${biInline(meta.accommodation.name, zh.hotelName)}</span>
        <button type="button" class="text-btn" id="copy-hotel-btn">${escapeHtml(uiLabel('copy', 'Copy'))}</button>
      </div>
      <p class="logistics-box__text">${escapeHtml(meta.accommodation.address)}</p>
      <p class="logistics-box__meta">${biInline(meta.accommodation.hours, zh.hotelHours)}</p>
    </div>
    <div class="logistics-box logistics-box--car">
      <div class="logistics-box__head">
        <span class="logistics-box__title">${biInline(meta.carRental.name, zh.carName)}</span>
      </div>
      <p class="logistics-box__text">${biStack(meta.carRental.location, zh.carLocation)}</p>
      <p class="logistics-box__meta">${biStack(meta.carRental.requirements, zh.carReq)}</p>
    </div>
  `;

  document.getElementById('logistics-stack').innerHTML = html;

  document.getElementById('copy-hotel-btn')?.addEventListener('click', () => {
    copyText(meta.accommodation.copyText, toastLabel('hotelCopied', 'Hotel address copied!'));
  });
}

function renderDayNavs() {
  const ribbon = document.getElementById('day-ribbon');

  let totalItems = 0;
  let doneItems = 0;
  state.days.forEach((d) => {
    totalItems += d.items.length;
    doneItems += d.items.filter((i) => i.done).length;
  });
  document.getElementById('sidebar-progress-badge').textContent = uiLabel('totalStopsDone', `${doneItems}/${totalItems} stops done`, { done: doneItems, total: totalItems });

  ribbon.innerHTML = state.days.map((day, idx) => {
    const active = idx === state.selectedDay;
    const doneCount = day.items.filter((i) => i.done).length;
    const allDone = day.items.length > 0 && doneCount === day.items.length;
    const metaTxt = allDone
      ? uiLabel('doneBadge', 'Done')
      : uiLabel('stopsCount', `${day.items.length} stops`, { n: day.items.length });
    const weatherHtml = renderWeatherPillHtml(day.dayNum, 'ribbon');
    return `
      <button type="button" role="tab" class="ribbon-tab" data-day-idx="${idx}" aria-selected="${active}">
        <span class="ribbon-tab__num">D${day.dayNum}</span>
        <span class="ribbon-tab__copy">
          <span class="ribbon-tab__date">${escapeHtml(formatBilingualDate(day, 'ribbon'))}</span>
          <span class="ribbon-tab__meta ${allDone ? 'ribbon-tab__meta--done' : ''}">
            <span>${escapeHtml(metaTxt)}</span>
            ${weatherHtml}
          </span>
        </span>
      </button>
    `;
  }).join('');

  ribbon.querySelectorAll('[data-day-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.dayIdx);
      selectDay(idx, false);
    });
  });

  const activeTab = ribbon.querySelector('[aria-selected="true"]');
  if (activeTab && typeof activeTab.scrollIntoView === 'function') {
    activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function renderActiveDay() {
  const day = state.days[state.selectedDay];
  if (!day) return;
  const zh = getZh();
  const dayZh = zh.days?.[day.id];

  const doneCount = day.items.filter((i) => i.done).length;
  const hero = document.getElementById('day-hero-card');
  const prevLabel = uiLabel('prevDay', 'Previous day');
  const nextLabel = uiLabel('nextDay', 'Next day');
  hero.innerHTML = `
    <div class="day-hero__top">
      <div>
        <div class="day-hero__badges">
          <span class="day-tag">${escapeHtml(uiLabel('dayPrefix', `Day ${day.dayNum}`, { n: day.dayNum }))}</span>
          <span class="day-date-full">${biInline(day.fullDate, dayZh?.fullDate)}</span>
          <span class="drive-pill">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"/>
            </svg>
            <span>${biInline(day.driveSummary, dayZh?.driveSummary)}</span>
          </span>
          ${renderWeatherPillHtml(day.dayNum, 'hero')}
        </div>
        <h2 id="active-day-heading" class="day-hero__title" tabindex="-1">${biStack(day.title, dayZh?.title)}</h2>
        <p class="day-hero__sub">${biStack(day.subtitle, dayZh?.subtitle)}</p>
      </div>
      <div class="day-hero__nav-arrows">
        ${state.selectedDay > 0 ? `
          <button type="button" class="btn btn--icon" id="btn-prev-day" title="${escapeHtml(prevLabel)}" aria-label="${escapeHtml(prevLabel)}">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
        ` : ''}
        ${state.selectedDay < state.days.length - 1 ? `
          <button type="button" class="btn btn--icon" id="btn-next-day" title="${escapeHtml(nextLabel)}" aria-label="${escapeHtml(nextLabel)}">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        ` : ''}
      </div>
    </div>
    <div class="day-hero__foot">
      <span class="mono-stat">${escapeHtml(uiLabel('stopsCompleted', `${doneCount} of ${day.items.length} stops completed`, { done: doneCount, total: day.items.length }))}</span>
      <button type="button" class="text-btn" id="btn-add-to-day">+ ${escapeHtml(uiLabel('addStopToDay', `Add stop to Day ${day.dayNum}`, { n: day.dayNum }))}</button>
    </div>
  `;

  document.getElementById('btn-prev-day')?.addEventListener('click', () => selectDay(state.selectedDay - 1));
  document.getElementById('btn-next-day')?.addEventListener('click', () => selectDay(state.selectedDay + 1));
  document.getElementById('btn-add-to-day')?.addEventListener('click', () => openActivityDialog(state.selectedDay));

  // Day 6 Quick Picks
  const day6Box = document.getElementById('day6-quick-picks');
  if (state.selectedDay === 5) {
    day6Box.hidden = false;
    const d6Title = document.getElementById('day6-picks-heading');
    const d6Sub = day6Box.querySelector('.quick-picks__sub');
    if (d6Title) d6Title.textContent = uiLabel('day6Title', 'Christmas Eve Ideas');
    if (d6Sub) d6Sub.textContent = uiLabel('day6Sub', 'Tap any stamp below to slot it directly into Day 6.');
    document.getElementById('day6-options-grid').innerHTML = getDay6Options().map((opt, idx) => {
      const optZh = zh.day6Options?.[idx];
      return `
        <button type="button" class="pick-card" data-day6-idx="${idx}">
          <div class="pick-card__head">
            <span class="pick-card__title">${biInline(opt.title, optZh?.title)}</span>
            <span class="pick-card__add">+ ${escapeHtml(uiLabel('addBtn', 'Add'))}</span>
          </div>
          <p class="pick-card__desc">${biStack(opt.desc, optZh?.desc)}</p>
        </button>
      `;
    }).join('');
    document.querySelectorAll('[data-day6-idx]').forEach((btn) => {
      btn.addEventListener('click', () => addDay6Option(Number(btn.dataset.day6Idx)));
    });
  } else {
    day6Box.hidden = true;
  }

  // Timeline
  const container = document.getElementById('timeline-container');
  container.classList.toggle('timeline--spined', day.items.length > 1);

  if (day.items.length === 0) {
    container.innerHTML = `
      <div class="empty-day">
        <p class="day-hero__sub">${escapeHtml(uiLabel('noStopsYet', `No stops planned for Day ${day.dayNum} yet.`, { n: day.dayNum }))}</p>
        <button type="button" class="btn btn--primary" id="btn-empty-add">+ ${escapeHtml(uiLabel('addFirstStop', 'Add First Stop'))}</button>
      </div>
    `;
    document.getElementById('btn-empty-add')?.addEventListener('click', () => openActivityDialog(state.selectedDay));
    renderDining(day, state.selectedDay);
    renderDayMap();
    return;
  }

  container.innerHTML = day.items.map((item, idx) => {
    const cat = CATEGORIES[item.category] || CATEGORIES.sightseeing;
    const catZh = zh.categories?.[item.category];
    const stopZh = zh.stops?.[item.id];
    const coords = resolveStopCoords(item, state.selectedDay);
    const mapUrl = item.map
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.map)}`
      : '';
    const checkId = `stop-chk-${item.id}`;
    const markLbl = uiLabel('markCompleteLabel', 'Mark stop complete');
    const moveUpLbl = uiLabel('moveUp', 'Move up');
    const moveDownLbl = uiLabel('moveDown', 'Move down');
    const editLbl = uiLabel('editStop', 'Edit stop');
    const deleteLbl = uiLabel('deleteStop', 'Delete stop');
    const stopTitleText = biText(item.title, stopZh?.title);
    return `
      <article class="stop-card ${item.done ? 'stop-card--done' : ''}" id="stop-card-${escapeHtml(item.id)}">
        <div class="stop-card__row">
          <label class="stop-check-label" for="${escapeHtml(checkId)}" title="${escapeHtml(markLbl)}">
            <input id="${escapeHtml(checkId)}" type="checkbox" class="check-input" ${item.done ? 'checked' : ''} data-toggle-stop="${escapeHtml(item.id)}" aria-label="${escapeHtml(markLbl)}: ${escapeHtml(stopTitleText)}" />
          </label>
          <div class="stop-card__content">
            <div class="stop-card__meta">
              <span class="time-chip">
                <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
                </svg>
                <span>${escapeHtml(biTime(item.time))}</span>
              </span>
              <span class="cat-badge ${cat.cls}">
                ${cat.icon}
                <span>${biInline(cat.label, catZh)}</span>
              </span>
            </div>

            <h3 class="stop-card__title">${biInline(item.title, stopZh?.title)}</h3>
            ${item.desc ? `<p class="stop-card__desc">${biStack(item.desc, stopZh?.desc)}</p>` : ''}

            ${item.tip ? `
              <div class="stop-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
                </svg>
                <span>${biStack(item.tip, stopZh?.tip)}</span>
              </div>
            ` : ''}

            <div class="stop-card__foot">
              <div class="stop-links">
                ${coords ? `
                  <button type="button" class="text-btn" data-locate-stop="${escapeHtml(item.id)}">${escapeHtml(uiLabel('showOnMap', 'Show on Map'))}</button>
                ` : ''}
                ${mapUrl ? `
                  <a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
                    </svg>
                    ${escapeHtml(uiLabel('openInMaps', 'Open in Maps'))}
                  </a>
                ` : ''}
              </div>

              <div class="stop-actions">
                ${idx > 0 ? `
                  <button type="button" class="icon-btn" data-move-up="${idx}" title="${escapeHtml(moveUpLbl)}" aria-label="${escapeHtml(moveUpLbl)}: ${escapeHtml(stopTitleText)}">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>
                  </button>
                ` : ''}
                ${idx < day.items.length - 1 ? `
                  <button type="button" class="icon-btn" data-move-down="${idx}" title="${escapeHtml(moveDownLbl)}" aria-label="${escapeHtml(moveDownLbl)}: ${escapeHtml(stopTitleText)}">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                  </button>
                ` : ''}
                <button type="button" class="icon-btn" data-edit-stop="${escapeHtml(item.id)}" title="${escapeHtml(editLbl)}" aria-label="${escapeHtml(editLbl)}: ${escapeHtml(stopTitleText)}">
                  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button type="button" class="icon-btn icon-btn--danger" data-delete-stop="${escapeHtml(item.id)}" title="${escapeHtml(deleteLbl)}" aria-label="${escapeHtml(deleteLbl)}: ${escapeHtml(stopTitleText)}">
                  <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2"/></svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>
    `;
  }).join('');

  container.querySelectorAll('[data-toggle-stop]').forEach((el) => {
    el.addEventListener('change', () => toggleItemDone(state.selectedDay, el.dataset.toggleStop));
  });
  container.querySelectorAll('[data-move-up]').forEach((el) => {
    el.addEventListener('click', () => moveItem(state.selectedDay, Number(el.dataset.moveUp), -1));
  });
  container.querySelectorAll('[data-move-down]').forEach((el) => {
    el.addEventListener('click', () => moveItem(state.selectedDay, Number(el.dataset.moveDown), 1));
  });
  container.querySelectorAll('[data-edit-stop]').forEach((el) => {
    el.addEventListener('click', () => openActivityDialog(state.selectedDay, el.dataset.editStop));
  });
  container.querySelectorAll('[data-delete-stop]').forEach((el) => {
    el.addEventListener('click', () => deleteItem(state.selectedDay, el.dataset.deleteStop));
  });
  container.querySelectorAll('[data-locate-stop]').forEach((el) => {
    el.addEventListener('click', () => focusStopOnMap(el.dataset.locateStop));
  });

  renderDining(day, state.selectedDay);
  renderDayMap();
}

function getDiningForDay(day, dayIdx) {
  if (day?.dining?.lunch && day?.dining?.dinner) return day.dining;
  const canonicalDay = canonicalData.days?.[dayIdx] || EMBEDDED_DEFAULT.days?.[dayIdx];
  return canonicalDay?.dining || { lunch: [], dinner: [] };
}

function renderDining(day, dayIdx) {
  const section = document.getElementById('dining-section');
  if (!section) return;
  const dining = getDiningForDay(day, dayIdx);
  const zhDining = getZh().dining || {};

  const renderMealColumn = (mealKey, label, spots) => `
    <div class="dining-meal-group">
      <div class="dining-meal-label">${escapeHtml(label)}</div>
      ${(spots || []).map((spot, idx) => {
        const spotZh = zhDining[spot.name];
        const mapUrl = spot.map
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(spot.map)}`
          : '';
        return `
          <article class="dining-card">
            <div class="dining-card__top">
              <h4 class="dining-card__name">${escapeHtml(spot.name)}</h4>
              <span class="dining-card__area">${biInline(spot.area, spotZh?.area)}</span>
            </div>
            <div class="dining-must">
              <strong>${escapeHtml(uiLabel('mustTry', 'Must try'))}</strong>
              <span>${biStack(spot.mustTry, spotZh?.mustTry)}</span>
            </div>
            <p class="dining-card__note">${biStack(spot.note, spotZh?.note)}</p>
            <div class="dining-card__actions">
              <div class="stop-links">
                ${resolveDiningCoords(spot, dayIdx, mealKey, idx) ? `<button type="button" class="text-btn" data-pin-dining="${mealKey}:${idx}">${escapeHtml(uiLabel('pinOnMap', 'Pin'))}</button>` : ''}
                ${mapUrl ? `<a class="map-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiLabel('openInMaps', 'Maps'))} &nearr;</a>` : ''}
              </div>
              <button type="button" class="text-btn" data-add-dining="${mealKey}:${idx}">+ ${escapeHtml(uiLabel('addToDayN', `Add to Day ${day.dayNum}`, { n: day.dayNum }))}</button>
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  section.innerHTML = `
    <div class="dining-section__head">
      <h3 id="dining-heading" class="dining-section__title">${escapeHtml(uiLabel('diningHeading', 'Nearby Restaurants & Must-Try Dishes'))}</h3>
      <span class="dining-section__sub">${escapeHtml(uiLabel('diningSub', `3 lunch + 3 dinner picks along your Day ${day.dayNum} route`, { n: day.dayNum }))}</span>
    </div>
    <div class="dining-columns">
      ${renderMealColumn('lunch', dayIdx === 6 ? uiLabel('lunchDec25', 'Lunch / Morning (Dec 25)') : uiLabel('lunchNearby', 'Lunch Nearby'), dining.lunch)}
      ${renderMealColumn('dinner', dayIdx === 6 ? uiLabel('dinnerDec25', 'Dinner / MEL Airport') : uiLabel('dinnerNearby', 'Dinner Nearby'), dining.dinner)}
    </div>
  `;

  section.querySelectorAll('[data-add-dining]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [mealKey, idxStr] = btn.dataset.addDining.split(':');
      addDiningToDay(dayIdx, mealKey, Number(idxStr));
    });
  });
  section.querySelectorAll('[data-pin-dining]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [mealKey, idxStr] = btn.dataset.pinDining.split(':');
      focusDiningOnMap(dayIdx, mealKey, Number(idxStr));
    });
  });
}

function addDiningToDay(dayIdx, mealKey, spotIdx) {
  const day = state.days[dayIdx];
  const dining = getDiningForDay(day, dayIdx);
  const spot = dining[mealKey]?.[spotIdx];
  if (!day || !spot) return;
  const coords = resolveDiningCoords(spot, dayIdx, mealKey, spotIdx);
  const spotZh = getZh().dining?.[spot.name];
  const mealBi = biTime(mealKey === 'lunch' ? 'Lunch' : 'Dinner');
  const mustTryLabel = uiLabel('mustTry', 'Must try');

  day.items.push({
    id: `food-${Date.now()}`,
    time: mealBi,
    title: `${spot.name} (${mealBi})`,
    category: 'food',
    desc: spotZh
      ? `${spotZh.area} • ${spot.area} — ${spotZh.note} (${spot.note})`
      : `${spot.area} — ${spot.note}`,
    tip: spotZh
      ? `${mustTryLabel}: ${spotZh.mustTry} • ${spot.mustTry}`
      : `${mustTryLabel}: ${spot.mustTry}`,
    map: spot.map || spot.name,
    lat: coords?.lat,
    lng: coords?.lng,
    done: false
  });
  saveState();
  renderAll();
  showToast(toastLabel('addedDining', `Added ${spot.name} to Day ${day.dayNum}`, { name: spot.name, n: day.dayNum }));
}

function renderChecklist() {
  const container = document.getElementById('checklist-items');
  const total = state.checklist.length;
  const done = state.checklist.filter((c) => c.done).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  document.getElementById('checklist-count').textContent = `${done}/${total}`;
  document.getElementById('checklist-progress-bar').style.width = `${pct}%`;

  const zhChk = getZh().checklist || {};
  const removeLbl = uiLabel('removeItem', 'Remove item');
  container.innerHTML = state.checklist.map((item) => {
    const safeUrl = sanitizeUrl(item.link);
    const chkId = `chk-item-${item.id}`;
    const cZh = zhChk[item.id];
    const itemText = biText(item.text, cZh?.text);
    return `
      <div class="check-row ${item.done ? 'check-row--done' : ''}">
        <label class="check-row__label" for="${escapeHtml(chkId)}">
          <input id="${escapeHtml(chkId)}" type="checkbox" class="check-input check-input--square" ${item.done ? 'checked' : ''} data-toggle-check="${escapeHtml(item.id)}" />
          <span>
            <span class="check-row__text">${biInline(item.text, cZh?.text)}</span>
            ${item.note ? `<span class="check-row__note">${biInline(item.note, cZh?.note)}</span>` : ''}
          </span>
        </label>
        <div class="check-row__meta">
          ${safeUrl ? `<a class="book-link" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(uiLabel('book', 'Book'))} ↗</a>` : ''}
          <button type="button" class="icon-btn icon-btn--danger" data-delete-check="${escapeHtml(item.id)}" title="${escapeHtml(removeLbl)}" aria-label="${escapeHtml(removeLbl)}: ${escapeHtml(itemText)}">
            <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('[data-toggle-check]').forEach((el) => {
    el.addEventListener('change', () => toggleChecklistItem(el.dataset.toggleCheck));
  });
  container.querySelectorAll('[data-delete-check]').forEach((el) => {
    el.addEventListener('click', () => deleteChecklistItem(el.dataset.deleteCheck));
  });
}

function renderWeekBoard() {
  const grid = document.getElementById('week-board-grid');
  const zh = getZh();
  grid.innerHTML = state.days.map((day, idx) => {
    const dayZh = zh.days?.[day.id];
    return `
      <button type="button" class="week-card" data-week-day="${idx}">
        <div>
          <div class="week-card__head">
            <span class="day-tag">${escapeHtml(uiLabel('dayPrefix', `Day ${day.dayNum}`, { n: day.dayNum }))}</span>
            <span class="mono-stat">${escapeHtml(formatBilingualDate(day, 'week'))}</span>
            ${renderWeatherPillHtml(day.dayNum, 'week')}
          </div>
          <h3 class="week-card__title">${biStack(day.title, dayZh?.title)}</h3>
          <ul class="week-card__list">
            ${day.items.map((it) => {
              const sZh = zh.stops?.[it.id];
              return `
                <li class="week-card__item ${it.done ? 'week-card__item--done' : ''}">
                  <span class="week-dot ${it.done ? 'week-dot--done' : ''}" aria-hidden="true"></span>
                  <span><strong>${escapeHtml(biTime(it.time))}:</strong> ${biInline(it.title, sZh?.title)}</span>
                </li>
              `;
            }).join('')}
          </ul>
        </div>
        <div class="week-card__foot">
          <span>${biInline(day.driveSummary, dayZh?.driveSummary)}</span>
          <span>${escapeHtml(uiLabel('openDay', 'Open Day'))} &rarr;</span>
        </div>
      </button>
    `;
  }).join('');

  grid.querySelectorAll('[data-week-day]').forEach((card) => {
    card.addEventListener('click', () => selectDay(Number(card.dataset.weekDay), true));
  });
}

/* ==================== STATE MUTATIONS ==================== */
function setViewMode(mode) {
  if (state.viewMode === mode) return;
  state.viewMode = mode;
  saveState({ isNavigationOnly: true });
  const focusTarget = mode === 'week' ? 'week-view-heading' : 'active-day-heading';
  withViewTransition(() => {
    renderViewMode();
  }, focusTarget);
}

function selectDay(index, switchToDayView = false) {
  if (index < 0 || index >= state.days.length) return;
  state.selectedDay = index;
  if (switchToDayView) state.viewMode = 'day';
  saveState({ isNavigationOnly: true });
  withViewTransition(() => {
    renderAll();
  }, 'active-day-heading');
}

function toggleItemDone(dayIdx, itemId) {
  const item = state.days[dayIdx]?.items.find((i) => i.id === itemId);
  if (!item) return;
  item.done = !item.done;
  saveState();
  renderAll();
}

function moveItem(dayIdx, itemIdx, direction) {
  const items = state.days[dayIdx]?.items;
  if (!items) return;
  const targetIdx = itemIdx + direction;
  if (targetIdx < 0 || targetIdx >= items.length) return;
  [items[itemIdx], items[targetIdx]] = [items[targetIdx], items[itemIdx]];
  saveState();
  renderAll();
}

function deleteItem(dayIdx, itemId) {
  const day = state.days[dayIdx];
  if (!day) return;
  day.items = day.items.filter((i) => i.id !== itemId);
  saveState();
  renderAll();
  showToast(toastLabel('removed', 'Activity removed'));
}

function addDay6Option(optionIdx) {
  const opt = getDay6Options()[optionIdx];
  if (!opt) return;
  const optZh = getZh().day6Options?.[optionIdx];
  const day6 = state.days[5];
  day6.items = day6.items.filter((i) => i.id !== 'd6-1');
  const coords = COORD_LOOKUP[opt.map];
  const titleBi = biText(opt.title, optZh?.title);
  day6.items.push({
    id: 'd6-' + Date.now(),
    time: opt.time,
    title: titleBi,
    category: opt.category,
    desc: optZh?.desc ? `${optZh.desc} • ${opt.desc}` : opt.desc,
    tip: optZh?.tip ? `${optZh.tip} • ${opt.tip}` : opt.tip,
    map: opt.map,
    lat: opt.lat ?? coords?.lat,
    lng: opt.lng ?? coords?.lng,
    done: false
  });
  saveState();
  renderAll();
  showToast(toastLabel('addedDay6', `Added "${opt.title}" to Day 6`, { title: titleBi }));
}

function toggleChecklistItem(id) {
  const item = state.checklist.find((c) => c.id === id);
  if (!item) return;
  item.done = !item.done;
  saveState();
  renderChecklist();
  renderCockpitTabs();
}

function addChecklistItem(e) {
  e.preventDefault();
  const input = document.getElementById('new-checklist-input');
  const val = input.value.trim();
  if (!val) return;
  state.checklist.push({
    id: 'c-' + Date.now(),
    text: val,
    note: uiLabel('customItemNote', 'Custom item'),
    link: '',
    done: false
  });
  input.value = '';
  saveState();
  renderChecklist();
  renderCockpitTabs();
  showToast(toastLabel('checkAdded', 'Checklist item added'));
}

function deleteChecklistItem(id) {
  state.checklist = state.checklist.filter((c) => c.id !== id);
  saveState();
  renderChecklist();
  renderCockpitTabs();
}

/* ==================== ACTIVITY / SHARE / RESET DIALOGS ==================== */
function openActivityDialog(dayIdx = state.selectedDay, itemId = null) {
  const dialog = document.getElementById('activity-dialog');
  const daySelect = document.getElementById('form-day-index');
  const zh = getZh();
  daySelect.innerHTML = state.days
    .map((d, idx) => {
      const dayZh = zh.days?.[d.id];
      const wk = biText(d.weekday, dayZh?.weekday);
      const dt = formatBilingualDate(d, 'dateOnly');
      const label = uiLabel('dayOptionFmt', `Day ${d.dayNum} (${d.weekday}, ${d.dateShort})`, {
        n: d.dayNum,
        weekday: wk,
        date: dt
      });
      return `<option value="${idx}" ${idx === dayIdx ? 'selected' : ''}>${escapeHtml(label)}</option>`;
    })
    .join('');

  if (itemId) {
    const item = state.days[dayIdx]?.items.find((i) => i.id === itemId);
    if (!item) return;
    document.getElementById('activity-dialog-title').textContent = uiLabel('dialogEditTitle', 'Edit Activity');
    document.getElementById('form-item-id').value = item.id;
    document.getElementById('form-category').value = item.category;
    document.getElementById('form-time').value = item.time;
    document.getElementById('form-title').value = item.title;
    document.getElementById('form-desc').value = item.desc || '';
    document.getElementById('form-tip').value = item.tip || '';
    document.getElementById('form-map').value = item.map || '';
    daySelect.dataset.originalDay = String(dayIdx);
  } else {
    document.getElementById('activity-dialog-title').textContent = uiLabel('dialogAddTitle', 'Add Activity');
    document.getElementById('form-item-id').value = '';
    document.getElementById('activity-form').reset();
    daySelect.value = String(dayIdx);
    delete daySelect.dataset.originalDay;
  }

  dialog.showModal();
  document.getElementById('form-time').focus();
}

async function saveActivity(e) {
  e.preventDefault();
  const dialog = document.getElementById('activity-dialog');
  const itemId = document.getElementById('form-item-id').value;
  const daySelect = document.getElementById('form-day-index');
  const targetDayIdx = parseInt(daySelect.value, 10);

  const mapQuery = document.getElementById('form-map').value.trim();
  const knownCoords = mapQuery ? COORD_LOOKUP[mapQuery] : null;
  const newObj = {
    id: itemId || 'item-' + Date.now(),
    time: document.getElementById('form-time').value.trim(),
    title: document.getElementById('form-title').value.trim(),
    category: document.getElementById('form-category').value,
    desc: document.getElementById('form-desc').value.trim(),
    tip: document.getElementById('form-tip').value.trim(),
    map: mapQuery,
    lat: knownCoords?.lat,
    lng: knownCoords?.lng,
    done: false
  };

  let msg = '';
  if (itemId) {
    const origDayIdx = parseInt(daySelect.dataset.originalDay, 10);
    const origItem = state.days[origDayIdx]?.items.find((i) => i.id === itemId);
    if (origItem) {
      newObj.done = origItem.done;
      if (!newObj.lat && origItem.map === mapQuery) {
        newObj.lat = origItem.lat;
        newObj.lng = origItem.lng;
      }
    }

    if (origDayIdx === targetDayIdx) {
      const idx = state.days[origDayIdx].items.findIndex((i) => i.id === itemId);
      state.days[origDayIdx].items[idx] = newObj;
    } else {
      state.days[origDayIdx].items = state.days[origDayIdx].items.filter((i) => i.id !== itemId);
      state.days[targetDayIdx].items.push(newObj);
    }
    msg = toastLabel('updated', 'Activity updated');
  } else {
    state.days[targetDayIdx].items.push(newObj);
    msg = toastLabel('addedDay', `Activity added to Day ${targetDayIdx + 1}`, { n: targetDayIdx + 1 });
  }

  state.selectedDay = targetDayIdx;
  saveState();
  await closeTopLayer(dialog);
  renderAll();
  showToast(msg);

  if (!newObj.lat && (mapQuery || newObj.title)) {
    geocodeAndAttachStop(targetDayIdx, newObj.id, mapQuery || `${newObj.title} Melbourne`);
  }
}

/* ==================== CLIPBOARD, SHARE, EXPORT, IMPORT ==================== */
async function copyText(text, successMsg = toastLabel('copied', 'Copied to clipboard!')) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return;
    }
  } catch (_) {}

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg);
  } catch (err) {
    console.error('Copy failed:', err);
    showToast(toastLabel('copyFailed', 'Could not copy text'));
  }
}

function copyItineraryMarkdown() {
  const zh = getZh();
  let md = `${uiLabel('markdownTitle', '# Melbourne Self-Drive Itinerary (Dec 19–25, 2026)')}\n\n`;
  state.days.forEach((day) => {
    const dayZh = zh.days?.[day.id];
    const dayHeading = uiLabel('dayPrefix', `Day ${day.dayNum}`, { n: day.dayNum });
    const dayDate = biText(day.fullDate, dayZh?.fullDate);
    const dayTitle = biText(day.title, dayZh?.title);
    md += `## ${dayHeading} — ${dayDate}: ${dayTitle}\n`;
    day.items.forEach((item) => {
      const sZh = zh.stops?.[item.id];
      const itemTitle = biText(item.title, sZh?.title);
      const itemDesc = biText(item.desc, sZh?.desc);
      md += `- [${item.done ? 'x' : ' '}] **${biTime(item.time)}:** ${itemTitle}${itemDesc ? ' — ' + itemDesc : ''}\n`;
    });
    md += '\n';
  });
  md += `${uiLabel('markdownChecklistHeading', '## Pre-Booking Checklist')}\n`;
  const zhChk = zh.checklist || {};
  state.checklist.forEach((c) => {
    const cZh = zhChk[c.id];
    const cText = biText(c.text, cZh?.text);
    const cNote = biText(c.note, cZh?.note);
    md += `- [${c.done ? 'x' : ' '}] ${cText}${cNote ? ' (' + cNote + ')' : ''}\n`;
  });
  return copyText(md, toastLabel('mdCopied', 'Full Markdown itinerary copied!'));
}

async function copyShareLink() {
  const hash = await encodeShareHash(state);
  const baseUrl = window.location.href.split('#')[0];
  const fullUrl = `${baseUrl}${hash}`;
  history.replaceState(null, '', hash);
  await closeTopLayer(document.getElementById('share-dialog'));
  await copyText(fullUrl, toastLabel('linkCopied', 'Shareable trip link copied!'));
}

function exportJson() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'melbourne-itinerary-2026.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function importJsonFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.days) || !Array.isArray(parsed.checklist)) {
      throw new Error('Invalid itinerary JSON structure');
    }
    state = normalizeState(parsed, state.baseVersion || 1);
    pendingSharedPayload = null;
    const banner = document.getElementById('sync-banner');
    if (banner) banner.hidden = true;
    saveState();
    await closeTopLayer(document.getElementById('share-dialog'));
    renderAll();
    showToast(toastLabel('importedJson', 'Imported itinerary from JSON'));
  } catch (err) {
    console.error(err);
    await closeTopLayer(document.getElementById('share-dialog'));
    showToast(toastLabel('invalidJson', 'Invalid JSON itinerary file'));
  }
}

/* ==================== SCROLL FADE FALLBACK FOR DAY RIBBON ==================== */
function initScrollFadeFallback() {
  if (CSS.supports('animation-timeline', 'scroll()')) return;
  const scroller = document.getElementById('day-ribbon');
  if (!scroller) return;

  const [start, end] = [document.createElement('div'), document.createElement('div')];
  start.setAttribute('aria-hidden', 'true');
  end.setAttribute('aria-hidden', 'true');
  start.style.cssText = 'min-inline-size: 1px; min-block-size: 1px; flex: none;';
  end.style.cssText = 'min-inline-size: 1px; min-block-size: 1px; flex: none;';
  scroller.prepend(start);
  scroller.append(end);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        scroller.classList.toggle(target === start ? 'more-start' : 'more-end', !isIntersecting);
      }
    },
    { root: scroller, rootMargin: '1px' }
  );
  observer.observe(start);
  observer.observe(end);
}

/* ==================== REMOTE CANONICAL SYNC ==================== */
async function syncWithCanonicalJson() {
  if (window.location.protocol === 'file:') return;
  try {
    const res = await fetch('./data/itinerary.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const remote = await res.json();
    if (!remote || !Array.isArray(remote.days)) return;
    canonicalData = remote;

    if (!pendingSharedPayload && remote.version > (state.baseVersion || 1)) {
      pendingRemotePayload = createStateFromCanonical(remote);
      showSyncBanner('remote', uiLabel('syncRemoteMsg', `Updated itinerary (v${remote.version}) is available from GitHub.`, { v: remote.version }));
    }
    renderLogistics();
  } catch (_) {}
}

/* ==================== INITIALIZATION ==================== */
async function init() {
  updateThemeButton();
  initDialogBehaviors();

  // Check for #trip= shared URL hash
  if (window.location.hash.startsWith('#trip=')) {
    try {
      const localState = state;
      const decoded = await decodeShareHash(window.location.hash);
      if (decoded) {
        if (snapshotsEqual(decoded, localState)) {
          // Reloading own synced URL (or default hash): load cleanly with no banner
          pendingSharedPayload = null;
          state = localState;
          if (!isDirtyFromDefault(state)) {
            history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        } else if (!hasSavedLocalState() || isDefaultState(localState)) {
          // Fresh browser or untouched default local state: auto-accept shared trip seamlessly
          pendingSharedPayload = null;
          state = decoded;
          saveState();
        } else {
          // Differs from existing non-default local edits: preview with Save / Keep Local options
          pendingSharedPayload = decoded;
          state = decoded;
          showSyncBanner('shared', uiLabel('syncSharedMsg', 'Previewing a shared Melbourne itinerary link.'));
        }
      }
    } catch (err) {
      console.warn('Invalid shared trip hash:', err);
    }
  } else if (isDirtyFromDefault(state)) {
    // Opened bare URL in a browser that already has saved edits: reflect saved state in #trip=
    syncUrlHash();
  }

  renderAll();
  fetchTripWeather();
  initScrollFadeFallback();
  syncWithCanonicalJson();

  // Measure sticky masthead height so side cockpit pane never tucks underneath it
  const mastheadEl = document.querySelector('.masthead');
  if (mastheadEl) {
    const syncHeaderOffset = () => {
      document.documentElement.style.setProperty('--header-h', `${Math.ceil(mastheadEl.getBoundingClientRect().height)}px`);
    };
    syncHeaderOffset();
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(syncHeaderOffset).observe(mastheadEl);
    }
    window.addEventListener('resize', syncHeaderOffset);
  }

  // Header, Cockpit Tabs & View Controls
  document.querySelectorAll('[data-main-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeMainTab = btn.dataset.mainTab;
      saveState({ isNavigationOnly: true });
      renderCockpitTabs();
    });
  });
  document.querySelectorAll('[data-side-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSideTab = btn.dataset.sideTab;
      saveState({ isNavigationOnly: true });
      renderCockpitTabs();
    });
  });
  window.matchMedia('(min-width: 1040px)').addEventListener('change', () => {
    renderCockpitTabs();
    renderDayMap();
  });
  document.getElementById('btn-view-day').addEventListener('click', () => setViewMode('day'));
  document.getElementById('btn-view-week').addEventListener('click', () => setViewMode('week'));
  document.getElementById('btn-back-day').addEventListener('click', () => setViewMode('day'));
  document.getElementById('btn-theme-toggle').addEventListener('click', cycleTheme);
  document.getElementById('btn-add-stop').addEventListener('click', () => openActivityDialog(state.selectedDay));
  document.getElementById('btn-toggle-food-pins')?.addEventListener('click', () => {
    state.showFoodPins = !state.showFoodPins;
    saveState({ isNavigationOnly: true });
    renderDayMap();
  });
  document.getElementById('btn-toggle-map')?.addEventListener('click', () => {
    mapCollapsed = !mapCollapsed;
    try { localStorage.setItem('melbourne_map_collapsed', mapCollapsed ? '1' : '0'); } catch (_) {}
    renderDayMap();
  });
  document.getElementById('btn-share-open').addEventListener('click', () => {
    document.getElementById('share-dialog').showModal();
  });
  document.getElementById('btn-reset-open').addEventListener('click', () => {
    document.getElementById('reset-dialog').showModal();
  });

  // Forms
  document.getElementById('activity-form').addEventListener('submit', saveActivity);
  document.getElementById('add-checklist-form').addEventListener('submit', addChecklistItem);

  // Share actions
  document.getElementById('btn-copy-share-link').addEventListener('click', copyShareLink);
  document.getElementById('btn-copy-markdown').addEventListener('click', async () => {
    await closeTopLayer(document.getElementById('share-dialog'));
    copyItineraryMarkdown();
  });
  document.getElementById('btn-print-trip').addEventListener('click', async () => {
    await closeTopLayer(document.getElementById('share-dialog'));
    window.print();
  });
  document.getElementById('btn-export-json').addEventListener('click', async () => {
    exportJson();
    await closeTopLayer(document.getElementById('share-dialog'));
    showToast(toastLabel('exportedJson', 'Exported JSON file'));
  });
  document.getElementById('input-import-json').addEventListener('change', (e) => {
    importJsonFile(e.target.files?.[0]);
    e.target.value = '';
  });

  // Reset confirmation
  document.getElementById('btn-confirm-reset').addEventListener('click', async () => {
    state = createStateFromCanonical(canonicalData);
    pendingSharedPayload = null;
    const banner = document.getElementById('sync-banner');
    if (banner) banner.hidden = true;
    if (window.location.hash.startsWith('#trip=')) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    saveState();
    await closeTopLayer(document.getElementById('reset-dialog'));
    renderAll();
    showToast(toastLabel('resetDone', 'Itinerary reset to default'));
  });

  // Sync banner actions
  document.getElementById('btn-sync-accept').addEventListener('click', () => {
    if (pendingSharedPayload) {
      state = pendingSharedPayload;
      pendingSharedPayload = null;
      saveState();
      document.getElementById('sync-banner').hidden = true;
      renderAll();
      showToast(toastLabel('savedShared', 'Shared trip saved to this device'));
    } else if (pendingRemotePayload) {
      state = pendingRemotePayload;
      pendingRemotePayload = null;
      saveState();
      document.getElementById('sync-banner').hidden = true;
      renderAll();
      showToast(toastLabel('loadedRemote', 'Loaded latest GitHub itinerary'));
    }
  });

  document.getElementById('btn-sync-dismiss').addEventListener('click', () => {
    if (pendingSharedPayload) {
      pendingSharedPayload = null;
      state = loadLocalState();
      updateSaveStatusText();
      syncUrlHash();
      renderAll();
      showToast(toastLabel('restoredLocal', 'Restored your local itinerary'));
    }
    pendingRemotePayload = null;
    document.getElementById('sync-banner').hidden = true;
  });

  // Cross-tab localStorage & theme synchronization
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY) {
      const nextTheme = e.newValue === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.theme = nextTheme;
      updateThemeButton();
      return;
    }
    if (e.key === STORAGE_KEY || e.key === null) {
      if (!pendingSharedPayload) {
        state = loadLocalState();
        updateSaveStatusText();
        renderAll();
        syncUrlHash();
      }
    }
  });

  // Toast pause on hover/focus
  const toast = document.getElementById('toast-popover');
  toast.addEventListener('pointerenter', () => clearTimeout(toastTimer));
  toast.addEventListener('pointerleave', scheduleToastDismiss);
  toast.addEventListener('focusin', () => clearTimeout(toastTimer));
  toast.addEventListener('focusout', scheduleToastDismiss);

  // Keyboard shortcuts [ and ] to move between days
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === '[' && state.selectedDay > 0) selectDay(state.selectedDay - 1);
    if (e.key === ']' && state.selectedDay < state.days.length - 1) selectDay(state.selectedDay + 1);
  });
}

window.addEventListener('DOMContentLoaded', init);
