// Weather rings widget for Scriptable (free iPhone app)
// Medium widget: your current city, today as two clocks (AM and PM) with rain and sun,
// a rain summary and the best time to go out. After sunset it shows tomorrow.
// It uses your current location. To pin a place instead, set the widget parameter to: name,lat,lon
// for example: Almere,52.37,5.21
// Tap the widget to open the web app.

const APP_URL = "https://minishzj.github.io/rain-rings/";
const LIKELY = 50, MINMM = 0.1;
const S = 2; // drawing scale, the canvas is 1400 x 660 for a sharp picture
const SNOWCODE = c => (c >= 71 && c <= 77) || c === 85 || c === 86;

async function getPlace() {
  const p = (args.widgetParameter || "").split(",");
  if (p.length >= 3 && !isNaN(parseFloat(p[1])) && !isNaN(parseFloat(p[2]))) {
    return { name: p[0].trim(), lat: parseFloat(p[1]), lon: parseFloat(p[2]) };
  }
  try {
    Location.setAccuracyToThreeKilometers();
    const l = await Location.current();
    let name = "Here";
    try {
      const g = await Location.reverseGeocode(l.latitude, l.longitude);
      if (g && g[0]) name = g[0].locality || g[0].subLocality || g[0].administrativeArea || name;
    } catch (e) {}
    const place = { name: name, lat: l.latitude, lon: l.longitude };
    try { Keychain.set("weather-rings-place", JSON.stringify(place)); } catch (e) {}
    return place;
  } catch (e) {
    try { if (Keychain.contains("weather-rings-place")) return JSON.parse(Keychain.get("weather-rings-place")); } catch (e2) {}
    return { name: "Almere", lat: 52.37, lon: 5.21 };
  }
}

async function getAir(PLACE) {
  try {
    const url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon +
      "&hourly=european_aqi,pm2_5&timezone=auto&forecast_days=2&domains=cams_global";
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
    "&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=2";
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

// drawing helpers. All sizes are in a 700 x 330 space and scaled by S.
// Angle 0 is 12 o'clock, clockwise, t in hours on a 12 hour face.
function pt(cx, cy, r, t) {
  const a = (t / 12) * 2 * Math.PI - Math.PI / 2;
  return new Point((cx + r * Math.cos(a)) * S, (cy + r * Math.sin(a)) * S);
}
function arc(ctx, cx, cy, r, t0, t1, hex, width, alpha) {
  if (t1 <= t0) return;
  const path = new Path();
  const steps = Math.max(2, Math.ceil((t1 - t0) * 16));
  for (let i = 0; i <= steps; i++) {
    const p = pt(cx, cy, r, t0 + (t1 - t0) * i / steps);
    if (i === 0) path.move(p); else path.addLine(p);
  }
  ctx.addPath(path);
  ctx.setStrokeColor(new Color(hex, alpha == null ? 1 : alpha));
  ctx.setLineWidth(width * S);
  ctx.strokePath();
}
function text(ctx, s, x, y, w, h, size, hex, bold, align) {
  ctx.setFont(bold ? Font.semiboldSystemFont(size * S) : Font.systemFont(size * S));
  ctx.setTextColor(new Color(hex));
  if (align === "c" && ctx.setTextAlignedCenter) ctx.setTextAlignedCenter();
  else if (ctx.setTextAlignedLeft) ctx.setTextAlignedLeft();
  ctx.drawTextInRect(s, new Rect(x * S, y * S, w * S, h * S));
}

function face(ctx, d, base, cx, cy, R, label, win, nowH) {
  const W = R * 0.17, gap = W * 0.8;
  const rr = R - W / 2, sr = rr - W - gap;
  // faint tracks
  arc(ctx, cx, cy, rr, 0, 11.99, "#2a3350", W, 1);
  arc(ctx, cx, cy, sr, 0, 11.99, "#2a3350", W, 1);
  // rain ring
  d.slots.forEach(s => {
    if (s.k < base || s.k >= base + 12 || s.r.mm < MINMM) return;
    const dashed = !(s.r.p >= LIKELY);
    const col = s.r.snow ? "#ffffff" : rainShade(s.r.mm);
    arc(ctx, cx, cy, rr, s.k - base, s.k - base + 1, col, W, dashed ? 0.5 : 1);
  });
  // sun ring: night shade, then daylight shades
  [[base, d.sr], [d.ss, base + 12]].forEach(p => {
    const a = Math.max(p[0], base), b = Math.min(p[1], base + 12);
    if (b > a) arc(ctx, cx, cy, sr, a - base, b - base, "#3d4f8f", W, 1);
  });
  for (let k = base; k < base + 12; k++) {
    const s = d.slots.find(o => o.k === k); if (!s) continue;
    const a0 = Math.max(k, d.sr), a1 = Math.min(k + 1, d.ss);
    if (a1 <= a0) continue;
    arc(ctx, cx, cy, sr, a0 - base, a1 - base, sunShade(s.r.sun / ((a1 - a0) * 3600)), W, 1);
  }
  // best time arc, outside the rain ring
  if (win && win.s != null) {
    const a = Math.max(win.s, base), b = Math.min(win.e, base + 12);
    if (b > a) arc(ctx, cx, cy, rr + W / 2 + 5, a - base, b - base, "#3ddc97", 4.5, 1);
  }
  // now hand
  if (nowH != null && nowH >= base && nowH < base + 12) {
    const t = nowH - base;
    const p0 = pt(cx, cy, sr - W / 2 - 2, t), p1 = pt(cx, cy, rr + W / 2 + 2, t);
    const hand = new Path(); hand.move(p0); hand.addLine(p1);
    ctx.addPath(hand); ctx.setStrokeColor(Color.white()); ctx.setLineWidth(3.5 * S); ctx.strokePath();
  }
  text(ctx, label, cx - 30, cy - 12, 60, 24, 17, "#9aa4b4", true, "c");
}

async function createWidget() {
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
  const now = new Date();
  const nowH = now.getHours() + now.getMinutes() / 60;
  let di = 0, d = build(data, aq, 0), best = bestOut(d, nowH), tomorrow = false;
  if (best.over && data.daily.time.length > 1) {
    di = 1; d = build(data, aq, 1); best = bestOut(d, 0); tomorrow = true;
  }
  const hereH = tomorrow ? null : nowH;
  const rain = rainLine(d, tomorrow ? 0 : nowH);
  // current temperature
  let curT = d.tmax;
  if (!tomorrow) { const x = d.hrs.find(o => o.h === now.getHours()); if (x && x.t != null) curT = x.t; }

  const ctx = new DrawContext();
  ctx.size = new Size(700 * S, 330 * S); ctx.opaque = false; ctx.respectScreenScale = false;
  ctx.setFillColor(new Color("#0f1420")); ctx.fillRect(new Rect(0, 0, 700 * S, 330 * S));

  // left column
  text(ctx, PLACE.name, 26, 22, 250, 40, 30, "#ffffff", true);
  text(ctx, tomorrow ? "Tomorrow" : "Now", 26, 66, 250, 26, 18, "#8b95a8", false);
  text(ctx, Math.round(curT) + "°", 26, 86, 250, 70, 58, "#ffffff", true);
  text(ctx, Math.round(d.tmax) + "° / " + Math.round(d.tmin) + "°", 26, 158, 250, 28, 20, "#8b95a8", false);
  text(ctx, rain.text, 26, 192, 250, 28, 21, rain.wet ? "#7fb6f2" : "#8b95a8", false);
  if (best.time) {
    text(ctx, "Go out", 26, 238, 250, 24, 17, "#8b95a8", false);
    text(ctx, best.time, 26, 258, 250, 40, 32, "#3ddc97", true);
  } else {
    text(ctx, "Go out", 26, 238, 250, 24, 17, "#8b95a8", false);
    text(ctx, best.none || "Not today", 26, 262, 250, 36, 24, "#3ddc97", true);
  }

  // faces
  const R = 80, cy = 165;
  face(ctx, d, 0, 382, cy, R, "AM", best, hereH);
  face(ctx, d, 12, 580, cy, R, "PM", best, hereH);
  w.backgroundImage = ctx.getImage();
  return w;
}

const widget = await createWidget();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
