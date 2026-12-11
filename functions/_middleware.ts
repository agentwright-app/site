/**
 * Scheduled blog publishing at request time (no deploy needed on publish day).
 *
 * scripts/build-blog.mjs builds every non-draft post and every wiki entry and writes:
 *   /_schedule.json            { builtOn, posts: { slug: "YYYY-MM-DD" }, asof: [future publish dates],
 *                                wikiAsof: [future wiki publish dates], wiki: { slug: publish } (unopened only) }
 *   /_asof/<date>/blog/index.html, feed.xml, sitemap.xml   listings as they should look on <date>
 *   /_asof/<date>/wiki/**      the whole wiki as it should look on <date> (wiki publish dates only)
 * Here, with "today" in Korea time:
 *   /blog/<slug>/ of a post dated after today            → 404
 *   /wiki/<slug>/ of a wiki entry that opens after today  → 404
 *   /blog/, /feed.xml, /sitemap.xml                       → latest snapshot dated on/before today
 *   /wiki/…/ and /wiki/search.json                        → latest wiki snapshot dated on/before today
 *                                                           (404 when that snapshot has no such page)
 *   /_asof/*, /_schedule.json requested from outside      → 404 (internal only)
 * www.agentwright.app/*                               → 301 to agentwright.app (same path)
 * Everything else passes straight through.
 */
interface Schedule {
  builtOn: string;
  posts: Record<string, string>;
  asof: string[];
  wikiAsof?: string[];
  wiki?: Record<string, string>;
}

const LISTINGS: Record<string, string> = {
  "/blog": "/blog/",
  "/blog/": "/blog/",
  "/blog/index.html": "/blog/",
  "/feed.xml": "/feed.xml",
  "/sitemap.xml": "/sitemap.xml",
};

export const todayInSeoul = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });

export function resolve(path: string, s: Schedule, today: string): { notFound: true } | { redirect: string } | { rewrite: string; wiki?: boolean } | null {
  const listing = LISTINGS[path];
  if (listing) {
    const day = s.asof.filter((d) => d <= today).pop();
    return day ? { rewrite: `/_asof/${day}${listing}` } : null;
  }
  const m = path.match(/^\/blog\/([a-z0-9-]+)\/?(?:index\.html)?$/);
  if (m && s.posts[m[1]] && s.posts[m[1]] > today) return { notFound: true };
  const w = path.match(/^\/wiki\/([a-z0-9-]+)(?:\/|$)/);
  if (w && s.wiki?.[w[1]] && s.wiki[w[1]] > today) return { notFound: true };
  // Wiki pages and the search data come from the newest wiki snapshot dated on or before today. /wiki/x and
  // /wiki/x/index.html get the redirect to /wiki/x/ that Pages would give (the snapshot's file is not at /wiki/x/).
  const day = path.startsWith("/wiki/") ? (s.wikiAsof ?? []).filter((d) => d <= today).pop() : undefined;
  if (day) {
    if (path.endsWith("/") || path === "/wiki/search.json") return { rewrite: `/_asof/${day}${path}`, wiki: true };
    const dir = path.replace(/\/index(?:\.html)?$/, "/");
    if (dir !== path) return { redirect: dir };
    if (!/\.[a-z0-9]+$/i.test(path)) return { redirect: `${path}/` };
  }
  return null;
}

export const onRequest: PagesFunction<{ ASSETS: Fetcher }> = async ({ request, env, next }) => {
  const url = new URL(request.url);
  // One host for search engines: www.agentwright.app served the same pages as agentwright.app
  // (Search Console counted them as duplicates). Send it to the apex, keeping path and query.
  if (url.hostname === "www.agentwright.app") {
    url.hostname = "agentwright.app";
    return Response.redirect(url.toString(), 301);
  }
  // Match on the path the way Pages finds the file: it decodes %XX once (%5F is "_", %2F is "/") and
  // ignores repeated slashes, so /%5Fasof/…, //_asof/… and /blog/%61…/ must be the same path here.
  // A dot segment that only appears after decoding (..%2F) has no file to serve: 404.
  let path: string;
  try {
    path = decodeURIComponent(url.pathname).replace(/\/{2,}/g, "/");
  } catch {
    return notFound(env, url);
  }
  if (/(^|\/)\.\.?(\/|$)|\\/.test(path)) return notFound(env, url);
  if (path.startsWith("/_asof/") || path === "/_schedule.json") return notFound(env, url);
  if (!(path in LISTINGS) && !path.startsWith("/blog/") && !path.startsWith("/wiki/")) return next();

  let schedule: Schedule;
  try {
    const res = await env.ASSETS.fetch(new URL("/_schedule.json", url));
    if (!res.ok) return next();
    schedule = await res.json();
  } catch {
    return next();
  }

  const r = resolve(path, schedule, todayInSeoul());
  if (!r) return next();
  if ("notFound" in r) return notFound(env, url);
  if ("redirect" in r) {
    url.pathname = r.redirect;
    return new Response(null, { status: 308, headers: { location: url.pathname + url.search, "cache-control": "public, max-age=300" } });
  }
  // The decoded path goes back into a URL: keep a decoded ?, # or % in the path.
  const res = await env.ASSETS.fetch(new URL(r.rewrite.replace(/[?#%]/g, encodeURIComponent), url));
  // A wiki page the snapshot does not have (a typo, an entry that was removed) is a plain 404.
  // Anything else that is not a page (a redirect would name the internal /_asof/ path) is a 404 too.
  if ("wiki" in r && r.wiki && !res.ok) return notFound(env, url);
  const headers = new Headers(res.headers);
  // The answer changes at midnight Korea time, so keep shared caches short.
  headers.set("cache-control", "public, max-age=300");
  return new Response(res.body, { status: res.status, headers });
};

async function notFound(env: { ASSETS: Fetcher }, url: URL) {
  const page = await env.ASSETS.fetch(new URL("/404.html", url));
  return new Response(page.body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
