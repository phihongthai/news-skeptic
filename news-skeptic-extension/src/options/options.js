import { AVAILABLE_MODELS, DEFAULT_MODEL, DEFAULT_PRESETS, DEFAULT_PROVIDER } from '../prompts/presets.js';

const els = {
  providerSelect: document.getElementById('providerSelect'),
  webSettingsWrap: document.getElementById('webSettingsWrap'),
  webNewChatSelect: document.getElementById('webNewChatSelect'),
  apiSettingsWrap: document.getElementById('apiSettingsWrap'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  toggleKeyBtn: document.getElementById('toggleKeyBtn'),
  modelSelect: document.getElementById('modelSelect'),
  customModelWrap: document.getElementById('customModelWrap'),
  customModelInput: document.getElementById('customModelInput'),
  publishUrlInput: document.getElementById('publishUrlInput'),
  authorNameInput: document.getElementById('authorNameInput'),
  promptsContainer: document.getElementById('promptsContainer'),
  resetPromptsBtn: document.getElementById('resetPromptsBtn'),
  saveBtn: document.getElementById('saveBtn'),
  saveStatus: document.getElementById('saveStatus')
};

const promptTextareas = {};

function renderModelOptions(savedModel) {
  els.modelSelect.innerHTML = '';
  for (const m of AVAILABLE_MODELS) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label;
    els.modelSelect.appendChild(opt);
  }
  const customOpt = document.createElement('option');
  customOpt.value = '__custom__';
  customOpt.textContent = 'Model khác (tự nhập)...';
  els.modelSelect.appendChild(customOpt);

  const isPreset = AVAILABLE_MODELS.some((m) => m.id === savedModel);
  if (isPreset) {
    els.modelSelect.value = savedModel;
    els.customModelWrap.classList.add('hidden');
  } else {
    els.modelSelect.value = '__custom__';
    els.customModelWrap.classList.remove('hidden');
    els.customModelInput.value = savedModel || '';
  }
}

function renderPromptFields(customPrompts = {}) {
  els.promptsContainer.innerHTML = '';
  for (const [id, preset] of Object.entries(DEFAULT_PRESETS)) {
    const label = document.createElement('label');
    label.style.marginBottom = '12px';

    const title = document.createElement('span');
    title.textContent = `${preset.label} — ${preset.shortDesc}`;

    const textarea = document.createElement('textarea');
    textarea.value = customPrompts[id] || preset.prompt;
    promptTextareas[id] = textarea;

    label.appendChild(title);
    label.appendChild(textarea);
    els.promptsContainer.appendChild(label);
  }
}

function toggleProviderUI(provider) {
  els.webSettingsWrap.classList.toggle('hidden', provider !== 'web');
  els.apiSettingsWrap.classList.toggle('hidden', provider !== 'api');
}

async function loadOptions() {
  const stored = await chrome.storage.local.get([
    'provider',
    'webNewChat',
    'apiKey',
    'model',
    'publishUrl',
    'authorName',
    'customPrompts'
  ]);
  const provider = stored.provider || DEFAULT_PROVIDER;
  els.providerSelect.value = provider;
  toggleProviderUI(provider);

  els.webNewChatSelect.value = stored.webNewChat ? 'new' : 'reuse';
  els.apiKeyInput.value = stored.apiKey || '';
  els.publishUrlInput.value = stored.publishUrl || 'https://news-skeptic.pages.dev';
  els.authorNameInput.value = stored.authorName || '';
  renderModelOptions(stored.model || DEFAULT_MODEL);
  renderPromptFields(stored.customPrompts || {});
}

function showSavedMessage(msg) {
  els.saveStatus.textContent = msg;
  setTimeout(() => {
    els.saveStatus.textContent = '';
  }, 2500);
}

els.providerSelect.addEventListener('change', () => {
  toggleProviderUI(els.providerSelect.value);
});

els.toggleKeyBtn.addEventListener('click', () => {
  const isPassword = els.apiKeyInput.type === 'password';
  els.apiKeyInput.type = isPassword ? 'text' : 'password';
  els.toggleKeyBtn.textContent = isPassword ? 'Ẩn' : 'Hiện';
});

els.modelSelect.addEventListener('change', () => {
  const isCustom = els.modelSelect.value === '__custom__';
  els.customModelWrap.classList.toggle('hidden', !isCustom);
});

els.resetPromptsBtn.addEventListener('click', () => {
  for (const [id, preset] of Object.entries(DEFAULT_PRESETS)) {
    if (promptTextareas[id]) {
      promptTextareas[id].value = preset.prompt;
    }
  }
  showSavedMessage('Đã khôi phục prompt mặc định (bấm Lưu để áp dụng).');
});

els.saveBtn.addEventListener('click', async () => {
  const provider = els.providerSelect.value || DEFAULT_PROVIDER;
  const webNewChat = els.webNewChatSelect.value === 'new';
  const apiKey = els.apiKeyInput.value.trim();
  const model =
    els.modelSelect.value === '__custom__'
      ? els.customModelInput.value.trim() || DEFAULT_MODEL
      : els.modelSelect.value;

  const customPrompts = {};
  for (const [id, textarea] of Object.entries(promptTextareas)) {
    const val = textarea.value.trim();
    if (val && val !== DEFAULT_PRESETS[id].prompt.trim()) {
      customPrompts[id] = val;
    }
  }

  const publishUrl = els.publishUrlInput.value.trim().replace(/\/+$/, '');
  const authorName = els.authorNameInput.value.trim().slice(0, 40);

  await chrome.storage.local.set({
    provider,
    webNewChat,
    apiKey,
    model,
    publishUrl,
    authorName,
    customPrompts
  });
  showSavedMessage('Đã lưu cài đặt.');
});

loadOptions();
