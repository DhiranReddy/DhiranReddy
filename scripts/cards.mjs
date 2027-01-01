// Draws every README card into cards/. Runs daily from .github/workflows/metrics.yml.
import fs from "node:fs/promises";

// ---- Live data -------------------------------------------------------------
const login = process.env.GITHUB_REPOSITORY_OWNER || "DhiranReddy";
const query = `query($login:String!){user(login:$login){
  repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){nodes{languages(first:10){edges{size node{name}}}}}
  contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}`;
const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json"},
  body: JSON.stringify({query, variables: {login}}),
});
const out = await res.json();
if (!res.ok || out.errors) throw new Error(JSON.stringify(out.errors || out));
const {repositories, contributionsCollection: {contributionCalendar: cal}} = out.data.user;
const days = cal.weeks.flatMap(w => w.contributionDays).map(d => ({date: d.date, n: d.contributionCount}));

const sumBy = (items, key, value) => {
  const sums = {};
  for (const i of items) sums[key(i)] = (sums[key(i)] || 0) + value(i);
  return sums;
};
const fmt = n => n.toLocaleString("en-US");
const monthNames = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const months = Object.entries(sumBy(days, d => d.date.slice(0, 7), d => d.n)).slice(-12).map(([m, n]) => ({month: m.slice(5) - 1, n}));
const byWeekday = sumBy(days, d => new Date(d.date).getUTCDay(), d => d.n);
const weekdays = "Sun Mon Tue Wed Thu Fri Sat".split(" ").map((label, i) => ({label, n: byWeekday[i] || 0}));
const activeDays = days.filter(d => d.n).length;
let streak = 0, run = 0;
for (const d of days) streak = Math.max(streak, run = d.n ? run + 1 : 0);
const bytes = Object.entries(sumBy(repositories.nodes.flatMap(r => r.languages.edges), e => e.node.name, e => e.size)).sort((a, b) => b[1] - a[1]);
const totalBytes = bytes.reduce((n, b) => n + b[1], 0) || 1;
const langs = bytes.slice(0, 4).map(([name, n]) => ({name, share: n / totalBytes}));
if (bytes.length > 4) langs.push({name: "Other", share: 1 - langs.reduce((n, l) => n + l.share, 0)});

// ---- Colour: one hue per month, blended day by day --------------------------
const hues = ["#7fb2ee", "#7cc7e8", "#74d0cf", "#74d1ac", "#86d08a", "#a9d479", "#d9d46a", "#f5c95f", "#f8ab68", "#f48f83", "#e98bb8", "#a995ee"];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, "0")).join("");
const dayHue = date => {
  const m = date.slice(5, 7) - 1, k = (date.slice(8) - 15) / 31;
  return mix(hues[m], hues[(m + (k < 0 ? 11 : 1)) % 12], Math.abs(k));
};

// ---- Drawing ---------------------------------------------------------------
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const t = (x, y, cls, s, anchor = "start") => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${esc(s)}</text>`;
const f = n => +n.toFixed(1);
// Isometric block: (x, y) is the back corner of its footprint; a, b are half its width and depth.
const block = (x, y, a, b, h, hue) =>
  `<path fill="${hue}" d="M${f(x)} ${f(y - h)}l${f(a)} ${f(b)}l${f(-a)} ${f(b)}l${f(-a)} ${f(-b)}z"/>`
  + `<path fill="${mix(hue, "#1c2340", .15)}" d="M${f(x - a)} ${f(y + b - h)}l${f(a)} ${f(b)}v${f(h)}l${f(-a)} ${f(-b)}z"/>`
  + `<path fill="${mix(hue, "#1c2340", .3)}" d="M${f(x + a)} ${f(y + b - h)}l${f(-a)} ${f(b)}v${f(h)}l${f(a)} ${f(-b)}z"/>`;

const calendar = c => {
  const a = 12.7, b = 7.3, peak = Math.max(1, ...days.map(d => d.n)), first = new Date(days[0].date).getUTCDay();
  return days.map((d, i) => ({...d, w: Math.floor((i + first) / 7), k: (i + first) % 7}))
    .sort((p, q) => p.w + p.k - q.w - q.k) // back to front, so nearer blocks cover farther ones
    .map(d => {
      const x = 105 + (d.w - d.k) * a, y = 136 + (d.w + d.k) * b, s = Math.sqrt(d.n / peak);
      return d.n ? `<g class="rise" style="animation-delay:${f(d.w * .03)}s">${block(x, y, a - .7, b - .4, 5 + 70 * s, mix(c.bg, dayHue(d.date), c.low + (1 - c.low) * s))}</g>`
        : block(x, y, a - .7, b - .4, 2, c.empty);
    }).join("");
};

const radar = (cx, cy, r) => {
  const max = Math.max(1, ...weekdays.map(d => d.n));
  const p = (i, k) => { const g = i / 7 * 2 * Math.PI - Math.PI / 2; return [f(cx + Math.cos(g) * r * k), f(cy + Math.sin(g) * r * k)]; };
  const ring = k => `M${weekdays.map((_, i) => p(i, k)).join("L")}Z`;
  return `<path class="grid" d="${[.25, .5, .75, 1].map(ring).join("")}${weekdays.map((_, i) => `M${cx} ${cy}L${p(i, 1)}`).join("")}"/>`
    + `<path d="M${weekdays.map((d, i) => p(i, d.n / max)).join("L")}Z" fill="${hues[11]}" fill-opacity=".35" stroke="${hues[11]}" stroke-width="2.5" stroke-linejoin="round"/>`
    + weekdays.map((d, i) => { const [x, y] = p(i, d.n === max ? 1.32 : 1.2); return t(x, y + 5, d.n === max ? "b" : "m", d.n === max ? `${d.label} ${fmt(d.n)}` : d.label, "middle"); }).join("");
};

const langHues = [hues[0], hues[7], hues[9], hues[4], "#b4bcc8"];
const donut = (cx, cy, r, c) => {
  let g = -Math.PI / 2;
  const at = (k, R) => `${f(cx + Math.cos(k) * R)} ${f(cy + Math.sin(k) * R)}`;
  const arcs = [], cuts = [], legend = [];
  langs.forEach((l, i) => {
    const e = g + Math.min(l.share, .9999) * 2 * Math.PI;
    arcs.push(`<path d="M${at(g, r)}A${r} ${r} 0 ${l.share > .5 ? 1 : 0} 1 ${at(e, r)}" fill="none" stroke="${langHues[i]}" stroke-width="30"/>`);
    cuts.push(`<path d="M${at(g, r - 17)}L${at(g, r + 17)}" stroke="${c.bg}" stroke-width="2.5"/>`);
    const y = cy - 50 + i * 27;
    legend.push(`<rect x="${cx + r + 36}" y="${y - 12}" width="14" height="14" rx="4" fill="${langHues[i]}"/>` + t(cx + r + 58, y, "m", `${l.name} ${Math.round(l.share * 100)}%`));
    g = e;
  });
  return [...arcs, ...cuts, ...legend].join("");
};

const overview = c => t(30, 52, "name", "Dhiran Reddy") + t(31, 78, "role", "Backend & Applied AI Engineer")
  + calendar(c) + radar(655, 168, 96) + donut(108, 440, 62, c)
  + [[cal.totalContributions, "contributions"], [activeDays, "active days"], [streak, "days, best streak"]].map(([n, label], i) =>
    `<text x="${[30, 218, 384][i]}" y="570"><tspan class="num">${fmt(n)}</tspan><tspan class="m" dx="7">${label}</tspan></text>`).join("");

const title = (s, hue) => block(34, 22, 10, 5.8, 9, hue) + t(54, 37, "h", s);
const monthly = () => {
  const max = Math.max(1, ...months.map(m => m.n));
  return title("Month by month", hues[8]) + months.map((m, i) => {
    const x = 24 + i * 29.8, h = m.n ? Math.max(3, m.n / max * 106) : 0;
    return `<rect x="${f(x)}" y="${f(184 - h)}" width="22" height="${f(h)}" rx="${f(Math.min(5, h / 2))}" fill="${hues[m.month]}"/>`
      + (m.n ? t(f(x + 11), f(178 - h), "v", m.n, "middle") : "") + t(f(x + 11), 204, "s", monthNames[m.month], "middle");
  }).join("");
};

// Edit by hand: tools, then projects as [name, what it does, proof, hue].
const tools = ["Python", "FastAPI", "TypeScript", "Node.js", "PostgreSQL", "MongoDB", "Azure", "Docker", "MCP", "RAG"];
const projects = {
  signal: ["Signal", "ASL fingerspelling to live captions", "90.9% A-Z accuracy on unseen photos", 0],
  arc: ["Arc", "Sprints planned around real availability", "1,459 automated tests, 214 API routes", 8],
  atlas: ["Atlas", "Cited answers from your documents", "Every answer names its source files", 4],
  vector: ["Vector Daily", "AI news without the repeats", "Telegram, Slack, Discord and email", 11],
  wandrai: ["WandrAI", "Group trips planned around everyone", "287 automated tests, 158 API endpoints", 6],
  standpoint: ["Standpoint", "See your seat's view before you book", "5,000 buyers at once, no seat sold twice", 2],
};
const toolkit = c => {
  let x = 24, y = 64;
  return title("What I work with", hues[3]) + tools.map((s, i) => {
    const w = Math.round(s.length * 8.3 + 24);
    if (x + w > 380) { x = 24; y += 47; }
    const chip = `<rect x="${x}" y="${y}" width="${w}" height="36" rx="10" fill="${mix(c.bg, hues[i * 5 % 12], c.tint)}"/>` + t(x + w / 2, y + 23, "chip", s, "middle");
    x += w + 9;
    return chip;
  }).join("");
};
const project = ([name, what, proof, hue]) => [[0, 0, 34], [-1, 1, 20], [1, 1, 12], [0, 2, 26]].map(([dx, dy, h]) => block(58 + dx * 17, 46 + dy * 9.8, 16, 9.2, h, hues[(hue + dy) % 12])).join("")
  + t(112, 42, "h", name) + t(112, 66, "m", what) + t(112, 90, "s2", proof);

const cards = {
  overview: ["Dhiran Reddy, Backend and Applied AI Engineer", 805, 592, overview],
  months: [months.map(m => `${monthNames[m.month]} ${m.n}`).join(", "), 400, 222, monthly],
  toolkit: ["Tools I work with", 400, 222, toolkit],
  ...Object.fromEntries(Object.entries(projects).map(([k, p]) => [k, [`${p[0]}: ${p[1]}`, 400, 116, () => project(p)]])),
};
const themes = {
  light: {bg: "#ffffff", edge: "#e1e6ed", fg: "#27324a", muted: "#5d6880", empty: "#eef1f6", grid: "#c3cbd7", tint: .36, low: .62},
  dark: {bg: "#0d1117", edge: "#2b323c", fg: "#eef2f8", muted: "#a3adbd", empty: "#262e39", grid: "#465060", tint: .3, low: .8},
};
const font = async (file, weight) => `@font-face{font-family:G;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${(await fs.readFile(new URL(`fonts/${file}.woff2`, import.meta.url))).toString("base64")})}`;
const fonts = await font("Geist-Regular", 400) + await font("Geist-SemiBold", 600);
await fs.mkdir("cards", {recursive: true});
for (const [theme, c] of Object.entries(themes)) for (const [name, [label, w, h, draw]] of Object.entries(cards))
  await fs.writeFile(`cards/${name}-${theme}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img"><title>${esc(label)}</title><style>${fonts}
text{font-family:G,system-ui,sans-serif;fill:${c.fg}}.name{font-size:34px;font-weight:600;letter-spacing:-1.2px}.role{font-size:17px;fill:${c.muted}}.num{font-size:30px;font-weight:600;letter-spacing:-.8px}.h{font-size:18px;font-weight:600;letter-spacing:-.3px}.m{font-size:15px;fill:${c.muted}}.b{font-size:15px;font-weight:600}.s{font-size:12px;fill:${c.muted}}.s2{font-size:13px}.v{font-size:12px;font-weight:600}.chip{font-size:14.5px}.grid{fill:none;stroke:${c.grid};stroke-dasharray:3 3}
@media(prefers-reduced-motion:no-preference){.rise{animation:rise .7s ease-out backwards;transform-box:fill-box;transform-origin:bottom}}@keyframes rise{from{transform:scaleY(.15);opacity:0}}
</style><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="14" fill="${c.bg}" stroke="${c.edge}"/>${draw(c)}</svg>\n`);
