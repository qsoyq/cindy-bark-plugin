(() => {
  'use strict';

  const copy = {
    en: {
      hint: 'Copy the key between api.day.app/ and the next slash in the example shown in Bark.',
      note: 'Cindy stores your key securely. A test sends one real notification via api.day.app. Messages default to the Cindy group and active alerts.',
      empty: 'Not set', saved: 'Saved', enter: 'Paste the device key', replace: 'Enter a new key to replace the saved one',
      test: 'Send test', both: 'Save & send test', save: 'Save', clear: 'Remove', confirm: 'Confirm removal',
      loading: 'Reading settings…', sending: 'Sending test…', stored: 'Device key saved.', removed: 'Device key removed.',
      success: 'Bark accepted the test. Tap the notification to return to cindy-bark settings.',
      fallback: 'Bark accepted the test. No iOS link is available for this settings page, so the notification opens Cindy.',
      invalid: 'Enter only the device key, without the URL or spaces.',
      saveError: 'Could not save or remove the key. Check the plugin permissions and try again.',
      readError: 'Could not read the saved status. Reopen the plugin settings.',
      unavailable: 'Could not start cindy-bark. Make sure the plugin is enabled.',
      unknown: 'Delivery is uncertain. Check your iPhone before sending again.'
    },
    'zh-CN': {
      hint: '打开 Bark，复制推送示例中 api.day.app/ 与下一个斜杠之间的密钥。',
      note: '密钥由 Cindy 加密保存。测试会通过 api.day.app 发送一条真实通知。默认分组为 Cindy，提醒级别为 active。',
      empty: '未配置', saved: '已保存', enter: '粘贴设备密钥', replace: '输入新密钥可替换已保存的密钥',
      test: '发送测试通知', both: '保存并测试', save: '保存', clear: '移除', confirm: '确认移除',
      loading: '正在读取配置…', sending: '正在发送测试通知…', stored: '已保存设备密钥。', removed: '已移除设备密钥。',
      success: 'Bark 已受理测试通知，轻点通知即可返回 cindy-bark 设置页。',
      fallback: 'Bark 已受理测试通知。此设置页暂无 iOS 深链，轻点通知会打开 Cindy。',
      invalid: '请只填写设备密钥，不要包含网址或空格。',
      saveError: '无法保存或移除密钥，请检查插件权限后重试。',
      readError: '无法读取密钥保存状态，请重新打开插件设置。',
      unavailable: '无法启动 cindy-bark，请确认插件已启用。',
      unknown: '暂时无法确认发送结果，请先查看 iPhone，避免重复推送。'
    }
  };

  const byId = (id) => document.getElementById(id);
  const token = byId('token');
  const test = byId('test');
  const save = byId('save');
  const clear = byId('clear');
  const state = byId('state');
  const result = byId('result');
  let t = copy.en;
  let saved = false;
  let busy = true;
  let confirming = false;
  let resetTimer;

  function show(text, kind = '') {
    result.className = kind;
    result.textContent = text;
  }

  function render() {
    const editing = token.value.length > 0;
    token.disabled = busy;
    token.placeholder = saved ? t.replace : t.enter;
    state.className = saved ? 'saved' : '';
    state.textContent = saved ? t.saved : t.empty;
    save.textContent = t.save;
    save.disabled = busy || !editing;
    clear.textContent = confirming ? t.confirm : t.clear;
    clear.hidden = !saved || editing;
    clear.disabled = busy;
    test.disabled = busy || (!editing && !saved);
    test.textContent = editing || !saved ? t.both : t.test;
  }

  async function init() {
    try {
      const { context } = await (await fetch('/app-context')).json();
      const locale = context.uiLocale ?? context.locale;
      if (locale === 'zh-CN') {
        t = copy[locale];
        document.documentElement.lang = locale;
      }
    } catch { /* English fallback */ }
    byId('hint').textContent = t.hint;
    byId('note').textContent = t.note;
    show(t.loading);
    try {
      const response = await fetch('/secrets');
      if (!response.ok) throw new Error();
      const entry = (await response.json()).find((item) => item.key === 'bark_token');
      if (!entry) throw new Error();
      saved = entry.saved;
      busy = false;
      show('');
    } catch {
      show(t.readError, 'error');
    }
    render();
  }

  async function sendTest() {
    const response = await fetch('/wake');
    if (!response.ok || ['off', 'fused'].includes((await response.json()).state)) {
      throw new Error();
    }
    const channel = new BroadcastChannel('cindy-bark.settings');
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      let sent = false;
      const probe = () => channel.postMessage({ type: 'probe', id });
      const interval = setInterval(probe, 300);
      let timer = setTimeout(() => finish(t.unavailable), 7000);
      function finish(error, opensSettings = false) {
        clearInterval(interval);
        clearTimeout(timer);
        channel.close();
        resolve({ error, opensSettings });
      }
      channel.onmessage = ({ data }) => {
        if (data?.id !== id) return;
        if (data.type === 'ready' && !sent) {
          sent = true;
          clearInterval(interval);
          clearTimeout(timer);
          timer = setTimeout(() => finish(t.unknown), 25000);
          // Only iOS App Links declared by this page are candidates. Never
          // forward its private WebView location or a desktop-only URL.
          const settingsLinks = Array.from(
            document.head.querySelectorAll('meta[property="al:ios:url"], meta[property="al:iphone:url"]'),
            (tag) => tag.content
          ).filter((link) => /^cindy(cn)?:\/\/plugins\/cindy-bark$/.test(link));
          channel.postMessage({ type: 'test', id, settingsLinks });
        } else if (data.type === 'result' && sent) {
          finish(data.ok ? null : data.message || t.unknown, data.opensSettings === true);
        }
      };
      probe();
    });
  }

  async function act(action) {
    if (busy) return;
    confirming = false;
    clearTimeout(resetTimer);
    if (action !== 'clear' && (token.value || !saved) &&
        (!token.value.trim() || /[\s/?#]/.test(token.value.trim()))) {
      show(t.invalid, 'error');
      token.focus();
      return;
    }
    busy = true;
    render();
    try {
      if (action === 'clear' || token.value) {
        const clearing = action === 'clear';
        const pending = fetch('/secrets/bark_token', clearing
          ? { method: 'DELETE' }
          : { method: 'PUT', body: JSON.stringify({ value: token.value.trim() }) });
        token.value = '';
        if (!(await pending).ok) throw new Error();
        saved = !clearing;
        render();
        show(clearing ? t.removed : t.stored, 'success');
      }
      if (action === 'test') {
        show(t.sending);
        const { error, opensSettings } = await sendTest().catch(() => ({ error: t.unavailable }));
        show(error || (opensSettings ? t.success : t.fallback), error ? 'error' : 'success');
      }
    } catch {
      show(t.saveError, 'error');
    } finally {
      busy = false;
      render();
    }
  }

  token.addEventListener('input', () => {
    confirming = false;
    show('');
    render();
  });
  byId('settings').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!save.disabled) act('save');
  });
  test.addEventListener('click', () => act('test'));
  clear.addEventListener('click', () => {
    if (confirming) return act('clear');
    confirming = true;
    render();
    resetTimer = setTimeout(() => { confirming = false; render(); }, 5000);
  });
  init();
})();
