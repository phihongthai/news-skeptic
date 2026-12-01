function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function makeExcerpt(md, maxLen = 180) {
  const plain = String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return plain.slice(0, maxLen - 1).trimEnd() + '…';
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const reqUrl = new URL(request.url);

  if (
    request.method !== 'GET' ||
    (reqUrl.pathname !== '/post' && reqUrl.pathname !== '/post.html')
  ) {
    return next();
  }

  const response = await next();
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }

  const id = (reqUrl.searchParams.get('id') || '').trim();
  let ogTitle = 'Chi tiết phản biện — News Skeptic';
  let ogDesc =
    'Phân tích bài báo theo 6 góc nhìn: Trần trụi, Soi lợi ích & PR, Bắt lỗi logic, Bài học, Hành động và Cơ hội.';

  if (id && env.DB) {
    try {
      const post = await env.DB.prepare(
        `SELECT title, site_name, analysis_md FROM posts WHERE id = ?1`
      )
        .bind(id)
        .first();

      if (post) {
        const sitePrefix = post.site_name ? `[${post.site_name}] ` : '';
        ogTitle = `${sitePrefix}${post.title} — News Skeptic`;
        ogDesc = makeExcerpt(post.analysis_md, 185) || ogDesc;
      }
    } catch {
      // Fallback to default meta tags
    }
  }

  const ogImage = `${reqUrl.origin}/assets/og-cover.png`;
  const canonicalUrl = reqUrl.href;

  const metaTags = `
  <meta name="description" content="${escapeAttr(ogDesc)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="News Skeptic" />
  <meta property="og:title" content="${escapeAttr(ogTitle)}" />
  <meta property="og:description" content="${escapeAttr(ogDesc)}" />
  <meta property="og:url" content="${escapeAttr(canonicalUrl)}" />
  <meta property="og:image" content="${escapeAttr(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeAttr(ogTitle)}" />
  <meta name="twitter:description" content="${escapeAttr(ogDesc)}" />
  <meta name="twitter:image" content="${escapeAttr(ogImage)}" />`;

  return new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(ogTitle);
      }
    })
    .on('head', {
      element(el) {
        el.append(metaTags, { html: true });
      }
    })
    .transform(response);
}
