const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS
    }
  });
}

function generateId(length = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

async function hashIp(ip, salt = 'ns-default-salt') {
  const data = new TextEncoder().encode(`${salt}:${ip || 'unknown'}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseBoundedInt(raw, fallback, min, max) {
  const parsed = parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

function normalizeContent(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'];
    for (const key of dropParams) {
      u.searchParams.delete(key);
    }
    let href = u.toString();
    if (u.pathname !== '/' && href.endsWith('/')) {
      href = href.slice(0, -1);
    }
    return href;
  } catch {
    return null;
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ request, env }) {
  try {
    const reqUrl = new URL(request.url);
    const limit = parseBoundedInt(reqUrl.searchParams.get('limit'), 24, 1, 50);
    const offset = parseBoundedInt(reqUrl.searchParams.get('offset'), 0, 0, 100000);
    const q = (reqUrl.searchParams.get('q') || '').trim();

    // Fetch limit + 1 to accurately report hasMore without a separate COUNT(*) query
    const fetchLimit = limit + 1;
    let rows;
    if (q) {
      const like = `%${q}%`;
      const result = await env.DB.prepare(
        `SELECT id, url, title, site_name, substr(analysis_md, 1, 350) AS analysis_md, author_name, created_at
         FROM posts
         WHERE title LIKE ?1 OR site_name LIKE ?1 OR analysis_md LIKE ?1
         ORDER BY created_at DESC
         LIMIT ?2 OFFSET ?3`
      )
        .bind(like, fetchLimit, offset)
        .all();
      rows = result.results || [];
    } else {
      const result = await env.DB.prepare(
        `SELECT id, url, title, site_name, substr(analysis_md, 1, 350) AS analysis_md, author_name, created_at
         FROM posts
         ORDER BY created_at DESC
         LIMIT ?1 OFFSET ?2`
      )
        .bind(fetchLimit, offset)
        .all();
      rows = result.results || [];
    }

    const hasMore = rows.length > limit;
    const posts = hasMore ? rows.slice(0, limit) : rows;
    return jsonResponse({ ok: true, posts, hasMore, nextOffset: offset + posts.length });
  } catch (err) {
    console.error('GET /api/posts error:', err);
    return jsonResponse({ ok: false, error: 'Lỗi tải danh sách bài viết.' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ ok: false, error: 'Payload JSON không hợp lệ.' }, 400);
    }

    const rawUrl = String(body.url || '').trim();
    const url = normalizeUrl(rawUrl);
    const title = String(body.title || '').trim().slice(0, 300);
    const siteName = String(body.site_name || '').trim().slice(0, 120);
    const analysisMd = String(body.analysis_md || '').trim();
    const qaMd = String(body.qa_md || '').trim().slice(0, 20000);
    const authorName = String(body.author_name || 'Ẩn danh').trim().slice(0, 40) || 'Ẩn danh';

    if (!url) {
      return jsonResponse({ ok: false, error: 'URL bài báo phải bắt đầu bằng http:// hoặc https://.' }, 400);
    }
    if (!title) {
      return jsonResponse({ ok: false, error: 'Thiếu tiêu đề bài báo.' }, 400);
    }
    if (analysisMd.length < 40 || analysisMd.length > 35000) {
      return jsonResponse(
        { ok: false, error: 'Nội dung phản biện phải từ 40 đến 35.000 ký tự.' },
        400
      );
    }

    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For') ||
      'local';
    const ipHash = await hashIp(clientIp, env.IP_HASH_SALT || 'ns-default-salt');
    const now = Date.now();
    const oneHourAgo = now - 60 * 60 * 1000;

    // Basic anti-spam rate limit: max 10 public posts per hour per IP
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM posts WHERE ip_hash = ?1 AND created_at > ?2`
    )
      .bind(ipHash, oneHourAgo)
      .first();

    if ((rateRow?.cnt || 0) >= 10) {
      return jsonResponse(
        { ok: false, error: 'Bạn đã đăng quá 10 bài trong 1 giờ. Vui lòng thử lại sau.' },
        429
      );
    }

    const resolvedSite = siteName || new URL(url).hostname;
    const origin = new URL(request.url).origin;

    // Smart deduplication with ownership check:
    // 1. Same URL + identical content from ANOTHER IP -> return existing post WITHOUT overwriting.
    // 2. Same URL + same IP (either identical content or within 15 min) -> update the user's own post.
    // 3. Different user or different prompt/analysis -> create a new post.
    const sameUrlResult = await env.DB.prepare(
      `SELECT id, ip_hash, analysis_md, created_at
       FROM posts
       WHERE url = ?1
       ORDER BY created_at DESC
       LIMIT 10`
    )
      .bind(url)
      .all();

    const existingRows = sameUrlResult.results || [];
    const incomingNorm = normalizeContent(analysisMd);
    const fifteenMinAgo = now - 15 * 60 * 1000;

    const exactMatch = existingRows.find(
      (r) => normalizeContent(r.analysis_md) === incomingNorm
    );
    const recentSameIp = existingRows.find(
      (r) => r.ip_hash === ipHash && (r.created_at || 0) > fifteenMinAgo
    );

    if (exactMatch && exactMatch.ip_hash !== ipHash) {
      return jsonResponse(
        {
          ok: true,
          id: exactMatch.id,
          updated: false,
          duplicate: true,
          postUrl: `${origin}/post?id=${exactMatch.id}`
        },
        200
      );
    }

    const ownTarget = (exactMatch && exactMatch.ip_hash === ipHash ? exactMatch : null) || recentSameIp;
    if (ownTarget?.id) {
      await env.DB.prepare(
        `UPDATE posts
         SET title = ?1, site_name = ?2, analysis_md = ?3, qa_md = ?4, author_name = ?5, created_at = ?6
         WHERE id = ?7 AND ip_hash = ?8`
      )
        .bind(title, resolvedSite, analysisMd, qaMd, authorName, now, ownTarget.id, ipHash)
        .run();

      return jsonResponse(
        {
          ok: true,
          id: ownTarget.id,
          updated: true,
          postUrl: `${origin}/post?id=${ownTarget.id}`
        },
        200
      );
    }

    const id = generateId(10);

    await env.DB.prepare(
      `INSERT INTO posts (id, url, title, site_name, analysis_md, qa_md, author_name, ip_hash, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
    )
      .bind(id, url, title, resolvedSite, analysisMd, qaMd, authorName, ipHash, now)
      .run();

    return jsonResponse(
      {
        ok: true,
        id,
        updated: false,
        postUrl: `${origin}/post?id=${id}`
      },
      201
    );
  } catch (err) {
    console.error('POST /api/posts error:', err);
    return jsonResponse({ ok: false, error: 'Lỗi lưu bài phản biện.' }, 500);
  }
}
