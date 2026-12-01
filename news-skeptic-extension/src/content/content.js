(() => {
  function cleanText(text) {
    return (text || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function extractFromElement(el) {
    const clone = el.cloneNode(true);
    clone
      .querySelectorAll(
        'script, style, noscript, iframe, .box-tinlienquanv2, .box-tinlienquan, .related-news, .banner-ads, .ads, .social-share'
      )
      .forEach((n) => n.remove());
    return cleanText(clone.innerText || clone.textContent || '');
  }

  function extractBySiteSelectors() {
    // High-confidence selectors for Vietnamese news sites (VnExpress, Dan Tri, Tuoi Tre, VietNamNet, Thanh Nien, CafeF...)
    const selectors = [
      'article.fck_detail',
      '.fck_detail',
      '.singular-content',
      '.detail-content',
      '.detail-cmain',
      '.maincontent',
      '#maincontent',
      '.content-detail'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const text = extractFromElement(el);
      if (text.length > 150) {
        const titleEl =
          document.querySelector('h1.title-detail, h1.title-page, h1.content-detail-title, h1') ||
          null;
        const descEl = document.querySelector('p.description, .sapo, h2.sapo, .content-detail-sapo') || null;
        const descText = descEl ? cleanText(descEl.innerText) : '';
        const combined =
          descText && !text.startsWith(descText) ? `${descText}\n\n${text}` : text;
        return {
          title: (titleEl?.innerText || document.title || '').trim(),
          byline: '',
          siteName: location.hostname || '',
          textContent: combined,
          url: location.href
        };
      }
    }

    // Fallback for VnExpress Longform / E-magazine pages using multiple p.Normal blocks
    const normalParas = Array.from(document.querySelectorAll('p.Normal'))
      .map((p) => cleanText(p.innerText))
      .filter((t) => t.length > 0);
    if (normalParas.length >= 3) {
      const joined = normalParas.join('\n\n');
      if (joined.length > 150) {
        const titleEl = document.querySelector('h1.title-detail, h1') || null;
        return {
          title: (titleEl?.innerText || document.title || '').trim(),
          byline: '',
          siteName: location.hostname || '',
          textContent: joined,
          url: location.href
        };
      }
    }

    return null;
  }

  function extractArticle() {
    // 1. Prefer high-confidence news selectors first so Readability doesn't accidentally grab comments/widgets
    const siteResult = extractBySiteSelectors();
    if (siteResult) return siteResult;

    // 2. General Readability extraction
    try {
      if (typeof Readability === 'function') {
        const docClone = document.cloneNode(true);
        const reader = new Readability(docClone);
        const parsed = reader.parse();

        if (parsed && cleanText(parsed.textContent).length > 150) {
          return {
            title: (parsed.title || document.title || '').trim(),
            byline: (parsed.byline || '').trim(),
            siteName: (parsed.siteName || location.hostname || '').trim(),
            textContent: cleanText(parsed.textContent),
            url: location.href
          };
        }
      }
    } catch (err) {
      console.warn('News Skeptic Readability fallback:', err);
    }

    // 3. Generic <article> or body fallback
    const articleEl = document.querySelector('article');
    if (articleEl) {
      const text = extractFromElement(articleEl);
      if (text.length > 150) {
        return {
          title: (document.title || '').trim(),
          byline: '',
          siteName: location.hostname || '',
          textContent: text,
          url: location.href
        };
      }
    }

    const fallbackText = cleanText(document.body?.innerText || '');
    return {
      title: (document.title || '').trim(),
      byline: '',
      siteName: location.hostname || '',
      textContent: fallbackText,
      url: location.href
    };
  }

  function getSelectionWithContext() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;

    const term = selection.toString().trim();
    if (!term) return null;

    let node = selection.anchorNode;
    if (node && node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }

    const blockEl = node?.closest?.('p, li, blockquote, td, h1, h2, h3, h4, article, section, div');
    const paragraphRaw = (blockEl?.innerText || node?.innerText || '').trim();
    const paragraph = paragraphRaw.length > 800 ? paragraphRaw.slice(0, 800) + '...' : paragraphRaw;

    return {
      term,
      paragraph,
      url: location.href,
      title: document.title || ''
    };
  }

  window.__newsSkepticExtractArticle = extractArticle;
  window.__newsSkepticGetSelection = getSelectionWithContext;

  if (window.__newsSkepticMessageHandler) {
    try {
      chrome.runtime.onMessage.removeListener(window.__newsSkepticMessageHandler);
    } catch {
      // Ignore if previous context was invalidated
    }
  }

  window.__newsSkepticMessageHandler = (message, _sender, sendResponse) => {
    if (message?.type === 'PARSE_ARTICLE') {
      sendResponse(extractArticle());
      return true;
    }

    if (message?.type === 'GET_SELECTION') {
      sendResponse(getSelectionWithContext());
      return true;
    }

    return false;
  };
  chrome.runtime.onMessage.addListener(window.__newsSkepticMessageHandler);

  if (window.__newsSkepticMouseupHandler) {
    document.removeEventListener('mouseup', window.__newsSkepticMouseupHandler);
  }
  window.__newsSkepticMouseupHandler = () => {
    const data = getSelectionWithContext();
    if (!data || data.term.length < 2 || data.term.length > 300) return;

    try {
      chrome.runtime
        .sendMessage({
          type: 'EXPLAIN_TERM_SELECTION',
          payload: {
            ...data,
            timestamp: Date.now()
          }
        })
        .catch(() => {});
    } catch {
      // Ignore if extension was reloaded
    }
  };
  document.addEventListener('mouseup', window.__newsSkepticMouseupHandler);
})();
