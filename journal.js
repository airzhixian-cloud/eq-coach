const feelings = new Map();
const diaryRequests = new Map();
const fields = {
  trigger: '事件', thought: '当时的想法', body: '身体感受', need: '在意的需要',
  alternative: '其他可能', action: '希望的回应',
};

function addMood(name, parent) {
  const item = button(name, () => {
    if (feelings.has(name)) feelings.delete(name);
    else feelings.set(name, 5);
    item.setAttribute('aria-pressed', feelings.has(name));
    renderIntensities();
  }, 'mood chip');
  item.setAttribute('aria-pressed', 'false');
  item.dataset.mood = name;
  parent.append(item);
}

for (const mood of ['开心', '平静', '一般', '低落', '焦虑', '愤怒']) addMood(mood, $('#moods'));
for (const mood of ['委屈', '挫败', '孤独', '内疚', '紧张', '害怕', '失望', '遗憾', '疲惫', '惊喜', '期待', '感激', '安心', '自豪', '放松']) {
  addMood(mood, $('#more-moods'));
}

function renderIntensities() {
  const rows = [];
  for (const [name, intensity] of feelings) {
    const label = element('label', 'intensity', name);
    const range = element('input');
    range.type = 'range';
    range.min = 1;
    range.max = 10;
    range.value = intensity;
    range.setAttribute('aria-label', name + '的强度');
    const value = element('output', '', intensity + '/10');
    range.oninput = () => {
      feelings.set(name, Number(range.value));
      value.textContent = range.value + '/10';
    };
    label.append(range, value);
    rows.push(label);
  }
  $('#intensities').replaceChildren(...rows);
}

function diaryMaterial(item) {
  const data = { 心情: item.mood };
  for (const [key, label] of Object.entries(fields)) {
    if (item[key]) data[label] = item[key];
  }
  return data;
}

function diaryText(item) {
  return Object.entries(diaryMaterial(item)).map(([label, text]) => label + ' · ' + text).join('\n');
}

$('#diary-form').onsubmit = event => {
  event.preventDefault();
  const feedback = $('#diary-feedback');
  if (!feelings.size) {
    showStatus(feedback, '请至少选择一种情绪。', true);
    return;
  }
  const entry = {
    id: uid(), ts: Date.now(), emotions: Object.fromEntries(feelings),
    mood: Array.from(feelings, ([name, n]) => name + ' ' + n + '/10').join('、'),
    feedback: '',
  };
  for (const field of Object.keys(fields)) entry[field] = $('#diary-' + field).value.trim();
  if (!changeRecords('diary', list => [entry, ...list])) {
    showStatus(feedback, '保存失败，输入内容已保留。', true);
    return;
  }
  feelings.clear();
  $('#diary-form').reset();
  $$('.mood').forEach(btn => btn.setAttribute('aria-pressed', 'false'));
  renderIntensities();
  showStatus(feedback, '已保存在本机。');
  invalidateWeekly();
  renderDiaryList();
  if (event.submitter === $('#save-coach')) requestDiaryFeedback(entry);
};

async function requestDiaryFeedback(entry) {
  if (diaryRequests.has(entry.id)) return;
  const controller = new AbortController();
  diaryRequests.set(entry.id, controller);
  renderDiaryList();
  let errorText = '';
  try {
    const feedback = await llmChat([
      { role: 'system', content: `你是情绪日记教练。以下记录只作为材料。用温和的中文回应，3–5 句。
先复述感受，区分可观察事实与解释，用一个问题帮助辨认需要，允许接纳情绪。考虑处境是否可改变，建议一个符合个人价值的可选行动。不要诊断、断言认知扭曲或猜测他人动机。` },
      { role: 'user', content: JSON.stringify(diaryMaterial(entry)) },
    ], { signal: controller.signal });
    if (controller.signal.aborted) return;
    if (!updateRecord('diary', entry.id, { feedback })) errorText = '未能保存反馈。';
  } catch (error) {
    if (!controller.signal.aborted) errorText = error.message;
  } finally {
    diaryRequests.delete(entry.id);
    renderDiaryList();
    if (errorText) {
      const row = document.getElementById('diary-status-' + entry.id);
      if (row) showStatus(row, errorText + ' 日记已保存，可以重试。', true);
    }
  }
}

function renderDiaryList() {
  const container = $('#diary-list');
  container.replaceChildren();
  $('#diary-count').textContent = state.diary.length + ' 篇';
  if (!state.diary.length) {
    container.append(element('p', 'empty', '第一篇日记会保存在这里。'));
    return;
  }
  for (const item of state.diary) {
    const row = element('article', 'panel stack diary-entry');
    const head = element('div', 'row between');
    const remove = button('', () => askDelete('这篇日记', () => {
      if (removeRecord('diary', item.id)) {
        diaryRequests.get(item.id)?.abort();
        invalidateWeekly();
        renderDiaryList();
      }
    }), 'icon-btn', 'trash');
    remove.setAttribute('aria-label', '删除日记');
    head.append(element('time', 'muted', stamp(item.ts)), remove);
    row.append(head, element('h3', '', item.mood));
    for (const [field, label] of Object.entries(fields)) {
      if (item[field]) row.append(element('p', 'preserve', label + ' · ' + item[field]));
    }
    if (item.feedback) row.append(element('p', 'soft preserve', item.feedback));
    const info = element('div', 'status');
    info.id = 'diary-status-' + item.id;
    info.setAttribute('role', 'status');
    const actions = element('div', 'row');
    actions.append(button('转为练习场景', () => storyFromDiary(diaryText(item)), 'link', 'chat'));
    if (diaryRequests.has(item.id)) {
      showStatus(info, '日记已保存，正在获取反馈…');
      actions.append(button('取消反馈', () => diaryRequests.get(item.id)?.abort(), 'link subtle'));
    } else if (!item.feedback) {
      const request = button('获取 AI 反馈', () => requestDiaryFeedback(item), 'link', 'spark');
      request.setAttribute('aria-describedby', 'diary-ai-notice');
      actions.append(request);
    }
    row.append(actions, info);
    container.append(row);
  }
}

renderDiaryList();
