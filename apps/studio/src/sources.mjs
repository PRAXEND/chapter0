import {createHash} from 'node:crypto';
import {publisherFacts,robotics,dailySources,youtubeSources,acquireYoutube} from './robot-sources.mjs';
import dns from 'node:dns/promises';
import {sourceKey} from './source-privacy.mjs';
import {webCandidates,archiveVideos,webUrl} from './web-media.mjs';
import {githubRoute, publicRoute, macGithubResponse} from './github-media.mjs';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { probeMedia } from './media.mjs';
import { publisherCatalogs, searchPublisherCatalog } from './publisher-catalogs.mjs';

const agent = 'VideoStudio/1.0 (local video editor; source attribution retained)';
const limit = 64 * 1024 * 1024;
const videoLimit = 256 * 1024 * 1024;
// Fixed public providers can be resolved by the selected proxy itself. A local
// DNS timeout must not precede every proxy request to a known media catalog.
// All other names and every direct socket require a checked public address.
const catalogHosts=new Set(['commons.wikimedia.org','upload.wikimedia.org','api.openverse.org','images-api.nasa.gov',
  'images-assets.nasa.gov','www.nasa.gov','apollojournals.org','science.nasa.gov','api.crossref.org',
  'en.wikipedia.org','zh.wikipedia.org','api.gdeltproject.org','archive.org']);
async function publicRecords(host,signal) {
  signal?.throwIfAborted();
  let abort;
  try{
    const lookup=dns.lookup(host,{all:true});
    const records=signal?await Promise.race([lookup,new Promise((_,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
    })]):await lookup;
    if(!records.length||records.some(r=>!publicAddress(r.address)))throw Error('素材地址不属于公开网络。若代理使用虚拟地址，请改用其他公开来源。');
    return records;
  }finally{if(abort)signal.removeEventListener('abort',abort);}
}
const catalogAgent = new https.Agent({ proxyEnv: process.env });
const directAgent = new https.Agent({keepAlive: true});
const blocked = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
])
  blocked.addSubnet(address, bits, 'ipv4');

function publicAddress(address) {
  if (isIP(address) === 4) return !blocked.check(address, 'ipv4');
  // Only global unicast IPv6. Exclude documentation, embedding and tunnelling prefixes.
  return isIP(address) === 6 && /^[23]/i.test(address) && !/^(2001:(db8|0):|2002:)/i.test(address);
}
async function publicRequest(
  input,
  signal,
  redirects = 0,
  { maxBytes = limit, accept = 'image/*,video/*,audio/*' } = {}
) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
    throw new Error('素材地址必须是公开 HTTPS 直链。');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  signal?.throwIfAborted();
  const github=githubRoute(host),route=github||publicRoute(host);
  const proxyLookup=route!=='direct'&&(github||catalogHosts.has(host));
  let records=proxyLookup?null:await publicRecords(host,signal);
  const native = route === 'system' ? await macGithubResponse(url, {signal, maxBytes, accept, userAgent: agent}) : null;
  if(!native&&route!=='environment'&&!records)records=await publicRecords(host,signal);
  const res = native ?? await new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        signal,
        agent: route === 'environment' ? catalogAgent : directAgent,
        headers: { 'user-agent': agent, accept },
        // Use the addresses that were just checked for this connection as well.
        lookup: records ? (_host, options, callback) =>
          options.all ? callback(null, records) : callback(null, records[0].address, records[0].family) : undefined,
      },
      resolve
    );
    req.on('error', reject);
  });
  if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
    res.resume();
    if (redirects >= 4 || !res.headers.location) throw new Error('素材重定向过多。');
    return publicRequest(new URL(res.headers.location, url), signal, redirects + 1, { maxBytes, accept });
  }
  if (res.statusCode !== 200 || Number(res.headers['content-length']) > maxBytes) {
    res.destroy();
    const retry = res.headers['retry-after'];
    const reason =
      res.statusCode === 200
        ? '文件超过 ' + Math.floor(maxBytes / 1048576) + ' MiB。'
        : '来源响应 HTTP ' + res.statusCode + (retry ? '（Retry-After ' + retry + '）' : '');
    throw Object.assign(new Error(reason), { status: res.statusCode, retryAfter: retry });
  }
  res.publicUrl=url.href;
  return res;
}

const mimeExtensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'audio/flac': '.flac',
  'audio/aac': '.aac',
  'audio/x-m4a': '.m4a',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'video/mpeg': '.mpg',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
};
const suffixKind = (file) => {
  const suffix = path.extname(new URL(file).pathname).toLowerCase();
  if (['.mp4', '.webm', '.mov', '.ogv', '.mpg', '.mpeg', '.m4v'].includes(suffix)) return 'video';
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(suffix)) return 'image';
  if (['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac'].includes(suffix)) return 'audio';
  return undefined;
};
async function download(url, candidate, temp, signal, maxBytes, openMedia, probe) {
  const res = await openMedia(url, signal, 0, { maxBytes });
  const type = String(res.headers['content-type']).split(';')[0].toLowerCase();
  const suffix = path.extname(new URL(url).pathname).toLowerCase();
  const ext =
    mimeExtensions[type] ||
    (type === 'application/octet-stream' && suffixKind(url) ? suffix : null) ||
    (type === 'application/ogg' && ['.ogv', '.ogg'].includes(suffix) ? suffix : null);
  if (!ext) {
    res.destroy();
    throw new Error('来源未返回受支持的媒体格式。');
  }
  const file = path.join(
    temp,
    String(candidate.title || '素材')
      .replace(/[^\p{L}\p{N} _-]/gu, ' ')
      .slice(0, 65)
      .trim()
      .replace(/^\.+/, '') + ext
  );
  let bytes = 0;
  const digest=candidate.expectedSha256?createHash('sha256'):null;
  const check = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;digest?.update(chunk);
      callback(
        bytes > maxBytes ? new Error('素材超过 ' + Math.floor(maxBytes / 1048576) + ' MiB。') : null,
        chunk
      );
    },
  });
  try {
    await pipeline(res, check, createWriteStream(file, { flags: 'wx' }), { signal });
    if ((digest && digest.digest('hex')!==candidate.expectedSha256)||(candidate.expectedBytes&&bytes!==candidate.expectedBytes)) throw Error('媒体大小或指纹与原始清单不一致。');
    const actual = await probe(file, { signal, publicMedia:true });
    if (candidate.kind && candidate.kind !== actual.kind)
      throw new Error('候选标为 ' + candidate.kind + '，实际文件是 ' + actual.kind + '。');
    return { file, kind: actual.kind };
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
}
export async function importSource(
  store,
  projectId,
  candidate,
  { signal, openMedia = publicRequest, probe = probeMedia, window, manual=false } = {}
) {
  const p = await store.get(projectId);
  if(p.settings?.sourceScope==='project')throw Error('本工程仅使用已有素材。');
  const register=async(file,source)=>{
    signal?.throwIfAborted();
    if((await store.get(projectId)).settings?.sourceScope==='project')throw Error('工程已切换为仅使用已有素材。');
    return store.addAsset(projectId,file,source,undefined,{signal});
  };
  const existing = p.assets.find(
    (a) =>
      (a.source?.downloadUrl === candidate.downloadUrl || a.source?.requestedDownloadUrl === candidate.downloadUrl) && (!candidate.youtubeId || (a.source?.sourceOffsetSeconds === window?.start && a.source?.sourceEndSeconds === window?.end))
  );
  if (existing) return existing;
  const paths = await store.paths(projectId);
  await mkdir(paths.cache, { recursive: true });
  const temp = await mkdtemp(path.join(paths.cache, 'source-'));
  try {
    if(candidate.youtubeId) {
      const {file,source}=await acquireYoutube(candidate,temp,window,{signal,probe});
      return await register(file,{...source,acquiredAt:new Date().toISOString()});
    }
    const video = (candidate.kind || suffixKind(candidate.downloadUrl)) === 'video'||manual;
    const timeout = AbortSignal.timeout(video ? 180_000 : 30_000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const alternatives = [...new Set([candidate.downloadUrl, ...(candidate.alternateUrls || [])])];
    let lastError;
    for (const url of alternatives) {
      let saved;
      try {
        saved = await download(url, candidate, temp, deadline, manual?350*1024*1024:video ? videoLimit : limit, openMedia, probe);
      } catch (error) {
        deadline.throwIfAborted();
        if (error.status === 429 || error.retryAfter) throw error;
        lastError = error;
        continue;
      }
      const { alternateUrls, ...source } = candidate;
      return await register(saved.file, {
        ...source,
        kind: saved.kind,
        requestedDownloadUrl: candidate.downloadUrl,
        downloadUrl: url,
        acquiredAt: new Date().toISOString(),
      });
    }
    throw lastError || new Error('没有可获取的媒体版本。');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

function clean(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1600);
}

function briefUrls(project) {
  const matches = String(project.brief || '').match(/https:\/\/[^\s<>"，。！？）\])]+/gu) || [];
  return [
    ...new Set(
      matches.flatMap((value) => {
        try {
          return [new URL(value.replace(/[.,;]+$/g, '')).href];
        } catch {
          return [];
        }
      })
    ),
  ].slice(0, 12);
}
const isMediaUrl = (url) => Boolean(suffixKind(url));
export async function readBriefSources(project, { signal } = {}) {
  const provided = Array.isArray(project.settings?.factUrls) ? project.settings.factUrls : [];
  const urls = [...new Set([...provided, ...briefUrls(project).filter((url) => !isMediaUrl(url))])];
  const known = new Map((project.factSources || []).map((f) => [sourceKey(f), f]));
  const originals=new Set((project.factSources||[]).map(f=>f.url));
  for (const url of urls.slice(0, 8)) {
    signal?.throwIfAborted();
    if (originals.has(url)) continue;
    try {
      const s = signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000);
      const maxBytes = 1024 * 1024;
      const res = await publicRequest(url, s, 0, { accept: 'text/html,text/plain', maxBytes });
      if (!/^text\/(html|plain)/i.test(res.headers['content-type'] || '')) {
        res.destroy();
        continue;
      }
      const chunks = [];
      let bytes = 0;
      for await (const part of res) {
        bytes += part.length;
        if (bytes > maxBytes) {
          res.destroy();
          throw Error('网页超出大小限制');
        }
        chunks.push(part);
      }
      const raw = Buffer.concat(chunks)
        .toString('utf8')
        .replace(/<(script|style|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
      const title = clean(raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || new URL(url).hostname);
      const paragraphs = [...raw.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
        .map((m) => clean(m[1]))
        .filter((s) => s.length >= 24);
      const excerpt = clean(paragraphs.slice(0, 6).join(' ') || raw);
      const date =
        raw.match(/<meta[^>]*property=["']article:published_time["'][^>]*content=["']([^"']+)/i)?.[1] || '';
      if (excerpt)
        known.set(sourceKey({url}), { url, title, excerpt, date, publisher: new URL(url).hostname, type: 'user-source' });
    } catch {
      signal?.throwIfAborted();
    }
  }
  return [...known.values()];
}
async function catalogBody(url, signal, accept, inspect=false) {
  const timeout = AbortSignal.timeout(10_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const maxBytes = 3 * 1024 * 1024;
  const res = await publicRequest(url, deadline, 0, { accept, maxBytes:inspect?videoLimit:maxBytes });
  if(inspect){
    const ext=mimeExtensions[String(res.headers['content-type']||'').toLowerCase().split(';')[0]];
    if(ext){res.destroy();return {kind:suffixKind('https://media.invalid/content'+ext)};}
  }
  if (accept === 'text/html' && !/^text\/html\b/i.test(res.headers['content-type'] || '')) {
    res.destroy();
    throw Error('目录没有返回 HTML。');
  }
  const parts = [];
  let bytes = 0;
  for await (const part of res) {
    bytes += part.length;
    if (bytes > maxBytes) {
      res.destroy();
      throw new Error('来源的目录响应过大。');
    }
    parts.push(part);
  }
  const html=Buffer.concat(parts).toString('utf8');
  return inspect?{url:res.publicUrl,html}:html;
}
async function json(url, signal) {
  return JSON.parse(await catalogBody(url, signal, 'application/json'));
}
const directoryCache = new Map();
async function publisherHtml(url, signal) {
  signal?.throwIfAborted();
  const cached = directoryCache.get(url);
  if (cached && cached.until > Date.now()) return cached.html;
  const html = await catalogBody(url, signal, 'text/html');
  if (directoryCache.size >= 32) directoryCache.delete(directoryCache.keys().next().value);
  directoryCache.set(url, { html, until: Date.now() + 3_600_000 });
  return html;
}
function hosted(file, hostname) {
  try {
    const url = new URL(file);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.hostname !== hostname ||
      url.username ||
      url.password ||
      url.port
    )
      return null;
    url.protocol = 'https:';
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key);
    return url.href;
  } catch {
    return null;
  }
}
function licenseAllowed(license) {
  return /^(cc0|cc by(?:-sa)?(?: |$)|public domain)/i.test(license) && !/[- ](?:NC|ND)\b/i.test(license);
}
async function commons(query, kind, readJson, signal) {
  const video = kind === 'video',
    prefix = video ? 'vi' : 'ii';
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query + ' filetype:' + (video ? 'video' : 'bitmap'),
    gsrnamespace: '6',
    gsrlimit: '6',
    prop: video ? 'videoinfo' : 'imageinfo',
    format: 'json',
    formatversion: '2',
    [prefix + 'prop']: 'url|extmetadata|size|mime' + (video ? '|derivatives' : ''),
    [prefix + 'extmetadatalanguage']: 'en',
    ...(video ? {} : { iiurlwidth: '1280' }),
  });
  const data = await readJson(url, signal);
  return [...(data.query?.pages || [])]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((page) => {
      const info = (video ? page.videoinfo : page.imageinfo)?.[0],
        meta = info?.extmetadata || {};
      const license = clean(meta.LicenseShortName?.value);
      if (!info || !licenseAllowed(license)) return [];
      const original = hosted(info.url, 'upload.wikimedia.org');
      let urls;
      if (video) {
        if (!/^(video\/|application\/ogg)/.test(info.mime || '')) return [];
        const derivatives = (info.derivatives || [])
          .filter((d) => String(d.type).startsWith('video/'))
          .sort(
            (a, b) => Math.abs(Math.log2((a.width || 480) / 960)) - Math.abs(Math.log2((b.width || 480) / 960))
          )
          .map((d) => hosted(d.src, 'upload.wikimedia.org'));
        urls = [Number(info.size) > 0 && info.size <= videoLimit ? original : null, ...derivatives];
      } else {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(info.mime)) return [];
        urls = [info.size > 4_000_000 ? hosted(info.thumburl, 'upload.wikimedia.org') : null, original];
      }
      urls = [...new Set(urls.filter(Boolean))];
      if (!urls.length) return [];
      return [
        {
          provider: 'Wikimedia Commons',
          kind,
          title: clean(page.title.replace(/^File:/, '')),
          url: info.descriptionurl,
          downloadUrl: urls[0],
          alternateUrls: urls.slice(1, 5),
          originalUrl: original,
          credit: clean(meta.Artist?.value) || 'Wikimedia Commons',
          license,
          licenseUrl: clean(meta.LicenseUrl?.value),
          statement: clean(meta.ImageDescription?.value),
          date: clean(meta.DateTimeOriginal?.value),
          evidenceLevel: 'catalog-description',
        },
      ];
    });
}
function nasaQuality(file) {
  const tiers = ['medium', 'small', 'orig', 'large', 'mobile', 'preview'];
  const match = new URL(file).pathname.match(/~([^/.]+)\.[^/.]+$/);
  const index = tiers.indexOf(match?.[1]);
  return index < 0 ? tiers.length : index;
}
async function nasa(query, kind, readJson, signal) {
  const url = new URL('https://images-api.nasa.gov/search');
  url.search = new URLSearchParams({ q: query, media_type: kind, page_size: '6' });
  const data = await readJson(url, signal);
  const jobs = (data.collection?.items || []).map(async (item) => {
    const record = item.data?.[0];
    if (!record?.nasa_id || record.media_type !== kind || !record.center) return null;
    const attribution = [record.photographer, record.secondary_creator, record.description]
      .filter(Boolean)
      .join(' ');
    if (
      /(copyright|©|getty|reuters|associated press|used with permission|ESA\/|ESA,|SpaceX|Roscosmos|courtesy of)/i.test(
        attribution
      )
    )
      return null;
    const manifest =
      hosted(item.href, 'images-assets.nasa.gov') ||
      'https://images-api.nasa.gov/asset/' + encodeURIComponent(record.nasa_id);
    let urls, original;
    if (kind === 'video') {
      const payload = await readJson(manifest, signal);
      const all = (Array.isArray(payload) ? payload : (payload.collection?.items || []).map((i) => i.href))
        .map((x) => hosted(x, 'images-assets.nasa.gov'))
        .filter((x) => x && suffixKind(x) === 'video');
      urls = [...new Set(all)].sort((a, b) => nasaQuality(a) - nasaQuality(b));
      original = all.find((file) => /~orig\./i.test(file));
    } else {
      urls = (item.links || [])
        .filter((link) => link.rel === 'preview' || link.render === 'image')
        .map((link) => hosted(link.href, 'images-assets.nasa.gov'))
        .filter(Boolean);
    }
    if (!urls.length) return null;
    return {
      provider: 'NASA Image and Video Library',
      kind,
      title: clean(record.title),
      url: 'https://images.nasa.gov/details/' + encodeURIComponent(record.nasa_id),
      manifestUrl: manifest,
      originalUrl: original,
      downloadUrl: urls[0],
      alternateUrls: urls.slice(1),
      credit: ['NASA', record.center, record.photographer].filter(Boolean).join(' / '),
      license: 'NASA media usage guidelines',
      licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
      statement: clean(record.description),
      date: record.date_created,
      evidenceLevel: 'catalog-description',
    };
  });
  const results = await Promise.allSettled(jobs);
  signal?.throwIfAborted();
  if (results.length && results.every((r) => r.status === 'rejected')) throw results[0].reason;
  return results.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
}
async function openverse(query, readJson, signal, kind='image') {
  const url = new URL('https://api.openverse.org/v1/'+(kind==='audio'?'audio':'images')+'/');
  url.search = new URLSearchParams({ q: query, license: 'cc0,by,by-sa,pdm', page_size: '6' });
  const timeout = AbortSignal.timeout(5000);
  const data = await readJson(url, signal ? AbortSignal.any([signal, timeout]) : timeout);
  return (data.results || [])
    .filter(
      (r) =>
        ['cc0', 'by', 'by-sa', 'pdm'].includes(r.license) &&
        r.foreign_landing_url?.startsWith('https://') &&
        r.url?.startsWith('https://')
    )
    .map((r) => ({
      provider: 'Openverse / ' + clean(r.source),
      kind,
      title: clean(r.title),
      url: r.foreign_landing_url,
      downloadUrl: r.url,
      license: 'CC ' + r.license.toUpperCase() + ' ' + clean(r.license_version),
      licenseUrl: clean(r.license_url),
      credit: clean(r.creator) || clean(r.attribution),
      statement: clean(r.title),
      date: clean(r.created_on),
      evidenceLevel: 'catalog-description',
    }));
}

// These references describe claims. An illustrative media asset keeps its own separate credit.
export async function searchFacts(query, { signal,readJson=json } = {}) {
  const term = String(query || '')
    .trim()
    .slice(0, 200);
  if (!term) return [];
  const lang = /[\u3400-\u9fff]/.test(term) ? 'zh' : 'en';
  const wiki = new URL('https://' + lang + '.wikipedia.org/w/api.php');
  wiki.search = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: term,
    gsrlimit: '4',
    prop: 'extracts|info',
    inprop: 'url',
    exintro: '1',
    explaintext: '1',
    exsentences: '4',
    format: 'json',
    formatversion: '2',
  });
  const crossref = new URL('https://api.crossref.org/works');
  crossref.search = new URLSearchParams({
    'query.bibliographic': term,
    rows: '5',
    select: 'DOI,title,abstract,published,publisher',
  });
  const [papers, encyclopedia, primary] = await Promise.allSettled([readJson(crossref, signal), readJson(wiki, signal), publisherFacts(term,readJson,signal)]);
  signal?.throwIfAborted();
  const a =
    papers.status === 'fulfilled'
      ? (papers.value.message?.items || []).map((p) => ({
          url: 'https://doi.org/' + p.DOI,
          title: clean(p.title?.[0]),
          excerpt: clean(p.abstract || p.title?.[0]),
          date: p.published?.['date-parts']?.[0]?.join('-') || '',
          publisher: clean(p.publisher),
          type: 'paper',
        }))
      : [];
  const b =
    encyclopedia.status === 'fulfilled'
      ? (encyclopedia.value.query?.pages || []).map((p) => ({
          url: p.fullurl,
          title: clean(p.title),
          excerpt: clean(p.extract),
          publisher: 'Wikipedia',
          type: 'encyclopedia',
        }))
      : [];
  return [...(primary.status==='fulfilled'?primary.value:[]), ...b, ...a].filter((x) => x.url && x.excerpt);
}
const spaceTerms =
  /太空|太空人|月球|月面|月壤|登月|阿波罗|阿尔忒弥斯|火星|航天|天文|宇航|卫星|空间站|望远镜|\b(nasa|apollo|artemis|orion|moon|mars|space|orbital|telescope|astronaut|satellite|lunar)\b/i;
function nasaQuery(term) {
  const translations = [
    [/国际空间站/g, 'International Space Station'],
    [/阿波罗/g, 'Apollo'],
    [/阿尔忒弥斯/g, 'Artemis'],
    [/月壤/g, 'lunar soil'],
    [/月球|月面/g, 'Moon'],
    [/脚印|靴印|足印/g, 'bootprint'],
    [/登月/g, 'moon landing'],
    [/火星/g, 'Mars'],
    [/宇航员|航天员|太空人/g, 'astronaut'],
    [/太空/g, 'space'],
    [/航天/g, 'spacecraft'],
    [/溅落/g, 'splashdown'],
    [/火箭/g, 'rocket'],
    [/望远镜/g, 'telescope'],
  ];
  let result = term;
  for (const [pattern, word] of translations) result = result.replace(pattern, ' ' + word + ' ');
  return result
    .replace(/[\u3400-\u9fff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function interleave(groups) {
  const all = [],
    mirrors = [],
    seen = new Set();
  for (let i = 0; i < Math.max(0, ...groups.map((g) => g.length)); i++)
    for (const group of groups) {
      const item = group[i];
      if (!item || seen.has(item.downloadUrl)) continue;
      seen.add(item.downloadUrl);
      const mirrored = all.some(
        (other) =>
          other.provider !== item.provider &&
          item.statement?.length > 100 &&
          other.statement === item.statement &&
          (item.title.includes(other.title) || other.title.includes(item.title))
      );
      (mirrored ? mirrors : all).push(item);
    }
  return { distinct: all, mirrors };
}
export async function searchSources(query, {
  signal, kind = 'any', urls, onDiagnostic, readJson = json, readHtml = publisherHtml, catalogs = publisherCatalogs, roboticsCatalog = dailySources, channelSearch=youtubeSources,archiveSearch=archiveVideos,
} = {}) {
  const raw=String(query||'').trim(),term=raw.slice(0,200);
  if (!['any','video','image','audio'].includes(kind))throw Error('请选择视频、图片、音频或全部素材。');
  if(urls?.length||/^\w+:\/\//i.test(raw))return webCandidates(urls?.length?urls:[raw],{kind,channelSearch,signal,onDiagnostic,
    readHtml:readHtml===publisherHtml?(url,s)=>catalogBody(url,s,'text/html',true):readHtml});
  if(!term)return [];
  if(kind==='audio')return openverse(term,readJson,signal,kind);
  const caller=signal,deadline=AbortSignal.timeout(12000);
  signal=caller?AbortSignal.any([caller,deadline]):deadline;
  const space = spaceTerms.test(term) && nasaQuery(term);
  const requests = [];
  for (const type of kind === 'any' ? ['video', 'image'] : [kind]) {
    if(robotics.test(term)) {
      requests.push({name:'每日 X 素材仓库',type,result:roboticsCatalog(term,{readJson,signal,kind:type})});
    }
    if (type === 'video') for (const catalog of catalogs) {
      const q = space || term;
      if (catalog.scope.test(q)) requests.push({ name: catalog.name, type,
        result: searchPublisherCatalog(q, catalog, { readHtml, signal, onDiagnostic }) });
    }
    if (space) requests.push({ name: 'NASA', type, result: nasa(space, type, readJson, signal) });
    requests.push({ name: 'Wikimedia Commons', type, result: commons(term, type, readJson, signal) });
    if (type === 'image') requests.push({ name: 'Openverse', type, result: openverse(term, readJson, signal) });
    if(type==='video'&&archiveSearch)requests.push({name:'Internet Archive',type,result:archiveSearch(term,{readJson,signal})});
    if (type === 'video' && channelSearch) {
      const timeout=AbortSignal.timeout(10500);
      requests.push({name:'YouTube',type,result:channelSearch(term,{signal:signal?AbortSignal.any([signal,timeout]):timeout})});
    }
  }
  const settled = await Promise.allSettled(requests.map((r) => r.result));
  caller?.throwIfAborted();
  const groups = { video: [], image: [] },
    failures = [];
  settled.forEach((result, i) => {
    const { name, type } = requests[i];
    if (result.status === 'fulfilled') groups[type].push(result.value);
    else {
      const failure = { provider: name, kind: type, message: String(result.reason?.message || result.reason) };
      failures.push(failure);
      onDiagnostic?.(failure);
    }
  });
  if (failures.length === requests.length)
    throw Error('素材来源暂不可用：' + failures.map((f) => f.provider + ' ' + f.message).join('，'));
  const video = interleave(groups.video),
    image = interleave(groups.image);
  return [
    ...video.distinct.slice(0, 8),
    ...image.distinct.slice(0, Math.max(4, 12 - video.distinct.length)),
    ...video.distinct.slice(8),
    ...video.mirrors,
    ...image.mirrors,
  ].slice(0, 12);
}

export async function importPublicLink(store,id,url,rights,signal) {
  const file=webUrl(url);
  if(!file)throw Error('请输入公开的 HTTPS 媒体直链。');
  const u=new URL(file);
  return importSource(store,id,{url:file,downloadUrl:file,provider:u.hostname,title:u.pathname.split('/').pop()||u.hostname,
    credit:u.hostname,license:clean(rights)||'使用范围待核',rights:clean(rights),evidenceLevel:'direct-media'}, {manual:true,signal});
}

function expectedKind(entry) {
  if (['video', 'image', 'audio'].includes(entry.kind)) return entry.kind;
  const file = entry.downloadUrl || entry.url;
  // A GIF may carry a timed animation. Let the actual stream determine its kind.
  return /\.gif$/i.test(new URL(file).pathname) ? undefined : suffixKind(file);
}
export function directSources(project) {
  const list = Array.isArray(project.settings?.sourceUrls) ? project.settings.sourceUrls : [];
  return [...list, ...briefUrls(project).filter(isMediaUrl)]
    .slice(0, 16)
    .map((entry) => (typeof entry === 'string' ? { url: entry } : entry))
    .filter((entry) => entry?.url)
    .map((entry) => ({
      provider: clean(entry.provider || '用户提供'),
      title: clean(entry.title || new URL(entry.url).pathname.split('/').pop() || '素材'),
      url: entry.url,
      downloadUrl: entry.downloadUrl || entry.url,
      kind: expectedKind(entry),
      credit: clean(entry.credit || '用户提供'),
      license: clean(entry.license || '使用范围待核'),
      licenseUrl: clean(entry.licenseUrl || ''),
      statement: clean(entry.statement || ''),
      date: clean(entry.date || ''),
      evidenceLevel: 'provided-description',
    }));
}
