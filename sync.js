// 服务器保存是显式的整份上传与恢复，不会在登录或本机编辑时自动写入。
(() => {
  const transfer = EQTransfer;
  const summary = $('#local-summary');
  const panel = $('#sync-panel');
  const files = $('#backup-panel');
  let account = null;
  let remote = null;
  let joining = false;

  function showLocal() {
    if ($('#sync-settings').hidden || $('#tab-settings').hidden) return;
    try {
      const data = transfer.read();
      summary.replaceChildren(...Object.entries(transfer.labels).map(([name, label]) => {
        const cell = element('div');
        cell.append(element('strong', '', data[name].length), label);
        return cell;
      }));
    } catch (error) {
      summary.replaceChildren(element('p', 'error', error.message));
    }
  }

  function switchSettings(sync) {
    $('#model-settings').hidden = sync;
    $('#sync-settings').hidden = !sync;
    $('#settings-model').setAttribute('aria-pressed', !sync);
    $('#settings-sync').setAttribute('aria-pressed', sync);
    showLocal();
  }
  $('#settings-model').onclick = () => switchSettings(false);
  $('#settings-sync').onclick = () => switchSettings(true);
  $('[data-tab="settings"]').addEventListener('click', showLocal);
  window.addEventListener('storage', showLocal);
  if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
    $('#sync-base').value = 'http://127.0.0.1:8300';
  }

  function render() {
    $('#sync-login').hidden = Boolean(account);
    $('#sync-connected').hidden = !account;
    $('#sync-account').textContent = account ? account.username + ' · ' + account.base.slice(0, -5) : '';
    $('#sync-version').textContent = remote
      ? '版本 ' + remote.revision + (remote.updated_at ? ' · 更新于 ' + stamp(remote.updated_at) : '')
      : '请刷新状态后再操作。';
    $('#sync-summary').textContent = remote ? remote.summary || '尚无记录，可以从本机上传。' : '';
    $('#sync-push').disabled = !remote;
    $('#sync-pull').disabled = $('#sync-clear').disabled = !remote?.summary;
    showLocal();
  }

  function registerMode(enabled) {
    joining = enabled;
    $('#sync-invite-field').hidden = !enabled;
    $('#sync-invite').required = enabled;
    $('#sync-invite').value = '';
    $('#sync-password').autocomplete = enabled ? 'new-password' : 'current-password';
    $('#sync-submit').textContent = enabled ? '注册并登录' : '登录同步账户';
    $('#sync-register').textContent = enabled ? '已有账户，去登录' : '注册账户';
    showStatus($('#sync-status'));
  }
  $('#sync-register').onclick = () => registerMode(!joining);
  $('#sync-base').oninput = () => {
    $('#sync-password').value = $('#sync-invite').value = '';
    showStatus($('#sync-status'));
  };

  function forget() {
    account = remote = null;
    $('#sync-danger').open = false;
    $('#sync-confirm-password').value = '';
    registerMode(false);
  }

  async function run(work, isFile = false) {
    if (panel.disabled) return;
    const status = $(isFile ? '#backup-status' : '#sync-status');
    panel.disabled = files.disabled = true;
    showStatus(status, isFile ? '正在处理备份…' : '正在连接同步服务…');
    try {
      showStatus(status, await work());
    } catch (error) {
      showStatus(status, error.message, true);
    } finally {
      panel.disabled = files.disabled = false;
      render();
    }
  }

  function serviceAddress() {
    const input = $('#sync-base').value.trim();
    const address = endpoint(input, 'sync');
    return new URL(address).pathname.endsWith('/sync/sync') ? address.slice(0, -5) : address;
  }

  async function request(path, method = 'GET', body, connection = account) {
    const headers = {};
    if (connection.token) headers.Authorization = 'Bearer ' + connection.token;
    if (body) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let response;
    try {
      response = await fetch(connection.base + '/' + path, {
        method, headers, body: JSON.stringify(body), signal: controller.signal,
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error',
      });
      if (response.ok) return await response.json();
    } catch {
      throw new Error('无法确认操作结果，请检查服务地址、网络和跨域设置。若刚才有写入，请先刷新状态。');
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 401 && connection.token) {
      if (path === 'account') throw new Error('密码不正确或登录已过期，请核对后重试。');
      forget();
      throw new Error('登录已过期，请重新登录。');
    }
    const errors = {
      401: '用户名或密码不正确。',
      403: '请检查注册是否开放、邀请码和网页来源。',
      404: '找不到同步服务，请检查地址。',
      409: path === 'register' ? '用户名已被注册，请直接登录或换一个名字。'
        : '服务器记录已在其他设备更新，本次未覆盖。请刷新状态，核对后再操作。',
      413: '记录超过服务器容量，请使用文件备份。',
      422: '请求格式有误，请检查输入和服务版本。',
      429: '尝试过于频繁，请稍后再试。',
      503: '同步服务暂时不可用，请检查数据库。',
    };
    throw new Error(errors[response.status] || '同步服务返回错误 ' + response.status + '。');
  }

  async function health(base) {
    const info = await request('health', 'GET', undefined, { base });
    if (info?.app !== 'eq-coach' || info.ok !== true) {
      throw new Error('该地址没有提供兼容的 EQ Coach 同步服务。请使用独立部署的服务。');
    }
    return info.registration_open;
  }
  $('#sync-test').onclick = () => run(async () =>
    await health(serviceAddress()) ? '服务可用，已开放邀请注册。' : '服务可用，当前仅允许已有账户登录。');

  function snapshotInfo(snapshot, data) {
    const { revision, updated_at } = snapshot;
    if (!Number.isSafeInteger(revision) || revision < 0 ||
        (revision === 0 ? updated_at !== null || data : !Number.isFinite(Date.parse(updated_at)))) {
      throw new Error('服务器版本信息无效，请检查服务。');
    }
    return { revision, updated_at, summary: data ? transfer.summary(data) : '' };
  }

  async function refresh() {
    remote = null;
    const snapshot = await request('snapshot');
    const data = snapshot?.payload === null ? null : await transfer.open(account.key, snapshot?.payload);
    remote = snapshotInfo(snapshot, data);
    return data;
  }

  $('#sync-login').onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const base = serviceAddress();
      const username = $('#sync-user').value.trim().toLowerCase();
      if (!/^[a-z0-9_-]{3,32}$/.test(username)) throw new Error('用户名需要 3–32 位英文字母、数字、短横线或下划线。');
      const password = $('#sync-password').value;
      const invite = $('#sync-invite').value;
      $('#sync-password').value = $('#sync-invite').value = '';
      if (!await health(base) && joining) throw new Error('此服务暂未开放注册，请联系管理员。');
      const body = { username, password: await transfer.derive(password, 'auth', username) };
      if (joining) body.invite = invite;
      const info = await request(joining ? 'register' : 'login', 'POST', body, { base });
      if (info?.username !== username || typeof info.token !== 'string' || !info.token) {
        throw new Error('登录响应无效，请检查服务版本。');
      }
      const key = await transfer.derive(password, 'data', info.salt);
      account = { base, username, token: info.token, key };
      await refresh();
      return '已登录。请核对两端记录后选择同步方向。';
    });
  };

  $('#sync-refresh').onclick = () => run(async () => {
    await refresh();
    return '已刷新服务器状态，本机记录未更改。';
  });

  // 写入只允许使用用户刚刚看过的版本。失败或响应丢失时先刷新，禁止自动重试覆盖。
  async function writeSnapshot(payload, data) {
    const { revision } = remote;
    remote = null;
    const result = payload
      ? await request('snapshot', 'PUT', { revision, payload })
      : await request('snapshot', 'DELETE', { revision });
    if (result?.revision !== revision + 1) throw new Error('未确认服务器版本，请刷新状态。');
    remote = snapshotInfo(result, data);
  }

  $('#sync-push').onclick = () => run(async () => {
    const data = transfer.read();
    if (Object.values(data).every(list => !list.length)) throw new Error('本机还没有记录，未上传。');
    if (!confirm('将加密上传到 ' + account.username + '：' + transfer.summary(data) +
        '\n替换服务器版本 ' + remote.revision + '：' + (remote.summary || '空') + '\n不会合并。确认上传？')) return;
    const payload = await transfer.seal(account.key, data);
    if (payload.length > transfer.serverLimit) throw new Error('加密记录超过 4 MiB，请改用文件备份。');
    if (JSON.stringify(data) !== JSON.stringify(transfer.read())) throw new Error('本机记录已更新，请重新确认上传。');
    await writeSnapshot(payload, data);
    return '已上传到服务器。换设备后请登录并恢复到本机。';
  });

  $('#sync-pull').onclick = () => run(async () => {
    const { revision } = remote;
    const data = await refresh();
    if (revision !== remote.revision || !data) throw new Error('服务器记录已变化，已刷新状态。请核对后再恢复。');
    transfer.restore(data);
  });

  $('#sync-clear').onclick = () => run(async () => {
    if (!confirm('清空服务器上的全部记录？\n' + remote.summary + '\n账户和本机记录将保留。此操作无法撤销。')) return;
    await writeSnapshot(null, null);
    return '已清空服务器记录。本机记录已保留。';
  });

  $('#sync-remove').onclick = () => run(async () => {
    const password = $('#sync-confirm-password').value;
    $('#sync-confirm-password').value = '';
    if (!password) throw new Error('请再次输入同步密码。');
    if (!confirm('永久注销 ' + account.username + ' 并删除该账户的所有服务器记录？本机记录将保留。此操作无法撤销。')) return;
    const credential = await transfer.derive(password, 'auth', account.username);
    await request('account', 'DELETE', { password: credential });
    forget();
    return '已注销账户。本机记录已保留。';
  });

  $('#sync-logout').onclick = () => run(async () => {
    const current = account;
    forget();
    try {
      await request('logout', 'POST', undefined, current);
    } catch {
      throw new Error('本页已退出，未能确认服务器是否撤销了会话。');
    }
    return '已退出登录。本机记录已保留。';
  });

  function backup(file) {
    run(async () => {
      const password = $('#backup-password').value;
      $('#backup-password').value = '';
      return file ? transfer.importBackup(password, file) : transfer.exportBackup(password);
    }, true);
  }
  $('#backup-export').onclick = () => backup();
  $('#backup-import').onclick = () => $('#backup-file').click();
  $('#backup-file').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) backup(file);
  };

  function openShortcut() {
    if (location.hash === '#sync' || location.hash === '#model') {
      navigate('settings');
      switchSettings(location.hash === '#sync');
    }
  }
  window.addEventListener('hashchange', openShortcut);
  openShortcut();
  try {
    if (sessionStorage.getItem('eq.restored')) {
      sessionStorage.removeItem('eq.restored');
      notify('已恢复到本机，已保存的模型设置保持不变。');
    }
  } catch { /* 禁用会话存储时，仍可使用本机练习。 */ }
})();
