import { APP_VERSION, PRIVATE_DATA_REPO, SW_PROTOCOL_VERSION } from './js/config.js';
import { getGitHubPAT, getSharingMetadata, setSharingMetadata, clearSharingMetadata } from './js/sharing/idb.js';
import { contentTypeForPath, repoPathFromUrl, responseForRequest } from './js/sharing/protocol.js';
import { dataRepositoryCacheId, resolveDataRepository } from './js/sharing/repository.js';

const CACHE_PREFIX = 'mydeemo-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${APP_VERSION}`;
const DATA_CACHE_PREFIX = `${CACHE_PREFIX}private-data-${APP_VERSION}-`;
const API_VERSION = '2022-11-28';
const SHELL_FILES = [
  './index.html', './css/common.css', './css/game.css', './js/app.js', './js/config.js',
  './js/utils.js', './js/books.js', './js/data-access.js', './js/sharing/idb.js',
  './js/sharing/protocol.js', './js/sharing/repository.js',
  './js/chart/chart-loader.js', './js/chart/chart-validator.js', './js/chart/chart-model.js',
  './js/chart/deemo-importer.js', './js/chart/mydeemo-importer.js', './js/chart/mydeemo-v2-importer.js',
  './js/game/audio-clock.js', './js/game/frame-policy.js', './js/game/game-engine.js',
  './js/game/input.js', './js/game/judgement.js', './js/game/records.js', './js/game/renderer.js',
  './app-release.json', './assets/slur-repeat-Gclef-halfrest.svg',
  './assets/full_combo_badge.svg', './assets/all_charming_badge.svg'
];

const scopeURL = self.registration.scope;
const shellURL = path => new URL(path, scopeURL).href;

function cacheNameFor(repository) {
  return `${DATA_CACHE_PREFIX}${dataRepositoryCacheId(repository)}`;
}

function metadataKeyFor(repository, key) {
  return `${key}:${dataRepositoryCacheId(repository)}`;
}

async function repositoryForRequest(request, clientId) {
  let pageUrl = '';
  if (clientId) {
    const client = await self.clients.get(clientId).catch(() => null);
    pageUrl = client?.url ?? '';
  }
  if (!pageUrl) pageUrl = request.referrer || scopeURL;
  return resolveDataRepository(pageUrl);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => self.skipWaiting())());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previousAppVersion = await getSharingMetadata('appVersion').catch(() => null);
    const previousProtocolVersion = await getSharingMetadata('swProtocolVersion').catch(() => null);
    const mustReset = previousAppVersion !== APP_VERSION || previousProtocolVersion !== SW_PROTOCOL_VERSION;
    if (mustReset) {
      const names = await caches.keys();
      await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX)).map(name => caches.delete(name)));
      // Cache/release metadata is reset, but repository-scoped PATs are retained.
      await clearSharingMetadata();
    }
    await setSharingMetadata('appVersion', APP_VERSION);
    await setSharingMetadata('swProtocolVersion', SW_PROTOCOL_VERSION);
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL_FILES.map(shellURL));
    await self.clients.claim();
    if (previousAppVersion && previousAppVersion !== APP_VERSION) {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) client.postMessage({ type: 'MYDEEMO_APP_UPDATED', appVersion: APP_VERSION });
    }
  })());
});

self.addEventListener('message', event => {
  const message = event.data;
  if (!message || typeof message !== 'object') return;
  if (message.type === 'CLEAR_PRIVATE_CACHE') {
    event.waitUntil((async () => {
      let repository = null;
      try { repository = resolveDataRepository(event.source?.url || scopeURL); } catch { /* clear all if the page URL is invalid */ }
      if (repository) await caches.delete(cacheNameFor(repository));
      else {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith(DATA_CACHE_PREFIX)).map(name => caches.delete(name)));
      }
    })());
  }
  if (message.type === 'GET_WORKER_VERSION' && event.ports?.[0]) {
    event.ports[0].postMessage({ appVersion: APP_VERSION, swProtocolVersion: SW_PROTOCOL_VERSION });
  }
  if (message.type === 'GET_SHARE_STATUS' && event.ports?.[0]) {
    event.waitUntil((async () => {
      let repository;
      try { repository = resolveDataRepository(event.source?.url || scopeURL); }
      catch { repository = PRIVATE_DATA_REPO; }
      const [appVersion, swProtocolVersion, dataCommitSha, lastCommitCheckAt] = await Promise.all([
        getSharingMetadata('appVersion'), getSharingMetadata('swProtocolVersion'),
        getSharingMetadata(metadataKeyFor(repository, 'dataCommitSha')),
        getSharingMetadata(metadataKeyFor(repository, 'lastCommitCheckAt'))
      ]);
      event.ports[0].postMessage({ appVersion, swProtocolVersion, dataCommitSha, lastCommitCheckAt, repository });
    })());
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;
  const repoPath = repoPathFromUrl(request.url, scopeURL);
  if (repoPath) {
    event.respondWith((async () => {
      let repository;
      try { repository = await repositoryForRequest(request, event.clientId); }
      catch (error) {
        return new Response(error.message || 'URLのデータリポジトリ指定が不正です。', {
          status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Data-Error': 'invalid-repository' }
        });
      }
      return handleDataRequest(request, repoPath, repository);
    })());
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(scopeURL).pathname)) return;
  event.respondWith(handleShellRequest(request));
});

async function handleShellRequest(request) {
  const cache = await caches.open(SHELL_CACHE);
  if (request.mode === 'navigate') {
    const cachedIndex = await cache.match(shellURL('./index.html'));
    if (cachedIndex) return cachedIndex;
  }
  const cached = await cache.match(request, { ignoreSearch: false });
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
    return response;
  } catch {
    if (request.mode === 'navigate') {
      const index = await cache.match(shellURL('./index.html'));
      if (index) return index;
    }
    return new Response('オフラインです。このファイルはまだキャッシュされていません。', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Offline': '1' }
    });
  }
}

async function handleDataRequest(request, repoPath, repository) {
  const dataCacheName = cacheNameFor(repository);
  const cache = await caches.open(dataCacheName);
  const cacheKey = new Request(request.url, { method: 'GET' });
  let cached = await cache.match(cacheKey);
  let token = '';
  try { token = await getGitHubPAT(repository); } catch { /* local fallback/cache may still work */ }

  // Local development fallback. Each repository has its own cache and its own PAT.
  if (!token) {
    try {
      const localResponse = await fetch(request);
      if (localResponse.ok) return localResponse;
      if (!cached) return localResponse;
    } catch {
      if (!cached) return offlineOrAuthError(repository);
    }
    return responseForRequest(cached, request);
  }

  const commitResult = await resolveDataCommit(token, repository, repoPath === 'songs/songs.json');
  if (commitResult.sha) {
    const activeCache = await caches.open(dataCacheName);
    cached = await activeCache.match(cacheKey);
    if (cached) {
      const response = await responseForRequest(cached, request);
      response.headers.set('X-MyDeemo-Data-Source', commitResult.online ? 'cache' : 'offline-cache');
      return response;
    }
    try {
      const remote = await fetchRawFile(token, repoPath, commitResult.sha, repository);
      if (remote.ok) {
        const bytes = await remote.arrayBuffer();
        const fullResponse = new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': contentTypeForPath(repoPath), 'Content-Length': String(bytes.byteLength),
            'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-MyDeemo-Data-Source': 'github'
          }
        });
        try { await activeCache.put(cacheKey, fullResponse.clone()); }
        catch (error) { console.warn('MyDeemo data cache write failed:', error?.name ?? 'unknown'); }
        return responseForRequest(fullResponse, request);
      }
      const local = await tryLocalFallback(request);
      return local ? addSourceHeader(local, 'local-fallback') : githubErrorResponse(remote.status, repository);
    } catch {
      cached = await cache.match(cacheKey);
      if (cached) return responseForRequest(cached, request);
      const local = await tryLocalFallback(request);
      return local ?? new Response('GitHubへ接続できず、対象ファイルのキャッシュもありません。', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Offline': '1' }
      });
    }
  }

  if (cached) return responseForRequest(cached, request);
  const local = await tryLocalFallback(request);
  return local ? addSourceHeader(local, 'local-fallback') : new Response(
    `データリポジトリ ${repository.owner}/${repository.repo}@${repository.branch} へ接続できません。PAT、リポジトリ名、ブランチ、ネットワークを確認してください。`,
    { status: commitResult.status || 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Data-Error': String(commitResult.status || 'network') } }
  );
}

async function resolveDataCommit(token, repository, force) {
  const commitKey = metadataKeyFor(repository, 'dataCommitSha');
  const checkKey = metadataKeyFor(repository, 'lastCommitCheckAt');
  const savedSha = await getSharingMetadata(commitKey).catch(() => null);
  if (!force && savedSha) return { sha: savedSha, online: false, status: 0 };
  const url = `https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}/commits/${encodeURIComponent(repository.branch)}`;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': API_VERSION },
      cache: 'no-store'
    });
    if (!response.ok) return { sha: savedSha, online: false, status: response.status };
    const commit = await response.json();
    if (!/^[0-9a-f]{40}$/i.test(commit?.sha ?? '')) return { sha: savedSha, online: false, status: 502 };
    const nextSha = commit.sha;
    if (savedSha && savedSha !== nextSha) await caches.delete(cacheNameFor(repository));
    await setSharingMetadata(commitKey, nextSha);
    await setSharingMetadata(checkKey, Date.now());
    return { sha: nextSha, online: true, status: 200 };
  } catch {
    return { sha: savedSha, online: false, status: 0 };
  }
}

async function fetchRawFile(token, repoPath, commitSha, repository) {
  const encodedPath = repoPath.split('/').map(segment => encodeURIComponent(segment)).join('/');
  const url = `https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(commitSha)}`;
  return fetch(url, {
    method: 'GET', // Deliberately no Range header; the full file is cached locally.
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': API_VERSION },
    cache: 'no-store'
  });
}

async function tryLocalFallback(request) {
  try { const response = await fetch(request); return response.ok ? response : null; }
  catch { return null; }
}

function addSourceHeader(response, source) {
  const headers = new Headers(response.headers);
  headers.set('X-MyDeemo-Data-Source', source);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function githubErrorResponse(status, repository) {
  const messages = {
    401: 'PATが無効、または期限切れです。設定から対象リポジトリ用のPATを更新してください。',
    403: 'GitHubへのアクセスが拒否されました。対象リポジトリへのアクセス権とContents: Read-only権限を確認してください。',
    404: `Private Repository ${repository.owner}/${repository.repo} または対象ファイルが見つかりません。リポジトリ名・ブランチ・パスを確認してください。`
  };
  return new Response(messages[status] ?? `GitHub API error: ${status}`, {
    status: status || 502, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Data-Error': String(status) }
  });
}

function offlineOrAuthError(repository) {
  return new Response(`曲データを読み込めません。${repository.owner}/${repository.repo} 用のPATを登録するか、オンラインで接続してください。`, {
    status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-MyDeemo-Auth-Required': '1' }
  });
}
