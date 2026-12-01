const CONTEXT_MENU_ID = 'explain-selected-term';
let suppressTabChangeUntil = 0;

function suppressTabNotificationsFor(ms = 800) {
  suppressTabChangeUntil = Math.max(suppressTabChangeUntil, Date.now() + ms);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error('setPanelBehavior error:', err));

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Giải thích thuật ngữ này (News Skeptic)',
      contexts: ['selection']
    });
  });
});

function isSupportedUrl(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

async function ensureContentScripts(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['src/vendor/Readability.js', 'src/content/content.js']
  });
}

async function extractArticleFromTab(tabId) {
  await ensureContentScripts(tabId);
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => (typeof window.__newsSkepticExtractArticle === 'function' ? window.__newsSkepticExtractArticle() : null)
  });
  return results?.[0]?.result || null;
}

function waitForTabComplete(tabId, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Tab Gemini tải quá lâu. Hãy kiểm tra kết nối mạng.'));
    }, timeoutMs);

    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function getOrCreateGeminiWebTab() {
  const existingTabs = await chrome.tabs.query({ url: 'https://gemini.google.com/*' });
  const readyTab = existingTabs.find((t) => t.id && !t.url?.includes('accounts.google.com'));
  if (readyTab) {
    chrome.tabs.update(readyTab.id, { autoDiscardable: false }).catch(() => {});
    if (readyTab.status !== 'complete') {
      await waitForTabComplete(readyTab.id).catch(() => {});
    }
    return readyTab;
  }

  // Open in background so user never leaves the article tab
  const createdTab = await chrome.tabs.create({
    url: 'https://gemini.google.com/app',
    active: false
  });
  chrome.tabs.update(createdTab.id, { autoDiscardable: false }).catch(() => {});
  await waitForTabComplete(createdTab.id);
  return createdTab;
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab?.id) return;

  // Must call sidePanel.open synchronously inside user gesture handler
  chrome.sidePanel.open({ tabId: tab.id }).catch((err) => {
    console.error('sidePanel.open error:', err);
  });

  if (!isSupportedUrl(tab.url)) return;

  (async () => {
    try {
      await ensureContentScripts(tab.id);
      const selectionData = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SELECTION' });

      const term = selectionData?.term || (info.selectionText || '').trim();
      const paragraph = selectionData?.paragraph || '';
      if (!term) return;

      const payload = {
        term,
        paragraph,
        url: tab.url,
        title: tab.title || '',
        timestamp: Date.now()
      };

      await chrome.storage.session.set({ pendingExplainTerm: payload });
      chrome.runtime.sendMessage({ type: 'EXPLAIN_TERM', payload }).catch(() => {
        // Side panel may still be initializing; it will read pendingExplainTerm from session storage.
      });
    } catch (err) {
      console.error('Context menu explain error:', err);
    }
  })();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'EXTRACT_ACTIVE_ARTICLE') {
    (async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) {
          sendResponse({ ok: false, error: 'Không tìm thấy tab đang mở.' });
          return;
        }
        if (!isSupportedUrl(tab.url)) {
          sendResponse({
            ok: false,
            error: `Không thể đọc trang này (${tab.url || 'không rõ URL'}). Hãy mở một bài báo (http/https) rồi bấm Thử đọc lại trang.`
          });
          return;
        }

        const article = await extractArticleFromTab(tab.id);
        if (!article || !article.textContent) {
          sendResponse({
            ok: false,
            error: 'Không bóc tách được nội dung bài viết từ trang này.'
          });
          return;
        }

        sendResponse({ ok: true, article, tabId: tab.id });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || 'Lỗi khi trích xuất nội dung bài báo.'
        });
      }
    })();
    return true;
  }

  if (message?.type === 'RUN_GEMINI_WEB') {
    (async () => {
      try {
        const geminiTab = await getOrCreateGeminiWebTab();

        if (message.payload?.newChat && geminiTab.url && /gemini\.google\.com\/app\/.+/.test(geminiTab.url)) {
          await chrome.tabs.update(geminiTab.id, { url: 'https://gemini.google.com/app' });
          await waitForTabComplete(geminiTab.id);
        }

        // Keep Gemini tab active so Chrome does not throttle rAF while streaming; user switches back when done.
        suppressTabNotificationsFor(1200);
        await chrome.tabs.update(geminiTab.id, { active: true });
        await new Promise((r) => setTimeout(r, 150));

        await chrome.scripting.executeScript({
          target: { tabId: geminiTab.id },
          files: ['src/content/gemini-web-bridge.js']
        });

        await chrome.tabs.sendMessage(geminiTab.id, {
          type: 'RUN_GEMINI_WEB_PROMPT',
          payload: message.payload
        });

        suppressTabNotificationsFor(400);
        sendResponse({ ok: true, tabId: geminiTab.id });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err?.message || 'Không thể kết nối tới tab gemini.google.com.'
        });
      }
    })();
    return true;
  }

  if (message?.type === 'ABORT_GEMINI_WEB') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({ url: 'https://gemini.google.com/*' });
        for (const tab of tabs) {
          if (tab.id) {
            chrome.tabs.sendMessage(tab.id, { type: 'ABORT_GEMINI_WEB' }).catch(() => {});
          }
        }
      } finally {
        sendResponse({ ok: true });
      }
    })();
    return true;
  }

  return false;
});

function notifyTabChange(tab) {
  if (Date.now() < suppressTabChangeUntil) return;
  if (!tab?.id || !isSupportedUrl(tab.url)) return;
  if (tab.url.startsWith('https://gemini.google.com')) return;
  chrome.runtime
    .sendMessage({
      type: 'TAB_CHANGED',
      payload: {
        tabId: tab.id,
        url: tab.url,
        title: tab.title || ''
      }
    })
    .catch(() => {
      // Side panel is closed; ignore.
    });
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    notifyTabChange(tab);
  } catch {
    // Tab might have closed immediately.
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.status === 'complete' || changeInfo.url)) {
    notifyTabChange(tab);
  }
});
