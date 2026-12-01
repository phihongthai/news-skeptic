const MAX_CACHED_ARTICLES = 20;

async function getArticleCache() {
  const { analysisCache = {} } = await chrome.storage.local.get('analysisCache');
  return analysisCache;
}

export async function saveSessionToCache(article, uiMessages, apiMessages) {
  if (!article?.url || !uiMessages?.length) return;
  const cache = await getArticleCache();
  const url = article.url;

  cache[url] = {
    article,
    session: {
      uiMessages,
      apiMessages,
      updatedAt: Date.now()
    },
    updatedAt: Date.now()
  };

  const urls = Object.keys(cache);
  if (urls.length > MAX_CACHED_ARTICLES) {
    urls.sort((a, b) => (cache[a].updatedAt || 0) - (cache[b].updatedAt || 0));
    for (let i = 0; i < urls.length - MAX_CACHED_ARTICLES; i++) {
      delete cache[urls[i]];
    }
  }

  await chrome.storage.local.set({ analysisCache: cache });
}

export async function loadSessionFromCache(url) {
  if (!url) return null;
  const cache = await getArticleCache();
  return cache[url]?.session || null;
}

export async function clearArticleCache(url) {
  if (!url) return;
  const cache = await getArticleCache();
  if (cache[url]) {
    delete cache[url];
    await chrome.storage.local.set({ analysisCache: cache });
  }
}
