const $ = selector => document.querySelector(selector);
const $$ = selector => document.querySelectorAll(selector);

function element(tag, className = '', text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

const symbols = {
  cloud: 'M7 19a5 5 0 1 1 .6-10A6.5 6.5 0 0 1 20 11a4.2 4.2 0 0 1-2 8Z',
  upload: 'M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5',
  download: 'M12 3v13m-5-5 5 5 5-5M3 15v5h18v-5',
  chat: 'M3 4h14v11H9l-5 4v-4H3z M18 8h3v12l-4-3h-4 M7 9h.1 M10 9h.1 M13 9h.1',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  layers: 'M12 3 2 8l10 5 10-5z M2 12l10 5 10-5 M2 16l10 5 10-5',
  trend: 'M3 3v17h18 M7 14l4-5 4 3 6-8 M16 4h5v5',
  settings: 'm10 2-.7 2.5-2 .9L5 4.3 2.3 9l2.1 1.8v2.4L2.3 15 5 19.7l2.3-1.1 2 .9L10 22h4l.7-2.5 2-.9 2.3 1.1 2.7-4.7-2.1-1.8v-2.4L21.7 9 19 4.3l-2.3 1.1-2-.9L14 2h-4zm-1.5 10a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0',
  refresh: 'M20 10a8.3 8.3 0 0 0-14-4L3 9m0-5v5h5 M4 14a8.3 8.3 0 0 0 14 4l3-3m0 5v-5h-5',
  spark: 'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z M19 2v6m-3-3h6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  shield: 'M12 2q4 3 8 3v6q0 7-8 11-8-4-8-11V5q4 0 8-3ZM8.5 12l2.5 2.5 4.5-5',
  plus: 'M12 4v16M4 12h16',
  save: 'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5-7 5Z',
  back: 'M20 12H4m7-7-7 7 7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  close: 'm5 5 14 14M5 19 19 5',
  send: 'm21 3-7 18-4-7-7-4 18-7ZM10 14 21 3',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 10a7 7 0 0 0 14 0m-7 7v4m-3 0h6',
  people: 'M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21c0-10 16-10 16 0M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6',
  repeat: 'M6 7h10a5 5 0 0 1 0 10H9 M10 3 6 7l4 4',
  heart: 'M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6Z',
  pause: 'M8 4v16M16 4v16',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4m8-4v4',
  sound: 'M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8m3-11q6 7 0 14',
  check: 'M4 12l5 5L20 6',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
};

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', symbols[name]);
  svg.append(path);
  return svg;
}

function button(label, action, className = 'secondary', symbol) {
  const btn = element('button', className, label);
  btn.type = 'button';
  if (symbol) btn.prepend(icon(symbol));
  btn.addEventListener('click', action);
  return btn;
}

function showStatus(target, message = '', isError = false) {
  target.textContent = message;
  target.classList.toggle('error', isError);
}

let noticeTimeout;
function notify(message) {
  const el = $('#notice');
  el.hidden = false;
  el.textContent = message;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { el.hidden = true; }, 3000);
}

function detail(title, ...content) {
  $('#detail-title').textContent = title;
  $('#detail-body').replaceChildren(...content);
  $('#detail').showModal();
}

function askDelete(label, onConfirm) {
  const actions = element('div', 'row');
  actions.append(
    button('取消', () => $('#detail').close()),
    button('确认删除', () => {
      $('#detail').close();
      onConfirm();
    }, 'danger'),
  );
  detail('删除' + label + '？', element('p', '', '将从当前浏览器移除这条记录，删除后无法恢复。'), actions);
}

function uid() {
  return crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
}

function storageProblem(key) {
  const box = $('#storage-error');
  box.hidden = false;
  box.textContent = '无法读写本机数据（' + key + '）。请检查浏览器存储权限、可用空间和已有记录的格式。';
}

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem('eq.' + key);
    if (raw === null) return fallback;
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback)) throw new Error();
    return value;
  } catch {
    storageProblem(key);
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem('eq.' + key, JSON.stringify(value));
    return true;
  } catch {
    storageProblem(key);
    return false;
  }
}

// 旧版记录没有 id，首次写回时一并保存。异步反馈按 id 更新最新列表，避免覆盖随后新增的记录。
function records(key) {
  const data = readLocal(key, []);
  if (!data) return null;
  if (data.some(item => !item || typeof item !== 'object' || Array.isArray(item))) {
    storageProblem(key);
    return null;
  }
  return data.map((item, index) => ({
    ...item, id: item.id || `legacy-${item.ts}-${index}`,
  }));
}

const state = {
  cfg: readLocal('cfg', {}) || {},
  diary: records('diary') || [],
  practiceLog: records('practiceLog') || [],
  scenes: records('scenes') || [],
  plans: records('plans') || [],
  favorites: readLocal('favorites', []) || [],
};

function changeRecords(key, change) {
  const latest = records(key);
  if (!latest) return false;
  const next = change(latest);
  if (!next || !save(key, next)) return false;
  state[key] = next;
  return true;
}

function updateRecord(key, id, fields) {
  return changeRecords(key, list => {
    const item = list.find(entry => entry.id === id);
    if (!item) return null;
    Object.assign(item, fields);
    return list;
  });
}

function removeRecord(key, id) {
  return changeRecords(key, list => list.filter(item => item.id !== id));
}

function stamp(ts) {
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function modelReady() {
  return Boolean(state.cfg.key);
}

function endpoint(base, resource) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new Error('请填写完整的模型服务地址。');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
      url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error('请使用 HTTPS 服务地址或本机 HTTP 地址，移除网址中的账号、参数和片段。');
  }
  return url.href.replace(/\/+$/, '') + '/' + resource;
}

const openAIBase = 'https://api.openai.com/v1';

// 服务商的原始错误可能回显密钥或私人对话。只展示本地定义的诊断信息。
async function modelFailure(response, resource) {
  const status = response.status;
  const raw = await response.text();
  let detail;
  try {
    const data = JSON.parse(raw);
    detail = data?.error || data?.detail || data;
  } catch {
    detail = raw;
  }
  const code = detail?.code;
  const param = detail?.param;
  const message = typeof detail === 'string' ? detail : String(detail?.message || '');
  const reasons = {
    400: '请求被拒绝，请核对模型名称、接口和服务地址',
    401: '请检查 API Key 是否有效',
    403: '请检查项目的模型访问权限',
    404: '请检查 API Base URL、接口和模型名称',
    413: '请求过长，请缩短内容',
    422: '请求格式不符合服务要求',
    429: '请求频率受限，请稍后重试',
  };
  let reason = reasons[status] || '服务暂时不可用，请稍后重试';
  let retry;
  if (code === 'insufficient_quota') {
    reason = 'API 额度不足，请检查项目的余额和计费设置';
  } else if (code === 'invalid_api_key') {
    reason = 'API Key 无效，请检查密钥与服务地址是否匹配';
  } else if (/organization.{0,50}verif|verify.{0,30}organization/i.test(message)) {
    reason = '此模型需要完成组织验证，请检查 OpenAI 项目设置';
  } else if (['permission_denied', 'insufficient_permissions', 'access_denied'].includes(code) ||
      /lack[s]? permission|permission denied|does not have permission|not authorized|do not have access|无权访问/i.test(message)) {
    reason = '当前项目缺少访问权限，请检查模型和接口授权';
  } else if ([400, 404, 422].includes(status)) {
    if (code === 'context_length_exceeded') {
      reason = '内容超出模型的上下文长度，请缩短后重试';
    } else if (code === 'model_not_found' || /model not found|does not exist/i.test(message)) {
      reason = '请核对模型名称和当前 API 项目的模型访问权限';
    } else if (resource === 'responses' && code === 'unsupported_endpoint') {
      reason = '此服务不支持 Responses，请核对服务地址或选择 Chat Completions';
    } else if (resource === 'chat/completions') {
      const unsupported = /not supported|does not support|unsupported|only the default|不支持/i.test(message);
      const field = param || (unsupported || code === 'unsupported_parameter' ? message : '');
      const requiresResponses = /(?:please use|^use|requires?|only supports?|only supported (?:on|in|via|with)|请使用).{0,40}(?:\/responses|responses api)/i.test(message);
      if (status !== 404 && /\b(temperature|response_format|json_object)\b/i.test(field)) {
        retry = /\btemperature\b/i.test(field) ? 'temperature' : 'response_format';
        reason = '模型拒绝了 ' + retry + ' 参数，请检查接口兼容性';
      } else if (code === 'unsupported_endpoint' || requiresResponses || /not a chat model/i.test(message) ||
          (unsupported && /chat[ /]completions/i.test(message))) {
        retry = 'responses';
        reason = '此模型不支持当前对话接口，可将「模型接口」改为 Responses 后测试';
      } else if (param === 'model' || ['unsupported_model', 'invalid_model'].includes(code)) {
        reason = '当前接口不支持所选模型，请核对模型名称和权限';
      }
    }
  }
  return Object.assign(new Error(`模型服务返回 ${status}，${reason}。`), { retry });
}

async function modelRequest(resource, body, { signal, cfg = state.cfg } = {}) {
  if (!cfg.key) throw new Error('请先在设置中配置 API Key。');
  const url = endpoint(cfg.base || openAIBase, resource);
  const headers = { Authorization: 'Bearer ' + cfg.key };
  if (!(body instanceof FormData)) {
    body = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 60000);
  try {
    const response = await fetch(url, {
      method: 'POST', body, signal: controller.signal, redirect: 'error', headers,
    });
    if (!response.ok) throw await modelFailure(response, resource);
    return resource === 'audio/speech' ? await response.blob() : await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted) throw new Error('模型响应超时，请重试。');
    if (error instanceof SyntaxError) throw new Error('模型返回的格式有误，请重试或更换支持 JSON 的模型。');
    if (error instanceof TypeError) throw new Error('连接失败，请检查网络、服务地址和跨域访问权限。');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

function responseText(payload) {
  if (payload?.status && payload.status !== 'completed') throw new Error('模型回复未完成，请缩短输入后重试。');
  if (typeof payload?.output_text === 'string' && payload.output_text.trim()) return payload.output_text;
  const output = Array.isArray(payload?.output) ? payload.output : [];
  return output
    .filter(item => item?.type === 'message' && (!item.role || item.role === 'assistant'))
    .flatMap(item => Array.isArray(item.content) ? item.content : [])
    .filter(part => part?.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text).join('');
}

// 仅在本页记住已验证的接口与参数，按服务地址、模型隔离，不缓存密钥、提示或回复。
const modelOverrides = new Map();

async function llmChat(messages, { json = false, temperature = 0.6, signal, cfg = state.cfg, diagnostic } = {}) {
  const model = cfg.model || 'gpt-4o-mini';
  const chatURL = endpoint(cfg.base || openAIBase, 'chat/completions');
  const id = JSON.stringify([chatURL, model]);
  const overrides = modelOverrides.get(id) || {};
  const auto = !['chat', 'responses'].includes(cfg.endpoint);
  const canSwitch = auto && chatURL === openAIBase + '/chat/completions';
  let responses = cfg.endpoint === 'responses' || (canSwitch && overrides.responses === true);
  const chat = { model, messages };
  // Astra 通过提示词约定 JSON，避免传入它可能拒绝的可选参数。
  if (!/^gpt-6\.3-astra(?:-|$)/i.test(model)) {
    if (!overrides.temperature) chat.temperature = temperature;
    if (json && !overrides.response_format) chat.response_format = { type: 'json_object' };
  }

  const learned = {};
  let payload;
  // 每次重试都必须移除一个尚在请求中的可选参数，或单向切换一次接口。
  while (true) {
    signal?.throwIfAborted();
    const resource = responses ? 'responses' : 'chat/completions';
    const body = responses ? { model, input: messages, store: false } : chat;
    diagnostic?.paths.push(responses ? 'Responses' : 'Chat Completions');
    try {
      payload = await modelRequest(resource, body, { cfg, signal });
      break;
    } catch (error) {
      if (responses || signal?.aborted) throw error;
      if (error.retry === 'responses' && canSwitch) {
        responses = true;
      } else if (['temperature', 'response_format'].includes(error.retry) && Object.hasOwn(chat, error.retry)) {
        delete chat[error.retry];
        learned[error.retry] = true;
      } else {
        throw error;
      }
    }
  }
  signal?.throwIfAborted();
  const text = responses ? responseText(payload) : payload?.choices?.[0]?.message?.content;
  const content = requiredText(text, 30000);
  let result = content;
  if (json) {
    try {
      result = JSON.parse(content.replace(/^\s*\x60{3}(?:json)?\s*|\s*\x60{3}\s*$/gi, ''));
    } catch {
      throw new Error('模型返回的格式有误，请重试或更换支持 JSON 的模型。');
    }
  }
  if (canSwitch && responses) learned.responses = true;
  if (Object.keys(learned).length) modelOverrides.set(id, { ...modelOverrides.get(id), ...learned });
  if (diagnostic) {
    const name = payload?.model;
    diagnostic.model = !name ? '未提供' : name === model ? '与填写值一致' : '与填写值不同';
  }
  return result;
}

let activeTab = 'practice';
let returnTab;
let reopenSetup = false;

function navigate(tab) {
  if (tab !== 'practice' && generating) cancelGenerate();
  if (tab === 'settings' && activeTab !== 'settings') {
    if ($('#setup').open) $('#settings-model').click();
    returnTab = activeTab;
    reopenSetup = $('#setup').open;
    $('#back-to-task').hidden = false;
    $('#back-to-task').textContent = '返回' + document.querySelector(`.nav-btn[data-tab="${returnTab}"]`).textContent;
  }
  $$('dialog[open]').forEach(dialog => dialog.close());
  if (activeTab === 'practice' && tab !== 'practice') stopVoice();
  activeTab = tab;
  $$('.tab').forEach(section => { section.hidden = section.id !== 'tab-' + tab; });
  $$('[data-tab]').forEach(btn => {
    const current = btn.dataset.tab === tab;
    btn.classList.toggle('active', current);
    if (current) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (tab === 'diary') renderDiaryList();
  if (tab === 'report') renderGrowth();
  if (tab === 'practice') {
    renderReminder();
    if (reopenSetup) {
      reopenSetup = false;
      refreshEngine();
      $('#setup').showModal();
    }
  }
  window.scrollTo(0, 0);
}

$$('[data-icon]').forEach(el => el.prepend(icon(el.dataset.icon)));
$$('[data-tab], [data-go]').forEach(btn => {
  btn.addEventListener('click', () => navigate(btn.dataset.tab || btn.dataset.go));
});
$$('[data-close]').forEach(btn => btn.addEventListener('click', () => btn.closest('dialog').close()));
$('#back-to-task').onclick = () => navigate(returnTab);

$('#cfg-base').value = state.cfg.base || openAIBase;
$('#cfg-key').value = state.cfg.key || '';
$('#cfg-model').value = state.cfg.model || 'gpt-4o-mini';
$('#cfg-endpoint').value = ['chat', 'responses'].includes(state.cfg.endpoint) ? state.cfg.endpoint : 'auto';
$('#cfg-name').value = state.cfg.name || '';
$('#cfg-remember').checked = Boolean(state.cfg.key);
$('#cfg-voice').value = state.cfg.voice || 'browser';
$('#cfg-stt').value = state.cfg.stt || 'whisper-1';
$('#cfg-tts').value = state.cfg.tts || 'tts-1';
$('#cfg-voice').onchange = () => {
  $('#audio-models').hidden = $('#cfg-voice').value !== 'api';
};
$('#cfg-voice').onchange();

// 复用本机已记住的密钥时，将其限定在原来选择的服务主机。
let keyEdited = false;
$('#cfg-key').oninput = () => { keyEdited = true; };
let testConnection;
function cancelTest() {
  testConnection?.abort();
  testConnection = null;
  $('#test-model').disabled = false;
  $('#cfg-diagnostic').hidden = true;
}
$('#settings-form').oninput = () => {
  cancelTest();
  showStatus($('#cfg-saved'));
};

function settingsValues() {
  const base = $('#cfg-base').value.trim();
  const model = $('#cfg-model').value.trim();
  endpoint(base, 'chat/completions');
  if (!model) throw new Error('请填写模型名称。');
  const voice = $('#cfg-voice').value;
  const key = $('#cfg-key').value.trim();
  const prior = state.cfg.base || openAIBase;
  if (state.cfg.key && !keyEdited && new URL(prior).origin !== new URL(base).origin) {
    throw new Error('服务地址已更换，请为新地址重新填写或清空 API Key。');
  }
  if (voice === 'api' && !key) throw new Error('使用 API 语音时，请填写密钥或选择浏览器语音。');
  return {
    base, key, model, endpoint: $('#cfg-endpoint').value, name: $('#cfg-name').value.trim(), voice,
    stt: $('#cfg-stt').value.trim() || 'whisper-1', tts: $('#cfg-tts').value.trim() || 'tts-1',
  };
}

$('#settings-form').onsubmit = event => {
  event.preventDefault();
  try {
    const values = settingsValues();
    const remember = $('#cfg-remember').checked;
    const stored = { ...values, key: remember ? values.key : '' };
    if (!save('cfg', stored)) throw new Error('保存失败，请检查本地存储。');
    cancelTest();
    keyEdited = false;
    state.cfg = values;
    if (session) {
      $('#speak-replies').checked = false;
      roomNotice();
    }
    showStatus($('#cfg-saved'), values.key && !remember ? '已保存。密钥仅在此次页面打开期间有效。' : '设置已保存。');
  } catch (error) {
    showStatus($('#cfg-saved'), error.message, true);
  }
};

$('#test-model').onclick = async event => {
  const controller = new AbortController();
  const diagnostic = { paths: [] };
  const started = performance.now();
  testConnection = controller;
  event.currentTarget.disabled = true;
  $('#cfg-diagnostic').hidden = true;
  showStatus($('#cfg-saved'), '正在测试模型连接…');
  try {
    const cfg = settingsValues();
    if (!cfg.key) throw new Error('请先填写 API Key。');
    const reply = await llmChat([{ role: 'user', content: '请只返回 JSON 对象 {"ok":true}。' }],
      { cfg, json: true, signal: controller.signal, diagnostic });
    if (testConnection !== controller) return;
    if (reply?.ok !== true) throw new Error('已连接服务，但测试返回的 JSON 与要求不一致。');
    showStatus($('#cfg-saved'), '测试成功。请保存设置后再开始练习。');
  } catch (error) {
    if (testConnection === controller) showStatus($('#cfg-saved'), error.message, true);
  } finally {
    if (testConnection === controller) {
      cancelTest();
      if (diagnostic.paths.length) {
        const info = $('#cfg-diagnostic');
        const result = diagnostic.model ? ' · 返回的模型标识' + diagnostic.model : '';
        info.textContent = diagnostic.paths.join(' → ') + result + ' · ' + Math.round(performance.now() - started) + ' ms';
        info.hidden = false;
      }
    }
  }
};
