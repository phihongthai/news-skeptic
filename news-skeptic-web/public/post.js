const SECTION_PATTERNS = {
  naked_truth: /^(?:#{1,3}\s*)?(?:\*\*)?(?:1\.\s*)?Trần trụi\b.*$/im,
  follow_the_money: /^(?:#{1,3}\s*)?(?:\*\*)?(?:2\.\s*)?Soi lợi ích(?:\s*&\s*PR)?\b.*$/im,
  logic_audit: /^(?:#{1,3}\s*)?(?:\*\*)?(?:3\.\s*)?Bắt lỗi logic\b.*$/im,
  lessons: /^(?:#{1,3}\s*)?(?:\*\*)?(?:4\.\s*)?Bài học(?:\s+rút ra)?\b.*$/im,
  actions: /^(?:#{1,3}\s*)?(?:\*\*)?(?:5\.\s*)?Hành động(?:\s+cho người dân)?\b.*$/im,
  opportunities: /^(?:#{1,3}\s*)?(?:\*\*)?(?:6\.\s*)?Cơ hội\b.*$/im
};

const els = {
  loadingBox: document.getElementById('loadingBox'),
  errorBox: document.getElementById('errorBox'),
  postDetail: document.getElementById('postDetail'),
  postTitle: document.getElementById('postTitle'),
  postSite: document.getElementById('postSite'),
  postAuthor: document.getElementById('postAuthor'),
  postTime: document.getElementById('postTime'),
  sourceLink: document.getElementById('sourceLink'),
  copyShareBtn: document.getElementById('copyShareBtn'),
  pills: Array.from(document.querySelectorAll('.pill')),
  analysisBody: document.getElementById('analysisBody'),
  qaSection: document.getElementById('qaSection'),
  qaBody: document.getElementById('qaBody'),
  otherPerspectivesSection: document.getElementById('otherPerspectivesSection'),
  otherPerspectivesList: document.getElementById('otherPerspectivesList')
};

let currentPost = null;

function safeHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function formatTime(ts) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function renderMd(md) {
  const html = window.marked.parse(md || '', { breaks: true, gfm: true });
  return window.DOMPurify.sanitize(html);
}

function extractSection(fullText, filterId) {
  if (!fullText || filterId === 'all') return fullText;
  const order = ['naked_truth', 'follow_the_money', 'logic_audit', 'lessons', 'actions', 'opportunities'];
  const idx = order.indexOf(filterId);
  if (idx === -1) return fullText;

  const startMatch = fullText.match(SECTION_PATTERNS[filterId]);
  if (!startMatch) return fullText;

  const startIndex = startMatch.index;
  let endIndex = fullText.length;

  for (let i = idx + 1; i < order.length; i++) {
    const nextMatch = fullText
      .slice(startIndex + startMatch[0].length)
      .match(SECTION_PATTERNS[order[i]]);
    if (nextMatch) {
      endIndex = startIndex + startMatch[0].length + nextMatch.index;
      break;
    }
  }

  return fullText.slice(startIndex, endIndex).trim();
}

function renderAnalysis(filterId = 'all', { syncUrl = false } = {}) {
  if (!currentPost) return;
  const validFilter = filterId === 'all' || SECTION_PATTERNS[filterId] ? filterId : 'all';
  els.pills.forEach((p) => p.classList.toggle('active', p.dataset.filter === validFilter));
  const text = extractSection(currentPost.analysis_md, validFilter);
  els.analysisBody.innerHTML = renderMd(text);

  if (syncUrl) {
    const nextUrl = new URL(window.location.href);
    if (validFilter === 'all') {
      nextUrl.searchParams.delete('section');
    } else {
      nextUrl.searchParams.set('section', validFilter);
    }
    window.history.replaceState(null, '', nextUrl.toString());
  }
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  if (!id) {
    els.loadingBox.classList.add('hidden');
    els.errorBox.textContent = 'Thiếu mã bài phản biện.';
    els.errorBox.classList.remove('hidden');
    return;
  }

  try {
    const res = await fetch(`/api/posts/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!res.ok || !data.ok || !data.post) {
      throw new Error(data.error || 'Không tìm thấy bài phản biện.');
    }

    currentPost = data.post;
    document.title = `${currentPost.title} — News Skeptic`;
    els.postTitle.textContent = currentPost.title;
    els.postSite.textContent = currentPost.site_name || safeHostname(currentPost.url);
    els.postAuthor.textContent = `Đăng bởi ${currentPost.author_name || 'Ẩn danh'}`;
    els.postTime.textContent = formatTime(currentPost.created_at);
    els.sourceLink.href = currentPost.url;

    const initialSection = params.get('section') || 'all';
    renderAnalysis(initialSection);

    if (currentPost.qa_md && currentPost.qa_md.trim()) {
      els.qaSection.classList.remove('hidden');
      els.qaBody.innerHTML = renderMd(currentPost.qa_md);
    }

    const others = data.otherPerspectives || [];
    if (others.length > 0) {
      els.otherPerspectivesSection.classList.remove('hidden');
      els.otherPerspectivesList.innerHTML = '';
      for (const item of others) {
        const a = document.createElement('a');
        a.className = 'post-card';
        a.href = `/post?id=${encodeURIComponent(item.id)}`;
        const meta = document.createElement('div');
        meta.className = 'post-meta';
        meta.textContent = `${item.author_name || 'Ẩn danh'} · ${formatTime(item.created_at)}`;
        const p = document.createElement('p');
        p.className = 'post-excerpt';
        p.textContent = (item.excerpt || '').replace(/^#{1,6}\s+/gm, '').replace(/[*_`>-]/g, ' ').trim();
        a.appendChild(meta);
        a.appendChild(p);
        els.otherPerspectivesList.appendChild(a);
      }
    }

    els.loadingBox.classList.add('hidden');
    els.postDetail.classList.remove('hidden');
  } catch (err) {
    els.loadingBox.classList.add('hidden');
    els.errorBox.textContent = err.message || 'Lỗi tải bài phản biện.';
    els.errorBox.classList.remove('hidden');
  }
}

els.pills.forEach((pill) => {
  pill.addEventListener('click', () => {
    renderAnalysis(pill.dataset.filter, { syncUrl: true });
  });
});

els.copyShareBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    const prev = els.copyShareBtn.textContent;
    els.copyShareBtn.textContent = 'Đã copy link!';
    setTimeout(() => {
      els.copyShareBtn.textContent = prev;
    }, 1800);
  } catch {
    // Ignore clipboard error
  }
});

init();
