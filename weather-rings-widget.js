// Weather rings widget for Scriptable (free iPhone app)
// Medium widget: today as two clocks (AM and PM), with rain, sun and the best time to go out.
// Put a place in the widget parameter as: name,lat,lon   for example: Almere,52.37,5.21
// Tap the widget to open the web app.

const APP_URL = "https://minishzj.github.io/rain-rings/";
const param = (args.widgetParameter || "Almere,52.37,5.21").split(",");
const PLACE = { name: param[0].trim(), lat: parseFloat(param[1]), lon: parseFloat(param[2]) };

const LIKELY = 50, MINMM = 0.1;
const SNOWCODE = c => (c >= 71 && c <= 77) || c === 85 || c === 86;

async function getAir() {
  try {
    const url = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon +
      "&hourly=european_aqi,pm2_5&timezone=auto&forecast_days=1&domains=cams_global";
    const j = await new Request(url).loadJSON();
    const m = {};
    (j.hourly.time || []).forEach((t, i) => {
      const a = j.hourly.european_aqi[i], pm = j.hourly.pm2_5[i];
      if (a != null && !(a === 0 && !pm)) m[t] = a;
    });
    return m;
  } catch (e) { return {}; }
}

async function getData() {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=" + PLACE.lat + "&longitude=" + PLACE.lon +
    "&hourly=precipitation,snowfall,precipitation_probability,weather_code,temperature_2m,wind_speed_10m,sunshine_duration" +
    "&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=1";
  return await new Request(url).loadJSON();
}

const frac = s => parseInt(s.slice(11, 13)) + parseInt(s.slice(14, 16)) / 60;
function rainShade(mm) {
  const t = Math.min(1, Math.sqrt(mm / 4)), a = [190, 220, 246], z = [12, 52, 112];
  return new Color("#" + a.map((v, i) => Math.round(v + (z[i] - v) * t).toString(16).padStart(2, "0")).join(""));
}
function sunShade(r) {
  r = Math.max(0, Math.min(1, r));
  const g = [168, 156, 138], p = [247, 221, 146], y = [242, 178, 40];
  const pair = r < 0.5 ? [g, p, r / 0.5] : [p, y, (r - 0.5) / 0.5];
  const c = pair[0].map((v, i) => Math.round(v + (pair[1][i] - v) * pair[2]));
  return new Color("#" + c.map(v => v.toString(16).padStart(2, "0")).join(""));
}

function build(data, aq) {
  const H = data.hourly, D = data.daily;
  const hrs = H.time.map((t, i) => ({
    h: parseInt(t.slice(11, 13)),
    mm: H.precipitation[i] || 0,
    snowCm: (H.snowfall && H.snowfall[i]) || 0,
    p: H.precipitation_probability && H.precipitation_probability[i] != null ? H.precipitation_probability[i] : 0,
    code: H.weather_code[i] || 0,
    wind: H.wind_speed_10m[i] || 0,
    sun: H.sunshine_duration[i] || 0,
    t: H.temperature_2m[i],
    aqi: aq[t] != null ? aq[t] : null
  }));
  hrs.forEach(x => { x.snow = x.snowCm > 0.05 || (x.mm >= MINMM && SNOWCODE(x.code)); });
  // precipitation at hour h covers h-1 to h, so the slot starting at k uses hour k+1
  const slots = hrs.map((x, i) => ({ k: x.h, r: hrs[i + 1] || x, x: x }));
  return { hrs, slots, sr: frac(D.sunrise[0]), ss: frac(D.sunset[0]), tmax: D.temperature_2m_max[0], tmin: D.temperature_2m_min[0] };
}

function bestOut(d) {
  const now = new Date();
  let from = Math.ceil(d.sr - 0.25), to = Math.floor(d.ss + 0.25);
  from = Math.max(from, now.getHours() + (now.getMinutes() > 20 ? 1 : 0));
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
  if (best) return { s: best.s, e: best.e, text: "Go out " + best.s + " to " + best.e };
  if (sc.length === 0 && now.getHours() + now.getMinutes() / 60 >= d.ss - 0.25) return { text: "Daylight is over" };
  if (airBlocked) return { text: "Poor air, stay in" };
  return { text: "Best to stay in" };
}

// drawing helpers: angle 0 is 12 o'clock, clockwise, t in hours on a 12 hour face
function pt(cx, cy, r, t) {
  const a = (t / 12) * 2 * Math.PI - Math.PI / 2;
  return new Point(cx + r * Math.cos(a), cy + r * Math.sin(a));
}
function arc(ctx, cx, cy, r, t0, t1, color, width) {
  if (t1 <= t0) return;
  const path = new Path();
  const steps = Math.max(2, Math.ceil((t1 - t0) * 6));
  for (let i = 0; i <= steps; i++) {
    const p = pt(cx, cy, r, t0 + (t1 - t0) * i / steps);
    if (i === 0) path.move(p); else path.addLine(p);
  }
  ctx.addPath(path);
  ctx.setStrokeColor(color);
  ctx.setLineWidth(width);
  ctx.strokePath();
}
function face(ctx, d, base, cx, cy, R, label, bestWin) {
  const hair = new Color("#8a93a6", 0.45), W = R * 0.16, gap = W * 0.9;
  const rr = R, sr = R - W - gap;
  // hairlines
  [rr, sr].forEach(r => arc(ctx, cx, cy, r, 0, 11.99, hair, 1.5));
  // rain ring
  d.slots.forEach(s => {
    if (s.k < base || s.k >= base + 12 || s.r.mm < MINMM) return;
    const dashed = !(s.r.p >= LIKELY);
    const col = s.r.snow ? Color.white() : rainShade(s.r.mm);
    if (s.r.snow) arc(ctx, cx, cy, rr, s.k - base, s.k - base + 1, new Color("#6478a0", 0.7), W + 3);
    arc(ctx, cx, cy, rr, s.k - base, s.k - base + 1, dashed ? new Color(col.hex, 0.5) : col, W);
  });
  // sun ring: night line then daylight shades
  const night = new Color("#6f8fe6");
  [[base, d.sr], [d.ss, base + 12]].forEach(p => {
    const a = Math.max(p[0], base), b = Math.min(p[1], base + 12);
    if (b > a) arc(ctx, cx, cy, sr, a - base, b - base, night, W * 0.4);
  });
  for (let k = base; k < base + 12; k++) {
    const s = d.slots.find(o => o.k === k); if (!s) continue;
    const a0 = Math.max(k, d.sr), a1 = Math.min(k + 1, d.ss);
    if (a1 <= a0) continue;
    arc(ctx, cx, cy, sr, a0 - base, a1 - base, sunShade(s.r.sun / ((a1 - a0) * 3600)), W);
  }
  // best time arc
  if (bestWin && bestWin.s != null) {
    const a = Math.max(bestWin.s, base), b = Math.min(bestWin.e, base + 12);
    if (b > a) arc(ctx, cx, cy, rr + W * 0.85, a - base, b - base, new Color("#2f9e6a"), 5);
  }
  // now hand
  const now = new Date(), h = now.getHours() + now.getMinutes() / 60;
  if (h >= base && h < base + 12) {
    const p0 = pt(cx, cy, sr - W, h - base), p1 = pt(cx, cy, rr + W * 0.5, h - base);
    const hand = new Path(); hand.move(p0); hand.addLine(p1);
    ctx.addPath(hand); ctx.setStrokeColor(Color.white()); ctx.setLineWidth(5); ctx.strokePath();
  }
  ctx.setFont(Font.semiboldSystemFont(22));
  ctx.setTextColor(new Color("#9aa4b4"));
  ctx.drawTextInRect(label, new Rect(cx - 30, cy - 14, 60, 28));
}

async function createWidget() {
  const w = new ListWidget();
  w.url = APP_URL;
  w.backgroundColor = new Color("#0f1420");
  let data;
  let aq = {};
  try { [data, aq] = await Promise.all([getData(), getAir()]); } catch (e) {
    const t = w.addText("Can't reach the weather service"); t.textColor = Color.white(); t.font = Font.systemFont(14);
    return w;
  }
  const d = build(data, aq), best = bestOut(d);
  const SZ = new Size(700, 330), ctx = new DrawContext();
  ctx.size = SZ; ctx.opaque = false; ctx.respectScreenScale = true;
  ctx.setFillColor(new Color("#0f1420")); ctx.fillRect(new Rect(0, 0, SZ.width, SZ.height));
  // left text
  ctx.setTextColor(Color.white()); ctx.setFont(Font.semiboldSystemFont(34));
  ctx.drawTextInRect("Today", new Rect(22, 20, 240, 44));
  ctx.setFont(Font.systemFont(26)); ctx.setTextColor(new Color("#9aa4b4"));
  ctx.drawTextInRect(Math.round(d.tmax) + "° / " + Math.round(d.tmin) + "°", new Rect(22, 68, 240, 36));
  ctx.drawTextInRect(PLACE.name, new Rect(22, 104, 240, 34));
  ctx.setFont(Font.semiboldSystemFont(26)); ctx.setTextColor(new Color("#5fd29b"));
  ctx.drawTextInRect(best.text, new Rect(22, 262, 260, 44));
  // faces
  face(ctx, d, 0, 360, 165, 95, "AM", best);
  face(ctx, d, 12, 560, 165, 95, "PM", best);
  w.backgroundImage = ctx.getImage();
  return w;
}

const widget = await createWidget();
if (config.runsInWidget) Script.setWidget(widget); else await widget.presentMedium();
Script.complete();
