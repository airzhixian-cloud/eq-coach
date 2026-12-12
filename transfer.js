// 文件备份和服务器同步共享这五类记录。不要遍历 localStorage，尤其不能传输 eq.cfg。
const EQTransfer = (() => {
  const labels = { diary: '日记', practiceLog: '练习', scenes: '自建场景', favorites: '收藏', plans: '计划' };
  const keys = Object.keys(labels);
  const format = 'eq-coach';
  const version = 1;
  const fileLimit = 16 * 1024 * 1024;
  const serverLimit = 4 * 1024 * 1024;

  const text = value => typeof value === 'string' && value.length > 0;
  const validTime = ts => Number.isSafeInteger(ts) && Number.isFinite(new Date(ts).getTime());
  const skill = id => text(id) && Object.hasOwn(SKILLS, id);
  const checks = {
    diary: item => validTime(item.ts) && text(item.mood),
    practiceLog: item => validTime(item.ts) && text(item.scenario) &&
      (item.skill === undefined || skill(item.skill)) &&
      (item.levels === undefined || (Array.isArray(item.levels) && item.levels.length <= 2 &&
        item.levels.every(n => n === null || (Number.isInteger(n) && n >= 1 && n <= 5)))),
    scenes: item => item.cat === '自定义' && text(item.id) && skill(item.skill) &&
      [item.title, item.desc, item.userRole, item.partner, item.goal].every(text) &&
      [1, 2, 3].includes(item.difficulty),
    favorites: text,
    plans: item => text(item.id) && validTime(item.ts) && skill(item.skill) && text(item.goal) &&
      (item.tasks === undefined || (Array.isArray(item.tasks) && item.tasks.length === 5 && item.tasks.every(text))),
  };

  function validate(data) {
    for (const key of keys) {
      const list = data?.[key];
      if (!Array.isArray(list) || !list.every(item => item && checks[key](item))) {
        throw new Error('「' + labels[key] + '」记录格式异常，已停止操作。');
      }
    }
    return data;
  }

  function read() {
    try {
      return validate(Object.fromEntries(keys.map(key => {
        const raw = localStorage.getItem('eq.' + key);
        return [key, raw === null ? [] : JSON.parse(raw)];
      })));
    } catch {
      throw new Error('无法读取完整的本机记录，请检查已有数据格式和浏览器存储权限。');
    }
  }

  function summary(data) {
    return keys.map(key => labels[key] + ' ' + data[key].length).join(' · ');
  }

  function restore(data) {
    const current = read();
    if (!confirm('即将恢复：' + summary(data) + '\n替换本机：' + summary(current) +
        '\n\n未合并的本机记录会丢失。页面将刷新，未保存的草稿、临时密钥和本页登录也会清除。已保存的模型设置不受影响。确认恢复？')) return;
    if (JSON.stringify(read()) !== JSON.stringify(current)) throw new Error('本机记录已变化，请重新确认。');

    // 先写占用空间减少的项。配额不足时按反序回滚，连同原本不存在的键一起还原。
    const changes = keys.map(key => {
      const name = 'eq.' + key;
      const old = localStorage.getItem(name);
      const value = JSON.stringify(data[key]);
      return { name, value, old, delta: value.length - (old?.length || 0) };
    }).filter(change => change.old !== change.value).sort((a, b) => a.delta - b.delta);
    const written = [];
    try {
      for (const change of changes) {
        localStorage.setItem(change.name, change.value);
        written.push(change);
      }
    } catch {
      try {
        for (const { name, old } of written.reverse()) {
          if (old === null) localStorage.removeItem(name);
          else localStorage.setItem(name, old);
        }
      } catch {
        throw new Error('恢复中断且未能完整回滚。请检查存储权限，保留原备份并重新恢复。');
      }
      throw new Error('恢复失败，已保留本机记录。请检查浏览器存储空间。');
    }
    try {
      sessionStorage.setItem('eq.restored', '1');
    } catch { /* 提示信息写入失败不影响已完成的恢复。 */ }
    location.reload();
  }

  function requireCrypto() {
    if (!window.crypto?.subtle) throw new Error('浏览器缺少安全加密环境，请通过 HTTPS 或本机地址使用。');
  }

  function encode(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    }
    return btoa(binary);
  }

  function decode(value) {
    return Uint8Array.from(atob(value), c => c.charCodeAt(0));
  }

  function validSalt(salt) {
    return typeof salt === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(salt);
  }

  // 分开派生认证凭据、云端数据密钥与文件密钥。认证凭据本身不能用来解密记录。
  async function derive(password, purpose, salt) {
    requireCrypto();
    const length = Array.from(password).length;
    if (length < 10 || length > 128) throw new Error('密码长度应为 10–128 个字符。');
    if (purpose !== 'auth' && !validSalt(salt)) throw new Error('加密参数无效。');
    const utf8 = new TextEncoder();
    const secret = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
    const options = {
      name: 'PBKDF2', hash: 'SHA-256', iterations: 600000,
      salt: utf8.encode('EQCoach:' + purpose + ':v1:' + salt),
    };
    if (purpose === 'auth') return encode(new Uint8Array(await crypto.subtle.deriveBits(options, secret, 256)));
    return crypto.subtle.deriveKey(options, secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function seal(key, data) {
    const bytes = new TextEncoder().encode(JSON.stringify({ format, version, data }));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return 'EQ1.' + encode(iv) + '.' + encode(new Uint8Array(ciphertext));
  }

  async function open(key, payload, limit = serverLimit) {
    if (!text(payload) || payload.length > limit) throw new Error('加密记录无效或超出容量限制。');
    let content;
    try {
      const parts = payload.split('.');
      if (parts.length !== 3 || parts[0] !== 'EQ1' || parts[1].length !== 16) throw new Error();
      const iv = decode(parts[1]);
      if (iv.length !== 12) throw new Error();
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, decode(parts[2]));
      content = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error('解密失败，请检查密码和记录是否完整。本机记录未更改。');
    }
    if (content?.format !== format || content.version !== version) throw new Error('不支持此备份版本。');
    return validate(content.data);
  }

  async function exportBackup(password) {
    const data = read();
    const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
    const key = await derive(password, 'file', salt);
    const payload = await seal(key, data);
    const file = new Blob([JSON.stringify({ format, version, salt, payload })], { type: 'application/json' });
    if (file.size > fileLimit) throw new Error('加密备份超过 16 MiB，无法导出。');
    const link = element('a');
    link.download = 'eq-coach-' + new Date().toISOString().slice(0, 10) + '.json';
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    return '已请求下载加密备份，请妥善保管文件和密码。';
  }

  async function importBackup(password, file) {
    if (file.size > fileLimit) throw new Error('请选择 16 MiB 以内的 EQ Coach 加密备份。');
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      throw new Error('无法读取文件，请选择 EQ Coach 加密备份。');
    }
    if (backup?.format !== format || backup.version !== version) throw new Error('请选择兼容的 EQ Coach 加密备份。');
    const key = await derive(password, 'file', backup.salt);
    restore(await open(key, backup.payload, fileLimit));
  }

  return { labels, serverLimit, read, summary, restore, derive, seal, open, exportBackup, importBackup };
})();
