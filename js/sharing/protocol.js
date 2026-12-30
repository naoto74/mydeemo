/** Convert a request URL under the app scope to a safe path inside the data repository. */
export function repoPathFromUrl(requestUrl, scopeUrl) {
  let url;
  let scope;
  try {
    url = new URL(requestUrl);
    scope = new URL(scopeUrl);
  } catch {
    return null;
  }
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return null;
  const relative = url.pathname.slice(scope.pathname.length);
  if (!relative.startsWith('songs/')) return null;
  const rawSegments = relative.split('/');
  if (rawSegments.some(segment => !segment)) return null;
  const segments = [];
  for (const raw of rawSegments) {
    let segment;
    try { segment = decodeURIComponent(raw); } catch { return null; }
    if (!segment || segment === '.' || segment === '..' || /[\\/\0]/.test(segment) || /%[0-9a-f]{2}/i.test(segment)) return null;
    segments.push(segment);
  }
  return segments.join('/');
}

/** Parse one RFC 9110 byte range. Multiple ranges are intentionally unsupported. */
export function parseByteRange(header, size) {
  if (!header) return { kind: 'full' };
  if (!Number.isSafeInteger(size) || size < 0) return { kind: 'invalid' };
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!match || (!match[1] && !match[2]) || String(header).includes(',')) return { kind: 'unsatisfiable' };
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size === 0) return { kind: 'unsatisfiable' };
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
      return { kind: 'unsatisfiable' };
    }
    end = Math.min(end, size - 1);
  }
  return { kind: 'range', start, end };
}

/** Synthesize a local HTTP response from a cached full file. GitHub never receives Range. */
export async function responseForRequest(fullResponse, request) {
  const bytes = await fullResponse.clone().arrayBuffer();
  const size = bytes.byteLength;
  const parsed = parseByteRange(request.headers.get('Range'), size);
  const headers = new Headers(fullResponse.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Length', String(size));
  headers.delete('Content-Range');

  if (parsed.kind === 'invalid' || parsed.kind === 'unsatisfiable') {
    headers.set('Content-Range', `bytes */${size}`);
    headers.set('Content-Length', '0');
    return new Response(null, { status: 416, headers });
  }
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
  if (parsed.kind === 'full') return new Response(bytes, { status: 200, headers });

  const { start, end } = parsed;
  const body = bytes.slice(start, end + 1);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(body.byteLength));
  return new Response(body, { status: 206, headers });
}

export function contentTypeForPath(path) {
  const lower = String(path).toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.mdchart')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}
