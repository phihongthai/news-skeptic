import { DEFAULT_MODEL, DEFAULT_PRESETS, DEFAULT_PROVIDER } from '../prompts/presets.js';
import { extractSectionFromText, safeHostname } from './sections.js';
import { clearArticleCache, loadSessionFromCache, saveSessionToCache } from './cache.js';

const GEMINI_OPENAI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

const els = {
  modelBadge: document.getElementById('modelBadge'),
  pushWebBtn: document.getElementById('pushWebBtn'),
  exportBtn: document.getElementById('exportBtn'),
  optionsBtn: document.getElementById('optionsBtn'),
  tabChangeBanner: document.getElementById('tabChangeBanner'),
  analyzeNewTabBtn: document.getElementById('analyzeNewTabBtn'),
  articleCard: document.getElementById('articleCard'),
  articleSite: document.getElementById('articleSite'),
  articleTitle: document.getElementById('articleTitle'),
  refreshArticleBtn: document.getElementById('refreshArticleBtn'),
  modePills: Array.from(document.querySelectorAll('.mode-pill')),
  chatContainer: document.getElementById('chatContainer'),
  emptyState: document.getElementById('emptyState'),
  emptyMessage: document.getElementById('emptyMessage'),
  retryExtractBtn: document.getElementById('retryExtractBtn'),
  openOptionsEmptyBtn: document.getElementById('openOptionsEmptyBtn'),
  messagesList: document.getElementById('messagesList'),
  selectionChip: document.getElementById('selectionChip'),
  askSelectionBtn: document.getElementById('askSelectionBtn'),
  dismissSelectionBtn: document.getElementById('dismissSelectionBtn'),
  chatInput: document.getElementById('chatInput'),
  sendBtn: document.getElementById('sendBtn'),
  stopBtn: document.getElementById('stopBtn'),
  autoExplainCheckbox: document.getElementById('autoExplainCheckbox')
};

const state = {
  provider: DEFAULT_PROVIDER,
  webNewChat: false,
  apiKey: '',
  model: DEFAULT_MODEL,
  publishUrl: 'https://news-skeptic.pages.dev',
  authorName: '',
  customPrompts: {},
  autoExplainSelection: false,
  currentFilter: 'all', // 'all' | 'naked_truth' | 'follow_the_money' | 'logic_audit' | 'lessons' | 'actions' | 'opportunities'
  article: null,
  // Messages sent to Gemini API (includes hidden initial article context user message)
  apiMessages: [],
  // Visible messages rendered in UI & exported to Markdown
  uiMessages: [],
  isStreaming: false,
  abortController: null,
  activeWebRun: null,
  webChatArticleUrl: null,
  pendingSelection: null
};

function getPresetPrompt(presetId = 'full_analysis') {
  const custom = state.customPrompts?.[presetId];
  if (typeof custom === 'string' && custom.trim()) {
    return custom.trim();
  }
  return DEFAULT_PRESETS[presetId]?.prompt || DEFAULT_PRESETS.full_analysis.prompt;
}

function renderMarkdown(text) {
  const rawHtml = window.marked.parse(text || '', { breaks: true, gfm: true });
  return window.DOMPurify.sanitize(rawHtml);
}

function scrollToBottom() {
  els.chatContainer.scrollTop = els.chatContainer.scrollHeight;
}

function setStreamingUI(streaming) {
  state.isStreaming = streaming;
  els.sendBtn.classList.toggle('hidden', streaming);
  els.stopBtn.classList.toggle('hidden', !streaming);
  els.chatInput.disabled = streaming;
}

function showEmptyState(message, { showRetry = false, showOptions = false } = {}) {
  els.emptyState.classList.remove('hidden');
  els.emptyMessage.textContent = message;
  els.retryExtractBtn.classList.toggle('hidden', !showRetry);
  els.openOptionsEmptyBtn.classList.toggle('hidden', !showOptions);
}

function hideEmptyState() {
  els.emptyState.classList.add('hidden');
}

function appendMessageElement(role, content = '', htmlContent = null, isStreaming = false) {
  const div = document.createElement('div');
  div.className = `msg msg-${role}${isStreaming ? ' streaming-cursor' : ''}`;
  if (role === 'assistant') {
    div.innerHTML = htmlContent ? window.DOMPurify.sanitize(htmlContent) : renderMarkdown(content);
  } else {
    div.textContent = content;
  }
  els.messagesList.appendChild(div);
  scrollToBottom();
  return div;
}

function renderAllMessages() {
  els.messagesList.innerHTML = '';
  state.uiMessages.forEach((msg, index) => {
    if (index === 0 && msg.role === 'assistant' && state.currentFilter !== 'all') {
      const sectionText = extractSectionFromText(msg.content, state.currentFilter);
      appendMessageElement('assistant', sectionText, null, false);
    } else {
      appendMessageElement(msg.role, msg.content, msg.html || null, false);
    }
  });
}

function updateArticleCard(article) {
  if (!article) {
    els.articleCard.classList.add('hidden');
    return;
  }
  els.articleCard.classList.remove('hidden');
  const site = article.siteName || safeHostname(article.url);
  const wordCount = (article.textContent || '').trim().split(/\s+/).filter(Boolean).length;
  els.articleSite.textContent = `${site} · ${wordCount} từ`;
  els.articleTitle.textContent = article.title || article.url;
  els.articleTitle.title = article.title || '';
}

function setActiveModePill(filterId) {
  state.currentFilter = filterId;
  els.modePills.forEach((pill) => {
    pill.classList.toggle('active', pill.dataset.mode === filterId);
  });
}

function buildInitialArticlePrompt(article) {
  const content =
    article.textContent.length > 100000
      ? article.textContent.slice(0, 100000) + '\n\n[Nội dung đã được rút gọn do quá dài]'
      : article.textContent;

  return `Đây là nội dung bài báo gốc:\nTiêu đề: ${article.title}\nNguồn: ${article.url}\nNội dung:\n${content}`;
}

function updateProviderBadge() {
  els.modelBadge.textContent = state.provider === 'web' ? 'Gemini Web' : state.model;
}

async function loadSettings() {
  const stored = await chrome.storage.local.get([
    'provider',
    'webNewChat',
    'apiKey',
    'model',
    'publishUrl',
    'authorName',
    'customPrompts',
    'autoExplainSelection'
  ]);
  state.provider = stored.provider || DEFAULT_PROVIDER;
  state.webNewChat = Boolean(stored.webNewChat);
  state.apiKey = (stored.apiKey || '').trim();
  state.model = (stored.model || DEFAULT_MODEL).trim();
  state.publishUrl = (stored.publishUrl || 'https://news-skeptic.pages.dev').trim().replace(/\/+$/, '');
  state.authorName = (stored.authorName || '').trim();
  state.customPrompts = stored.customPrompts || {};
  state.autoExplainSelection = Boolean(stored.autoExplainSelection);

  updateProviderBadge();
  els.autoExplainCheckbox.checked = state.autoExplainSelection;
}

function streamGeminiWeb(promptText, { newChat = false } = {}) {
  return new Promise((resolve) => {
    const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setStreamingUI(true);
    hideEmptyState();

    const assistantEl = appendMessageElement('assistant', 'Đang kết nối tab gemini.google.com...', null, true);
    state.activeWebRun = {
      runId,
      assistantEl,
      lastText: '',
      lastHtml: '',
      resolve
    };

    chrome.runtime
      .sendMessage({
        type: 'RUN_GEMINI_WEB',
        payload: { runId, prompt: promptText, newChat }
      })
      .then((res) => {
        if (!res?.ok && state.activeWebRun?.runId === runId) {
          assistantEl.remove();
          appendMessageElement('error', res?.error || 'Không thể chạy trên tab Gemini Web.');
          state.activeWebRun = null;
          setStreamingUI(false);
          resolve(null);
        }
      })
      .catch((err) => {
        if (state.activeWebRun?.runId === runId) {
          assistantEl.remove();
          appendMessageElement('error', err?.message || 'Lỗi gửi lệnh sang tab Gemini Web.');
          state.activeWebRun = null;
          setStreamingUI(false);
          resolve(null);
        }
      });
  });
}

async function streamGeminiCompletion(systemPrompt, messagesToSend) {
  if (!state.apiKey) {
    showEmptyState('Chưa có Gemini API Key. Hãy nhập key cá nhân để bắt đầu.', {
      showOptions: true
    });
    return null;
  }

  if (state.abortController) {
    state.abortController.abort();
  }
  state.abortController = new AbortController();
  setStreamingUI(true);
  hideEmptyState();

  const assistantEl = appendMessageElement('assistant', '', null, true);
  let fullText = '';

  try {
    const payloadMessages = [
      { role: 'system', content: systemPrompt },
      ...messagesToSend
    ];

    const response = await fetch(GEMINI_OPENAI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.apiKey}`
      },
      body: JSON.stringify({
        model: state.model,
        messages: payloadMessages,
        stream: true
      }),
      signal: state.abortController.signal
    });

    if (!response.ok) {
      let errDetail = `HTTP ${response.status}`;
      try {
        const errJson = await response.json();
        errDetail = errJson?.error?.message || errDetail;
      } catch {
        // Ignore parse error
      }
      throw new Error(errDetail);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;

        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(dataStr);
          const delta = parsed?.choices?.[0]?.delta?.content;
          if (delta) {
            fullText += delta;
            assistantEl.innerHTML = renderMarkdown(fullText);
            scrollToBottom();
          }
        } catch {
          // Ignore incomplete JSON chunk
        }
      }
    }

    assistantEl.classList.remove('streaming-cursor');
    if (!fullText.trim()) {
      assistantEl.remove();
      return null;
    }

    return fullText;
  } catch (err) {
    assistantEl.classList.remove('streaming-cursor');
    if (err.name === 'AbortError') {
      if (!fullText.trim()) {
        assistantEl.remove();
      }
      return fullText || null;
    }

    assistantEl.remove();
    appendMessageElement('error', `Lỗi gọi Gemini API: ${err.message}`);
    return null;
  } finally {
    state.abortController = null;
    setStreamingUI(false);
  }
}

async function runAnalysis({ forceRefresh = false } = {}) {
  if (!state.article) return;

  if (!forceRefresh) {
    const cachedSession = await loadSessionFromCache(state.article.url);
    if (cachedSession && cachedSession.uiMessages?.length) {
      state.uiMessages = cachedSession.uiMessages;
      state.apiMessages = cachedSession.apiMessages || [];
      hideEmptyState();
      renderAllMessages();
      return;
    }
  }

  if (state.provider === 'api' && !state.apiKey) {
    showEmptyState('Chưa có Gemini API Key. Hãy nhập key cá nhân để bắt đầu.', {
      showOptions: true
    });
    return;
  }

  setActiveModePill('all');
  const articlePrompt = buildInitialArticlePrompt(state.article);
  state.apiMessages = [{ role: 'user', content: articlePrompt }];
  state.uiMessages = [];
  renderAllMessages();

  const systemPrompt = getPresetPrompt('full_analysis');
  let reply = null;

  if (state.provider === 'web') {
    const combinedPrompt = `${systemPrompt}\n\n---\n\n${articlePrompt}`;
    reply = await streamGeminiWeb(combinedPrompt, { newChat: state.webNewChat });
    if (reply) {
      state.webChatArticleUrl = state.article.url;
    }
  } else {
    reply = await streamGeminiCompletion(systemPrompt, state.apiMessages);
  }

  if (reply) {
    const text = typeof reply === 'object' ? reply.text : reply;
    const html = typeof reply === 'object' ? reply.html : null;
    state.apiMessages.push({ role: 'assistant', content: text });
    state.uiMessages.push({ role: 'assistant', content: text, html });
    await saveSessionToCache(state.article, state.uiMessages, state.apiMessages);
    renderAllMessages();
  }
}

async function extractAndAnalyzeCurrentTab({ forceRefresh = false } = {}) {
  els.tabChangeBanner.classList.add('hidden');
  state.uiMessages = [];
  state.apiMessages = [];
  renderAllMessages();
  showEmptyState('Đang bóc tách nội dung bài báo...');

  const res = await chrome.runtime.sendMessage({ type: 'EXTRACT_ACTIVE_ARTICLE' });
  if (!res?.ok || !res.article) {
    state.article = null;
    updateArticleCard(null);
    showEmptyState(res?.error || 'Không đọc được bài báo trên tab này.', { showRetry: true });
    return false;
  }

  state.article = res.article;
  updateArticleCard(state.article);
  if (forceRefresh) {
    state.webChatArticleUrl = null;
    await clearArticleCache(state.article.url);
  }
  await runAnalysis({ forceRefresh });
  return true;
}

async function askUserQuestion(visibleQuestion, apiQuestion = visibleQuestion, systemOverride = null) {
  if (state.isStreaming) return;

  if (state.provider === 'api' && !state.apiKey) {
    appendMessageElement('error', 'Chưa có Gemini API Key. Hãy vào Cài đặt để nhập key.');
    return;
  }

  if (!state.article) {
    const ok = await extractAndAnalyzeCurrentTab();
    if (!ok) return;
  }

  hideEmptyState();
  state.uiMessages.push({ role: 'user', content: visibleQuestion });
  appendMessageElement('user', visibleQuestion);

  state.apiMessages.push({ role: 'user', content: apiQuestion });

  const systemPrompt = systemOverride || getPresetPrompt('full_analysis');
  let reply = null;

  if (state.provider === 'web') {
    const isSameArticleInWebChat = state.webChatArticleUrl === state.article.url;
    if (isSameArticleInWebChat) {
      const webPrompt = systemOverride ? `${systemOverride}\n\n${apiQuestion}` : apiQuestion;
      reply = await streamGeminiWeb(webPrompt, { newChat: false });
    } else {
      const articlePrompt = buildInitialArticlePrompt(state.article);
      const webPrompt = `${systemPrompt}\n\n---\n\n${articlePrompt}\n\n---\n\nCâu hỏi của người dùng:\n${apiQuestion}`;
      reply = await streamGeminiWeb(webPrompt, { newChat: state.webNewChat });
      if (reply) {
        state.webChatArticleUrl = state.article.url;
      }
    }
  } else {
    reply = await streamGeminiCompletion(systemPrompt, state.apiMessages);
  }

  if (reply) {
    const text = typeof reply === 'object' ? reply.text : reply;
    const html = typeof reply === 'object' ? reply.html : null;
    state.apiMessages.push({ role: 'assistant', content: text });
    state.uiMessages.push({ role: 'assistant', content: text, html });
    await saveSessionToCache(state.article, state.uiMessages, state.apiMessages);
  }
}

async function handleExplainTerm({ term, paragraph }) {
  if (!term) return;

  const visibleQuestion = `Giải thích thuật ngữ: "${term}"`;
  const contextPart = paragraph ? `\nNgữ cảnh đoạn văn chứa cụm từ này:\n"${paragraph}"` : '';
  const apiQuestion = `Hãy giải thích ngắn gọn và đúng bản chất cụm từ/thuật ngữ "${term}" dựa trên bài báo đang đọc.${contextPart}`;

  const combinedSystem = getPresetPrompt('explain_term');
  await askUserQuestion(visibleQuestion, apiQuestion, combinedSystem);
}

function showSelectionChip(payload) {
  state.pendingSelection = payload;
  const preview =
    payload.term.length > 42 ? payload.term.slice(0, 42) + '...' : payload.term;
  els.askSelectionBtn.textContent = `Giải thích: "${preview}"`;
  els.selectionChip.classList.remove('hidden');
}

function hideSelectionChip() {
  state.pendingSelection = null;
  els.selectionChip.classList.add('hidden');
}

function buildMarkdownExport() {
  const title = state.article?.title || 'Phân tích bài báo';
  const url = state.article?.url || '';

  const lines = [
    `# ${title}`,
    '',
    `- **Nguồn:** ${url}`,
    '',
    '---',
    ''
  ];

  for (const msg of state.uiMessages) {
    if (msg.role === 'user') {
      lines.push(`### Hỏi: ${msg.content}`, '');
    } else if (msg.role === 'assistant') {
      lines.push(msg.content, '');
    }
  }

  return lines.join('\n').trim();
}

function bindEvents() {
  els.optionsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  els.openOptionsEmptyBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  els.retryExtractBtn.addEventListener('click', () => {
    extractAndAnalyzeCurrentTab();
  });

  els.refreshArticleBtn.addEventListener('click', () => {
    extractAndAnalyzeCurrentTab({ forceRefresh: true });
  });

  els.analyzeNewTabBtn.addEventListener('click', () => {
    extractAndAnalyzeCurrentTab();
  });

  els.modePills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const filterId = pill.dataset.mode;
      if (!filterId) return;
      setActiveModePill(filterId);
      if (!state.isStreaming && state.uiMessages.length) {
        renderAllMessages();
      }
    });
  });

  els.sendBtn.addEventListener('click', () => {
    const text = els.chatInput.value.trim();
    if (!text) return;
    els.chatInput.value = '';
    els.chatInput.style.height = 'auto';
    askUserQuestion(text);
  });

  els.chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      els.sendBtn.click();
    }
  });

  els.chatInput.addEventListener('input', () => {
    els.chatInput.style.height = 'auto';
    els.chatInput.style.height = `${Math.min(els.chatInput.scrollHeight, 110)}px`;
  });

  els.stopBtn.addEventListener('click', () => {
    if (state.abortController) {
      state.abortController.abort();
    }
    if (state.activeWebRun) {
      chrome.runtime.sendMessage({ type: 'ABORT_GEMINI_WEB' }).catch(() => {});
    }
  });

  els.pushWebBtn.addEventListener('click', async () => {
    if (!state.article || !state.uiMessages.length || state.isStreaming) return;
    if (!state.publishUrl) {
      appendMessageElement('error', 'Chưa cấu hình địa chỉ website News Skeptic trong Cài đặt (⚙).');
      return;
    }

    const analysisMsg = state.uiMessages.find((m) => m.role === 'assistant');
    if (!analysisMsg?.content) return;

    const qaLines = [];
    for (let i = 1; i < state.uiMessages.length; i++) {
      const msg = state.uiMessages[i];
      if (msg.role === 'user') {
        qaLines.push(`### Hỏi: ${msg.content}`, '');
      } else if (msg.role === 'assistant') {
        qaLines.push(msg.content, '');
      }
    }

    const prevText = els.pushWebBtn.textContent;
    els.pushWebBtn.disabled = true;
    els.pushWebBtn.textContent = 'Đang đăng...';

    try {
      const res = await fetch(`${state.publishUrl}/api/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: state.article.url,
          title: state.article.title,
          site_name: state.article.siteName || safeHostname(state.article.url),
          analysis_md: analysisMsg.content,
          qa_md: qaLines.join('\n').trim(),
          author_name: state.authorName || 'Ẩn danh'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const postUrl = data.postUrl || `${state.publishUrl}/post?id=${data.id}`;
      navigator.clipboard.writeText(postUrl).catch(() => {});
      els.pushWebBtn.textContent = 'Đã đăng!';
      appendMessageElement(
        'assistant',
        `Đã đăng công khai bài phản biện (đã copy link): [${postUrl}](${postUrl})`
      );
      setTimeout(() => {
        els.pushWebBtn.textContent = prevText;
      }, 2200);
    } catch (err) {
      els.pushWebBtn.textContent = prevText;
      appendMessageElement('error', `Lỗi Push Web (${state.publishUrl}): ${err.message}`);
    } finally {
      els.pushWebBtn.disabled = false;
    }
  });

  els.exportBtn.addEventListener('click', async () => {
    if (!state.uiMessages.length) return;
    const md = buildMarkdownExport();
    try {
      await navigator.clipboard.writeText(md);
      const prev = els.exportBtn.textContent;
      els.exportBtn.textContent = 'Đã copy!';
      setTimeout(() => {
        els.exportBtn.textContent = prev;
      }, 1800);
    } catch (err) {
      appendMessageElement('error', `Không thể copy vào Clipboard: ${err.message}`);
    }
  });

  els.askSelectionBtn.addEventListener('click', () => {
    if (!state.pendingSelection) return;
    const payload = state.pendingSelection;
    hideSelectionChip();
    handleExplainTerm(payload);
  });

  els.dismissSelectionBtn.addEventListener('click', () => {
    hideSelectionChip();
  });

  els.autoExplainCheckbox.addEventListener('change', async () => {
    state.autoExplainSelection = els.autoExplainCheckbox.checked;
    await chrome.storage.local.set({ autoExplainSelection: state.autoExplainSelection });
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.provider) {
      state.provider = changes.provider.newValue || DEFAULT_PROVIDER;
      updateProviderBadge();
    }
    if (changes.webNewChat) state.webNewChat = Boolean(changes.webNewChat.newValue);
    if (changes.apiKey) state.apiKey = (changes.apiKey.newValue || '').trim();
    if (changes.publishUrl) {
      state.publishUrl = (changes.publishUrl.newValue || '').trim().replace(/\/+$/, '');
    }
    if (changes.authorName) state.authorName = (changes.authorName.newValue || '').trim();
    if (changes.model) {
      state.model = (changes.model.newValue || DEFAULT_MODEL).trim();
      updateProviderBadge();
    }
    if (changes.customPrompts) state.customPrompts = changes.customPrompts.newValue || {};
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'GEMINI_WEB_CHUNK' && message.payload) {
      const { runId, text, html } = message.payload;
      if (!state.activeWebRun || state.activeWebRun.runId !== runId) return;
      state.activeWebRun.lastText = text || '';
      state.activeWebRun.lastHtml = html || '';
      state.activeWebRun.assistantEl.innerHTML = html
        ? window.DOMPurify.sanitize(html)
        : renderMarkdown(text);
      scrollToBottom();
      return;
    }

    if (message?.type === 'GEMINI_WEB_DONE' && message.payload) {
      const { runId, text, html } = message.payload;
      if (!state.activeWebRun || state.activeWebRun.runId !== runId) return;
      const { assistantEl, resolve, lastText, lastHtml } = state.activeWebRun;
      const finalText = text || lastText || '';
      const finalHtml = html || lastHtml || '';
      assistantEl.classList.remove('streaming-cursor');
      if (finalHtml) {
        assistantEl.innerHTML = window.DOMPurify.sanitize(finalHtml);
      } else if (finalText) {
        assistantEl.innerHTML = renderMarkdown(finalText);
      } else {
        assistantEl.remove();
      }
      state.activeWebRun = null;
      setStreamingUI(false);
      resolve(finalText ? { text: finalText, html: finalHtml } : null);
      return;
    }

    if (message?.type === 'GEMINI_WEB_ERROR' && message.payload) {
      const { runId, error } = message.payload;
      if (!state.activeWebRun || state.activeWebRun.runId !== runId) return;
      const { assistantEl, resolve } = state.activeWebRun;
      assistantEl.remove();
      appendMessageElement('error', error || 'Lỗi kết nối tab gemini.google.com');
      state.activeWebRun = null;
      setStreamingUI(false);
      resolve(null);
      return;
    }

    if (message?.type === 'TAB_CHANGED') {
      const newUrl = message.payload?.url;
      if (state.article && newUrl && newUrl !== state.article.url) {
        els.tabChangeBanner.classList.remove('hidden');
      } else if (state.article && newUrl === state.article.url) {
        els.tabChangeBanner.classList.add('hidden');
      }
      return;
    }

    if (message?.type === 'EXPLAIN_TERM' && message.payload) {
      chrome.storage.session.remove('pendingExplainTerm').catch(() => {});
      handleExplainTerm(message.payload);
      return;
    }

    if (message?.type === 'EXPLAIN_TERM_SELECTION' && message.payload) {
      if (state.autoExplainSelection) {
        handleExplainTerm(message.payload);
      } else {
        showSelectionChip(message.payload);
      }
    }
  });
}

async function init() {
  bindEvents();
  await loadSettings();
  await extractAndAnalyzeCurrentTab();

  const { pendingExplainTerm } = await chrome.storage.session.get('pendingExplainTerm');
  if (pendingExplainTerm && Date.now() - pendingExplainTerm.timestamp < 15000) {
    await chrome.storage.session.remove('pendingExplainTerm');
    await handleExplainTerm(pendingExplainTerm);
  }
}

init();
