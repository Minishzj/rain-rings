// Weather rings widget for Scriptable (free iPhone app)
// Medium widget: the place, today's date, today as two clocks (AM and PM) with rain and sun,
// a rain summary and the best time to go out.
// One 24 hour dial per day: noon on top, 18 on the right, midnight at the bottom, 6 on the left.
// The lighter blue part inside is daytime. Medium widget: today plus the next three days on the right. Large widget: a bigger dial with the next three days underneath.
// The web app has an "Add to widget" button that sends a place here.
// Open the script in Scriptable to add places, pick the default one, or use your location.
// For a different place in each widget, set that widget's parameter to a saved place name (Almere)
// or any place name, or name,lat,lon (Almere,52.37,5.21).
// Tap the widget to open the web app.

const APP_URL = "https://minishzj.github.io/rain-rings/";
const LIKELY = 50, MINMM = 0.1;
const S = 2; // drawing scale, the canvas is 1400 x 660 for a sharp picture
const SNOWCODE = c => (c >= 71 && c <= 77) || c === 85 || c === 86;

// Place choice. Order: widget parameter, a place you typed, your current location, Almere.
async function geoSearch(q) {
  const out = [];
  try {
    const j = await new Request("https://photon.komoot.io/api/?limit=5&q=" + encodeURIComponent(q)).loadJSON();
    (j.features || []).forEach(f => {
      const p = f.properties || {}, c = f.geometry.coordinates;
      const parts = [p.name, p.city || p.county, p.state, p.country].filter((v, i, a) => v && a.indexOf(v) === i);
      out.push({ name: p.name || q, label: parts.join(", "), lat: c[1], lon: c[0] });
    });
  } catch (e) {}
  if (!out.length) {
    try {
      const j = await new Request("https://geocoding-api.open-meteo.com/v1/search?count=5&name=" + encodeURIComponent(q)).loadJSON();
      (j.results || []).forEach(r => out.push({
        name: r.name, label: [r.name, r.admin1, r.country].filter(Boolean).join(", "), lat: r.latitude, lon: r.longitude
      }));
    } catch (e) {}
  }
  return out;
}

function kget(k, fb) { try { if (Keychain.contains(k)) return JSON.parse(Keychain.get(k)); } catch (e) {} return fb; }
function kset(k, v) { try { Keychain.set(k, JSON.stringify(v)); } catch (e) {} }
const loadSetting = () => kget("weather-rings-setting", null);
const saveSetting = v => kset("weather-rings-setting", v);
const loadPlaces = () => kget("weather-rings-places", []);
const savePlaces = v => kset("weather-rings-places", v);

// Type a place, search, pick one. Returns { name, lat, lon } or null.
async function typePlace() {
  while (true) {
    const q = new Alert();
    q.title = "Which place?";
    q.message = "A city, a village or a neighbourhood";
    q.addTextField("Where?", "");
    q.addAction("Search");
    q.addCancelAction("Cancel");
    if ((await q.presentAlert()) !== 0) return null;
    const text = q.textFieldValue(0).trim();
    if (!text) continue;
    const res = await geoSearch(text);
    if (!res.length) {
      const n = new Alert(); n.title = "Nothing found"; n.message = "Try another spelling"; n.addAction("OK"); await n.presentAlert();
      continue;
    }
    let pick = res[0];
    if (res.length > 1) {
      const m = new Alert(); m.title = "Pick one";
      res.forEach(r => m.addAction(r.label));
      m.addCancelAction("Back");
      const k = await m.presentSheet();
      if (k < 0) continue;
      pick = res[k];
    }
    return { name: pick.name, lat: pick.lat, lon: pick.lon };
  }
}

// Runs when you open the script in Scriptable.
async function chooser() {
  const a = new Alert();
  a.title = "Weather rings";
  const cur = loadSetting(), places = loadPlaces();
  a.message = (cur && cur.mode === "fixed" ? "Default: " + cur.place.name : "Default: your location") +
    (places.length ? "\nSaved: " + places.map(p => p.name).join(", ") : "") +
    "\nFor another place in a second widget, put its name in that widget's parameter.";
  a.addAction("Preview medium");
  a.addAction("Preview large");
  a.addAction("Add a place");
  a.addAction("Choose default place");
  a.addAction("Remove a place");
  a.addCancelAction("Close");
  const i = await a.presentSheet();
  if (i === 0) return "medium";
  if (i === 1) return "large";
  if (i === 2) {
    const p = await typePlace();
    if (!p) return "close";
    const list = loadPlaces().filter(x => x.name.toLowerCase() !== p.name.toLowerCase());
    list.push(p); savePlaces(list);
    saveSetting({ mode: "fixed", place: p });
    return "medium";
  }
  if (i === 3) {
    const m = new Alert(); m.title = "Default place";
    m.addAction("My location");
    places.forEach(p => m.addAction(p.name));
    m.addCancelAction("Back");
    const k = await m.presentSheet();
    if (k < 0) return "close";
    saveSetting(k === 0 ? { mode: "auto" } : { mode: "fixed", place: places[k - 1] });
    return "medium";
  }
  if (i === 4) {
    if (!places.length) return "close";
    const m = new Alert(); m.title = "Remove which place?";
    places.forEach(p => m.addAction(p.name));
    m.addCancelAction("Back");
    const k = await m.presentSheet();
    if (k < 0) return "close";
    const gone = places[k];
    savePlaces(places.filter((p, j) => j !== k));
    if (cur && cur.mode === "fixed" && cur.place.name === gone.name) saveSetting({ mode: "auto" });
    return "close";
  }
  return "close";
}

async function getPlace() {
  const param = (args.widgetParameter || "").trim();
  if (param) {
    const p = param.split(",");
    if (p.length >= 3 && !isNaN(parseFloat(p[1])) && !isNaN(parseFloat(p[2]))) {
      return { name: p[0].trim(), lat: parseFloat(p[1]), lon: parseFloat(p[2]) };
    }
    const saved = loadPlaces().find(x => x.name.toLowerCase() === param.toLowerCase());
    if (saved) return saved;
    const key = "weather-rings-geo-" + param.toLowerCase();
    const cached = kget(key, null);
    if (cached) return cached;
    const r = await geoSearch(param);
    if (r.length) {
      const place = { name: r[0].name, lat: r[0].lat, lon: r[0].lon };
      kset(key, place);
      return place;
    }
  }
  const set = loadSetting();
  if (set && set.mode === "fixed" && set.place) return set.place;
  try {
    Location.setAccuracyToThreeKilometers();
    const l = await Location.current();
    let name = "Here";
    try {
      const g = await Location.reverseGeocode(l.latitude, l.longitude);
      if (g && g[0]) name = g[0].locality || g[0].subLocality || g[0].administrativeArea || name;
    } catch (e) {}
    const place = { name: name, lat: l.latitude, lon: l.longitude };
    kset("weather-rings-place", place);
    return place;
  } catch (e) {
    return kget("weather-rings-place", { name: "Almere", lat: 52.37, lon: 5.21 });
  }
}

async function getAir(PLACE) {
  try {
    const url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon +
      "&hourly=european_aqi,pm2_5&timezone=auto&forecast_days=4&domains=cams_global";
    const j = await new Request(url).loadJSON();
    const m = {};
    (j.hourly.time || []).forEach((t, i) => {
      const a = j.hourly.european_aqi[i], pm = j.hourly.pm2_5[i];
      if (a != null && !(a === 0 && !pm)) m[t] = a;
    });
    return m;
  } catch (e) { return {}; }
}

async function getData(PLACE) {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon +
    "&hourly=precipitation,snowfall,precipitation_probability,weather_code,temperature_2m,wind_speed_10m,sunshine_duration" +
    "&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=4";
  return await new Request(url).loadJSON();
}

const frac = s => parseInt(s.slice(11, 13)) + parseInt(s.slice(14, 16)) / 60;
function hex2(a) { return "#" + a.map(v => Math.round(v).toString(16).padStart(2, "0")).join(""); }
function rainShade(mm) {
  const t = Math.min(1, Math.sqrt(mm / 4)), a = [190, 220, 246], z = [12, 52, 112];
  return hex2(a.map((v, i) => v + (z[i] - v) * t));
}
function sunShade(r) {
  r = Math.max(0, Math.min(1, r));
  const g = [168, 156, 138], p = [247, 221, 146], y = [242, 178, 40];
  const pair = r < 0.5 ? [g, p, r / 0.5] : [p, y, (r - 0.5) / 0.5];
  return hex2(pair[0].map((v, i) => v + (pair[1][i] - v) * pair[2]));
}

function build(data, aq, di) {
  const H = data.hourly, D = data.daily, day = D.time[di];
  const hrs = [];
  H.time.forEach((t, i) => {
    if (t.slice(0, 10) !== day) return;
    hrs.push({
      h: parseInt(t.slice(11, 13)),
      mm: H.precipitation[i] || 0,
      snowCm: (H.snowfall && H.snowfall[i]) || 0,
      p: H.precipitation_probability && H.precipitation_probability[i] != null ? H.precipitation_probability[i] : 0,
      code: H.weather_code[i] || 0,
      wind: H.wind_speed_10m[i] || 0,
      sun: H.sunshine_duration[i] || 0,
      t: H.temperature_2m[i],
      aqi: aq[t] != null ? aq[t] : null
    });
  });
  hrs.forEach(x => { x.snow = x.snowCm > 0.05 || (x.mm >= MINMM && SNOWCODE(x.code)); });
  // precipitation at hour h covers h-1 to h, so the slot starting at k uses hour k+1
  const slots = hrs.map((x, i) => ({ k: x.h, r: hrs[i + 1] || x, x: x }));
  return { hrs, slots, sr: frac(D.sunrise[di]), ss: frac(D.sunset[di]), tmax: D.temperature_2m_max[di], tmin: D.temperature_2m_min[di] };
}

function bestOut(d, nowH) {
  let from = Math.ceil(d.sr - 0.25), to = Math.floor(d.ss + 0.25);
  from = Math.max(from, Math.ceil(nowH - 0.34));
  const sc = [];
  let airBlocked = false;
  for (let k = from; k < to; k++) {
    const s = d.slots.find(o => o.k === k); if (!s) continue;
    const r = s.r, x = s.x, wet = r.mm >= MINMM && r.p >= LIKELY;
    if (x.aqi != null && x.aqi >= 80) airBlocked = true;
    if (wet || x.wind >= 50 || (x.aqi != null && x.aqi >= 80)) { sc.push(null); continue; }
    let v = 1 + Math.min(1, r.sun / 3600) * 2;
    if (r.mm >= MINMM) v -= 1;
    if (x.wind >= 35) v -= 1.5; else if (x.wind >= 20) v -= 0.5;
    if (x.aqi != null) { if (x.aqi >= 60) v -= 1.5; else if (x.aqi >= 40) v -= 0.3; }
    sc.push({ k: k, v: v });
  }
  let best = null;
  for (let i = 0; i < sc.length; i++) {
    if (!sc[i]) continue;
    let sum = 0;
    for (let L = 1; L <= 3 && i + L - 1 < sc.length && sc[i + L - 1]; L++) {
      sum += sc[i + L - 1].v;
      const val = sum / L + L * 0.8;
      if (!best || val > best.val) best = { s: sc[i].k, e: sc[i].k + L, val: val };
    }
  }
  if (best) return { s: best.s, e: best.e, time: best.s + " to " + best.e };
  if (sc.length === 0 && nowH >= d.ss - 0.25) return { over: true };
  if (airBlocked) return { none: "Poor air, stay in" };
  return { none: "Best to stay in" };
}

// short rain line for the rest of the day
function rainLine(d, nowH) {
  let a = null, b = null, snow = false;
  for (const s of d.slots) {
    if (s.k + 1 <= nowH) continue;
    const wet = s.r.mm >= MINMM && s.r.p >= LIKELY;
    if (wet && a == null) { a = s.k; snow = s.r.snow; }
    if (a != null) { if (wet) b = s.k + 1; else break; }
  }
  if (a == null) return { text: "No rain expected", wet: false };
  const w = snow ? "Snow " : "Rain ";
  if (a <= Math.floor(nowH)) return { text: w + "until " + b, wet: true };
  return { text: w + a + " to " + b, wet: true };
}

// Drawing helpers. All sizes are in a 700 wide space and scaled by S.
// One 24 hour dial: noon at the top, 18 on the right, midnight at the bottom, 6 on the left.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYC = "#2f5a80", NIGHTC = "#141b2b";
function pt(cx, cy, r, t) {
  const a = ((((t + 12) % 24) / 24) * 2 * Math.PI) - Math.PI / 2;
  return new Point((cx + r * Math.cos(a)) * S, (cy + r * Math.sin(a)) * S);
}
// Ring segments are filled shapes, so edges stay crisp. Each piece runs a hair past its end so neighbours leave no seam.
function arc(ctx, cx, cy, r, t0, t1, hex, width, alpha, noOverlap) {
  if (t1 <= t0) return;
  const full = t1 - t0 >= 23.99;
  const e1 = full || noOverlap ? t1 : t1 + 0.04;
  const r0 = r - width / 2, r1 = r + width / 2;
  const steps = Math.max(3, Math.ceil((e1 - t0) * 12));
  const path = new Path();
  for (let i = 0; i <= steps; i++) {
    const p = pt(cx, cy, r1, t0 + (e1 - t0) * i / steps);
    if (i === 0) path.move(p); else path.addLine(p);
  }
  for (let i = steps; i >= 0; i--) path.addLine(pt(cx, cy, r0, t0 + (e1 - t0) * i / steps));
  path.closeSubpath();
  ctx.addPath(path);
  ctx.setFillColor(new Color(hex, alpha == null ? 1 : alpha));
  ctx.fillPath();
}
function disc(ctx, cx, cy, r, d) {
  ctx.setFillColor(new Color(NIGHTC));
  ctx.fillEllipse(new Rect((cx - r) * S, (cy - r) * S, 2 * r * S, 2 * r * S));
  if (d.ss > d.sr) {
    // daytime is the part above the line from sunrise to sunset
    const path = new Path();
    const steps = Math.max(8, Math.ceil((d.ss - d.sr) * 4));
    for (let i = 0; i <= steps; i++) {
      const p = pt(cx, cy, r, d.sr + (d.ss - d.sr) * i / steps);
      if (i === 0) path.move(p); else path.addLine(p);
    }
    path.closeSubpath();
    ctx.addPath(path);
    ctx.setFillColor(new Color(DAYC));
    ctx.fillPath();
  }
}
function text(ctx, s, x, y, w, h, size, hex, bold, align) {
  ctx.setFont(bold ? Font.semiboldSystemFont(size * S) : Font.systemFont(size * S));
  ctx.setTextColor(new Color(hex));
  if (align === "c" && ctx.setTextAlignedCenter) ctx.setTextAlignedCenter();
  else if (align === "r" && ctx.setTextAlignedRight) ctx.setTextAlignedRight();
  else if (ctx.setTextAlignedLeft) ctx.setTextAlignedLeft();
  ctx.drawTextInRect(s, new Rect(x * S, y * S, w * S, h * S));
}

// R is the outer edge of the rain ring. mini = small dial with the rain ring only.
function dial(ctx, d, cx, cy, R, win, nowH, centerText, mini) {
  const k = R / 100;
  const W = mini ? Math.max(3, R * 0.17) : R * 0.1, gap = mini ? 2 : W * 0.55;
  const rr = R - W / 2;
  const sr = mini ? null : rr - W - gap;
  const dr = (mini ? rr - W / 2 : sr - W / 2) - (mini ? 1.5 : W * 0.5);
  disc(ctx, cx, cy, dr, d);
  // faint tracks
  arc(ctx, cx, cy, rr, 0, 24, "#2a3350", W, 1);
  if (!mini) arc(ctx, cx, cy, sr, 0, 24, "#2a3350", W, 1);
  // rain ring, only rain that is likely
  d.slots.forEach(s => {
    if (s.r.mm < MINMM || !(s.r.p >= LIKELY)) return;
    arc(ctx, cx, cy, rr, s.k, s.k + 1, s.r.snow ? "#ffffff" : rainShade(s.r.mm), W, 1);
  });
  // sun ring: daylight shades by how sunny each hour is
  if (!mini) {
    for (let h = 0; h < 24; h++) {
      const s = d.slots.find(o => o.k === h); if (!s) continue;
      const a0 = Math.max(h, d.sr), a1 = Math.min(h + 1, d.ss);
      if (a1 <= a0) continue;
      arc(ctx, cx, cy, sr, a0, a1, sunShade(s.r.sun / ((a1 - a0) * 3600)), W, 1);
    }
  }
  // best time arc outside the rain ring
  if (win && win.s != null) {
    const bw = Math.max(3, 5 * k);
    arc(ctx, cx, cy, R + 3 * k + bw / 2, win.s, win.e, "#3ddc97", bw, 1, true);
  }
  // now hand
  if (nowH != null) {
    const p0 = pt(cx, cy, dr * (mini ? 0.2 : 0.55), nowH), p1 = pt(cx, cy, R + 3 * k, nowH);
    const hand = new Path(); hand.move(p0); hand.addLine(p1);
    ctx.addPath(hand); ctx.setStrokeColor(Color.white()); ctx.setLineWidth(Math.max(2, 3 * k) * S); ctx.strokePath();
  }
  if (!mini) {
    // hour marks inside the disc: 12 top, 18 right, 0 bottom, 6 left
    const ls = Math.max(10, R * 0.085), lr = dr - ls * 1.1;
    [[12, "12"], [18, "18"], [0, "0"], [6, "6"]].forEach(m => {
      const p = pt(cx, cy, lr, m[0]);
      text(ctx, m[1], p.x / S - 20, p.y / S - ls * 0.62, 40, ls * 1.3, ls, "#8fa0bd", false, "c");
    });
    if (centerText) text(ctx, centerText, cx - 70, cy - R * 0.28, 140, R * 0.5, R * 0.42, "#ffffff", true, "c");
  }
}

function dayInfo(data, aq, di) {
  const d = build(data, aq, di), best = bestOut(d, 0);
  const date = new Date(); date.setDate(date.getDate() + di);
  return { d, best, name: DAYS[date.getDay()] + " " + date.getDate(), hl: Math.round(d.tmax) + "\u00b0 / " + Math.round(d.tmin) + "\u00b0" };
}

async function createWidget(family) {
  const w = new ListWidget();
  w.url = APP_URL;
  w.backgroundColor = new Color("#0f1420");
  w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  const PLACE = await getPlace();
  let data, aq = {};
  try { [data, aq] = await Promise.all([getData(PLACE), getAir(PLACE)]); } catch (e) {
    const t = w.addText("Can't reach the weather service"); t.textColor = Color.white(); t.font = Font.systemFont(14);
    return w;
  }
  const large = family === "large" || family === "extraLarge";
  const HH = large ? 735 : 330;
  const now = new Date();
  const nowH = now.getHours() + now.getMinutes() / 60;
  const d = build(data, aq, 0), best = bestOut(d, nowH);
  const rain = rainLine(d, nowH);
  const dateText = DAYS[now.getDay()] + " " + now.getDate() + " " + MON[now.getMonth()];
  let curT = d.tmax;
  const x = d.hrs.find(o => o.h === now.getHours()); if (x && x.t != null) curT = x.t;
  const hl = Math.round(d.tmax) + "\u00b0 / " + Math.round(d.tmin) + "\u00b0";
  const goText = best.time ? "Go out " + best.time : (best.over ? "Daylight is over" : best.none || "Not today");
  const days = [1, 2, 3].map(i => dayInfo(data, aq, i));

  const ctx = new DrawContext();
  ctx.size = new Size(700 * S, HH * S); ctx.opaque = false; ctx.respectScreenScale = false;
  ctx.setFillColor(new Color("#0f1420")); ctx.fillRect(new Rect(0, 0, 700 * S, HH * S));
  const T = Math.round(curT) + "\u00b0";

  if (!large) {
    // left column
    text(ctx, PLACE.name, 26, 22, 262, 40, 30, "#ffffff", true);
    text(ctx, dateText, 26, 64, 250, 26, 18, "#8b95a8", false);
    text(ctx, hl, 26, 112, 250, 32, 26, "#c9d2e2", false);
    text(ctx, rain.text, 26, 152, 260, 28, 21, rain.wet ? "#7fb6f2" : "#8b95a8", false);
    text(ctx, "Go out", 26, 232, 250, 24, 17, "#8b95a8", false);
    text(ctx, best.time ? best.time : (best.over ? "Daylight is over" : best.none || "Not today"), 26, best.time ? 252 : 256, 262, 44, best.time ? 34 : 24, "#3ddc97", true);
    // big dial, vertically centred, with the next days lined up on the same centre line
    dial(ctx, d, 428, 165, 118, best, nowH, T, false);
    days.forEach((o, i) => {
      const cy = 62 + i * 103;
      text(ctx, o.name, 578, cy - 26, 80, 22, 17, "#ffffff", true);
      text(ctx, o.hl, 578, cy - 2, 80, 20, 14, "#8b95a8", false);
      dial(ctx, o.d, 656, cy, 21, o.best, null, null, true);
    });
  } else {
    text(ctx, PLACE.name, 26, 22, 440, 40, 30, "#ffffff", true);
    text(ctx, dateText, 26, 64, 300, 26, 18, "#8b95a8", false);
    text(ctx, hl, 374, 24, 300, 34, 26, "#c9d2e2", false, "r");
    dial(ctx, d, 350, 268, 150, best, nowH, T, false);
    text(ctx, rain.text, 50, 442, 600, 30, 22, rain.wet ? "#7fb6f2" : "#8b95a8", false, "c");
    text(ctx, goText, 50, 478, 600, 44, 32, "#3ddc97", true, "c");
    ctx.setFillColor(new Color("#222b42")); ctx.fillRect(new Rect(26 * S, 540 * S, 648 * S, 2 * S));
    days.forEach((o, i) => {
      const mx = 116 + i * 234;
      text(ctx, o.name, mx - 100, 556, 200, 30, 24, "#ffffff", true, "c");
      dial(ctx, o.d, mx, 640, 50, o.best, null, null, true);
      text(ctx, o.hl, mx - 100, 700, 200, 26, 18, "#8b95a8", false, "c");
    });
  }
  w.backgroundImage = ctx.getImage();
  return w;
}

const qp = args.queryParameters || {};
let go;
if (config.runsInWidget) go = config.widgetFamily || "medium";
else if (qp.lat && qp.lon && !isNaN(parseFloat(qp.lat)) && !isNaN(parseFloat(qp.lon))) {
  // sent from the web app: save the place and make it the default
  const p = { name: qp.name || "My place", lat: parseFloat(qp.lat), lon: parseFloat(qp.lon) };
  const list = loadPlaces().filter(x => x.name.toLowerCase() !== p.name.toLowerCase());
  list.push(p); savePlaces(list);
  saveSetting({ mode: "fixed", place: p });
  const n = new Alert(); n.title = "Saved"; n.message = p.name + " is now your place."; n.addAction("OK"); await n.presentAlert();
  go = "medium";
} else go = await chooser();
if (go === "medium" || go === "large" || go === "small" || go === "extraLarge") {
  const widget = await createWidget(go);
  if (config.runsInWidget) Script.setWidget(widget);
  else if (go === "large") await widget.presentLarge(); else await widget.presentMedium();
}
Script.complete();
