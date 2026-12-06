// ====== 状态 ======
const state = {
  cfg: JSON.parse(localStorage.getItem('eq.cfg') || '{}'),
  scenario: null,
  messages: [],   // {role, content}
  diary: JSON.parse(localStorage.getItem('eq.diary') || '[]'),
  practiceLog: JSON.parse(localStorage.getItem('eq.practiceLog') || '[]'),
};

// ====== 工具 ======
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);
const escapeHtml = (s) => (s || '').replace(/[&<>"']/g, (c) => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function save(key, val) { localStorage.setItem(key, JSON.stringify(val)); }

// ====== 大模型调用 ======
async function llmChat(messages, { json = false, temperature = 0.7 } = {}) {
  const { base = 'https://api.openai.com/v1', key, model = 'gpt-4o-mini' } = state.cfg;
  if (!key) throw new Error('请先在「设置」里配置 API Key');
  const body = { model, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  const res = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`API 错误 ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

// ====== Tab 切换 ======
$$('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('.nav-btn').forEach((b) => b.classList.remove('active'));
    $$('.tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    $(`#tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'diary') renderDiaryList();
    if (btn.dataset.tab === 'report') renderStats();
  });
});

// ====== 场景练习 ======
function renderScenarios() {
  const html = SCENARIOS.map((s) => `
    <div class="scn-card" data-id="${s.id}">
      <span class="tag">${s.cat}</span>
      <h4>${s.title}</h4>
      <p>${s.desc}</p>
    </div>
  `).join('');
  $('#scenario-picker').innerHTML = html;
  $$('#scenario-picker .scn-card').forEach((c) => {
    c.addEventListener('click', () => startScenario(c.dataset.id));
  });
}

function startScenario(id) {
  let scn = SCENARIOS.find((s) => s.id === id);
  if (id === 'custom') {
    const title = prompt('场景名(例如:跟主管谈离职)');
    if (!title) return;
    const persona = prompt('AI 扮演的角色(例如:严厉但讲理的主管)');
    const goal = prompt('你的目标(例如:平稳离职,争取推荐信)');
    scn = { id: 'custom-' + Date.now(), cat: '自定义', title, desc: '', persona: persona || '一位普通的对话伙伴', goal: goal || '完成对话目标' };
  }
  state.scenario = scn;
  state.messages = [];
  $('#scenario-picker').classList.add('hidden');
  $('#feedback-panel').classList.add('hidden');
  $('#practice-room').classList.remove('hidden');
  $('#scn-title').textContent = scn.title;
  $('#scn-desc').textContent = `${scn.desc} ${scn.goal ? '· 目标:' + scn.goal : ''}`;
  $('#chat').innerHTML = `<div class="msg system-tip">场景已开启,AI 现在扮演:${scn.persona || '对方角色'}。开始对话吧。</div>`;
  $('#user-input').focus();
}

function appendMsg(role, content) {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.textContent = content;
  $('#chat').appendChild(el);
  $('#chat').scrollTop = $('#chat').scrollHeight;
}

$('#chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#user-input').value.trim();
  if (!input) return;
  $('#user-input').value = '';
  appendMsg('user', input);
  state.messages.push({ role: 'user', content: input });

  const sysPrompt = `你正在进行一场情商训练的角色扮演。
角色设定:${state.scenario.persona}
场景背景:${state.scenario.desc}
要求:
1. 严格扮演角色,有自己的立场、情绪、底线,不要过度配合用户。
2. 真实回应:可以反驳、回避、生气、防御、犹豫,像真人一样。
3. 每次只说一段(1-3 句),不要一次说太长。
4. 不要跳出角色给用户建议或解释。
5. 用中文回应。`;

  const loading = document.createElement('div');
  loading.className = 'msg ai loading';
  loading.textContent = '对方正在回应…';
  $('#chat').appendChild(loading);

  try {
    const reply = await llmChat([
      { role: 'system', content: sysPrompt },
      ...state.messages,
    ], { temperature: 0.85 });
    loading.remove();
    appendMsg('ai', reply);
    state.messages.push({ role: 'assistant', content: reply });
  } catch (err) {
    loading.remove();
    appendMsg('ai', '⚠️ ' + err.message);
  }
});

$('#user-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $('#chat-form').requestSubmit();
  }
});

$('#btn-quit').addEventListener('click', () => {
  $('#practice-room').classList.add('hidden');
  $('#scenario-picker').classList.remove('hidden');
});

$('#btn-end').addEventListener('click', endAndAnalyze);
$('#btn-restart').addEventListener('click', () => {
  $('#feedback-panel').classList.add('hidden');
  $('#scenario-picker').classList.remove('hidden');
});

async function endAndAnalyze() {
  if (state.messages.length < 2) {
    alert('再多聊几句再结束吧');
    return;
  }
  $('#practice-room').classList.add('hidden');
  $('#feedback-panel').classList.remove('hidden');
  $('#feedback-content').innerHTML = '<p class="loading">AI 教练正在分析你的对话表现…</p>';

  const transcript = state.messages.map((m) =>
    `${m.role === 'user' ? '【我】' : '【对方】'} ${m.content}`).join('\n');

  const sys = `你是一位资深的沟通教练,擅长非暴力沟通(NVC)与情商训练。
请分析下面这段角色扮演对话,聚焦"我"的表现。
场景目标:${state.scenario.goal || '完成沟通'}

请严格输出 JSON,结构如下:
{
  "scores": {
    "empathy": 0-100,
    "listening": 0-100,
    "clarity": 0-100,
    "boundary": 0-100,
    "regulation": 0-100
  },
  "summary": "一句话总评",
  "strengths": ["做得好的点1","点2"],
  "improvements": ["需要改进的点1","点2"],
  "rewrites": [
    {"original": "原话", "better": "更优表达"},
    {"original": "原话", "better": "更优表达"}
  ],
  "next_step": "下次练习的一个具体小目标"
}`;

  try {
    const raw = await llmChat([
      { role: 'system', content: sys },
      { role: 'user', content: transcript },
    ], { json: true, temperature: 0.4 });
    const fb = JSON.parse(raw);
    renderFeedback(fb);
    state.practiceLog.push({
      ts: Date.now(), scenario: state.scenario.title,
      scores: fb.scores, summary: fb.summary,
    });
    save('eq.practiceLog', state.practiceLog);
  } catch (err) {
    $('#feedback-content').innerHTML = `<p>⚠️ 分析失败:${escapeHtml(err.message)}</p>`;
  }
}

function renderFeedback(fb) {
  const labels = { empathy: '共情', listening: '倾听', clarity: '清晰', boundary: '边界', regulation: '情绪' };
  const scoresHtml = Object.entries(fb.scores).map(([k, v]) => `
    <div class="score-row">
      <div class="label">${labels[k] || k}</div>
      <div class="score-bar"><div style="width:${v}%"></div></div>
      <div class="val">${v}</div>
    </div>`).join('');

  const list = (arr) => (arr || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('');
  const rewrites = (fb.rewrites || []).map((r) => `
    <div class="card" style="margin-top:8px">
      <div class="muted">原话</div><div>${escapeHtml(r.original)}</div>
      <div class="muted" style="margin-top:6px">更优表达</div><div style="color:var(--accent-2)">${escapeHtml(r.better)}</div>
    </div>`).join('');

  $('#feedback-content').innerHTML = `
    <div class="card">
      <p style="font-size:15px"><strong>${escapeHtml(fb.summary || '')}</strong></p>
      <div style="margin-top:12px">${scoresHtml}</div>
    </div>
    <div class="feedback-section"><h4>✅ 你做得好</h4><ul>${list(fb.strengths)}</ul></div>
    <div class="feedback-section"><h4>🔧 可以改进</h4><ul>${list(fb.improvements)}</ul></div>
    <div class="feedback-section"><h4>✍️ 更优表达示范</h4>${rewrites}</div>
    <div class="feedback-section"><h4>🎯 下一步小目标</h4><p>${escapeHtml(fb.next_step || '')}</p></div>
  `;
}

// ====== 情绪日记 ======
$$('.mood').forEach((b) => {
  b.addEventListener('click', () => {
    $$('.mood').forEach((x) => x.classList.remove('selected'));
    b.classList.add('selected');
    $('#diary-mood').value = b.dataset.mood;
  });
});

$('#diary-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mood = $('#diary-mood').value;
  const trigger = $('#diary-trigger').value.trim();
  const thought = $('#diary-thought').value.trim();
  if (!mood) return alert('请选择心情');

  const entry = { ts: Date.now(), mood, trigger, thought, feedback: '' };
  $('#diary-feedback').classList.remove('hidden');
  $('#diary-feedback').innerHTML = '<p class="loading">AI 正在阅读你的日记…</p>';

  try {
    const reply = await llmChat([
      { role: 'system', content: '你是一位温柔而专业的心理教练。基于用户的情绪日记,用 3-5 句话:1) 共情他的感受;2) 帮他识别可能的认知扭曲或情绪模式;3) 给一个温和的小建议。中文回复,不要长篇大论。' },
      { role: 'user', content: `心情:${mood}\n触发事件:${trigger}\n身体感受与想法:${thought}` },
    ], { temperature: 0.6 });
    entry.feedback = reply;
    $('#diary-feedback').innerHTML = `<strong>🌱 教练的话</strong><p style="margin-top:8px">${escapeHtml(reply)}</p>`;
  } catch (err) {
    $('#diary-feedback').innerHTML = `<p>⚠️ ${escapeHtml(err.message)}</p>`;
  }

  state.diary.unshift(entry);
  save('eq.diary', state.diary);
  $('#diary-trigger').value = '';
  $('#diary-thought').value = '';
  $$('.mood').forEach((x) => x.classList.remove('selected'));
  $('#diary-mood').value = '';
  renderDiaryList();
});

function renderDiaryList() {
  const html = state.diary.map((d) => `
    <div class="card">
      <div class="date">${new Date(d.ts).toLocaleString('zh-CN')} · ${escapeHtml(d.mood)}</div>
      ${d.trigger ? `<p style="margin-top:6px"><strong>事件:</strong>${escapeHtml(d.trigger)}</p>` : ''}
      ${d.thought ? `<p><strong>想法:</strong>${escapeHtml(d.thought)}</p>` : ''}
      ${d.feedback ? `<p style="margin-top:6px;color:var(--accent-2)">🌱 ${escapeHtml(d.feedback)}</p>` : ''}
    </div>
  `).join('') || '<p class="muted">还没有日记记录。</p>';
  $('#diary-list').innerHTML = html;
}

// ====== 周报 ======
function renderStats() {
  $('#stat-practice').textContent = state.practiceLog.length;
  $('#stat-diary').textContent = state.diary.length;
  // 计算连续天数
  const days = new Set([
    ...state.diary.map((d) => new Date(d.ts).toDateString()),
    ...state.practiceLog.map((d) => new Date(d.ts).toDateString()),
  ]);
  let streak = 0; const today = new Date();
  for (let i = 0; i < 60; i++) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    if (days.has(d.toDateString())) streak++; else if (i > 0) break;
  }
  $('#stat-streak').textContent = streak;
}

function renderWeeklyReport(container, report) {
  const fragment = document.createDocumentFragment();
  for (const line of report.split(/\r?\n/)) {
    if (!line.trim()) {
      fragment.append(document.createElement('br'));
      continue;
    }
    const heading = /^(#{1,3})[ \t]+(.+)$/.exec(line);
    const row = document.createElement(heading ? (heading[1].length === 3 ? 'h4' : 'h3') : 'div');
    const content = heading ? heading[2] : line;
    for (const [index, part] of content.split(/\*\*([^*\n]+)\*\*/).entries()) {
      if (index % 2) {
        const strong = document.createElement('strong');
        strong.textContent = part;
        row.append(strong);
      } else {
        row.append(document.createTextNode(part));
      }
    }
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}

$('#btn-weekly').addEventListener('click', async () => {
  const weekAgo = Date.now() - 7 * 86400000;
  const recentDiary = state.diary.filter((d) => d.ts >= weekAgo);
  const recentPractice = state.practiceLog.filter((d) => d.ts >= weekAgo);
  if (!recentDiary.length && !recentPractice.length) {
    alert('本周还没有记录,先去练习或写日记吧');
    return;
  }
  $('#weekly-report').classList.remove('hidden');
  $('#weekly-report').innerHTML = '<p class="loading">AI 正在为你生成本周成长报告…</p>';

  const data = {
    diary: recentDiary.map((d) => ({ mood: d.mood, trigger: d.trigger, thought: d.thought })),
    practice: recentPractice.map((p) => ({ scenario: p.scenario, scores: p.scores, summary: p.summary })),
  };

  try {
    const reply = await llmChat([
      { role: 'system', content: `你是用户的情商成长教练。基于本周的日记和练习记录,输出一份温暖且具体的周报,包含:
1. 本周情绪概览(主要情绪、高频触发)
2. 沟通能力变化(基于练习评分)
3. 一个核心洞察
4. 下周可执行的一个练习目标
用中文,使用 markdown 标题。` },
      { role: 'user', content: JSON.stringify(data) },
    ], { temperature: 0.5 });
    renderWeeklyReport($('#weekly-report'), reply);
  } catch (err) {
    const error = document.createElement('p');
    error.textContent = `⚠️ ${err.message}`;
    $('#weekly-report').replaceChildren(error);
  }
});

// ====== 设置 ======
function loadCfg() {
  $('#cfg-base').value = state.cfg.base || 'https://api.openai.com/v1';
  $('#cfg-key').value = state.cfg.key || '';
  $('#cfg-model').value = state.cfg.model || 'gpt-4o-mini';
  $('#cfg-name').value = state.cfg.name || '';
}
$('#settings-form').addEventListener('submit', (e) => {
  e.preventDefault();
  state.cfg = {
    base: $('#cfg-base').value.trim(),
    key: $('#cfg-key').value.trim(),
    model: $('#cfg-model').value.trim(),
    name: $('#cfg-name').value.trim(),
  };
  save('eq.cfg', state.cfg);
  $('#cfg-saved').textContent = '✓ 已保存';
  setTimeout(() => ($('#cfg-saved').textContent = ''), 2000);
});

// ====== 启动 ======
renderScenarios();
loadCfg();
renderDiaryList();
renderStats();
