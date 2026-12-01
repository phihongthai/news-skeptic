const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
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

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ params, env }) {
  try {
    const id = String(params?.id || '').trim();
    if (!id) {
      return jsonResponse({ ok: false, error: 'Thiếu mã bài viết.' }, 400);
    }

    const post = await env.DB.prepare(
      `SELECT id, url, title, site_name, analysis_md, qa_md, author_name, created_at
       FROM posts
       WHERE id = ?1`
    )
      .bind(id)
      .first();

    if (!post) {
      return jsonResponse({ ok: false, error: 'Không tìm thấy bài phản biện này.' }, 404);
    }

    const othersResult = await env.DB.prepare(
      `SELECT id, author_name, created_at, substr(analysis_md, 1, 180) AS excerpt
       FROM posts
       WHERE url = ?1 AND id != ?2
       ORDER BY created_at DESC
       LIMIT 10`
    )
      .bind(post.url, post.id)
      .all();

    return jsonResponse({
      ok: true,
      post,
      otherPerspectives: othersResult.results || []
    });
  } catch (err) {
    console.error('GET /api/posts/[id] error:', err);
    return jsonResponse({ ok: false, error: 'Lỗi tải bài phản biện.' }, 500);
  }
}
