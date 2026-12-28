import U from "./universos.js";

const ES = ["cinemascomics.com", "espaciomarvelita.com", "as.com", "sensacine.com.mx", "cinepremiere.com.mx", "hipertextual.com", "latam.ign.com", "espinof.com", "tomatazos.com", "fotogramas.es"];
const EN = ["variety.com", "deadline.com", "hollywoodreporter.com", "thewrap.com", "indiewire.com", "collider.com", "screenrant.com", "comicbookmovie.com", "marvel.com", "starwars.com", "dc.com"];
const RANDOM = ["telemundo.com", "upi.com", "apnews.com", "bbc.com"];

const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json; charset=utf-8" } });
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", iexcl: "¡", iquest: "¿", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü", Aacute: "Á", Eacute: "É", Oacute: "Ó", Ntilde: "Ñ" };
const decode = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== "#") return ENT[e] ?? m;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

// Limpieza de HTML sin recortar el texto con "..."
const clean = s => decode(decode((s || "").replace(/<!\[CDATA\[|\]\]>/g, ""))).trim();
const stripHtml = s => clean(s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (x, t) => clean((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "");

const RE_RUMOR = /rumor|insider|filtraci[oó]n|filtrado|leak|scoop|reportedly/i;
const RE_TEORIA = /teor[ií]a|theory|easter egg|detalle oculto|hidden detail|notaste|noticed|foreshadow|referencia|final explicado|ending explained|continuity|conexi[oó]n/i;

const classify = (title, source, mode) => {
  if (mode === "teorias") return "Teoría";
  if (mode === "rumores") return "Rumor";
  if (RE_RUMOR.test(title)) return "Rumor";
  if (RE_TEORIA.test(title)) return "Teoría";
  if (/marvel\.com|starwars|dc\.com|disney/i.test(source)) return "Oficial";
  return "Noticia";
};

let fallos = [];

async function google(query, en, mode) {
  const lang = en ? "hl=en-US&gl=US&ceid=US:en" : "hl=es-419&gl=MX&ceid=MX:es-419";
  try {
    const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${lang}`, { cf: { cacheTtl: 600, cacheEverything: true }, signal: AbortSignal.timeout(4500) });
    if (!r.ok) { fallos.push("Google " + r.status); return null; }
    return (await r.text()).split("<item>").slice(1, 41).map(x => {
      const source = tag(x, "source");
      const title = tag(x, "title").replace(` - ${source}`, "");
      const rawDesc = stripHtml(tag(x, "description"));
      const description = rawDesc && rawDesc !== title
        ? rawDesc
        : `Nota publicada por ${source || "la fuente"}. Abre el enlace para leer el texto completo.`;
      return { title, description, source, level: classify(title, source, mode), en, link: tag(x, "link"), date: Date.parse(tag(x, "pubDate")) || 0 };
    });
  } catch { fallos.push("Google sin conexión"); return null; }
}

async function rss(name, url, en, mode) {
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; CentralCine/1.0)" }, cf: { cacheTtl: 600 }, signal: AbortSignal.timeout(4500) });
    if (!r.ok) { fallos.push(name + " " + r.status); return null; }
    const list = (await r.text()).split("<item>").slice(1, 35).map(x => {
      const title = tag(x, "title");
      const source = tag(x, "News:Source") || tag(x, "source") || name;
      const rawDesc = stripHtml(tag(x, "description") || tag(x, "content:encoded"));
      const description = rawDesc || `Publicación de ${source}. Abre la fuente para ver el detalle completo.`;
      return { title, description, source, level: classify(title, source, mode), en, link: tag(x, "link"), date: Date.parse(tag(x, "pubDate")) || 0 };
    });
    if (!list.length) fallos.push(name + " vacío");
    return list.length ? list : null;
  } catch { fallos.push(name + " sin conexión"); return null; }
}

// Si Google News no responde, se usa Bing News y se filtran las fechas aquí
async function feed(query, en, mode) {
  const first = await google(query, en, mode);
  if (first?.length) return first;
  const from = Date.parse((query.match(/after:(\S+)/) || [])[1]) || 0;
  const to = Date.parse((query.match(/before:(\S+)/) || [])[1]) || Date.now() + 864e5;
  const q = query.replace(/(after|before):\S+/g, "").trim();
  const list = await rss("Bing News", `https://www.bing.com/news/search?format=rss&q=${encodeURIComponent(q)}&setlang=${en ? "en-US" : "es-MX"}&cc=${en ? "US" : "MX"}`, en, mode);
  return list && list.filter(i => i.date >= from && i.date < to);
}

async function news(p, env) {
  const text = (p.get("q") || "").slice(0, 80).replace(/["()]/g, ""), mode = p.get("mode") || "noticias";
  const uni = U[text.toLowerCase()];
  const topic = uni ? `(${uni.news.map(n => `"${n}"`).join(" OR ")})` : text;
  const from = p.get("from"), to = p.get("to");
  const fromMs = Date.parse(from) || 0;
  const toMs = Date.parse(to) ? Date.parse(to) + 864e5 : Date.now() + 864e5;

  let dates = "";
  if (Date.parse(from)) dates += ` after:${from}`;
  if (Date.parse(to)) dates += ` before:${new Date(toMs).toISOString().slice(0, 10)}`;

  const sites = list => `(${list.map(s => "site:" + s).join(" OR ")})`;
  const only = [...ES, ...EN, ...RANDOM, "reddit.com"].find(s => s === p.get("src"));
  fallos = [];
  let jobs = [];

  if (mode === "teorias") {
    const low = text.toLowerCase();
    const isHP = /harry potter|hogwarts|dumbledore|voldemort/i.test(low);
    const subs = new Set(uni?.subreddits || ["FanTheories", "MovieDetails"]);
    if (isHP) subs.add("harrypottertheories");
    if (/marvel|doom|secret wars|avenger|mcu|spider/i.test(low)) subs.add("MarvelTheories");

    const redditQuery = [...subs].map(s => `site:reddit.com/r/${s}`).join(" OR ");
    if (only === "reddit.com") {
      jobs.push(feed(`${topic || ""} (${redditQuery})`, true, mode));
    } else if (only) {
      const enSite = EN.includes(only);
      const qTerm = enSite ? `(theory OR "easter egg" OR "hidden detail" OR explained)` : `(teoría OR teorías OR "detalle oculto" OR explicado)`;
      jobs.push(feed(`${topic || (enSite ? "movie" : "película")} ${qTerm} site:${only}${dates}`, enSite, mode));
    } else {
      jobs.push(feed(`${topic || ""} (${redditQuery})`, true, mode));
      jobs.push(feed(`${topic || "(movie OR series)"} (theory OR "easter egg" OR "hidden detail" OR "ending explained") (site:screenrant.com OR site:collider.com OR site:cbr.com)${dates}`, true, mode));
      jobs.push(feed(`${topic || "(película OR serie)"} (teoría OR teorías OR "detalle oculto" OR "referencia" OR "explicado")${dates}`, false, mode));
    }
  } else if (mode === "rumores") {
    const base = `${topic || "(película OR serie)"} (rumor OR insider OR filtración OR filtrado)`;
    if (only && only !== "reddit.com") jobs = [feed(`${EN.includes(only) ? (topic || "movie") + " (rumor OR leak OR scoop)" : base} site:${only}${dates}`, EN.includes(only), mode)];
    else jobs = [
      feed(base + dates, false, mode),
      feed(`${topic || "(movie OR series)"} (rumor OR scoop OR leak OR insider) ${sites(EN)}${dates}`, true, mode)
    ];
  } else if (mode === "random") {
    jobs = only && only !== "reddit.com"
      ? [feed(`(curiosidades OR insólito OR viral) site:${only}${dates}`, EN.includes(only), mode)]
      : [
          feed(`("noticia insólita" OR "noticia curiosa")${dates}`, false, mode),
          feed(`curiosidades site:telemundo.com${dates}`, false, mode),
          feed(`"odd news"${dates}`, true, mode),
          rss("UPI Odd News", "https://rss.upi.com/news/odd_news.rss", true, mode).then(l => l && l.filter(i => i.date >= fromMs && i.date < toMs))
        ];
  } else {
    const base = `${topic || "(película OR serie)"} -teoría -teorías -rumor -filtración`;
    if (only && only !== "reddit.com") jobs = [feed(`${EN.includes(only) ? (topic || "movie") + " -theory -rumor -leak" : base} site:${only}${dates}`, EN.includes(only), mode)];
    else jobs = [
      feed(base + dates, false, mode),
      feed(`${base} ${sites(ES)}${dates}`, false, mode),
      feed(`${topic || "(movie OR series)"} -theory -rumor -leak ${sites(EN)}${dates}`, true, mode)
    ];
  }

  const results = await Promise.all(jobs);
  if (results.every(r => !r)) return json({ error: `Las fuentes no respondieron (${[...new Set(fallos)].join(", ")}).` }, 502);

  const seen = new Set();
  const items = results.flatMap(r => r || [])
    .filter(i => !seen.has(i.title) && seen.add(i.title))
    .sort((a, b) => b.date - a.date)
    .slice(0, 60);

  return json({ items });
}

async function translate(req, env) {
  const body = await req.json();
  const titles = (body.titles || []).slice(0, 20).map(t => String(t).slice(0, 300));
  const descs = (body.descriptions || []).slice(0, 20).map(d => String(d).slice(0, 900));
  try {
    const r = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", {
      max_tokens: 2800,
      temperature: 0.1,
      messages: [
        { role: "system", content: "Traduce al español de México de forma natural. No traduzcas nombres de personas, personajes, estudios ni títulos de películas o series. Devuelve SOLO un objeto JSON con dos arreglos: {\"titles\":[...],\"descriptions\":[...]}, manteniendo exactamente el mismo orden y cantidad." },
        { role: "user", content: JSON.stringify({ titles, descriptions: descs }) }
      ]
    });
    const raw = typeof r.response === "string" ? JSON.parse(r.response.match(/\{[\s\S]*\}/)[0]) : r.response;
    return json({
      titles: Array.isArray(raw.titles) ? raw.titles.map(String) : [],
      descriptions: Array.isArray(raw.descriptions) ? raw.descriptions.map(String) : []
    });
  } catch {}
  return json({ titles: [], descriptions: [] });
}

async function preview(targetUrl, env) {
  if (!/^https?:\/\//.test(targetUrl || "")) return json({ description: "" });
  try {
    const r = await fetch(targetUrl, {
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (compatible; CentralCine/1.0)" },
      cf: { cacheTtl: 1800 },
      signal: AbortSignal.timeout(4500)
    });
    if (!r.ok) return json({ description: "" });
    const rawHtml = (await r.text()).slice(0, 120000);

    // 1. Extrae la meta descripción limpia (og:description / description)
    const metaRaw = (rawHtml.match(/<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i)
      || rawHtml.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property=["']og:description["']|name=["']description["'])/i) || [])[1] || "";
    const meta = stripHtml(metaRaw);

    // 2. Limpia bloques basura (scripts, estilos, menús, encabezados y pies de página)
    const cleanHtml = rawHtml
      .replace(/<(script|style|noscript|nav|header|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, " ");

    // 3. Filtra párrafos reales y descarta menús, avisos o código
    const isJunk = p =>
      p.length < 70 ||
      /jScripts|ChangeTheme|Dark Mode|Light Mode|Modo Oscuro|Cookies\.get|Sign In|Register|Privacy|Terms Of Service|Copyright|All Rights Reserved|function\s*\(|var\s+|=>|\{|\}|document\.|window\.|google\.com\/cse|Subscribe|Newsletter|Advertising/i.test(p);

    const paragraphs = [...cleanHtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map(m => stripHtml(m[1]))
      .filter(p => !isJunk(p))
      .slice(0, 3);

    // 4. Si meta ya es un buen resumen, úsalo; si hay párrafos limpios, júntalos evitando duplicar
    let text = meta;
    for (const p of paragraphs) {
      if (!text.includes(p.slice(0, 40))) text = text ? `${text} ${p}` : p;
      if (text.length >= 650) break;
    }

    // 5. Recorta hasta 900 caracteres y cierra EXACTAMENTE en el último punto final (.)
    text = text.slice(0, 900).trim();
    const lastDot = text.lastIndexOf(".");
    if (lastDot > 40) text = text.slice(0, lastDot + 1);

    return json({ description: text });
  } catch {
    return json({ description: "" });
  }
}

async function tmdb(env, path, params = {}) {
  const key = env.TMDB_TOKEN;
  if (!key) throw new Error("Falta configurar TMDB_TOKEN en Cloudflare.");
  const u = new URL("https://api.themoviedb.org/3" + path);
  Object.entries({ language: "es-MX", ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
  const long = key.length > 40;
  if (!long) u.searchParams.set("api_key", key);
  const r = await fetch(u, long ? { headers: { authorization: `Bearer ${key}` } } : {});
  if (!r.ok) throw new Error(`TMDB respondió ${r.status}. Revisa tu clave.`);
  return r.json();
}

export default {
  async fetch(req, env, ctx) {
    const cache = globalThis.caches?.default;
    if (req.method !== "GET" || !cache) return route(req, env);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await route(req, env);
    if (res.ok) { const copy = new Response(res.clone().body, res); copy.headers.set("cache-control", "public, max-age=600"); ctx.waitUntil(cache.put(req, copy)); }
    return res;
  }
};

async function route(req, env) {
  const url = new URL(req.url), p = url.searchParams, path = url.pathname;
  try {
    if (path === "/api/news") return await news(p, env);
    if (path === "/api/translate" && req.method === "POST") return translate(req, env);
    if (path === "/api/preview") return await preview(p.get("url"), env);
    if (path === "/api/home") {
      const [t, n, u] = await Promise.all(["/trending/all/week", "/movie/now_playing", "/movie/upcoming"].map(x => tmdb(env, x, { region: "MX" })));
      return json({ rows: [["Tendencias de la semana", t.results], ["En cines", n.results], ["Próximamente", u.results]] });
    }
    if (path === "/api/search") {
      const query = p.get("q") || "";
      const [m, c] = await Promise.all([tmdb(env, "/search/multi", { query }), tmdb(env, "/search/collection", { query })]);
      let found = m.results.filter(x => x.media_type !== "collection");
      if (!found.length) found = (await tmdb(env, "/search/multi", { query, language: "en-US" })).results;
      return json({ results: found.sort((a, b) => b.popularity - a.popularity), sagas: c.results.slice(0, 8) });
    }
    if (path === "/api/universe") {
      const u = U[p.get("u")];
      if (!u) return json({ error: "No encontrado" }, 404);
      const page = Number(p.get("page")) || 1;
      const movies = await tmdb(env, "/discover/movie", { with_companies: u.studios, sort_by: "popularity.desc", page });
      const cast = page > 1 ? [] : await Promise.all(movies.results.slice(0, 8).map(m => tmdb(env, `/movie/${m.id}/credits`).then(c => c.cast.slice(0, 6))));
      const people = [...new Map(cast.flat().map(a => [a.id, a])).values()].slice(0, 24);
      return json({ name: u.name, movies: movies.results, more: page < movies.total_pages, people });
    }
    const type = p.get("type");
    if (path === "/api/detail" && type === "collection") return json(await tmdb(env, `/collection/${Number(p.get("id"))}`));
    if (path === "/api/detail" && ["movie", "tv", "person"].includes(type))
      return json(await tmdb(env, `/${type}/${Number(p.get("id"))}`, { append_to_response: type === "person" ? "combined_credits" : "credits,videos,recommendations" }));
    return json({ error: "No encontrado" }, 404);
  } catch (e) { return json({ error: e.message }, 500); }
}
