let filter = '全部';
let generating = null;
let draft = null;

function scenes() {
  return [...state.scenes, ...SCENARIOS];
}

function sceneById(id) {
  return scenes().find(scene => scene.id === id);
}

function toggleBookmark(scene) {
  const current = readLocal('favorites', []);
  if (!current) return;
  const next = current.includes(scene.id) ? current.filter(id => id !== scene.id) : [...current, scene.id];
  if (!save('favorites', next)) return;
  state.favorites = next;
  renderScenarios();
}

function sceneCard(scene) {
  const custom = scene.cat === '自定义';
  const card = element('article', 'scn-card');
  card.dataset.id = scene.id;
  const cover = element('div', 'cover');
  const img = element('img');
  img.alt = '';
  img.loading = 'lazy';
  img.src = custom ? 'assets/conversation.webp' : 'assets/' + scene.id + '.webp';
  cover.append(img);
  const body = element('div', 'card-body');
  const heading = element('h3');
  const open = button(scene.title, () => prepare(scene), 'card-link');
  heading.append(open);
  const meta = element('div', 'row meta');
  meta.append(element('span', 'category category-' + scene.cat, scene.cat));
  const level = element('span', 'level', DIFFICULTY[scene.difficulty]);
  const bars = element('span', 'bars');
  for (let n = 1; n <= 3; n++) bars.append(element('i', n <= scene.difficulty ? 'filled' : ''));
  level.prepend(bars);
  meta.append(level);
  body.append(meta, heading, element('p', '', scene.desc));
  const saved = state.favorites.includes(scene.id);
  const bookmark = button('', () => toggleBookmark(scene), 'bookmark icon-btn', 'save');
  bookmark.setAttribute('aria-pressed', saved);
  bookmark.setAttribute('aria-label', (saved ? '取消收藏' : '收藏') + scene.title);
  bookmark.title = saved ? '取消收藏' : '收藏';
  if (custom) {
    const remove = button('', () => askDelete('场景', () => {
      if (removeRecord('scenes', scene.id)) {
        if (state.favorites.includes(scene.id)) toggleBookmark(scene);
        renderScenarios();
      }
    }), 'icon-btn delete-scene', 'trash');
    remove.setAttribute('aria-label', '删除' + scene.title);
    cover.append(remove);
  }
  cover.append(bookmark);
  card.append(cover, body);
  return card;
}

function renderScenarios() {
  const query = $('#scene-search').value.trim().toLowerCase();
  const list = scenes().filter(s => {
    const matches = filter === '全部' || filter === s.cat ||
      (filter === '我的收藏' && state.favorites.includes(s.id)) ||
      (filter === '我创建的' && s.cat === '自定义');
    return matches && [s.title, s.desc, s.cat, SKILLS[s.skill]?.name].join(' ').toLowerCase().includes(query);
  });
  const grid = $('#scenario-picker');
  grid.replaceChildren(...list.map(sceneCard));
  if (list.length === 0) {
    const message = query ? '没有找到匹配的场景，试试其他关键词。' :
      filter === '我的收藏' ? '点击场景右上角的书签，即可在这里找到它。' : '生成或手动创建场景时，勾选保存在本机。';
    grid.append(element('p', 'empty', message));
  }
}

for (const name of ['全部', '职场', '亲密关系', '家庭', '社交', '冲突', '安慰他人', '我创建的', '我的收藏']) {
  const item = button(name, () => {
    filter = name;
    $$('#categories button').forEach(btn => btn.setAttribute('aria-pressed', btn === item));
    renderScenarios();
  }, 'chip', name === '我的收藏' ? 'save' : undefined);
  item.setAttribute('aria-pressed', name === filter);
  $('#categories').append(item);
}
$('#scene-search').oninput = renderScenarios;
renderScenarios();

const samples = [
  '同事最近几次交付都延期了。今天我问他进度，他说我不信任他。明天我想和他聊聊，既了解困难，也把下次交付时间定下来。',
  '主管临时让我周六去公司帮忙，我已经有安排了。我想清楚地说出自己的决定，也能把手头的事交接好。',
  '朋友最近失恋了，昨天跟我说每天回家都觉得很孤独。我想好好安慰她，又担心自己说错话。',
];
let sampleIndex = 0;
$('#fill-example').onclick = () => {
  const input = $('#story');
  if (input.value.trim() && !samples.includes(input.value) && !confirm('用示例替换当前文字？')) return;
  input.value = samples[sampleIndex++ % samples.length];
  showStatus($('#create-status'));
  $('#fill-example').replaceChildren(icon('refresh'), '换个示例');
  input.focus();
};
$('#redact').onclick = () => {
  const text = $('#story').value;
  const clean = redactContacts(text);
  $('#story').value = clean;
  showStatus($('#create-status'), (clean === text ? '未识别出联系方式。' : '已隐藏识别到的电话、邮箱或账号。') + '请再检查姓名和其他隐私。');
};

function generatingState(controller) {
  generating = controller;
  $('#generate').hidden = Boolean(controller);
  $('#cancel-generate').hidden = !controller;
  for (const selector of ['#story', '#fill-example', '#manual', '#redact']) $(selector).disabled = Boolean(controller);
}

function cancelGenerate() {
  generating?.abort();
  generatingState(null);
  showStatus($('#create-status'));
}

$('#cancel-generate').onclick = cancelGenerate;
$('#manual').onclick = () => prepare(localDraft($('#story').value.trim()), { editing: true });

$('#create-form').onsubmit = async event => {
  event.preventDefault();
  const text = $('#story').value.trim();
  if (generating) return;
  if (!text) {
    showStatus($('#create-status'), '请先写下想练习的事，也可以点「试试示例」。', true);
    $('#story').focus();
    return;
  }
  showStatus($('#create-status'));
  if (!modelReady()) {
    const template = templateFor(text);
    const scene = template ? { ...template, desc: text } : localDraft(text);
    prepare(scene, { editing: !samples.includes(text), local: true });
    return;
  }
  const controller = new AbortController();
  generatingState(controller);
  showStatus($('#create-status'), '正在梳理事件和练习目标…');
  try {
    const result = await llmChat(scenePrompt(text), { json: true, signal: controller.signal, temperature: 0.4 });
    if (generating !== controller) return;
    const scene = parseScene(result);
    generatingState(null);
    prepare(scene, { editing: true, info: 'AI 生成的草稿。请核对事实、感受和角色假设，再开始练习。' });
  } catch (error) {
    if (!controller.signal.aborted) showStatus($('#create-status'), error.message + ' 原文已保留，也可以手动创建。', true);
  } finally {
    if (generating === controller) generatingState(null);
  }
};

function switchToPractice() {
  const unfinished = session && !$('#practice-room').hidden &&
    ($('#user-input').value.trim() || session.messages.some(m => m.role === 'user'));
  if ((session?.busy || unfinished) && !confirm('开始新的任务会结束当前练习，继续吗？')) return false;
  reopenSetup = false;
  navigate('practice');
  leaveSession();
  return true;
}

function storyFromDiary(text) {
  const input = $('#story');
  if (input.value.trim() && input.value !== text && !confirm('用这篇日记替换当前的场景草稿？')) return;
  if (!switchToPractice()) return;
  cancelGenerate();
  input.value = text.slice(0, input.maxLength);
  showStatus($('#create-status'), '已复制到本机草稿。请编辑或隐去私人信息，确认后再生成。');
  input.focus();
}

for (const [id, skill] of Object.entries(SKILLS)) {
  $('#edit-skill').add(new Option(skill.name, id));
}

function refreshEngine() {
  $('#use-model').disabled = !modelReady();
  $('#use-model').checked = modelReady();
  $('#setup-config').textContent = modelReady() ? '模型设置' : '连接模型';
  if (draft.local) {
    if (modelReady()) {
      $('#draft-info').textContent = '这是刚才的本机草稿。可以直接练习，也可以用首页的原文生成新场景。';
      $('#draft-info').append(button('用原文生成', () => {
        $('#setup').close();
        $('#create-form').requestSubmit();
      }, 'link', 'spark'));
    } else {
      $('#draft-info').textContent = draft.scene.id
        ? '尚未连接模型。已匹配内置台词，角色与开场仅为模拟假设，请核对后练习。'
        : '尚未连接模型。可以使用本机草稿练习，或先连接模型生成场景。';
      $('#draft-info').append(button('连接模型', () => navigate('settings'), 'link'));
    }
  }
  engineInfo();
}

function engineInfo() {
  $('#start').replaceChildren(icon('arrow'), $('#use-model').checked ? '开始 AI 练习' : '开始本地练习');
  $('#engine-info').textContent = $('#use-model').checked
    ? '将场景、角色设定和对话发送给 ' + (state.cfg.model || 'gpt-4o-mini') + '，用于模拟与反馈。'
    : '本地练习使用预设台词和措辞提示。连接模型后可进行动态对话和 AI 评价。';
}

$('#use-model').onchange = engineInfo;

function skillCue() {
  const skill = SKILLS[$('#edit-skill').value];
  $('#skill-cue').textContent = '观察要点 · ' + skill.criteria.join('，');
}

$('#edit-skill').onchange = () => {
  $('#edit-goal').value = SKILLS[$('#edit-skill').value].criteria.join('，');
  skillCue();
};

function setMode(mode) {
  const previous = draft.mode;
  if (previous === 'swap' && mode !== 'swap') {
    $('#edit-skill').value = draft.normalSkill;
    $('#edit-goal').value = draft.normalGoal;
  }
  if (mode === 'swap' && previous !== 'swap') {
    draft.normalSkill = $('#edit-skill').value;
    draft.normalGoal = $('#edit-goal').value;
    if (!draft.planId) $('#edit-skill').value = 'understand';
    $('#edit-goal').value = '站在对方的立场表达顾虑，' + SKILLS[$('#edit-skill').value].criteria.join('，') + '。';
  }
  draft.mode = mode;
  $$('#mode-buttons button').forEach(btn => btn.setAttribute('aria-pressed', btn.dataset.mode === mode));
  $('#third-party').hidden = mode !== 'group';
  $('#edit-other').required = mode === 'group';
  $('#replay-fields').hidden = mode !== 'replay';
  $('#original').required = mode === 'replay';
  const hints = {
    normal: '按场景中的角色练习，可在上方调整背景和开场白。',
    swap: '你来扮演对方，对方扮演原来的你。请从新角色的角度先开口。',
    group: '加入第二位对话伙伴。你可以分别回应，也可以同时和两位说话。',
    replay: '回到一段真实对话的关键节点，换一种方式回应，复盘时对照两次表达。',
  };
  $('#mode-hint').textContent = hints[mode];
  skillCue();
}
$$('#mode-buttons button').forEach(btn => btn.onclick = () => setMode(btn.dataset.mode));

const sceneFields = ['title', 'desc', 'userRole', 'partner', 'other', 'otherGoal', 'feelings', 'persona', 'opening', 'skill', 'goal', 'difficulty'];
$('#edit-title').oninput = event => { $('#scene-summary h3').textContent = event.target.value; };
$('#edit-desc').oninput = event => { $('#scene-summary p').textContent = event.target.value; };

function prepare(scene, { editing = false, info = '', mode = 'normal', planId, local = false } = {}) {
  cancelGenerate();
  draft = { scene, planId, local };
  $('#scene-form').reset();
  $('#draft-info').hidden = !(info || local);
  $('#draft-info').textContent = info;
  $('#setup-title').textContent = editing ? '编辑练习场景' : '准备练习';
  $('#scene-summary').hidden = editing;
  $('#scene-summary h3').textContent = scene.title;
  $('#scene-summary p').textContent = scene.desc;
  $('#scene-editor').open = editing;
  $('#save-scene').checked = scene.cat === '自定义' && !planId;
  $('#edit-skill').disabled = Boolean(planId);
  $('#save-scene-label').lastChild.textContent = scene.cat === '自定义' ? '更新本机保存的场景' : '将场景存入「我创建的」';
  for (const field of sceneFields) $('#edit-' + field).value = scene[field] ?? '';
  $('#cue').value = scene.opening || '';
  showStatus($('#scene-status'));
  setMode(mode);
  refreshEngine();
  $('#setup').showModal();
  $('#setup .dialog-body').scrollTop = 0;
}

$('#scene-form').addEventListener('invalid', event => {
  if (event.target.closest('details')) $('#scene-editor').open = true;
}, true);

$('#scene-form').onsubmit = event => {
  event.preventDefault();
  const { scene, mode, planId } = draft;
  const edited = {};
  for (const field of sceneFields) {
    const input = $('#edit-' + field);
    edited[field] = input.value.trim();
    if (input.required && !edited[field]) {
      $('#scene-editor').open = true;
      showStatus($('#scene-status'), '请填写必要的场景和角色信息。', true);
      input.focus();
      return;
    }
  }
  edited.difficulty = Number(edited.difficulty);
  if (edited.partner === edited.userRole || (mode === 'group' && [edited.partner, edited.userRole].includes(edited.other))) {
    $('#scene-editor').open = true;
    showStatus($('#scene-status'), '请给每位参与者使用不同的称呼。', true);
    $('#scene-status').scrollIntoView({ block: 'nearest' });
    return;
  }
  if (mode === 'replay' && !$('#original').value.trim()) {
    showStatus($('#scene-status'), '请填入想重新练习的原话。', true);
    return;
  }
  if (!edited.otherGoal) edited.otherGoal = '希望大家都说清顾虑，商量下一步。';
  const source = { ...scene, ...edited };
  if (edited.skill !== scene.skill) delete source.example;
  if (scene.desc !== edited.desc || scene.partner !== edited.partner) {
    delete source.response;
    delete source.resistance;
    delete source.example;
  }
  if ($('#save-scene').checked) {
    const id = scene.cat === '自定义' ? scene.id : uid();
    const stored = { ...source, id, cat: '自定义' };
    if (mode === 'swap') {
      stored.skill = draft.normalSkill;
      stored.goal = draft.normalGoal;
    }
    if (!changeRecords('scenes', list => [stored, ...list.filter(item => item.id !== id)])) {
      showStatus($('#scene-status'), '场景存储失败，可以取消勾选后开始。', true);
      return;
    }
    source.id = id;
    renderScenarios();
  }
  const active = { ...source, mode };
  if (mode === 'swap') {
    active.userRole = edited.partner;
    active.partner = edited.userRole;
    active.persona = '扮演原来的当事人，结合事件背景回应。练习者扮演的角色设定仅供参考：' + edited.persona;
    active.opening = '';
    delete active.example;
    delete active.response;
    delete active.resistance;
  }
  if (mode === 'replay') {
    active.original = $('#original').value.trim();
    active.opening = $('#cue').value.trim();
  }
  $('#setup').close();
  startSession(active, $('#use-model').checked, planId);
};
