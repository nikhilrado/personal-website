import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The deployed Replit checkout already has a static server for the portfolio.
const staticPort = Number(process.env.PORTFOLIO_STATIC_PORT || 0);
function forwardToPortfolio(req, res) {
  const upstream = http.request({
    hostname: '127.0.0.1', port: staticPort, method: req.method,
    path: req.url, headers: req.headers,
  }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.on('error', () => res.destroy()).pipe(res);
  });
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(503);
    res.end('Portfolio is starting. Please try again.');
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}
const siteDir = fileURLToPath(new URL('.', import.meta.url));
const cache = new Map();
const inflight = new Map();
const lookupLimit = Number(process.env.GRID_LOOKUPS_PER_MINUTE || 60);
let windowStart = Date.now();
let lookups = 0;
const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const sources = new Set(['media.brand.dev', 'media.context.dev', 'logos.context.dev', 'logos.brand.dev']);
const mime = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.png':'image/png', '.json':'application/json', '.ico':'image/x-icon', '.pdf':'application/pdf', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.gif':'image/gif', '.webp':'image/webp', '.svg':'image/svg+xml'};
const problem = (status, message) => Object.assign(new Error(message), {status});
function imageSource(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return sources.has(url.hostname) ? '/grid/api/image?url=' + encodeURIComponent(url.href) : url.href;
  } catch { return null; }
}
function linkedInProfile(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !/^(?:[a-z]{2,3}\.)?linkedin\.com$/i.test(url.hostname)
        || url.username || url.password || url.port || !/^\/in\/[^/]+\/?$/.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}
function personResult(person) {
  const profiles = [person.linkedin_url, ...(person.profiles || [])];
  const linkedinUrl = profiles.map(linkedInProfile).find(Boolean) || null;
  const title = person.role?.title || person.title || '';
  const company = person.role?.company?.name || person.company?.name || '';
  const location = typeof person.location === 'string' ? person.location :
    [person.location?.city, person.location?.region, person.location?.country_code].filter(Boolean).join(', ');
  return {
    id: person.id || linkedinUrl || JSON.stringify([person.name, title, company, location]),
    name: person.name, headline: person.description || person.headline, title, company, location, linkedinUrl,
  };
}
async function context(path, body) {
  const key = process.env.CONTEXT_DEV_API_KEY;
  if (!key) throw problem(503, 'Set CONTEXT_DEV_API_KEY on the server to use search.');
  const cacheKey = path + JSON.stringify(body ?? '');
  const hit = cache.get(cacheKey);
  if (hit?.until > Date.now()) return hit.value;
  if (inflight.has(cacheKey)) return inflight.get(cacheKey);
  if (Date.now() - windowStart >= 60000) {windowStart = Date.now(); lookups = 0;}
  if (lookups >= lookupLimit) throw problem(429, 'The grid has reached its search limit. Try again in a minute.');
  lookups++;
  const request = fetchContext(path, body, key);
  inflight.set(cacheKey, request);
  try {
    const value = await request;
    if (cache.size >= 200) cache.delete(cache.keys().next().value);
    cache.set(cacheKey, {value, until: Date.now()+600000});
    return value;
  } finally { inflight.delete(cacheKey); }
}
async function fetchContext(path, body, key) {
  const r = await fetch('https://api.context.dev/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + key, 'Content-Type':'application/json'},
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) {
    const messages = {401:'Check the Context.dev API key and credit balance.',402:'Context.dev needs more credits.',403:'This key cannot access this Context.dev endpoint.',404:'No matching profile was found.',429:'Context.dev is busy. Try again shortly.'};
    throw problem(r.status, messages[r.status] || 'Context.dev could not complete this lookup. Try again.');
  }
  return r.json();
}
async function serveSite(pathname, req, res) {
  const path = decodeURIComponent(pathname);
  if (path.split('/').some(segment => segment.startsWith('.'))) throw problem(404,'File not found.');
  const requested = resolve(siteDir, '.' + path);
  const info = await stat(requested).catch(() => null);
  if (info?.isDirectory() && !path.endsWith('/') && path !== '/grid') {
    res.writeHead(308, {Location: pathname + '/' + new URL(req.url,'http://localhost').search});
    return res.end();
  }
  const file = await realpath(info?.isDirectory() ? resolve(requested, 'index.html') : requested).catch(() => null);
  if (!file || !file.startsWith(resolve(siteDir)+sep) || !mime[extname(file)] || relative(siteDir,file).split(sep).some(part => part.startsWith('.') || part === 'node_modules')) throw problem(404,'File not found.');
  const stats = await stat(file);
  if (!stats.isFile()) throw problem(404,'File not found.');
  res.writeHead(200, {'Content-Type': mime[extname(file)], 'Content-Length':stats.size, 'X-Content-Type-Options':'nosniff'});
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}
const server = http.createServer(async (req,res) => {
  const json = (status,data) => {res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try {
    const url = new URL(req.url,'http://localhost');
    if (req.method !== 'GET' && !(req.method === 'HEAD' && !url.pathname.startsWith('/grid/api/'))) throw problem(405,'Use GET.');
    if (req.headers['sec-fetch-site'] === 'cross-site' && url.pathname.startsWith('/grid/api/')) throw problem(403,'Open the map editor to use search.');
    if (url.pathname === '/grid/api/search') {
      const query = url.searchParams.get('q')?.trim() || '';
      if (query.length < 2 || query.length > 100) throw problem(400,'Enter 2–100 characters.');
      const data = await context('brand/search?query='+encodeURIComponent(query));
      return json(200,(data.results || []).slice(0,10).map(b=>({name:b.name||b.domain,domain:b.domain,logo:imageSource(b.logo)})));
    }
    if (url.pathname === '/grid/api/brand') {
      const domain = url.searchParams.get('domain') || '';
      if (!domainPattern.test(domain)) throw problem(400,'Choose a company from the results.');
      const {brand} = await context('brand/retrieve',{type:'by_domain',domain,maxSpeed:true});
      const options = (brand?.logos || []).map(l=>({url:imageSource(l.url),type:l.type||'logo',mode:l.mode||'light'}))
        .filter((o,i,all)=>o.url && all.findIndex(item=>item.url===o.url)===i)
        .sort((a,b)=>Number(a.type!=='icon')-Number(b.type!=='icon') || Number(a.mode==='dark')-Number(b.mode==='dark'));
      return json(200,{name:brand?.title || domain,domain,options});
    }
    if (url.pathname === '/grid/api/people/search') {
      const query = url.searchParams.get('q')?.trim() || '';
      if (query.length < 2 || query.length > 200) throw problem(400,'Enter 2–200 characters.');
      const data = await context('people/search', {query});
      return json(200, data.results.filter(person => person.name).slice(0,10).map(personResult));
    }
    if (url.pathname === '/grid/api/people/photo') {
      const linkedinUrl = linkedInProfile(url.searchParams.get('profile'));
      if (!linkedinUrl) throw problem(400,'Choose a LinkedIn profile from the results.');
      const {match} = await context('people/enrich', {social_urls: [linkedinUrl]});
      return json(200, {photo: imageSource(match?.person?.avatar_url)});
    }
    if (url.pathname === '/grid/api/image') {
      const raw = url.searchParams.get('url');
      if (!imageSource(raw)?.startsWith('/grid/api/image?')) throw problem(400,'Invalid image source.');
      const img = await fetch(raw,{signal:AbortSignal.timeout(12000),redirect:'error'});
      const type = img.headers.get('content-type')?.split(';')[0];
      if (!img.ok || !/^image\/(png|jpeg|webp|svg\+xml|avif|gif|x-icon|vnd\.microsoft\.icon)$/.test(type)) throw problem(404,'Image unavailable.');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of img.body) {
        bytes += chunk.length;
        if (bytes > 12*1024*1024) throw problem(413,'Image too large.');
        chunks.push(chunk);
      }
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'public, max-age=86400','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; sandbox",'X-Content-Type-Options':'nosniff'});
      return res.end(Buffer.concat(chunks));
    }
    if (staticPort && url.pathname !== '/grid' && !url.pathname.startsWith('/grid/')) {
      if (url.pathname === '/server.mjs') throw problem(404,'File not found.');
      return forwardToPortfolio(req, res);
    }
    await serveSite(url.pathname, req, res);
  } catch (e) {
    json(e.status || 502,{error:e.status ? e.message : e.name === 'TimeoutError' ? 'The lookup timed out. Try again.' : 'Could not reach Context.dev. Try again.'});
  }
});
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () => console.log('Portfolio listening on port '+server.address().port));
