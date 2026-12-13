(() => {
  'use strict';

  const copy = {
    en: {
      alertsTitle: 'Automatic notifications',
      alertsHint: 'Changes save automatically. Bark receives the notification and a link with the task ID.',
      includeSummary: ['Include message summaries in notifications', 'Send up to 120 characters from the current AI reply or alert to Bark. This may appear on your lock screen. Turn off for generic notifications.'],
      alertsReadError: 'Could not load preferences. Reopen settings.',
      alertsSaveError: 'Could not save. Please try again.',
      saving: 'Saving…',
      waitGroup: 'Needs your input', resultsGroup: 'Task results', aiGroup: 'Proactive alerts',
      permission: ['Approve an action', 'A task needs your permission.'],
      plan_review: ['Review a plan', 'Confirm a plan before work continues.'],
      ask_user_question: ['Answer a question', 'Cindy needs a choice or more information.'],
      plugin_setup: ['Set up a plugin', 'Finish signing in or configuring a plugin.'],
      input_handoff: ['Take over', 'Complete a manual step such as verification.'],
      error: ['Task errors', 'A task failed and needs attention.'],
      completed: ['Task completion', 'Each time a turn finishes normally.'],
      important: ['Important AI alerts', 'When AI reports a risk or blocker that needs your attention.'],
      delay: 'Remind me after', delays: ['Immediately', '15 seconds', '30 seconds', '1 minute', '3 minutes'],
      delayHint: 'Skip the reminder if you respond in time.',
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
      alertsTitle: '自动通知',
      alertsHint: '修改后自动保存。Bark 会收到提醒和含任务 ID 的链接。',
      includeSummary: ['通知包含消息摘要', '从本轮 AI 回复或重要提醒中提取最多 120 字，发往 Bark，可能在锁屏显示。关闭后自动通知只显示固定文案。'],
      alertsReadError: '读取失败，请重新打开设置。',
      alertsSaveError: '保存失败，请重试。',
      saving: '正在保存…',
      waitGroup: '需要我处理', resultsGroup: '任务结果', aiGroup: '主动提醒',
      permission: ['操作授权', '有操作需要你批准。'],
      plan_review: ['计划确认', '执行计划等待你确认。'],
      ask_user_question: ['等待回答', 'Cindy 需要你选择或补充信息。'],
      plugin_setup: ['插件配置', '需要你完成插件登录、授权或配置。'],
      input_handoff: ['人工接管', '需要你亲自操作，例如完成验证。'],
      error: ['任务异常', '任务出错并需要你关注。'],
      completed: ['任务完成', '每轮任务正常结束时提醒。'],
      important: ['AI 重要提醒', 'AI 主动报告需要你关注的风险或阻塞。'],
      delay: '等待多久后提醒', delays: ['立即', '15 秒', '30 秒', '1 分钟', '3 分钟'],
      delayHint: '等待期间已处理的事项不再提醒。',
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

  function cancelReminders(kind) {
    const channel = new BroadcastChannel('cindy-bark.settings');
    channel.postMessage({ type: 'cancel-reminders', kind });
    channel.close();
  }

  async function readConfig() {
    const response = await fetch('/kv');
    if (!response.ok) throw new Error();
    const cfg = await response.json();
    for (const value of [cfg, cfg?.alerts]) {
      if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))) throw new Error();
    }
    return cfg;
  }

  async function initAlerts() {
    const fields = byId('alerts');
    const status = byId('alerts-status');
    byId('alerts-title').textContent = t.alertsTitle;
    byId('alerts-hint').textContent = t.alertsHint;
    const seconds = [0, 15, 30, 60, 180];
    const groups = [
      [null, ['includeSummary']],
      [t.waitGroup, ['permission', 'plan_review', 'ask_user_question', 'plugin_setup', 'input_handoff', 'delaySeconds']],
      [t.resultsGroup, ['error', 'completed']],
      [t.aiGroup, ['important']]
    ];
    let alerts;
    try {
      alerts = (await readConfig()).alerts ?? {};
    } catch {
      status.textContent = t.alertsReadError;
      status.className = 'error';
      return;
    }
    for (const [title, keys] of groups) {
      if (title) {
        const heading = document.createElement('h3');
        heading.textContent = title;
        fields.append(heading);
      }
      for (const key of keys) {
        const delay = key === 'delaySeconds';
        const [label, help] = delay ? [t.delay, t.delayHint] : t[key];
        const row = document.createElement('label');
        const description = document.createElement('span');
        const hint = document.createElement('small');
        hint.textContent = help;
        description.append(label, hint);
        const control = document.createElement(delay ? 'select' : 'input');
        control.name = key;
        control.setAttribute('aria-label', label);
        if (delay) {
          seconds.forEach((value, i) => control.add(new Option(t.delays[i], value)));
          control.value = seconds.includes(alerts[key]) ? alerts[key] : 15;
        } else {
          control.type = 'checkbox';
          control.setAttribute('role', 'switch');
          control.checked = Object.hasOwn(alerts, key) ? alerts[key] === true : key !== 'completed';
        }
        row.append(description, control);
        fields.append(row);
      }
    }
    fields.disabled = false;
    fields.addEventListener('change', async ({ target }) => {
      const key = target.name;
      const delay = key === 'delaySeconds';
      const value = delay ? Number(target.value) : target.checked;
      fields.disabled = true;
      status.className = '';
      status.textContent = t.saving;
      try {
        // PUT replaces the whole object. Preserve unrelated settings.
        const cfg = await readConfig();
        const next = { ...cfg.alerts, [key]: value };
        const response = await fetch('/kv', { method: 'PUT', body: JSON.stringify({ ...cfg, alerts: next }) });
        if (!response.ok) throw new Error();
        alerts = next;
        if (value === false) cancelReminders(key);
        status.textContent = t.saved;
      } catch {
        if (delay) target.value = seconds.includes(alerts[key]) ? alerts[key] : 15;
        else target.checked = !value;
        status.className = 'error';
        status.textContent = t.alertsSaveError;
      } finally {
        fields.disabled = false;
      }
    });
  }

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
    void initAlerts();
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
        cancelReminders();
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
