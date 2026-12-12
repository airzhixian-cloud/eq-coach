let session = null;

function leaveSession() {
  session?.controller.abort();
  session = null;
  stopVoice();
  $('#practice-room').hidden = true;
  $('#feedback-panel').hidden = true;
  $('#library').hidden = false;
  $('#chat').replaceChildren();
  $('#feedback-content').replaceChildren();
  renderReminder();
}

function startSession(scene, ai, planId, retry = null) {
  leaveSession();
  session = {
    id: uid(), scene, ai, planId, retry, messages: [], controller: new AbortController(), busy: false,
  };
  if (!retry && scene.opening) session.messages.push({ role: 'assistant', speaker: scene.partner, content: scene.opening });
  $('#library').hidden = true;
  $('#practice-room').hidden = false;
  $('#scn-title').textContent = scene.title;
  $('#role-tags').replaceChildren(
    element('span', 'pill', ai ? 'AI 对话' : '本地练习'),
    element('span', 'muted', MODES[scene.mode] + ' · ' + DIFFICULTY[scene.difficulty] + ' · 你是' + scene.userRole),
  );
  $('#scn-desc').textContent = '本次目标 · ' + scene.goal;
  const skill = SKILLS[scene.skill];
  $('#hint').open = false;
  $('#hint div').replaceChildren(element('p', '', scene.desc),
    element('h3', '', skill.name), ...skill.steps.map(text => element('p', '', text)));
  $('#to-label').hidden = scene.mode !== 'group';
  $('#talk-to').replaceChildren(new Option('两位', 'both'), new Option(scene.partner, 'partner'), new Option(scene.other || '', 'other'));
  if (retry?.target.to?.length === 1) $('#talk-to').value = retry.target.to[0] === scene.partner ? 'partner' : 'other';
  $('#speak-replies').checked = false;
  $('#user-input').value = '';
  roomNotice();
  renderChat();
  chatBusy(false);
  window.scrollTo(0, 0);
  $('#user-input').focus({ preventScroll: true });
}

function messageRow(message, scene, audio = true) {
  const mine = message.role === 'user';
  const row = element('div', 'turn ' + (mine ? 'mine' : 'theirs'));
  const who = message.to ? '我 → ' + message.to.join('、') : '我 · ' + scene.userRole;
  const label = element('div', 'row speaker', mine ? who : message.speaker);
  if (audio && !mine) {
    const play = button('', () => speak([message]), 'icon-btn', 'sound');
    play.setAttribute('aria-label', '朗读' + message.speaker + '的回复');
    label.append(play);
  }
  const bubble = element('div', mine ? 'msg user' : 'msg ai', message.content);
  row.append(label, bubble);
  return row;
}

function renderChat() {
  const { scene, messages, retry } = session;
  const log = $('#chat');
  log.replaceChildren();
  if (retry) {
    for (const message of retry.context) log.append(messageRow(message, scene));
  }
  const original = retry?.target.content || scene.original;
  if (original) log.append(element('p', 'old-line', '上次的表达 · ' + original));
  if (!messages.length && !original) log.append(element('p', 'muted', '你先开口，和' + scene.partner + '聊聊这件事。'));
  for (const message of messages) log.append(messageRow(message, scene));
  log.scrollTop = log.scrollHeight;
}

function chatBusy(busy) {
  session.busy = busy;
  $('#send').disabled = busy;
  $('#talk-to').disabled = busy;
  $('#user-input').readOnly = busy;
  $('#dictate').disabled = busy;
  $('#btn-end').disabled = busy || !session.messages.some(m => m.role === 'user');
  showStatus($('#chat-status'), busy ? '对方正在回应…' : '');
}

function continueLocally(current) {
  current.ai = false;
  $('#role-tags .pill').textContent = '本地练习';
  $('#speak-replies').checked = false;
  roomNotice();
}

$('#chat-form').onsubmit = async event => {
  event.preventDefault();
  const input = $('#user-input');
  const text = input.value.trim();
  if (!text || !session || session.busy) return;
  stopVoice();
  const current = session;
  const { scene, messages, ai, controller } = current;
  const audience = $('#talk-to').value;
  const speakers = scene.mode !== 'group' ? [scene.partner] :
    audience === 'both' ? [scene.partner, scene.other] : [scene[audience]];
  const previous = messages.slice();
  const user = { role: 'user', speaker: scene.userRole, content: text };
  if (scene.mode === 'group') user.to = speakers;
  messages.push(user);
  input.value = '';
  chatBusy(true);
  renderChat();
  try {
    const history = [...(current.retry?.context || []), ...messages];
    const replies = ai
      ? parseReplies(await llmChat(rolePrompt(scene, history, speakers), { json: true, signal: controller.signal }), speakers)
      : localReplies(scene, history, speakers);
    if (session !== current) return;
    messages.push(...replies);
    chatBusy(false);
    renderChat();
  } catch (error) {
    if (session !== current) return;
    current.messages = previous;
    input.value = text;
    chatBusy(false);
    renderChat();
    showStatus($('#chat-status'), error.message + ' 已恢复原文，可再次发送。', true);
    if (ai) {
      $('#chat-status').append(button('改用本地台词', () => {
        continueLocally(current);
        showStatus($('#chat-status'), '已切换到本地练习。');
        input.focus();
      }, 'link'));
    }
    return;
  }
  if ($('#speak-replies').checked && activeTab === 'practice') speak(messages.slice(-speakers.length));
};

$('#user-input').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    $('#chat-form').requestSubmit();
  }
};

$('#btn-quit').onclick = leaveSession;
$('#btn-restart').onclick = leaveSession;
$('#repeat-scene').onclick = () => {
  const { scene, ai } = session;
  startSession(scene, ai && modelReady());
};

function transcript(current) {
  const history = element('details');
  history.append(element('summary', '', '回看本次对话'));
  const rows = element('div', 'transcript');
  for (const message of current.messages) rows.append(messageRow(message, current.scene, false));
  history.append(rows);
  return history;
}

$('#btn-end').onclick = () => {
  if (!session || session.busy || $('#btn-end').disabled) return;
  stopVoice();
  const current = session;
  const { scene, ai } = current;
  $('#practice-room').hidden = true;
  $('#feedback-panel').hidden = false;
  $('#review-title').textContent = scene.title + ' · ' + SKILLS[scene.skill].name;
  const form = element('form', 'panel stack');
  form.append(element('h2', '', '先听听自己的判断'), transcript(current));
  const questions = ['哪一句表达得最好？', '哪个时刻最难调节情绪？', '重来一次，你想改变什么？'];
  for (const question of questions) {
    const label = element('label', '', question);
    const input = element('textarea');
    input.rows = 2;
    input.maxLength = 500;
    input.placeholder = '可选，仅保留在本次页面';
    label.append(input);
    form.append(label);
  }
  const actions = element('div', 'row');
  const submit = element('button', 'primary', ai ? '获取 AI 反馈' : '查看本地提示');
  const resume = button('继续对话', () => {
    $('#practice-room').hidden = false;
    $('#feedback-panel').hidden = true;
    $('#user-input').focus();
  });
  const message = element('div', 'status');
  message.setAttribute('role', 'status');
  actions.append(submit, resume);
  form.append(actions, message);
  $('#feedback-content').replaceChildren(form);
  window.scrollTo(0, 0);

  form.onsubmit = async event => {
    event.preventDefault();
    if (current.busy || session !== current) return;
    current.busy = true;
    submit.disabled = resume.disabled = true;
    showStatus(message, '正在分析这次对话…');
    const reflections = Array.from(form.querySelectorAll('textarea'), input => input.value.trim());
    try {
      const feedback = current.ai
        ? parseFeedback(await llmChat(feedbackPrompt(scene, current.messages, current.retry), {
          json: true, temperature: 0.2, signal: current.controller.signal,
        }), current.messages)
        : localFeedback(scene, current.messages);
      if (session !== current) return;
      review(current, feedback, questions, reflections);
    } catch (error) {
      if (session !== current) return;
      showStatus(message, error.message, true);
      submit.textContent = '重新分析';
      if (current.ai) {
        message.append(button('改看本地提示', () => {
          continueLocally(current);
          form.requestSubmit();
        }, 'link'));
      }
      submit.disabled = resume.disabled = false;
    } finally {
      current.busy = false;
    }
  };
};

function compareWording(before, after) {
  const pair = element('div', 'pair');
  for (const [label, text] of [['上一次', before], ['这一次', after]]) {
    const box = element('div', 'soft');
    box.append(element('h3', '', label), element('p', 'preserve', text));
    pair.append(box);
  }
  return pair;
}

function retryPanel(current, feedback, saved) {
  const { scene, messages, ai } = current;
  const turns = messages.filter(m => m.role === 'user');
  const original = current.retry?.target.content || scene.original;
  const retry = element('section', 'panel stack');
  if (original) {
    retry.append(element('h2', '', '两次表达对照'), compareWording(original, turns[0].content));
    if (saved) {
      const retain = element('label', 'check', '将这两句保存在本机练习记录中');
      const consent = element('input');
      consent.type = 'checkbox';
      consent.onchange = () => {
        const comparison = consent.checked ? { before: original, after: turns[0].content } : null;
        if (!updateRecord('practiceLog', current.id, { comparison })) {
          consent.checked = !consent.checked;
          notify('更新失败，请检查本机记录。');
        }
      };
      retain.prepend(consent);
      retry.append(retain);
    }
  }

  retry.append(element('h2', '', '重练关键一句'));
  const options = element('div', 'pair');
  const sentence = element('label', '', '从这句话开始');
  const choices = element('select');
  choices.setAttribute('aria-label', '选择要重练的句子');
  turns.forEach((m, index) => choices.add(new Option('第 ' + (index + 1) + ' 句 · ' + m.content.slice(0, 40), index)));
  choices.value = String(feedback.turn - 1);
  sentence.append(choices);
  const method = element('label', '', '这次试试');
  const skills = element('select');
  skills.add(new Option(SKILLS[scene.skill].name + '（原目标）', scene.skill));
  for (const [id, skill] of Object.entries(SKILLS)) {
    if (id !== scene.skill) skills.add(new Option(skill.name, id));
  }
  method.append(skills);
  options.append(sentence, method);
  const quote = element('blockquote');
  const cue = element('p', 'muted');
  const sample = element('details');
  const example = element('p');
  sample.append(element('summary', '', '查看表达示例'), example);
  function showTarget() {
    quote.textContent = turns[Number(choices.value)].content;
    const focus = SKILLS[skills.value];
    cue.textContent = focus.criteria.join('，');
    const selected = skills.value === scene.skill && Number(choices.value) === feedback.turn - 1;
    example.textContent = selected ? feedback.better : focus.example;
    sample.open = false;
  }
  choices.onchange = skills.onchange = showTarget;
  showTarget();
  function redo(harder) {
    const target = turns[Number(choices.value)];
    const next = { ...scene, skill: skills.value };
    if (next.skill !== scene.skill) {
      next.goal = cue.textContent;
      delete next.example;
    }
    if (harder) next.difficulty = 3;
    const context = [...(current.retry?.context || []), ...messages.slice(0, messages.indexOf(target))];
    startSession(next, ai && modelReady(), undefined, { context, target });
  }
  const controls = element('div', 'row');
  controls.append(button('重练这一句', () => redo(false), 'primary', 'repeat'));
  if (scene.difficulty < 3) controls.append(button('增加难度', () => redo(true)));
  retry.append(options, quote, cue, sample, controls);
  return retry;
}

function review(current, feedback, questions, reflections) {
  const { scene, ai } = current;
  const skill = SKILLS[scene.skill];
  const log = {
    id: current.id, ts: Date.now(), scenario: scene.title, sceneId: scene.id, skill: scene.skill,
    ai, goal: scene.goal, mode: scene.mode, difficulty: scene.difficulty, planId: current.planId,
    summary: feedback.summary, nextStep: feedback.next_step, retried: Boolean(current.retry || scene.original),
    levels: ai ? feedback.observations.map(o => o.level) : [],
  };
  const saved = changeRecords('practiceLog', list => [...list.filter(entry => entry.id !== log.id), log]);
  if (saved) invalidateWeekly();
  const content = $('#feedback-content');
  const overview = element('section', 'panel stack');
  overview.append(element('h2', '', ai ? '教练反馈' : '本地练习提示'),
    element('p', '', feedback.summary), element('p', 'muted', feedback.strategy));
  if (reflections.some(Boolean)) {
    const notes = element('details');
    notes.append(element('summary', '', '对照我的自评'));
    reflections.forEach((answer, index) => {
      if (answer) notes.append(element('h3', '', questions[index]), element('p', '', answer));
    });
    overview.append(notes);
  }
  overview.append(transcript(current));
  if (ai) {
    const reactions = element('details');
    reactions.append(element('summary', '', '模拟角色的反应变化'),
      element('p', 'muted', '以下是模拟设定中的反应，现实中可以向本人核实。'));
    for (const message of current.messages) {
      if (message.role === 'user') reactions.append(element('blockquote', '', message.content));
      else if (message.state) reactions.append(element('p', '', message.speaker + ' · ' + message.state));
    }
    overview.append(reactions);
  }
  const evaluation = element('section', 'panel stack');
  evaluation.append(element('h2', '', skill.name));
  feedback.observations.forEach((observation, index) => {
    const row = element('div', 'observation');
    const level = observation.level;
    const label = ai ? (level ? level + ' 级 · ' + ANCHORS[level] : ANCHORS[0]) :
      (observation.quote ? '发现相关措辞' : '可尝试');
    row.append(element('span', 'pill', label), element('h3', '', skill.criteria[index]));
    if (observation.quote) row.append(element('blockquote', '', observation.quote));
    row.append(element('p', '', observation.reason));
    evaluation.append(row);
  });
  evaluation.append(element('p', 'fine', ai
    ? '等级仅描述本次对话中可观察的表达。'
    : '本地提示按关键词匹配，请结合实际语境自评。'));

  const followup = element('section', 'panel stack');
  followup.append(element('h2', '', '下一步'), element('p', '', feedback.next_step));
  if (saved) {
    const actions = element('div', 'row');
    actions.append(button('制定复习计划', () => planDialog(scene.skill, scene.id, feedback.next_step), 'secondary', 'calendar'),
      button('记录现实行动', () => actionDialog(log)));
    followup.append(actions, element('p', 'fine', '本机已保存练习摘要。完整对话和自评仅用于本次练习。'));
  } else {
    followup.append(element('p', 'error', '记录保存失败，请先复制需要的内容。'));
  }
  content.replaceChildren(overview, evaluation, retryPanel(current, feedback, saved), followup);
  window.scrollTo(0, 0);
}
