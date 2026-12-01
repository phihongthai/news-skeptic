(() => {
  // Clean up any stale run or message listener from a previous extension reload
  if (window.__newsSkepticGeminiBridgeStop) {
    try {
      window.__newsSkepticGeminiBridgeStop('reloaded');
    } catch {
      // Ignore invalidated context
    }
  }
  if (window.__newsSkepticGeminiBridgeHandler) {
    try {
      chrome.runtime.onMessage.removeListener(window.__newsSkepticGeminiBridgeHandler);
    } catch {
      // Ignore invalidated context
    }
  }

  let activeRun = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function findInputElement() {
    const selectors = [
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'rich-textarea div[contenteditable="true"]',
      'textarea[aria-label]'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function findSendButton() {
    const selectors = [
      'button[aria-label*="Send" i]',
      'button[aria-label*="Gửi" i]',
      'button.send-button',
      '.send-button-container button'
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) return btn;
    }
    const icon = document.querySelector('mat-icon[data-mat-icon-name="send"], mat-icon[fonticon="send"]');
    return icon ? icon.closest('button') : null;
  }

  function findStopButton() {
    const selectors = [
      'input-container button[aria-label*="Stop" i]',
      'input-container button[aria-label*="Dừng" i]',
      '.input-area button[aria-label*="Stop" i]',
      '.input-area button[aria-label*="Dừng" i]',
      '.send-button-container button[aria-label*="Stop" i]',
      '.send-button-container button[aria-label*="Dừng" i]',
      'button[aria-label="Stop response" i]',
      'button[aria-label="Dừng phản hồi" i]',
      'button[aria-label="Dừng câu trả lời" i]',
      'button[aria-label*="Stop generating" i]'
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) return btn;
    }
    const icon = document.querySelector(
      '.input-area mat-icon[data-mat-icon-name="stop"], .input-area mat-icon[fonticon="stop"], .send-button-container mat-icon[data-mat-icon-name="stop"], .send-button-container mat-icon[fonticon="stop"]'
    );
    const btn = icon ? icon.closest('button') : null;
    return btn && btn.offsetParent !== null ? btn : null;
  }

  function findNewChatButton() {
    const selectors = [
      'button[aria-label*="New chat" i]',
      'button[aria-label*="Cuộc trò chuyện mới" i]',
      '[data-test-id="new-chat-button"] button',
      '[data-test-id="new-chat-button"]',
      'a[href="/app"]'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
    }
    return null;
  }

  function hasResponseFinishedActions(container) {
    if (!container) return false;
    const selectors = [
      'message-actions',
      '.response-footer',
      'button[aria-label*="Copy" i]',
      'button[aria-label*="Sao chép" i]',
      'button[aria-label*="Good response" i]',
      'button[aria-label*="Phản hồi tốt" i]',
      'button[aria-label*="Thumbs up" i]'
    ];
    for (const sel of selectors) {
      const el = container.querySelector(sel);
      if (el && el.offsetParent !== null) return true;
    }
    return false;
  }

  function getResponseContainers() {
    const responses = document.querySelectorAll('model-response');
    if (responses.length > 0) return Array.from(responses);
    return Array.from(document.querySelectorAll('.model-response-text, message-content'));
  }

  function nodeToMarkdown(node, listDepth = 0) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    if (['button', 'svg', 'mat-icon', 'script', 'style'].includes(tag)) return '';

    const childrenMd = () =>
      Array.from(node.childNodes)
        .map((child) => nodeToMarkdown(child, listDepth))
        .join('');

    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n\n---\n\n';
    if (tag === 'strong' || tag === 'b') {
      const inner = childrenMd().trim();
      return inner ? `**${inner}**` : '';
    }
    if (tag === 'em' || tag === 'i') {
      const inner = childrenMd().trim();
      return inner ? `*${inner}*` : '';
    }
    if (tag === 'code') {
      if (node.parentElement?.tagName?.toLowerCase() === 'pre') {
        return node.textContent || '';
      }
      const inner = (node.textContent || '').trim();
      return inner ? `\`${inner}\`` : '';
    }
    if (tag === 'pre') {
      const raw = (node.textContent || '').replace(/^\n+|\n+$/g, '');
      return `\n\n\`\`\`\n${raw}\n\`\`\`\n\n`;
    }
    if (/^h[1-6]$/.test(tag)) {
      const level = parseInt(tag[1], 10);
      const inner = childrenMd().trim();
      return inner ? `\n\n${'#'.repeat(level)} ${inner}\n\n` : '';
    }
    if (tag === 'blockquote') {
      const inner = childrenMd()
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      return inner ? `\n\n${inner}\n\n` : '';
    }
    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      let idx = 1;
      const items = Array.from(node.children)
        .filter((c) => c.tagName.toLowerCase() === 'li')
        .map((li) => {
          const indent = '  '.repeat(listDepth);
          const prefix = isOrdered ? `${idx++}. ` : '- ';
          const content = Array.from(li.childNodes)
            .map((child) => nodeToMarkdown(child, listDepth + 1))
            .join('')
            .trim()
            .replace(/\n{2,}/g, '\n');
          return `${indent}${prefix}${content}`;
        })
        .join('\n');
      return items ? `\n${items}\n` : '';
    }
    if (tag === 'table') {
      const rows = Array.from(node.querySelectorAll('tr'));
      if (!rows.length) return '';
      const matrix = rows.map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          nodeToMarkdown(cell, listDepth).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')
        )
      );
      if (!matrix[0]?.length) return '';
      const header = `| ${matrix[0].join(' | ')} |`;
      const sep = `| ${matrix[0].map(() => '---').join(' | ')} |`;
      const body = matrix
        .slice(1)
        .map((r) => `| ${r.join(' | ')} |`)
        .join('\n');
      return `\n\n${header}\n${sep}${body ? '\n' + body : ''}\n\n`;
    }
    if (tag === 'a') {
      const href = node.getAttribute('href');
      const inner = childrenMd().trim();
      return href && inner ? `[${inner}](${href})` : inner;
    }
    if (tag === 'p') {
      const inner = childrenMd().trim();
      return inner ? `\n\n${inner}\n\n` : '';
    }

    return childrenMd();
  }

  function extractResponseContent(container) {
    if (!container) return { html: '', text: '' };
    const contentNode =
      container.querySelector('.markdown') ||
      container.querySelector('message-content') ||
      container;

    const clone = contentNode.cloneNode(true);
    clone
      .querySelectorAll('button, mat-icon, svg, .response-footer, .tts-controls, [role="button"]')
      .forEach((n) => n.remove());

    const html = clone.innerHTML.trim();
    const md = nodeToMarkdown(clone)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const text = md || (contentNode.innerText || clone.innerText || '').trim();
    return { html, text };
  }

  async function waitForInput(timeoutMs = 10000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = findInputElement();
      if (el) return el;
      await sleep(250);
    }
    return null;
  }

  function setInputValue(inputEl, text) {
    if (inputEl.tagName === 'TEXTAREA' || inputEl.tagName === 'INPUT') {
      inputEl.value = text;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    // Quill / ContentEditable on gemini.google.com:
    // Avoid document.execCommand because Chrome ignores focus/execCommand in background tabs.
    // Build <p> nodes directly and remove 'ql-blank' so Quill + Angular Zone.js detect the text immediately.
    const lines = text.split('\n');
    const frag = document.createDocumentFragment();
    for (const line of lines) {
      const p = document.createElement('p');
      if (line.length === 0) {
        p.appendChild(document.createElement('br'));
      } else {
        p.textContent = line;
      }
      frag.appendChild(p);
    }

    inputEl.replaceChildren(frag);
    inputEl.classList.remove('ql-blank');

    inputEl.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      })
    );
    inputEl.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text
      })
    );
    inputEl.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function triggerSend(inputEl) {
    const sendBtn = findSendButton();
    if (sendBtn && !sendBtn.disabled && sendBtn.getAttribute('aria-disabled') !== 'true') {
      sendBtn.click();
      return true;
    }
    inputEl.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
      })
    );
    return false;
  }

  function stopActiveRun(reason = 'aborted') {
    if (!activeRun) return;
    clearInterval(activeRun.intervalId);
    if (activeRun.observer) {
      activeRun.observer.disconnect();
    }
    const runId = activeRun.runId;
    const lastText = activeRun.lastText;
    const lastHtml = activeRun.lastHtml;
    activeRun = null;

    chrome.runtime
      .sendMessage({
        type: 'GEMINI_WEB_DONE',
        payload: { runId, text: lastText, html: lastHtml, reason }
      })
      .catch(() => {});
  }

  async function handleRunPrompt({ runId, prompt, newChat }) {
    if (activeRun) {
      stopActiveRun('replaced');
    }

    if (location.hostname.includes('accounts.google.com')) {
      chrome.runtime.sendMessage({
        type: 'GEMINI_WEB_ERROR',
        payload: {
          runId,
          error: 'Tab Gemini chưa đăng nhập Google. Hãy mở tab gemini.google.com để đăng nhập rồi thử lại.'
        }
      });
      return;
    }

    if (newChat && getResponseContainers().length > 0) {
      const newChatBtn = findNewChatButton();
      if (newChatBtn) {
        newChatBtn.click();
        await sleep(600);
      }
    }

    const inputEl = await waitForInput(10000);
    if (!inputEl) {
      chrome.runtime.sendMessage({
        type: 'GEMINI_WEB_ERROR',
        payload: {
          runId,
          error: 'Không tìm thấy ô chat trên gemini.google.com. Hãy kiểm tra lại tab Gemini (có thể cần đăng nhập).'
        }
      });
      return;
    }

    const initialCount = getResponseContainers().length;
    setInputValue(inputEl, prompt);

    // Wait briefly for Angular/Quill to enable Send button in background tab
    let sent = false;
    for (let i = 0; i < 15; i++) {
      await sleep(150);
      const candidate = findSendButton();
      if (candidate && !candidate.disabled && candidate.getAttribute('aria-disabled') !== 'true') {
        candidate.click();
        sent = true;
        break;
      }
    }

    if (!sent) {
      triggerSend(inputEl);
    }

    // Safety retry if button activation lagged
    await sleep(300);
    if (getResponseContainers().length === initialCount && inputEl.innerText.trim().length > 0) {
      triggerSend(inputEl);
      await sleep(200);
    }

    const startedAt = Date.now();
    let lastChangedAt = Date.now();

    activeRun = {
      runId,
      lastText: '',
      lastHtml: '',
      intervalId: null,
      observer: null
    };

    const checkProgress = () => {
      if (!activeRun || activeRun.runId !== runId) return;

      const now = Date.now();
      if (now - startedAt > 120000) {
        stopActiveRun('timeout');
        return;
      }

      const containers = getResponseContainers();
      if (containers.length <= initialCount) {
        return;
      }

      const target = containers[containers.length - 1];
      const { html, text } = extractResponseContent(target);
      const hasActions = hasResponseFinishedActions(target);
      const isGenerating = Boolean(findStopButton());

      if (text && text !== activeRun.lastText) {
        activeRun.lastText = text;
        activeRun.lastHtml = html;
        lastChangedAt = now;

        chrome.runtime
          .sendMessage({
            type: 'GEMINI_WEB_CHUNK',
            payload: { runId, text, html }
          })
          .catch(() => {});
      } else if (text) {
        const idleMs = now - lastChangedAt;
        // Finish quickly once Gemini renders the bottom action bar (Copy/Like) and text settles.
        // Otherwise, wait up to 45s idle so thinking pauses or background tab throttling never cut off mid-sentence.
        if ((hasActions && !isGenerating && idleMs >= 800) || idleMs >= 45000) {
          stopActiveRun('complete');
        }
      }
    };

    activeRun.observer = new MutationObserver(() => {
      checkProgress();
    });
    activeRun.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    activeRun.intervalId = setInterval(checkProgress, 250);
    return true;
  }

  window.__newsSkepticGeminiBridgeStop = stopActiveRun;
  window.__newsSkepticGeminiBridgeHandler = (message, _sender, sendResponse) => {
    if (message?.type === 'RUN_GEMINI_WEB_PROMPT') {
      handleRunPrompt(message.payload)
        .then((sent) => sendResponse({ ok: Boolean(sent) }))
        .catch((err) => sendResponse({ ok: false, error: err?.message }));
      return true;
    }

    if (message?.type === 'ABORT_GEMINI_WEB') {
      const stopBtn = findStopButton();
      if (stopBtn) stopBtn.click();
      stopActiveRun('aborted');
      sendResponse({ ok: true });
      return true;
    }

    return false;
  };
  chrome.runtime.onMessage.addListener(window.__newsSkepticGeminiBridgeHandler);
})();
