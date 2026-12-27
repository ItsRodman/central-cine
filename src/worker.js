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
// Dos pasadas: algunas fuentes codifican dos veces
const clean = s => decode(decode(s.replace(/<!\[CDATA\[|\]\]>/g, ""))).trim();
const tag = (x, t) => clean((x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "");

async function google(query, en) {
  const lang = en ? "hl=en-US&gl=US&ceid=US:en" : "hl=es-419&gl=MX&ceid=MX:es-419";
  try {
    const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${lang}`, { cf: { cacheTtl: 600, cacheEverything: true }, signal: AbortSignal.timeout(4500) });
    if (!r.ok) { fallos.push("Google " + r.status); return null; }
    return (await r.text()).split("<item>").slice(1, 41).map(x => {
      const source = tag(x, "source"), title = tag(x, "title").replace(` - ${source}`, "");
      const level = /rumor|insider|filtr|leak|scoop|reportedly/i.test(title) ? "Rumor" : /marvel\.com|starwars|dc\.com|disney/i.test(source) ? "Oficial" : "Prensa o sitio";
      return { title, source, level, en, link: tag(x, "link"), date: Date.parse(tag(x, "pubDate")) || 0 };
    });
  } catch { fallos.push("Google sin conexión"); return null; }
}

let fallos = [];
async function rss(name, url, en) {
  try {
    const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; CentralCine/1.0)" }, cf: { cacheTtl: 600 }, signal: AbortSignal.timeout(4500) });
    if (!r.ok) { fallos.push(name + " " + r.status); return null; }
    const list = (await r.text()).split("<item>").slice(1, 41).map(x => {
      const title = tag(x, "title"), source = tag(x, "News:Source") || tag(x, "source") || name;
      return { title, source, level: /rumor|insider|filtr|leak|scoop/i.test(title) ? "Rumor" : "Prensa o sitio", en, link: tag(x, "link"), date: Date.parse(tag(x, "pubDate")) || 0 };
    });
    if (!list.length) fallos.push(name + " vacío");
    return list.length ? list : null;
  } catch { fallos.push(name + " sin conexión"); return null; }
}

// Si Google News no responde, se usa Bing News y se filtran las fechas aquí
async function feed(query, en) {
  const first = await google(query, en);
  if (first?.length) return first;
  const from = Date.parse((query.match(/after:(\S+)/) || [])[1]) || 0;
  const to = Date.parse((query.match(/before:(\S+)/) || [])[1]) || Date.now() + 864e5;
  const q = query.replace(/(after|before):\S+/g, "").trim();
  const list = await rss("Bing News", `https://www.bing.com/news/search?format=rss&q=${encodeURIComponent(q)}&setlang=${en ? "en-US" : "es-MX"}&cc=${en ? "US" : "MX"}`, en);
  return list && list.filter(i => i.date >= from && i.date < to);
}

async function news(p, env) {
  const text = (p.get("q") || "").slice(0, 80).replace(/["()]/g, ""), mode = p.get("mode");
  const uni = U[text.toLowerCase()];
  const topic = uni ? `(${uni.news.map(n => `"${n}"`).join(" OR ")})` : text;
  let dates = "";
  const from = p.get("from"), to = p.get("to");
  if (Date.parse(from)) dates += ` after:${from}`;
  if (Date.parse(to)) dates += ` before:${new Date(Date.parse(to) + 864e5).toISOString().slice(0, 10)}`;
  const sites = list => `(${list.map(s => "site:" + s).join(" OR ")})`;
  const only = [...ES, ...EN, ...RANDOM].find(s => s === p.get("src"));
  const extra = { teorias: "(teoría OR teorías OR explicado)", rumores: "(rumor OR insider OR filtración)" }[mode] || "";
  const base = `${topic || "(película OR serie)"} ${extra}`;
  let jobs;
  if (mode === "random") jobs = only ? [feed(`(curiosidades OR insólito OR viral) site:${only}${dates}`)] : [feed(`("noticia insólita" OR "noticia curiosa")${dates}`), feed(`curiosidades site:telemundo.com${dates}`), feed(`"odd news"${dates}`, true)];
  else if (only) jobs = [feed(`${EN.includes(only) ? topic || "movie" : base} site:${only}${dates}`, EN.includes(only))];
  else jobs = [feed(base + dates), feed(`${base} ${sites(ES)}${dates}`), feed(`${topic || "(movie OR series)"} ${mode === "rumores" ? "(rumor OR scoop)" : mode === "teorias" ? "theory" : ""} ${sites(EN)}${dates}`, true)];
  fallos = [];
  if (mode === "random" && !only) jobs.push(rss("UPI Odd News", "https://rss.upi.com/news/odd_news.rss", true).then(l => l && l.filter(i => i.date >= (Date.parse(from) || 0) && i.date < (Date.parse(to) || Date.now()) + 864e5)));
  const results = await Promise.all(jobs);
  if (results.every(r => !r)) return json({ error: `Las fuentes no respondieron (${[...new Set(fallos)].join(", ")}).` }, 502);
  const seen = new Set();
  const items = results.flatMap(r => r || []).filter(i => !seen.has(i.title) && seen.add(i.title)).sort((a, b) => b.date - a.date).slice(0, 60);
  return json({ items });
}

async function translate(req, env) {
  const titles = ((await req.json()).titles || []).slice(0, 20).map(t => String(t).slice(0, 300));
  try {
    const r = await env.AI.run("@cf/meta/llama-3.1-8b-instruct-fast", { max_tokens: 1800, temperature: 0.1, messages: [
      { role: "system", content: "Traduce titulares de cine al español de México, de forma natural. No traduzcas nombres de personas, personajes, estudios ni títulos de películas o series. Responde solo con un arreglo JSON de textos, en el mismo orden y con la misma cantidad." },
      { role: "user", content: JSON.stringify(titles) }] });
    const out = typeof r.response === "string" ? JSON.parse(r.response.match(/\[[\s\S]*\]/)[0]) : r.response;
    if (Array.isArray(out) && out.length === titles.length) return json({ titles: out.map(String) });
  } catch {}
  return json({ titles: [] });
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
  // Guarda las respuestas 10 minutos para que repetir una búsqueda sea inmediato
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
