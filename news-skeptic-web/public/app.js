const els = {
  postsList: document.getElementById('postsList'),
  loadMoreWrap: document.getElementById('loadMoreWrap'),
  loadMoreBtn: document.getElementById('loadMoreBtn'),
  feedEmpty: document.getElementById('feedEmpty'),
  searchInput: document.getElementById('searchInput'),
  searchBtn: document.getElementById('searchBtn'),
  openPublishModalBtn: document.getElementById('openPublishModalBtn'),
  closePublishModalBtn: document.getElementById('closePublishModalBtn'),
  publishModal: document.getElementById('publishModal'),
  publishForm: document.getElementById('publishForm'),
  pubUrl: document.getElementById('pubUrl'),
  pubTitle: document.getElementById('pubTitle'),
  pubAuthor: document.getElementById('pubAuthor'),
  pubContent: document.getElementById('pubContent'),
  pubError: document.getElementById('pubError'),
  submitPublishBtn: document.getElementById('submitPublishBtn')
};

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

function stripMarkdown(md) {
  return (md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

let currentQuery = '';
let nextOffset = 0;

function renderPosts(posts, { append = false } = {}) {
  if (!append) {
    els.postsList.innerHTML = '';
  }
  if (!append && (!posts || posts.length === 0)) {
    els.feedEmpty.classList.remove('hidden');
    return;
  }
  els.feedEmpty.classList.add('hidden');

  for (const post of posts) {
    const card = document.createElement('a');
    card.className = 'post-card';
    card.href = `/post?id=${encodeURIComponent(post.id)}`;

    const excerpt = stripMarkdown(post.analysis_md).slice(0, 200);
    card.innerHTML = `
      <div class="post-meta">
        <span class="post-site">${escapeHtml(post.site_name || '')}</span>
        <span>${escapeHtml(formatTime(post.created_at))}</span>
      </div>
      <h3 class="post-title">${escapeHtml(post.title)}</h3>
      <p class="post-excerpt">${escapeHtml(excerpt)}</p>
      <div class="post-footer">
        <span>Đăng bởi ${escapeHtml(post.author_name || 'Ẩn danh')}</span>
        <span class="read-link">Đọc phản biện →</span>
      </div>
    `;
    els.postsList.appendChild(card);
  }
}

async function loadPosts(query = '', { append = false } = {}) {
  if (!append) {
    currentQuery = query;
    nextOffset = 0;
  }

  try {
    els.loadMoreBtn.disabled = true;
    const params = new URLSearchParams({ limit: '24', offset: String(nextOffset) });
    if (currentQuery) params.set('q', currentQuery);

    const res = await fetch(`/api/posts?${params.toString()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Không tải được danh sách bài viết.');
    }

    const posts = data.posts || [];
    renderPosts(posts, { append });
    nextOffset = typeof data.nextOffset === 'number' ? data.nextOffset : nextOffset + posts.length;
    els.loadMoreWrap.classList.toggle('hidden', !data.hasMore);
  } catch (err) {
    if (!append) {
      els.postsList.innerHTML = '';
      els.feedEmpty.textContent = err.message || 'Lỗi tải dữ liệu.';
      els.feedEmpty.classList.remove('hidden');
    }
    els.loadMoreWrap.classList.add('hidden');
  } finally {
    els.loadMoreBtn.disabled = false;
  }
}

els.loadMoreBtn.addEventListener('click', () => {
  loadPosts(currentQuery, { append: true });
});

els.searchBtn.addEventListener('click', () => {
  loadPosts(els.searchInput.value.trim());
});

els.searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    loadPosts(els.searchInput.value.trim());
  }
});

els.openPublishModalBtn.addEventListener('click', () => {
  els.pubError.classList.add('hidden');
  els.publishModal.classList.remove('hidden');
});

els.closePublishModalBtn.addEventListener('click', () => {
  els.publishModal.classList.add('hidden');
});

els.publishModal.addEventListener('click', (e) => {
  if (e.target === els.publishModal) {
    els.publishModal.classList.add('hidden');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.publishModal.classList.contains('hidden')) {
    els.publishModal.classList.add('hidden');
  }
});

els.publishForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.pubError.classList.add('hidden');
  els.submitPublishBtn.disabled = true;
  els.submitPublishBtn.textContent = 'Đang đăng...';

  try {
    const res = await fetch('/api/posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: els.pubUrl.value.trim(),
        title: els.pubTitle.value.trim(),
        author_name: els.pubAuthor.value.trim() || 'Ẩn danh',
        analysis_md: els.pubContent.value.trim()
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    window.location.href = `/post?id=${encodeURIComponent(data.id)}`;
  } catch (err) {
    els.pubError.textContent = err.message;
    els.pubError.classList.remove('hidden');
  } finally {
    els.submitPublishBtn.disabled = false;
    els.submitPublishBtn.textContent = 'Đăng công khai';
  }
});

loadPosts();
