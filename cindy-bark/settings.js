/* global BarkHistory */
(() => {
  'use strict';

  const PAGE_SIZE = 50;
  const DAY_MS = 24 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;

  const copy = {
    en: {
      tabConfig: 'Settings',
      tabHistory: 'History',
      connSaved: 'Saved · api.day.app',
      connEmpty: 'Not set',
      viewInHistory: 'View in History →',
      schemeTitle: 'Notification link',
      schemeHint: 'Changes save automatically. Choose which Cindy iOS edition opens when you tap a notification.',
      schemeCnName: 'China',
      schemeDefaultPill: 'Default',
      schemeGlobalName: 'Global',
      schemePreviewTask: 'Task alert',
      schemePreviewTest: 'Test push',
      schemeFootnote: 'Used for automatic alerts, AI alerts, test pushes, and manual pushes opening Cindy (including Cindy links).',
      alertsTitle: 'Automatic notifications',
      alertsHint: 'Changes save automatically. Bark receives the alert and task link, including the device ID if present.',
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
      important: ['Important AI alerts', 'When AI reports a blocker or build/service failure needing attention.'],
      risk: ['AI risk alerts', 'When AI flags verified data, security, destructive or release risks.'],
      riskTimeSensitive: ['Time-sensitive risk alerts', 'Send AI risk alerts with timeSensitive priority to break through Focus modes.'],
      delay: 'Remind me after', delays: ['Immediately', '15 seconds', '30 seconds', '1 minute', '3 minutes'],
      delayHint: 'Skip the reminder if you respond in time.',
      hint: 'Copy the key between api.day.app/ and the next slash in the example shown in Bark.',
      note: 'Cindy stores your key securely. A test sends one real notification via api.day.app. Messages default to the Cindy group and active alerts.',
      empty: 'Not set', saved: 'Saved', enter: 'Paste the device key', replace: 'Enter a new key to replace the saved one',
      test: 'Send test', both: 'Save & send test', save: 'Save', clear: 'Remove', confirm: 'Confirm removal',
      loading: 'Reading settings…', sending: 'Sending test…', stored: 'Device key saved.', removed: 'Device key removed.',
      success: 'Bark accepted the test. Tap the notification to return to bark-push settings.',
      fallback: (scheme) => `Bark accepted the test. No iOS link is available for this settings page, so the notification opens Cindy via ${scheme}://.`,
      invalid: 'Enter only the device key, without the URL or spaces.',
      saveError: 'Could not save or remove the key. Check the plugin permissions and try again.',
      readError: 'Could not read the saved status. Reopen the plugin settings.',
      unavailable: 'Could not start bark-push. Make sure the plugin is enabled.',
      unknown: 'Delivery is uncertain. Check your iPhone before sending again.',

      // History copy
      capText: (n, max) => `${n.toLocaleString()} / ${max.toLocaleString()} local logs`,
      debugSkip: 'Debug: log skipped',
      debugSkipTitle: 'Record skipped alerts (disabled switch, handled in delay, 60s duplicate) for troubleshooting.',
      mAll: 'All', mDelivered: 'Delivered', mFailed: 'Failed', mUnknown: 'Uncertain', mSkipped: 'Skipped', mSkipSub: 'Debug',
      searchPlaceholder: 'Search title, body, group, project, chat…',
      srcPrefix: 'Source', grpPrefix: 'Group', prjPrefix: 'Project', sesPrefix: 'Chat', timePrefix: 'Time',
      all: 'All', noProject: 'No project / General', noSession: 'No chat (Test)',
      srcAuto: 'Auto alerts', srcRisk: 'Risk alerts', srcAi: 'AI alerts', srcManual: 'Manual', srcTest: 'Test push',
      timeToday: 'Today', time3d: 'Last 3 days', time7d: 'Last 7 days', time30d: 'Last 30 days', timeCustom: 'Custom range…',
      dtFrom: 'From', dtTo: 'To', preset1h: '1h', preset6h: '6h', preset24h: '24h',
      dtRangeErr: 'Start time must be earlier than end time.',
      cleanup: 'Clean up', cleanupNote: 'Deletes local logs only. Notifications on iPhone are untouched.',
      cleanSkipped: 'Clear skipped debug logs', cleanOlder7d: 'Clear older than 7 days',
      cleanFailed: 'Clear failed & uncertain', cleanFiltered: 'Clear matching results', cleanAll: 'Clear all local logs',
      confirmTitle: (n) => `Delete ${n.toLocaleString()} local log${n === 1 ? '' : 's'}?`,
      cancel: 'Cancel', confirmDelete: 'Confirm', resetFilters: 'Reset',
      matchedCount: (shown, total) => `${shown.toLocaleString()} / ${total.toLocaleString()}`,
      today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier',
      footerPrivacy: 'Local only · No device key · Up to 1,000 logs',
      footerShowing: (shown, matched, ms) => `${shown} / ${matched.toLocaleString()} · ${ms}ms`,
      loadMore: (rem) => `Load more (${rem.toLocaleString()} left)`,
      iosPreview: 'iPhone lock screen preview',
      iosPreviewFailed: 'Not delivered to iPhone (rejected)',
      iosPreviewUnknown: 'Outcome uncertain (check iPhone first)',
      iosPreviewSkipped: 'No network request sent (skipped locally)',
      diagSource: 'Trigger source', diagReceipt: 'Receipt / Skip reason', diagTime: 'Timestamp',
      diagGroup: 'Bark group', diagProject: 'Project', diagSession: 'Conversation',
      diagTarget: 'Tap target', diagParams: 'Bark fields',
      clickFilterTip: 'click to filter', copy: 'Copy',
      copyJson: 'Copy diagnostic JSON', copyBody: 'Copy text', deleteOne: 'Delete',
      fixToken: 'Check token →', goAlertSwitch: 'Open switches →',
      undo: 'Undo', deletedOne: 'Deleted 1 record', restored: 'Restored',
      cleanedMany: (n) => `Cleared ${n.toLocaleString()} record${n === 1 ? '' : 's'}`,
      copiedJson: 'Copied sanitized diagnostic JSON (no token)',
      copiedText: 'Copied notification text', copiedTarget: 'Copied target link',
      historyReadError: 'Could not read local notification history.',
      historyWriteError: 'Could not update local history.',
      skipOnToast: 'Logging skipped alerts for troubleshooting',
      skipOffToast: 'Stopped logging skipped alerts',
      emptyAllTitle: 'No local notification logs yet',
      emptyAllDesc: 'Automatic alerts, risk alerts, manual pushes and test notifications will be logged locally here.',
      emptyAllCta: 'Go to Settings',
      emptyFilterTitle: 'No matching notifications',
      emptyFilterDesc: 'Try loosening status, group, project, conversation, time or search keywords.',
      emptyFilterCta: 'Reset filters',
      fallbackChip: 'Fallback',
      levelLabels: { active: 'Active', passive: 'Passive', timeSensitive: 'Time Sensitive', critical: 'Critical' },
      sourceLabels: { auto: 'Auto', risk: 'Risk alert', ai_alert: 'AI alert', manual: 'Manual', test: 'Test' },
      kindLabels: {
        permission: 'Approval', plan_review: 'Plan review', ask_user_question: 'Question',
        plugin_setup: 'Plugin setup', input_handoff: 'Take over', error: 'Task error',
        completed: 'Completed', important: 'Important', risk: 'Risk'
      },
      skipShort: {
        disabled: 'Switch off', cancelled_in_delay: 'Handled in wait', duplicate: '60s dedup',
        not_configured: 'No token', no_session: 'No session', stale: 'Stale', settings_unavailable: 'Read error'
      },
      skipExplain: {
        disabled: 'This alert switch is turned off, so no push was sent.',
        cancelled_in_delay: 'You responded or the task resumed before the wait delay elapsed.',
        duplicate: 'Identical AI alert summary in the same conversation was deduplicated within 60s.',
        not_configured: 'No Bark Device Token saved.',
        no_session: 'Missing valid session_id for this proactive alert.',
        stale: 'The alert expired past the 60s freshness window.',
        settings_unavailable: 'Could not verify alert preferences or token state.'
      },
      fallbackTitle: 'Generic fallback copy',
      fallbackReasons: {
        filtered: 'Reply matched safety filter (path, URL or possible credential). Used generic fallback copy.',
        disabled: 'Message summaries are turned off. Used generic fallback copy.',
        empty: 'No extractable assistant text available. Used generic fallback copy.'
      },
      targetActionOverride: (action) => `No conversation link (overridden by action=${action})`,
      actionOverrideTitle: 'Default conversation link skipped',
      actionOverrideDesc: (action) => `action=${action} was passed without a url, so no Cindy conversation link was attached. Omit action to return to the conversation.`
    },
    'zh-CN': {
      tabConfig: '推送配置',
      tabHistory: '发送记录',
      connSaved: '已保存 · api.day.app',
      connEmpty: '未配置',
      viewInHistory: '在记录中查看 →',
      schemeTitle: '通知跳转',
      schemeHint: '修改后自动保存。决定轻点 Bark 通知时唤起哪个地区的 Cindy iOS 客户端。',
      schemeCnName: '国区',
      schemeDefaultPill: '默认',
      schemeGlobalName: '海外区',
      schemePreviewTask: '任务通知',
      schemePreviewTest: '测试通知',
      schemeFootnote: '适用于自动通知、AI 主动提醒、测试通知，以及返回 Cindy 或传入 Cindy 链接的手动推送。',
      alertsTitle: '自动通知',
      alertsHint: '修改后自动保存。Bark 会收到提醒和任务链接，链接中可能包含设备 ID。',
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
      important: ['AI 重要提醒', 'AI 主动报告需要你关注的构建失败、服务故障或阻塞。'],
      risk: ['AI 风险提示', 'AI 识别到高危数据、安全、破坏性操作或发布风险时单独提醒。'],
      riskTimeSensitive: ['风险提示时效送达', '以 timeSensitive 级别发送风险提示，可在专注模式下优先提醒。'],
      delay: '等待多久后提醒', delays: ['立即', '15 秒', '30 秒', '1 分钟', '3 分钟'],
      delayHint: '等待期间已处理的事项不再提醒。',
      hint: '打开 Bark，复制推送示例中 api.day.app/ 与下一个斜杠之间的密钥。',
      note: '密钥由 Cindy 加密保存。测试会通过 api.day.app 发送一条真实通知。默认分组为 Cindy，提醒级别为 active。',
      empty: '未配置', saved: '已保存', enter: '粘贴设备密钥', replace: '输入新密钥可替换已保存的密钥',
      test: '发送测试通知', both: '保存并测试', save: '保存', clear: '移除', confirm: '确认移除',
      loading: '正在读取配置…', sending: '正在发送测试通知…', stored: '已保存设备密钥。', removed: '已移除设备密钥。',
      success: 'Bark 已受理测试通知，轻点通知即可返回 bark-push 设置页。',
      fallback: (scheme) => `Bark 已受理测试通知。此设置页暂无 iOS 深链，轻点通知会通过 ${scheme}:// 打开 Cindy。`,
      invalid: '请只填写设备密钥，不要包含网址或空格。',
      saveError: '无法保存或移除密钥，请检查插件权限后重试。',
      readError: '无法读取密钥保存状态，请重新打开插件设置。',
      unavailable: '无法启动 bark-push，请确认插件已启用。',
      unknown: '暂时无法确认发送结果，请先查看 iPhone，避免重复推送。',

      capText: (n, max) => `本机已存 ${n.toLocaleString()} / ${max.toLocaleString()} 条`,
      debugSkip: '调试：记录已跳过',
      debugSkipTitle: '开启后同步记录开关关闭、等待期取消、60s 去重等跳过事件，方便排查为何未收到通知。',
      mAll: '全部', mDelivered: '已送达', mFailed: '失败', mUnknown: '未知', mSkipped: '已跳过', mSkipSub: '调试',
      searchPlaceholder: '搜索标题、正文、分组、项目或对话…',
      srcPrefix: '来源', grpPrefix: '分组', prjPrefix: '项目', sesPrefix: '对话', timePrefix: '时间',
      all: '全部', noProject: '无项目 / 通用对话', noSession: '无关联对话 (测试)',
      srcAuto: '自动提醒', srcRisk: '风险提示', srcAi: 'AI 主动提醒', srcManual: '手动发送', srcTest: '测试通知',
      timeToday: '今天', time3d: '近 3 天', time7d: '近 7 天', time30d: '近 30 天', timeCustom: '自定义范围…',
      dtFrom: '从', dtTo: '至', preset1h: '近 1 小时', preset6h: '近 6 小时', preset24h: '近 24 小时',
      dtRangeErr: '开始时间晚于结束时间，请调整范围。',
      cleanup: '清理', cleanupNote: '仅清理本机记录，不影响 iPhone 已收到通知',
      cleanSkipped: '清理已跳过调试记录', cleanOlder7d: '清理 7 天前记录',
      cleanFailed: '清理失败与未知记录', cleanFiltered: '清理当前筛选结果', cleanAll: '清空全部本机记录',
      confirmTitle: (n) => `确认删除这 ${n.toLocaleString()} 条本机记录？`,
      cancel: '取消', confirmDelete: '确认清理', resetFilters: '重置',
      matchedCount: (shown, total) => `命中 ${shown.toLocaleString()} / ${total.toLocaleString()} 条`,
      today: '今天', yesterday: '昨天', earlier: '更早',
      footerPrivacy: '仅存本机 · 不含设备密钥 · 最多保留 1,000 条',
      footerShowing: (shown, matched, ms) => `渲染 ${shown} / 命中 ${matched.toLocaleString()} · ${ms}ms`,
      loadMore: (rem) => `加载更多 (剩余 ${rem.toLocaleString()} 条)`,
      iosPreview: 'iPhone 锁屏通知预览',
      iosPreviewFailed: '未送达至 iPhone (请求未受理)',
      iosPreviewUnknown: '状态未知 (请先确认 iPhone)',
      iosPreviewSkipped: '未发起网络请求 (已在本地规则层跳过)',
      diagSource: '触发来源', diagReceipt: '投递回执 / 跳过原因', diagTime: '记录时间',
      diagGroup: 'Bark 分组', diagProject: '所属项目', diagSession: '所属对话',
      diagTarget: '跳转目标', diagParams: 'Bark 参数',
      clickFilterTip: '点击筛选', copy: '复制',
      copyJson: '复制排查 JSON', copyBody: '复制正文', deleteOne: '删除此条',
      fixToken: '去核对密钥 →', goAlertSwitch: '去调整开关 →',
      undo: '撤销', deletedOne: '已删除 1 条记录', restored: '已恢复记录',
      cleanedMany: (n) => `已清理 ${n.toLocaleString()} 条记录`,
      copiedJson: '已复制脱敏排查 JSON (不含设备密钥)',
      copiedText: '已复制通知正文', copiedTarget: '已复制跳转链接',
      historyReadError: '无法读取本机通知记录，请重新打开设置。',
      historyWriteError: '更新本机通知记录失败，请重试。',
      skipOnToast: '已开启「记录已跳过」，后续跳过事件将记入本机日志',
      skipOffToast: '已关闭「记录已跳过」',
      emptyAllTitle: '还没有本机通知记录',
      emptyAllDesc: '触发自动提醒、风险提示、手动推送或测试通知后会记录在这里，仅存本机。',
      emptyAllCta: '前往推送配置',
      emptyFilterTitle: '没有符合条件的记录',
      emptyFilterDesc: '试试放宽状态、分组、项目、对话、时间或搜索关键词。',
      emptyFilterCta: '重置全部筛选',
      fallbackChip: '固定文案',
      levelLabels: { active: '默认', passive: '静默', timeSensitive: '时效性', critical: '紧急警告' },
      sourceLabels: { auto: '自动提醒', risk: '风险提示', ai_alert: 'AI 主动', manual: '手动发送', test: '测试通知' },
      kindLabels: {
        permission: '操作授权', plan_review: '计划确认', ask_user_question: '等待回答',
        plugin_setup: '插件配置', input_handoff: '人工接管', error: '任务异常',
        completed: '任务完成', important: '重要提醒', risk: '风险提示'
      },
      skipShort: {
        disabled: '开关关闭', cancelled_in_delay: '等待期取消', duplicate: '60s 去重',
        not_configured: '未配密钥', no_session: '无有效会话', stale: '已过期', settings_unavailable: '配置不可用'
      },
      skipExplain: {
        disabled: '对应的提醒开关当前处于关闭状态，未向 api.day.app 发起推送。',
        cancelled_in_delay: '在等待延迟期内你已回到对话处理或任务恢复运行，按规则自动取消。',
        duplicate: '60 秒内同一对话已发过相同摘要的主动提醒，按防抖规则跳过。',
        not_configured: '未检测到已保存的 Bark Device Token，自动提醒已跳过。',
        no_session: '缺少有效 session_id，已跳过本次主动提醒。',
        stale: '触发已超过 60 秒时效窗口，自动跳过避免延迟误报。',
        settings_unavailable: '读取偏好或密钥状态失败，按安全策略跳过。'
      },
      fallbackTitle: '固定文案回退',
      fallbackReasons: {
        filtered: '正文触发安全规则 (含路径、链接或疑似凭据)，已自动回退为固定文案。',
        disabled: '「通知包含消息摘要」已关闭，按偏好使用固定文案。',
        empty: '本轮暂无可摘取的文本回复，使用固定文案。'
      },
      targetActionOverride: (action) => `无对话链接（已由 action=${action} 覆盖）`,
      actionOverrideTitle: '未附带默认对话链接',
      actionOverrideDesc: (action) => `调用时传入了 action=${action} 且未指定 url，因此未注入 Cindy 对话链接。省略 action 即可默认返回对话。`
    }
  };

  const byId = (id) => document.getElementById(id);
  const token = byId('token');
  const test = byId('test');
  const save = byId('save');
  const clear = byId('clear');
  const stateEl = byId('state');
  const result = byId('result');
  const resultWrap = byId('result-wrap');
  const jumpHistory = byId('jump-history');
  const connPill = byId('conn-pill');
  const connLabel = byId('conn-label');

  let t = copy.en;
  let saved = false;
  let busy = true;
  let confirming = false;
  let resetTimer;
  let toastTimer;
  let cleanupResetTimer;
  let activeTab = 'config';

  const hist = {
    records: [],
    filtered: [],
    recordSkipped: false,
    status: 'all',
    source: 'all',
    group: 'all',
    project: 'all',
    session: 'all',
    time: 'all',
    customFrom: '',
    customTo: '',
    query: '',
    pageLimit: PAGE_SIZE,
    expandedId: null,
    cleanupOpen: false,
    pendingCleanupKey: null,
    lastDeleted: null,
    lastFilterMs: '0.1',
    rangeInvalid: false
  };

  const pageId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'page-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  function postSettingsMessage(msg) {
    try {
      const ch = new BroadcastChannel('bark-push.settings');
      ch.postMessage({ ...msg, originId: pageId });
      ch.close();
    } catch { /* Ignore */ }
  }

  function cancelReminders(kind) {
    postSettingsMessage({ type: 'cancel-reminders', kind });
  }

  async function readConfig(signal) {
    const response = await fetch('/kv', signal ? { signal } : undefined);
    if (!response.ok) throw new Error();
    const cfg = await response.json();
    for (const value of [cfg, cfg?.alerts, cfg?.history]) {
      if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))) throw new Error();
    }
    return cfg;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function toLocalInputValue(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatRowTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `${hm}:${pad2(d.getSeconds())}`;
    const yest = new Date(now.getTime() - DAY_MS);
    if (d.toDateString() === yest.toDateString()) return `${t.yesterday} ${hm}`;
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`;
  }

  function formatExactTime(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function dateBucketLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return t.today;
    const yest = new Date(now.getTime() - DAY_MS);
    if (d.toDateString() === yest.toDateString()) return t.yesterday;
    return t.earlier;
  }

  function formatSourceLabel(rec) {
    const base = t.sourceLabels[rec.source] || rec.source;
    if (rec.alertKind && t.kindLabels[rec.alertKind] && rec.alertKind !== rec.source) {
      return `${base} · ${t.kindLabels[rec.alertKind]}`;
    }
    return base;
  }

  function formatReceiptShort(rec) {
    if (rec.status === 'delivered') return `200 · ${rec.latencyMs ?? 0}ms`;
    if (rec.status === 'failed') return rec.httpStatus ? `HTTP ${rec.httpStatus}` : (rec.errorCode === 'INVALID_FIELD' ? 'INVALID' : 'FAILED');
    if (rec.status === 'skipped') return t.skipShort[rec.skipReason] || 'SKIPPED';
    return rec.latencyMs && rec.latencyMs >= 1000 ? `${(rec.latencyMs / 1000).toFixed(1)}s` : 'UNKNOWN';
  }

  function hasActiveFilters() {
    return hist.status !== 'all' ||
      hist.source !== 'all' ||
      hist.group !== 'all' ||
      hist.project !== 'all' ||
      hist.session !== 'all' ||
      hist.time !== 'all' ||
      hist.query.trim().length > 0;
  }

  function showToast(msg, { undo = false } = {}) {
    clearTimeout(toastTimer);
    byId('toast-msg').textContent = msg;
    const undoBtn = byId('toast-undo');
    undoBtn.hidden = !undo;
    undoBtn.textContent = t.undo;
    byId('toast').classList.add('visible');
    toastTimer = setTimeout(() => byId('toast').classList.remove('visible'), undo ? 4600 : 2400);
  }

  function switchTab(next) {
    activeTab = next;
    setCleanupOpen(false);
    const isHist = next === 'history';
    byId('tab-config').setAttribute('aria-selected', String(!isHist));
    byId('tab-history').setAttribute('aria-selected', String(isHist));
    byId('panel-config').hidden = isHist;
    byId('panel-history').hidden = !isHist;
    if (isHist) renderHistory();
  }

  function setCleanupOpen(open) {
    hist.cleanupOpen = open;
    if (!open) {
      hist.pendingCleanupKey = null;
      clearTimeout(cleanupResetTimer);
    }
    byId('cleanup-trigger').setAttribute('aria-expanded', String(open));
    byId('cleanup-popover').hidden = !open;
    if (open) renderCleanupMenu();
  }

  function showHistoryError(msg) {
    const el = byId('history-error');
    el.hidden = !msg;
    el.textContent = msg || '';
  }

  function applyStaticCopy() {
    byId('tab-config').textContent = t.tabConfig;
    byId('tab-history-label').textContent = t.tabHistory;
    byId('hint').textContent = t.hint;
    byId('note').textContent = t.note;
    byId('scheme-title').textContent = t.schemeTitle;
    byId('scheme-hint').textContent = t.schemeHint;
    byId('scheme-cn-name').textContent = t.schemeCnName;
    byId('scheme-default-pill').textContent = t.schemeDefaultPill;
    byId('scheme-global-name').textContent = t.schemeGlobalName;
    byId('scheme-preview-task-lbl').textContent = t.schemePreviewTask;
    byId('scheme-preview-test-lbl').textContent = t.schemePreviewTest;
    byId('scheme-footnote').textContent = t.schemeFootnote;
    const cnRadio = document.querySelector('#scheme-fieldset input[value="cindycn"]');
    const globalRadio = document.querySelector('#scheme-fieldset input[value="cindy"]');
    if (cnRadio) cnRadio.setAttribute('aria-label', `${t.schemeCnName} (cindycn://)`);
    if (globalRadio) globalRadio.setAttribute('aria-label', `${t.schemeGlobalName} (cindy://)`);
    jumpHistory.textContent = t.viewInHistory;
    byId('debug-skip-text').textContent = t.debugSkip;
    byId('debug-skip-label').title = t.debugSkipTitle;
    byId('m-all-lbl').textContent = t.mAll;
    byId('m-del-lbl').textContent = t.mDelivered;
    byId('m-fail-lbl').textContent = t.mFailed;
    byId('m-unk-lbl').textContent = t.mUnknown;
    byId('m-skip-lbl').textContent = t.mSkipped;
    byId('m-skip-sub').textContent = t.mSkipSub;
    byId('search-input').placeholder = t.searchPlaceholder;
    byId('cleanup-label').textContent = t.cleanup;
    byId('cleanup-note').textContent = t.cleanupNote;
    byId('dt-from-lbl').textContent = t.dtFrom;
    byId('dt-to-lbl').textContent = t.dtTo;
    byId('dt-preset-1h').textContent = t.preset1h;
    byId('dt-preset-6h').textContent = t.preset6h;
    byId('dt-preset-24h').textContent = t.preset24h;
    byId('reset-filters-btn').textContent = t.resetFilters;
    byId('footer-privacy').textContent = t.footerPrivacy;
  }

  function renderMetricsAndFacets() {
    const { counts, groups, projects, sessions, sessionLabels } = BarkHistory.computeFacets(hist.records, hist.project);
    const total = counts.total;
    const attempted = counts.delivered + counts.failed + counts.unknown;
    const rate = attempted > 0 ? `${((counts.delivered / attempted) * 100).toFixed(1)}%` : '';
    const showSkip = hist.recordSkipped || counts.skipped > 0;

    byId('tab-count').textContent = total.toLocaleString();
    byId('tab-alert-dot').hidden = (counts.failed + counts.unknown) === 0;

    byId('cap-text').textContent = t.capText(total, BarkHistory.MAX_RECORDS);
    const pct = Math.min(100, Math.max(total > 0 ? 2 : 0, (total / BarkHistory.MAX_RECORDS) * 100));
    const fill = byId('cap-fill');
    fill.style.width = `${pct}%`;
    fill.classList.toggle('warn', pct >= 85);

    byId('toggle-record-skipped').checked = hist.recordSkipped;
    byId('debug-skip-label').classList.toggle('active', hist.recordSkipped);

    const strip = byId('metrics-strip');
    strip.classList.toggle('has-skip', showSkip);
    byId('metric-skip-cell').hidden = !showSkip;
    if (!showSkip && hist.status === 'skipped') hist.status = 'all';

    byId('m-all').textContent = total.toLocaleString();
    byId('m-delivered').textContent = counts.delivered.toLocaleString();
    byId('m-rate').textContent = rate;
    const failEl = byId('m-failed');
    failEl.textContent = counts.failed.toLocaleString();
    failEl.classList.toggle('has-err', counts.failed > 0);
    const unkEl = byId('m-unknown');
    unkEl.textContent = counts.unknown.toLocaleString();
    unkEl.classList.toggle('has-warn', counts.unknown > 0);
    const skipEl = byId('m-skipped');
    skipEl.textContent = counts.skipped.toLocaleString();
    skipEl.classList.toggle('has-skip', counts.skipped > 0);

    strip.querySelectorAll('.metric-cell').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.status === hist.status));
    });
    byId('cleanup-trigger').disabled = total === 0;

    // Source select
    const srcEl = byId('source-filter');
    srcEl.innerHTML = `
      <option value="all">${escapeHtml(t.srcPrefix)}: ${escapeHtml(t.all)}</option>
      <option value="auto">${escapeHtml(t.srcAuto)}</option>
      <option value="risk">${escapeHtml(t.srcRisk)}</option>
      <option value="ai_alert">${escapeHtml(t.srcAi)}</option>
      <option value="manual">${escapeHtml(t.srcManual)}</option>
      <option value="test">${escapeHtml(t.srcTest)}</option>
    `;
    srcEl.value = hist.source;
    srcEl.classList.toggle('is-active', hist.source !== 'all');

    // Group select
    const grpEl = byId('group-filter');
    const sortedGroups = [...groups.entries()].sort((a, b) => b[1] - a[1]);
    grpEl.innerHTML = `<option value="all">${escapeHtml(t.grpPrefix)}: ${escapeHtml(t.all)}</option>` +
      sortedGroups.map(([g, c]) => `<option value="${escapeHtml(g)}">${escapeHtml(g)} (${c})</option>`).join('');
    if (hist.group !== 'all' && !groups.has(hist.group)) hist.group = 'all';
    grpEl.value = hist.group;
    grpEl.classList.toggle('is-active', hist.group !== 'all');

    // Project select
    const prjEl = byId('project-filter');
    const sortedProjects = [...projects.entries()].sort((a, b) => {
      if (a[0] === '__none__') return 1;
      if (b[0] === '__none__') return -1;
      return b[1] - a[1];
    });
    prjEl.innerHTML = `<option value="all">${escapeHtml(t.prjPrefix)}: ${escapeHtml(t.all)}</option>` +
      sortedProjects.map(([k, c]) => {
        const lbl = k === '__none__' ? t.noProject : k;
        return `<option value="${escapeHtml(k)}">${escapeHtml(lbl)} (${c})</option>`;
      }).join('');
    if (hist.project !== 'all' && !projects.has(hist.project)) hist.project = 'all';
    prjEl.value = hist.project;
    prjEl.classList.toggle('is-active', hist.project !== 'all');

    // Conversation select (cascaded by selected project)
    const sesEl = byId('session-filter');
    const sortedSessions = [...sessions.entries()].sort((a, b) => {
      if (a[0] === '__none__') return 1;
      if (b[0] === '__none__') return -1;
      return b[1] - a[1];
    });
    sesEl.innerHTML = `<option value="all">${escapeHtml(t.sesPrefix)}: ${escapeHtml(t.all)}</option>` +
      sortedSessions.map(([k, c]) => {
        const lbl = k === '__none__' ? t.noSession : (sessionLabels.get(k) || k);
        return `<option value="${escapeHtml(k)}">${escapeHtml(lbl)} (${c})</option>`;
      }).join('');
    if (hist.session !== 'all' && !sessions.has(hist.session)) hist.session = 'all';
    sesEl.value = hist.session;
    sesEl.classList.toggle('is-active', hist.session !== 'all');

    // Time select
    const timeEl = byId('time-filter');
    timeEl.innerHTML = `
      <option value="all">${escapeHtml(t.timePrefix)}: ${escapeHtml(t.all)}</option>
      <option value="today">${escapeHtml(t.timeToday)}</option>
      <option value="3d">${escapeHtml(t.time3d)}</option>
      <option value="7d">${escapeHtml(t.time7d)}</option>
      <option value="30d">${escapeHtml(t.time30d)}</option>
      <option value="custom">${escapeHtml(t.timeCustom)}</option>
    `;
    timeEl.value = hist.time;
    timeEl.classList.toggle('is-active', hist.time !== 'all');
    byId('custom-time-bar').hidden = hist.time !== 'custom';
    if (hist.time === 'custom') {
      if (byId('custom-from').value !== hist.customFrom) byId('custom-from').value = hist.customFrom;
      if (byId('custom-to').value !== hist.customTo) byId('custom-to').value = hist.customTo;
    }
  }

  function renderActiveChips(matchedCount) {
    const active = hasActiveFilters();
    byId('filter-meta').hidden = !active;
    if (!active) return;

    const chips = [];
    if (hist.status !== 'all') {
      const m = { delivered: t.mDelivered, failed: t.mFailed, unknown: t.mUnknown, skipped: t.mSkipped };
      chips.push({ key: 'status', text: m[hist.status] || hist.status });
    }
    if (hist.source !== 'all') chips.push({ key: 'source', text: `${t.srcPrefix}: ${t.sourceLabels[hist.source] || hist.source}` });
    if (hist.group !== 'all') chips.push({ key: 'group', text: `${t.grpPrefix}: ${hist.group}` });
    if (hist.project !== 'all') chips.push({ key: 'project', text: `${t.prjPrefix}: ${hist.project === '__none__' ? t.noProject : hist.project}` });
    if (hist.session !== 'all') {
      const found = hist.records.find((r) => r._sessionKey === hist.session);
      const lbl = hist.session === '__none__' ? t.noSession : (found?.sessionTitle || hist.session);
      chips.push({ key: 'session', text: `${t.sesPrefix}: ${lbl}` });
    }
    if (hist.time !== 'all') {
      const tm = { today: t.timeToday, '3d': t.time3d, '7d': t.time7d, '30d': t.time30d };
      let txt = tm[hist.time];
      if (hist.time === 'custom') {
        const f = hist.customFrom ? hist.customFrom.slice(5).replace('T', ' ') : '...';
        const e = hist.customTo ? hist.customTo.slice(5).replace('T', ' ') : '...';
        txt = `${f} ~ ${e}`;
      }
      chips.push({ key: 'time', text: txt });
    }
    if (hist.query.trim()) chips.push({ key: 'query', text: `"${hist.query.trim()}"` });

    byId('active-chips').innerHTML = chips.map((c) => `
      <span class="active-chip">
        <span>${escapeHtml(c.text)}</span>
        <button type="button" data-clear-facet="${c.key}" aria-label="Remove">×</button>
      </span>
    `).join('');
    byId('filter-meta-count').textContent = t.matchedCount(matchedCount, hist.records.length);
    byId('filter-meta-perf').textContent = `${hist.lastFilterMs} ms`;
  }

  function renderCleanupMenu() {
    const cutoff7d = Date.now() - 7 * DAY_MS;
    let older7d = 0, abnormal = 0, skipped = 0;
    for (let i = 0; i < hist.records.length; i++) {
      const r = hist.records[i];
      if (r.createdAt < cutoff7d) older7d++;
      if (r.status === 'failed' || r.status === 'unknown') abnormal++;
      if (r.status === 'skipped') skipped++;
    }

    const actions = [];
    if (skipped > 0) actions.push({ key: 'skipped', label: t.cleanSkipped, count: skipped, danger: false });
    actions.push({ key: 'older7d', label: t.cleanOlder7d, count: older7d, danger: false });
    actions.push({ key: 'abnormal', label: t.cleanFailed, count: abnormal, danger: false });
    if (hasActiveFilters()) actions.push({ key: 'filtered', label: t.cleanFiltered, count: hist.filtered.length, danger: false });
    actions.push({ divider: true });
    actions.push({ key: 'all', label: t.cleanAll, count: hist.records.length, danger: true });

    const container = byId('cleanup-menu-items');
    container.innerHTML = '';
    for (const item of actions) {
      if (item.divider) {
        const div = document.createElement('div');
        div.className = 'cleanup-divider';
        container.append(div);
        continue;
      }
      if (hist.pendingCleanupKey === item.key && item.count > 0) {
        const box = document.createElement('div');
        box.className = 'cleanup-confirm-box';
        box.innerHTML = `
          <div class="cleanup-confirm-text">${escapeHtml(t.confirmTitle(item.count))}</div>
          <div class="cleanup-confirm-actions">
            <button type="button" class="btn-xs" data-cleanup-cancel>${escapeHtml(t.cancel)}</button>
            <button type="button" class="btn-xs danger-solid" data-cleanup-confirm="${item.key}">${escapeHtml(t.confirmDelete)}</button>
          </div>
        `;
        container.append(box);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cleanup-item' + (item.danger ? ' danger' : '');
      btn.disabled = item.count === 0;
      btn.dataset.cleanupPick = item.key;
      btn.innerHTML = `<span>${escapeHtml(item.label)}</span><span class="cleanup-count">${item.count.toLocaleString()}</span>`;
      container.append(btn);
    }
  }

  async function executeCleanup(key) {
    const cutoff7d = Date.now() - 7 * DAY_MS;
    const filteredIds = key === 'filtered' ? new Set(hist.filtered.map((r) => r.id)) : null;
    const removed = [];
    for (const r of hist.records) {
      let del = false;
      if (key === 'skipped') del = r.status === 'skipped';
      else if (key === 'older7d') del = r.createdAt < cutoff7d;
      else if (key === 'abnormal') del = r.status === 'failed' || r.status === 'unknown';
      else if (key === 'filtered') del = filteredIds.has(r.id);
      else if (key === 'all') del = true;
      if (del) removed.push(r);
    }
    setCleanupOpen(false);
    if (!removed.length) return;
    const seqBefore = historyMutationSeq;
    const delRevBefore = remoteDeleteRevision;
    try {
      const removedIds = removed.map((r) => r.id);
      if (key === 'all') {
        await BarkHistory.clearAll();
        postSettingsMessage({ type: 'history-cleared' });
        const hasDeleteConflict = remoteDeleteRevision !== delRevBefore;
        hist.lastDeleted = hasDeleteConflict ? null : { records: removed, expandedId: hist.expandedId, delRev: remoteDeleteRevision };
        if (historyMutationSeq !== seqBefore || hasDeleteConflict) {
          await loadHistory();
        } else {
          hist.records = [];
          hist.expandedId = null;
          showHistoryError('');
          renderHistory();
        }
        showToast(t.cleanedMany(removed.length), { undo: !hasDeleteConflict });
      } else {
        await BarkHistory.deleteByIds(removedIds);
        postSettingsMessage({ type: 'history-deleted', ids: removedIds });
        const hasDeleteConflict = remoteDeleteRevision !== delRevBefore;
        if (hasDeleteConflict) {
          hist.lastDeleted = null;
          await loadHistory();
        } else {
          const removedSet = new Set(removedIds);
          hist.lastDeleted = { records: removed, expandedId: hist.expandedId, delRev: remoteDeleteRevision };
          hist.records = hist.records.filter((r) => !removedSet.has(r.id));
          if (!hist.records.some((r) => r.id === hist.expandedId)) hist.expandedId = null;
          showHistoryError('');
          renderHistory();
        }
        showToast(t.cleanedMany(removed.length), { undo: !hasDeleteConflict });
      }
    } catch {
      showHistoryError(t.historyWriteError);
    }
  }

  function renderDetailDrawer(rec) {
    const previewBodyHtml = rec.markdown
      ? escapeHtml(rec.markdown).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      : escapeHtml(rec.body || '');
    const previewCaption = rec.status === 'skipped'
      ? t.iosPreviewSkipped
      : (rec.status === 'failed' ? t.iosPreviewFailed : (rec.status === 'unknown' ? t.iosPreviewUnknown : t.iosPreview));

    const meta = rec.meta && typeof rec.meta === 'object' ? rec.meta : {};
    const bannerTags = [`group: ${rec._group}`];
    if (rec.level && rec.level !== 'active') bannerTags.push(t.levelLabels[rec.level] || rec.level);
    if (rec.markdown) bannerTags.push('Markdown');
    if (meta.sound) bannerTags.push(`sound: ${meta.sound}`);
    if (meta.badge != null) bannerTags.push(`badge: ${meta.badge}`);
    if (meta.hasImage) bannerTags.push('image');

    let calloutHtml = '';
    if (rec.status === 'skipped') {
      const codeStr = `SKIPPED · ${(rec.skipReason || '').toUpperCase()}` + (rec.skipDetail ? ` · ${rec.skipDetail}` : '');
      const btn = rec.skipReason === 'disabled'
        ? `<button type="button" class="diag-callout-btn" data-go-config>${escapeHtml(t.goAlertSwitch)}</button>`
        : (rec.skipReason === 'not_configured'
          ? `<button type="button" class="diag-callout-btn" data-go-token>${escapeHtml(t.fixToken)}</button>` : '');
      calloutHtml = `
        <div class="diag-callout skip">
          <div class="diag-callout-body">
            <div class="diag-callout-title">${escapeHtml(codeStr)}</div>
            <div>${escapeHtml(t.skipExplain[rec.skipReason] || '')}</div>
          </div>
          ${btn}
        </div>
      `;
    } else if (rec.status === 'failed') {
      const codeStr = [rec.errorCode, rec.httpStatus ? `HTTP ${rec.httpStatus}` : null, rec.barkCode ? `Bark ${rec.barkCode}` : null, rec.errorReason].filter(Boolean).join(' · ');
      const btn = rec.errorCode === 'TOKEN_REJECTED' || rec.errorCode === 'TOKEN_REQUIRED'
        ? `<button type="button" class="diag-callout-btn" data-go-token>${escapeHtml(t.fixToken)}</button>` : '';
      calloutHtml = `
        <div class="diag-callout err">
          <div class="diag-callout-body">
            <div class="diag-callout-title">${escapeHtml(codeStr)}</div>
            <div>${escapeHtml(rec.errorMessage || '')}</div>
          </div>
          ${btn}
        </div>
      `;
    } else if (rec.status === 'unknown') {
      const codeStr = [rec.errorCode, rec.errorReason, rec.latencyMs ? `${rec.latencyMs} ms` : null].filter(Boolean).join(' · ');
      calloutHtml = `
        <div class="diag-callout warn">
          <div class="diag-callout-body">
            <div class="diag-callout-title">${escapeHtml(codeStr)}</div>
            <div>${escapeHtml(rec.errorMessage || '')}</div>
          </div>
        </div>
      `;
    } else if (rec.summaryMode === 'fallback' && rec.summaryFallbackReason) {
      calloutHtml = `
        <div class="diag-callout info">
          <div class="diag-callout-body">
            <div class="diag-callout-title">${escapeHtml(t.fallbackTitle)}</div>
            <div>${escapeHtml(t.fallbackReasons[rec.summaryFallbackReason] || '')}</div>
          </div>
        </div>
      `;
    } else if (rec.status === 'delivered' && !rec.url && meta.action) {
      calloutHtml = `
        <div class="diag-callout info">
          <div class="diag-callout-body">
            <div class="diag-callout-title">${escapeHtml(t.actionOverrideTitle)}</div>
            <div>${escapeHtml(t.actionOverrideDesc(meta.action))}</div>
          </div>
        </div>
      `;
    }

    const receiptDetail = rec.status === 'delivered'
      ? `HTTP ${rec.httpStatus} · Bark ${rec.barkCode} · ${rec.latencyMs ?? 0} ms`
      : (rec.status === 'skipped'
        ? `${t.skipShort[rec.skipReason] || rec.skipReason}`
        : [rec.errorCode, rec.httpStatus ? `HTTP ${rec.httpStatus}` : null, rec.errorReason, rec.latencyMs != null ? `${rec.latencyMs} ms` : null].filter(Boolean).join(' · '));

    const projectHtml = rec.projectName
      ? `<button type="button" class="drill-pill" data-drill-project="${escapeHtml(rec._projectKey)}" title="${escapeHtml(rec.workdir || rec.projectName)}"><span>${escapeHtml(rec.projectName)}</span></button>`
      : `<span>${escapeHtml(t.noProject)}</span>`;

    const sessionHtml = rec.sessionId
      ? `<button type="button" class="drill-pill" data-drill-session="${escapeHtml(rec._sessionKey)}" title="${escapeHtml(rec.sessionId)}"><span>${escapeHtml(rec.sessionTitle || rec.sessionId)}</span></button>`
      : `<span>${escapeHtml(t.noSession)}</span>`;

    const paramList = [`group=${rec._group}`, `level=${rec.level || 'active'}`];
    if (rec.markdown) paramList.push('format=markdown');
    if (meta.sound) paramList.push(`sound=${meta.sound}`);
    if (meta.badge != null) paramList.push(`badge=${meta.badge}`);
    if (meta.isArchive != null) paramList.push(`isArchive=${meta.isArchive}`);
    if (meta.hasImage) paramList.push('image=attached');
    if (meta.hasCustomIcon) paramList.push('icon=custom');
    if (meta.action) paramList.push(`action=${meta.action}`);

    return `
      <div class="log-detail">
        <div class="ios-preview-wrap">
          <div class="ios-preview-caption">
            <span>${escapeHtml(previewCaption)}</span>
            <span style="font-family:var(--font-mono)">${rec.status === 'skipped' ? 'local-rule' : 'api.day.app/push'}</span>
          </div>
          <div class="ios-banner ${rec.status !== 'delivered' ? 'not-delivered' : ''}">
            <img class="ios-app-icon" src="icon.png" alt="">
            <div class="ios-banner-content">
              <div class="ios-banner-top">
                <span class="ios-banner-title">${escapeHtml(rec.title)}</span>
                <span class="ios-banner-time">${escapeHtml(formatRowTime(rec.createdAt))}</span>
              </div>
              ${rec.subtitle ? `<div class="ios-banner-subtitle">${escapeHtml(rec.subtitle)}</div>` : ''}
              <div class="ios-banner-body">${previewBodyHtml}</div>
              <div class="ios-banner-tags">${bannerTags.map((x) => `<span class="ios-tag">${escapeHtml(x)}</span>`).join('')}</div>
            </div>
          </div>
        </div>
        ${calloutHtml}
        <div class="diag-grid">
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagProject)} (${escapeHtml(t.clickFilterTip)})</span>
            <span class="diag-v">${projectHtml}</span>
          </div>
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagSession)} (${escapeHtml(t.clickFilterTip)})</span>
            <span class="diag-v">${sessionHtml}</span>
          </div>
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagSource)} · ${escapeHtml(t.diagGroup)}</span>
            <span class="diag-v">
              <span>${escapeHtml(formatSourceLabel(rec))}</span>
              <button type="button" class="drill-pill" data-drill-group="${escapeHtml(rec._group)}" style="font-family:var(--font-mono);font-size:10.5px;"><span>#${escapeHtml(rec._group)}</span></button>
            </span>
          </div>
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagReceipt)}</span>
            <span class="diag-v mono">${escapeHtml(receiptDetail)}</span>
          </div>
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagTime)}</span>
            <span class="diag-v mono">${escapeHtml(formatExactTime(rec.createdAt))}</span>
          </div>
          <div class="diag-kv">
            <span class="diag-k">${escapeHtml(t.diagTarget)}</span>
            <span class="diag-v${rec.url || !meta.action ? ' mono' : ''}">
              <span>${escapeHtml(rec.url || (meta.action ? t.targetActionOverride(meta.action) : '-'))}</span>
              ${rec.url ? `<button type="button" class="inline-copy" data-copy-target="${escapeHtml(rec.url)}">${escapeHtml(t.copy)}</button>` : ''}
            </span>
          </div>
          <div class="diag-kv full">
            <span class="diag-k">${escapeHtml(t.diagParams)}</span>
            <div class="param-chips">${paramList.map((p) => `<span class="param-chip">${escapeHtml(p)}</span>`).join('')}</div>
          </div>
        </div>
        <div class="detail-actions">
          <div class="detail-actions-left">
            <button type="button" class="ghost-btn" data-copy-json="${escapeHtml(rec.id)}">${escapeHtml(t.copyJson)}</button>
            <button type="button" class="ghost-btn" data-copy-body="${escapeHtml(rec.id)}">${escapeHtml(t.copyBody)}</button>
          </div>
          <button type="button" class="ghost-btn danger" data-delete-one="${escapeHtml(rec.id)}">${escapeHtml(t.deleteOne)}</button>
        </div>
      </div>
    `;
  }

  function renderFeed() {
    const t0 = performance.now();
    const { items, rangeInvalid } = BarkHistory.filterRecords(hist.records, {
      status: hist.status,
      source: hist.source,
      group: hist.group,
      project: hist.project,
      session: hist.session,
      time: hist.time,
      customFrom: hist.customFrom,
      customTo: hist.customTo,
      query: hist.query
    });
    hist.filtered = items;
    hist.rangeInvalid = rangeInvalid;
    hist.lastFilterMs = Math.max(0.1, performance.now() - t0).toFixed(1);

    const errEl = byId('custom-time-err');
    errEl.hidden = !rangeInvalid;
    errEl.textContent = rangeInvalid ? t.dtRangeErr : '';
    byId('custom-from').classList.toggle('invalid', rangeInvalid);
    byId('custom-to').classList.toggle('invalid', rangeInvalid);

    renderActiveChips(items.length);

    const container = byId('feed-container');
    const visible = items.slice(0, hist.pageLimit);
    const remaining = items.length - visible.length;
    byId('footer-showing').textContent = t.footerShowing(visible.length, items.length, hist.lastFilterMs);

    if (hist.records.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-title">${escapeHtml(t.emptyAllTitle)}</h3>
          <p class="empty-desc">${escapeHtml(t.emptyAllDesc)}</p>
          <button type="button" class="empty-cta" data-empty-config>${escapeHtml(t.emptyAllCta)}</button>
        </div>
      `;
      return;
    }

    if (items.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3 class="empty-title">${escapeHtml(t.emptyFilterTitle)}</h3>
          <p class="empty-desc">${escapeHtml(t.emptyFilterDesc)}</p>
          <button type="button" class="empty-cta secondary" data-empty-reset>${escapeHtml(t.emptyFilterCta)}</button>
        </div>
      `;
      return;
    }

    const groups = new Map();
    for (let i = 0; i < visible.length; i++) {
      const r = visible[i];
      const bucket = dateBucketLabel(r.createdAt);
      if (!groups.has(bucket)) groups.set(bucket, []);
      groups.get(bucket).push(r);
    }

    const parts = [];
    for (const [bucket, list] of groups.entries()) {
      parts.push(`<section class="date-group"><div class="date-label">${escapeHtml(bucket)}</div><div class="log-list">`);
      for (let i = 0; i < list.length; i++) {
        const rec = list[i];
        const expanded = hist.expandedId === rec.id;
        const previewText = (rec.body || rec.markdown || '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\n+/g, ' ');
        const groupChip = rec._group !== 'Cindy' ? `<span class="chip group-chip">#${escapeHtml(rec._group)}</span>` : '';
        const levelChip = rec.level && rec.level !== 'active'
          ? `<span class="chip level-${escapeHtml(rec.level)}">${escapeHtml(t.levelLabels[rec.level] || rec.level)}</span>` : '';
        const fallbackChip = rec.summaryMode === 'fallback'
          ? `<span class="chip fallback">${escapeHtml(t.fallbackChip)}</span>` : '';

        const ctxParts = [];
        if (rec.projectName) {
          ctxParts.push(`<span class="ctx-item"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M1.5 3.2A1 1 0 0 1 2.5 2.2h2.2l1 1.1h3.8a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V3.2Z"/></svg><span>${escapeHtml(rec.projectName)}</span></span>`);
        }
        if (rec.sessionTitle || rec.sessionId) {
          ctxParts.push(`<span class="ctx-item"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M2 2.5h8a.8.8 0 0 1 .8.8v4.4a.8.8 0 0 1-.8.8H5.3L3 10.3V8.5H2a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8Z"/></svg><span>${escapeHtml(rec.sessionTitle || rec.sessionId)}</span></span>`);
        }
        const inlineNote = rec.status === 'failed'
          ? `<span class="row-err-inline">${escapeHtml([rec.errorCode, rec.httpStatus ? `HTTP ${rec.httpStatus}` : null, rec.errorReason].filter(Boolean).join(' · '))}</span>`
          : (rec.status === 'unknown'
            ? `<span class="row-err-inline unknown">${escapeHtml([rec.errorCode, rec.errorReason].filter(Boolean).join(' · '))}</span>`
            : (rec.status === 'skipped' && rec.skipDetail
              ? `<span class="row-err-inline skipped">${escapeHtml(rec.skipDetail)}</span>` : ''));

        parts.push(`
          <article class="log-item ${expanded ? 'expanded' : ''} ${rec.status === 'skipped' ? 'is-skipped' : ''}" data-id="${escapeHtml(rec.id)}">
            <button type="button" class="log-row" aria-expanded="${expanded}" data-toggle="${escapeHtml(rec.id)}">
              <span class="row-beacon"><span class="beacon-dot ${escapeHtml(rec.status)}"></span></span>
              <span class="row-main">
                <span class="row-head">
                  <span class="row-title">${escapeHtml(rec.title)}</span>
                  <span class="chip ${rec.source === 'risk' ? 'risk-chip' : ''}">${escapeHtml(formatSourceLabel(rec))}</span>
                  ${groupChip}${levelChip}${fallbackChip}
                </span>
                <span class="row-body">${escapeHtml(previewText)}</span>
                ${(ctxParts.length || inlineNote) ? `<span class="row-context-line">${ctxParts.join('')}${inlineNote}</span>` : ''}
              </span>
              <span class="row-meta">
                <span class="row-time-line">
                  <span class="row-time">${escapeHtml(formatRowTime(rec.createdAt))}</span>
                  <svg class="chevron" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4.5 2.5L8 6L4.5 9.5"></path></svg>
                </span>
                <span class="receipt-pill ${escapeHtml(rec.status)}">${escapeHtml(formatReceiptShort(rec))}</span>
              </span>
            </button>
            ${expanded ? renderDetailDrawer(rec) : ''}
          </article>
        `);
      }
      parts.push('</div></section>');
    }

    if (remaining > 0) {
      parts.push(`<div class="load-more-bar"><button type="button" class="load-more-btn" data-load-more>${escapeHtml(t.loadMore(remaining))}</button></div>`);
    }
    container.innerHTML = parts.join('');
  }

  function renderHistory() {
    renderMetricsAndFacets();
    renderFeed();
    if (hist.cleanupOpen) renderCleanupMenu();
  }

  function resetAllFilters() {
    hist.status = 'all';
    hist.source = 'all';
    hist.group = 'all';
    hist.project = 'all';
    hist.session = 'all';
    hist.time = 'all';
    hist.customFrom = '';
    hist.customTo = '';
    hist.query = '';
    hist.pageLimit = PAGE_SIZE;
    byId('search-input').value = '';
    byId('search-clear').hidden = true;
    renderHistory();
  }

  async function copyText(str, toastMsg) {
    try {
      await navigator.clipboard.writeText(str);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = str;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(toastMsg);
  }

  let historyMutationSeq = 0;
  let remoteDeleteRevision = 0;
  let loadHistoryToken = 0;

  async function loadHistory() {
    const token = ++loadHistoryToken;
    try {
      let items = [];
      let stabilized = false;
      for (let attempt = 0; attempt < 32; attempt++) {
        const seqBefore = historyMutationSeq;
        items = await BarkHistory.loadAll();
        if (token !== loadHistoryToken) return;
        if (historyMutationSeq === seqBefore) {
          stabilized = true;
          break;
        }
      }
      hist.records = items.map((r) => BarkHistory.indexRecord(r));
      if (hist.expandedId && !hist.records.some((r) => r.id === hist.expandedId)) hist.expandedId = null;
      showHistoryError('');
      renderHistory();
      if (!stabilized) {
        setTimeout(() => { if (token === loadHistoryToken) void loadHistory(); }, 50);
      }
    } catch {
      if (token !== loadHistoryToken) return;
      hist.records = [];
      showHistoryError(t.historyReadError);
      renderHistory();
    }
  }

  const DEFAULT_APP_SCHEME = 'cindycn';
  const alertSeconds = [0, 15, 30, 60, 180];
  let currentScheme = DEFAULT_APP_SCHEME;
  let currentAlerts = {};
  let schemeBroadcastRevision = 0;
  let alertsBroadcastRevision = 0;
  let historyConfigBroadcastRevision = 0;
  let latestBroadcastScheme = null;
  let latestBroadcastAlerts = null;
  let latestBroadcastRecordSkipped = null;
  let kvLockSeq = 0;
  const kvLockWaiters = new Set();

  function normalizeAppScheme(value) {
    return value === 'cindy' ? 'cindy' : DEFAULT_APP_SCHEME;
  }

  function wakeKvLockWaiters() {
    for (const wake of [...kvLockWaiters]) {
      kvLockWaiters.delete(wake);
      wake();
    }
  }

  function waitKvLockSignal(ms = 25) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        kvLockWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      kvLockWaiters.add(done);
    });
  }

  async function withKvLock(fn) {
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request('bark-push.kv', () => fn({
        signal: undefined,
        assertLease: async () => {}
      }));
    }
    if (typeof indexedDB === 'undefined') throw new Error('KV lock unavailable');
    const ttlMs = Number.isFinite(BarkHistory.LOCK_TTL_MS) && BarkHistory.LOCK_TTL_MS > 0 ? BarkHistory.LOCK_TTL_MS : 10000;
    const renewMs = Number.isFinite(BarkHistory.LOCK_RENEW_MS) && BarkHistory.LOCK_RENEW_MS > 0
      ? Math.min(BarkHistory.LOCK_RENEW_MS, Math.max(10, Math.floor(ttlMs / 3)))
      : Math.max(10, Math.floor(ttlMs / 3));
    const waitMs = Number.isFinite(BarkHistory.LOCK_WAIT_MS) && BarkHistory.LOCK_WAIT_MS > 0 ? BarkHistory.LOCK_WAIT_MS : 15000;
    const owner = pageId + ':' + (++kvLockSeq);
    const deadline = Date.now() + waitMs;
    let acquired = false;
    let leaseAnchor = 0;
    while (Date.now() < deadline) {
      const attemptStart = Date.now();
      try {
        acquired = await BarkHistory.tryAcquireLock('kv_lock', owner, ttlMs);
      } catch {
        acquired = false;
      }
      if (acquired) {
        leaseAnchor = attemptStart;
        break;
      }
      await waitKvLockSignal(25);
    }
    if (!acquired) throw new Error('KV lock unavailable');

    let leaseLost = false;
    let finished = false;
    let renewTimer = null;
    let expiryTimer = null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;

    const failLease = () => {
      if (leaseLost) return;
      leaseLost = true;
      clearTimeout(renewTimer);
      clearTimeout(expiryTimer);
      controller?.abort();
    };

    const armExpiry = (anchorMs) => {
      clearTimeout(expiryTimer);
      if (finished || leaseLost) return;
      const remaining = (anchorMs + ttlMs) - Date.now();
      if (remaining <= 0) {
        failLease();
        return;
      }
      expiryTimer = setTimeout(failLease, remaining);
    };

    const scheduleRenew = () => {
      clearTimeout(renewTimer);
      if (finished || leaseLost) return;
      renewTimer = setTimeout(async () => {
        if (finished || leaseLost) return;
        const attemptStart = Date.now();
        let ok = false;
        try {
          ok = await BarkHistory.renewLock('kv_lock', owner, ttlMs);
        } catch {
          ok = false;
        }
        if (finished || leaseLost) return;
        if (!ok) {
          failLease();
          return;
        }
        armExpiry(attemptStart);
        scheduleRenew();
      }, renewMs);
    };

    armExpiry(leaseAnchor);
    scheduleRenew();

    const assertLease = async () => {
      if (leaseLost) throw new Error('KV lock lost');
      const attemptStart = Date.now();
      let ok = false;
      try {
        ok = await BarkHistory.renewLock('kv_lock', owner, ttlMs);
      } catch {
        ok = false;
      }
      if (leaseLost || !ok) {
        failLease();
        throw new Error('KV lock lost');
      }
      armExpiry(attemptStart);
    };

    try {
      const result = await fn({ signal: controller?.signal, assertLease });
      if (leaseLost) throw new Error('KV lock lost');
      return result;
    } finally {
      finished = true;
      clearTimeout(renewTimer);
      clearTimeout(expiryTimer);
      try { await BarkHistory.releaseLock('kv_lock', owner); } catch { /* Ignore */ }
      postSettingsMessage({ type: 'kv-lock-released' });
      wakeKvLockWaiters();
    }
  }

  async function mutateKv(applyPatch) {
    return withKvLock(async ({ signal, assertLease }) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const revBefore = alertsBroadcastRevision + historyConfigBroadcastRevision + schemeBroadcastRevision;
        const cfg = await readConfig(signal);
        const nextCfg = applyPatch(cfg);
        await assertLease();
        const res = await fetch('/kv', {
          method: 'PUT',
          body: JSON.stringify(nextCfg),
          ...(signal ? { signal } : {})
        });
        if (!res.ok) throw new Error();
        if (alertsBroadcastRevision + historyConfigBroadcastRevision + schemeBroadcastRevision === revBefore) {
          return nextCfg;
        }
      }
      const cfg = await readConfig(signal);
      const nextCfg = applyPatch(cfg);
      await assertLease();
      const res = await fetch('/kv', {
        method: 'PUT',
        body: JSON.stringify(nextCfg),
        ...(signal ? { signal } : {})
      });
      if (!res.ok) throw new Error();
      return nextCfg;
    });
  }

  function renderSchemeControls(scheme, { pulse = false } = {}) {
    const normalized = normalizeAppScheme(scheme);
    const fields = byId('scheme-fieldset');
    if (fields) {
      for (const input of fields.querySelectorAll('input[name="appScheme"]')) {
        const matched = input.value === normalized;
        input.checked = matched;
        const option = input.closest('.scheme-option');
        if (option) option.classList.toggle('selected', matched);
      }
    }
    const prefix = normalized + '://';
    for (const id of ['scheme-preview-task-prefix', 'scheme-preview-test-prefix']) {
      const el = byId(id);
      if (!el) continue;
      el.textContent = prefix;
      if (pulse) {
        el.classList.remove('pulse');
        void el.offsetWidth;
        el.classList.add('pulse');
      }
    }
  }

  function applySchemeToForm(nextScheme, opts) {
    currentScheme = normalizeAppScheme(nextScheme);
    renderSchemeControls(currentScheme, opts);
  }

  function applyAlertsToForm(nextAlerts) {
    currentAlerts = nextAlerts && typeof nextAlerts === 'object' && !Array.isArray(nextAlerts) ? { ...nextAlerts } : {};
    const fields = byId('alerts');
    if (!fields) return;
    for (const control of fields.querySelectorAll('input[name], select[name]')) {
      const key = control.name;
      if (key === 'delaySeconds') {
        control.value = alertSeconds.includes(currentAlerts[key]) ? currentAlerts[key] : 15;
      } else {
        control.checked = Object.hasOwn(currentAlerts, key) ? currentAlerts[key] === true : key !== 'completed';
      }
    }
  }

  function listenHistoryUpdates() {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('bark-push.settings');
    ch.onmessage = ({ data }) => {
      if (!data || data.originId === pageId) return;
      if (data.type === 'kv-lock-released') {
        wakeKvLockWaiters();
        return;
      }
      if (data.type === 'history-updated') {
        historyMutationSeq++;
        if (data.record && typeof data.record.id === 'string') {
          const rec = BarkHistory.indexRecord({ ...data.record });
          const idx = hist.records.findIndex((r) => r.id === rec.id);
          if (idx >= 0) hist.records[idx] = rec;
          else hist.records.unshift(rec);
          hist.records.sort(BarkHistory.compareRecordsDesc);
          if (hist.records.length > BarkHistory.MAX_RECORDS) hist.records.length = BarkHistory.MAX_RECORDS;
          renderHistory();
        } else if (data.id && data.patch) {
          const target = hist.records.find((r) => r.id === data.id);
          if (target) {
            if (data.patch.sessionTitle && !target.sessionTitle) target.sessionTitle = data.patch.sessionTitle;
            if (data.patch.projectName && !target.projectName) target.projectName = data.patch.projectName;
            if (data.patch.workdir && !target.workdir) target.workdir = data.patch.workdir;
            BarkHistory.indexRecord(target);
            renderHistory();
          }
        }
        return;
      }
      if (data.type === 'history-deleted' && Array.isArray(data.ids) && data.ids.length) {
        historyMutationSeq++;
        remoteDeleteRevision++;
        const removed = new Set(data.ids);
        hist.records = hist.records.filter((r) => !removed.has(r.id));
        if (hist.expandedId && removed.has(hist.expandedId)) hist.expandedId = null;
        if (hist.lastDeleted?.records?.length) {
          hist.lastDeleted.records = hist.lastDeleted.records.filter((r) => !removed.has(r.id));
          if (!hist.lastDeleted.records.length) {
            hist.lastDeleted = null;
            byId('toast-undo').hidden = true;
          }
        }
        renderHistory();
        return;
      }
      if (data.type === 'history-cleared') {
        historyMutationSeq++;
        remoteDeleteRevision++;
        hist.expandedId = null;
        hist.lastDeleted = null;
        byId('toast-undo').hidden = true;
        void loadHistory();
        return;
      }
      if (data.type === 'history-restored') {
        historyMutationSeq++;
        void loadHistory();
        return;
      }
      if (data.type === 'app-scheme-changed') {
        schemeBroadcastRevision++;
        latestBroadcastScheme = normalizeAppScheme(data.appScheme);
        applySchemeToForm(latestBroadcastScheme, { pulse: true });
        return;
      }
      if (data.type === 'history-config-changed') {
        historyConfigBroadcastRevision++;
        latestBroadcastRecordSkipped = data.recordSkipped === true;
        hist.recordSkipped = latestBroadcastRecordSkipped;
        renderHistory();
        return;
      }
      if (data.type === 'alerts-config-changed') {
        alertsBroadcastRevision++;
        if (data.alerts && typeof data.alerts === 'object' && !Array.isArray(data.alerts)) {
          latestBroadcastAlerts = { ...data.alerts };
          applyAlertsToForm(latestBroadcastAlerts);
        } else {
          const rev = alertsBroadcastRevision;
          void readConfig().then((cfg) => {
            if (rev !== alertsBroadcastRevision) return;
            latestBroadcastAlerts = { ...(cfg.alerts ?? {}) };
            applyAlertsToForm(latestBroadcastAlerts);
          }).catch(() => {});
        }
        return;
      }
      if (data.type === 'secret-state-changed' && !busy && !token.value) {
        saved = data.saved === true;
        render();
      }
    };
  }

  async function initAlerts() {
    const schemeFields = byId('scheme-fieldset');
    const schemeStatus = byId('scheme-status');
    const fields = byId('alerts');
    const status = byId('alerts-status');
    byId('alerts-title').textContent = t.alertsTitle;
    byId('alerts-hint').textContent = t.alertsHint;
    const groups = [
      [null, ['includeSummary']],
      [t.waitGroup, ['permission', 'plan_review', 'ask_user_question', 'plugin_setup', 'input_handoff', 'delaySeconds']],
      [t.resultsGroup, ['error', 'completed']],
      [t.aiGroup, ['important', 'risk', 'riskTimeSensitive']]
    ];
    const startSchemeRev = schemeBroadcastRevision;
    const startAlertsRev = alertsBroadcastRevision;
    const startHistRev = historyConfigBroadcastRevision;
    try {
      const cfg = await readConfig();
      if (schemeBroadcastRevision === startSchemeRev) {
        currentScheme = normalizeAppScheme(cfg.appScheme);
      } else if (latestBroadcastScheme !== null) {
        currentScheme = latestBroadcastScheme;
      }
      renderSchemeControls(currentScheme);
      if (alertsBroadcastRevision === startAlertsRev) {
        currentAlerts = cfg.alerts ?? {};
      } else if (latestBroadcastAlerts) {
        currentAlerts = { ...latestBroadcastAlerts };
      }
      if (historyConfigBroadcastRevision === startHistRev) {
        hist.recordSkipped = cfg.history?.recordSkipped === true;
      } else if (latestBroadcastRecordSkipped !== null) {
        hist.recordSkipped = latestBroadcastRecordSkipped;
      }
      renderMetricsAndFacets();
    } catch {
      schemeStatus.textContent = t.alertsReadError;
      schemeStatus.className = 'error';
      status.textContent = t.alertsReadError;
      status.className = 'error';
      return;
    }
    schemeFields.disabled = false;
    schemeFields.addEventListener('change', async ({ target }) => {
      if (target.name !== 'appScheme') return;
      const nextScheme = normalizeAppScheme(target.value);
      schemeFields.disabled = true;
      schemeStatus.className = '';
      schemeStatus.textContent = t.saving;
      renderSchemeControls(nextScheme, { pulse: true });
      try {
        const nextCfg = await mutateKv((cfg) => ({ ...cfg, appScheme: nextScheme }));
        currentScheme = normalizeAppScheme(nextCfg.appScheme);
        renderSchemeControls(currentScheme);
        if (nextCfg.alerts) applyAlertsToForm(nextCfg.alerts);
        hist.recordSkipped = nextCfg.history?.recordSkipped === true;
        postSettingsMessage({ type: 'app-scheme-changed', appScheme: currentScheme });
        schemeStatus.textContent = t.saved;
        schemeStatus.className = 'saved-flash';
      } catch {
        renderSchemeControls(currentScheme);
        schemeStatus.className = 'error';
        schemeStatus.textContent = t.alertsSaveError;
      } finally {
        schemeFields.disabled = false;
      }
    });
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
          alertSeconds.forEach((value, i) => control.add(new Option(t.delays[i], value)));
          control.value = alertSeconds.includes(currentAlerts[key]) ? currentAlerts[key] : 15;
        } else {
          control.type = 'checkbox';
          control.setAttribute('role', 'switch');
          control.checked = Object.hasOwn(currentAlerts, key) ? currentAlerts[key] === true : key !== 'completed';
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
        // Serialize cross-page read-modify-write via Web Locks so concurrent
        // toggles across open settings pages never overwrite each other.
        const nextCfg = await mutateKv((cfg) => ({ ...cfg, alerts: { ...cfg.alerts, [key]: value } }));
        currentAlerts = { ...(nextCfg.alerts ?? {}) };
        applyAlertsToForm(currentAlerts);
        applySchemeToForm(nextCfg.appScheme);
        hist.recordSkipped = nextCfg.history?.recordSkipped === true;
        if (value === false) cancelReminders(key);
        postSettingsMessage({ type: 'alerts-config-changed', alerts: currentAlerts, changedKey: key });
        status.textContent = t.saved;
      } catch {
        applyAlertsToForm(currentAlerts);
        status.className = 'error';
        status.textContent = t.alertsSaveError;
      } finally {
        fields.disabled = false;
      }
    });
  }

  function show(text, kind = '', showJump = false) {
    result.className = kind;
    result.textContent = text;
    resultWrap.hidden = !text;
    jumpHistory.hidden = !showJump;
  }

  function render() {
    const editing = token.value.length > 0;
    token.disabled = busy;
    token.placeholder = saved ? t.replace : t.enter;
    stateEl.className = saved ? 'saved' : '';
    stateEl.textContent = saved ? t.saved : t.empty;
    connPill.className = saved ? 'conn-pill saved' : 'conn-pill';
    connLabel.textContent = saved ? t.connSaved : t.connEmpty;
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
    applyStaticCopy();
    listenHistoryUpdates();
    void initAlerts();
    void loadHistory();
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
    const channel = new BroadcastChannel('bark-push.settings');
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      let sent = false;
      const probe = () => channel.postMessage({ type: 'probe', id });
      const interval = setInterval(probe, 300);
      let timer = setTimeout(() => finish(t.unavailable), 7000);
      function finish(error, opensSettings = false, appScheme = currentScheme) {
        clearInterval(interval);
        clearTimeout(timer);
        channel.close();
        resolve({ error, opensSettings, appScheme });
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
          ).filter((link) => /^cindy(cn)?:\/\/plugins\/bark-push$/.test(link));
          channel.postMessage({ type: 'test', id, settingsLinks });
        } else if (data.type === 'result' && sent) {
          finish(data.ok ? null : data.message || t.unknown, data.opensSettings === true, data.appScheme);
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
        postSettingsMessage({ type: 'secret-state-changed', saved });
        render();
        show(clearing ? t.removed : t.stored, 'success');
      }
      if (action === 'test') {
        show(t.sending);
        const { error, opensSettings, appScheme } = await sendTest().catch(() => ({ error: t.unavailable }));
        const resolvedScheme = normalizeAppScheme(appScheme ?? currentScheme);
        show(error || (opensSettings ? t.success : t.fallback(resolvedScheme)), error ? 'error' : 'success', true);
      }
    } catch {
      show(t.saveError, 'error');
    } finally {
      busy = false;
      render();
    }
  }

  // ---------- Event Wiring ----------
  byId('tab-config').addEventListener('click', () => switchTab('config'));
  byId('tab-history').addEventListener('click', () => switchTab('history'));
  connPill.addEventListener('click', () => { switchTab('config'); token.focus(); });
  jumpHistory.addEventListener('click', () => {
    if (hist.records[0]) hist.expandedId = hist.records[0].id;
    switchTab('history');
  });

  byId('toggle-record-skipped').addEventListener('change', async (e) => {
    const next = e.target.checked;
    const toggle = e.target;
    toggle.disabled = true;
    try {
      const nextCfg = await mutateKv((cfg) => ({ ...cfg, history: { ...cfg.history, recordSkipped: next } }));
      hist.recordSkipped = nextCfg.history?.recordSkipped === true;
      if (nextCfg.alerts) applyAlertsToForm(nextCfg.alerts);
      applySchemeToForm(nextCfg.appScheme);
      postSettingsMessage({ type: 'history-config-changed', recordSkipped: hist.recordSkipped });
      renderHistory();
      showToast(hist.recordSkipped ? t.skipOnToast : t.skipOffToast);
    } catch {
      toggle.checked = hist.recordSkipped;
      showHistoryError(t.alertsSaveError);
    } finally {
      toggle.disabled = false;
    }
  });

  byId('metrics-strip').addEventListener('click', (e) => {
    const btn = e.target.closest('.metric-cell');
    if (!btn) return;
    hist.status = btn.dataset.status;
    hist.pageLimit = PAGE_SIZE;
    renderHistory();
  });

  let searchRaf = 0;
  byId('search-input').addEventListener('input', (e) => {
    hist.query = e.target.value;
    hist.pageLimit = PAGE_SIZE;
    byId('search-clear').hidden = !hist.query;
    cancelAnimationFrame(searchRaf);
    searchRaf = requestAnimationFrame(() => renderFeed());
  });
  byId('search-clear').addEventListener('click', () => {
    hist.query = '';
    hist.pageLimit = PAGE_SIZE;
    byId('search-input').value = '';
    byId('search-clear').hidden = true;
    renderFeed();
    byId('search-input').focus();
  });

  byId('source-filter').addEventListener('change', (e) => { hist.source = e.target.value; hist.pageLimit = PAGE_SIZE; renderHistory(); });
  byId('group-filter').addEventListener('change', (e) => { hist.group = e.target.value; hist.pageLimit = PAGE_SIZE; renderHistory(); });
  byId('project-filter').addEventListener('change', (e) => {
    hist.project = e.target.value;
    hist.session = 'all';
    hist.pageLimit = PAGE_SIZE;
    renderHistory();
  });
  byId('session-filter').addEventListener('change', (e) => { hist.session = e.target.value; hist.pageLimit = PAGE_SIZE; renderHistory(); });
  byId('time-filter').addEventListener('change', (e) => {
    hist.time = e.target.value;
    if (hist.time === 'custom' && !hist.customFrom && !hist.customTo) {
      const now = Date.now();
      hist.customFrom = toLocalInputValue(now - 24 * HOUR_MS);
      hist.customTo = toLocalInputValue(now);
    }
    hist.pageLimit = PAGE_SIZE;
    renderHistory();
  });

  byId('custom-from').addEventListener('input', (e) => { hist.customFrom = e.target.value; hist.pageLimit = PAGE_SIZE; renderFeed(); });
  byId('custom-to').addEventListener('input', (e) => { hist.customTo = e.target.value; hist.pageLimit = PAGE_SIZE; renderFeed(); });
  document.querySelectorAll('[data-dt-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const now = Date.now();
      const hrs = btn.dataset.dtPreset === '1h' ? 1 : (btn.dataset.dtPreset === '6h' ? 6 : 24);
      hist.customFrom = toLocalInputValue(now - hrs * HOUR_MS);
      hist.customTo = toLocalInputValue(now);
      byId('custom-from').value = hist.customFrom;
      byId('custom-to').value = hist.customTo;
      hist.pageLimit = PAGE_SIZE;
      renderFeed();
    });
  });

  byId('reset-filters-btn').addEventListener('click', resetAllFilters);
  byId('active-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-clear-facet]');
    if (!btn) return;
    const k = btn.dataset.clearFacet;
    if (k === 'status') hist.status = 'all';
    else if (k === 'source') hist.source = 'all';
    else if (k === 'group') hist.group = 'all';
    else if (k === 'project') { hist.project = 'all'; hist.session = 'all'; }
    else if (k === 'session') hist.session = 'all';
    else if (k === 'time') { hist.time = 'all'; hist.customFrom = ''; hist.customTo = ''; }
    else if (k === 'query') { hist.query = ''; byId('search-input').value = ''; byId('search-clear').hidden = true; }
    hist.pageLimit = PAGE_SIZE;
    renderHistory();
  });

  byId('feed-container').addEventListener('scroll', () => {
    const el = byId('feed-container');
    if (hist.pageLimit < hist.filtered.length && el.scrollTop + el.clientHeight >= el.scrollHeight - 120) {
      hist.pageLimit += PAGE_SIZE;
      renderFeed();
    }
  });

  byId('cleanup-trigger').addEventListener('click', (e) => {
    e.stopPropagation();
    setCleanupOpen(!hist.cleanupOpen);
  });
  byId('cleanup-popover').addEventListener('click', (e) => {
    e.stopPropagation();
    const pick = e.target.closest('[data-cleanup-pick]');
    if (pick) {
      hist.pendingCleanupKey = pick.dataset.cleanupPick;
      clearTimeout(cleanupResetTimer);
      cleanupResetTimer = setTimeout(() => {
        hist.pendingCleanupKey = null;
        if (hist.cleanupOpen) renderCleanupMenu();
      }, 5000);
      renderCleanupMenu();
      return;
    }
    if (e.target.closest('[data-cleanup-cancel]')) {
      hist.pendingCleanupKey = null;
      renderCleanupMenu();
      return;
    }
    const confirm = e.target.closest('[data-cleanup-confirm]');
    if (confirm) void executeCleanup(confirm.dataset.cleanupConfirm);
  });
  document.addEventListener('click', () => { if (hist.cleanupOpen) setCleanupOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && hist.cleanupOpen) setCleanupOpen(false); });

  byId('feed-container').addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-toggle]');
    if (toggle) {
      const id = toggle.dataset.toggle;
      hist.expandedId = hist.expandedId === id ? null : id;
      renderFeed();
      return;
    }
    const drillPrj = e.target.closest('[data-drill-project]');
    if (drillPrj) { hist.project = drillPrj.dataset.drillProject; hist.session = 'all'; hist.pageLimit = PAGE_SIZE; renderHistory(); return; }
    const drillSes = e.target.closest('[data-drill-session]');
    if (drillSes) { hist.session = drillSes.dataset.drillSession; hist.pageLimit = PAGE_SIZE; renderHistory(); return; }
    const drillGrp = e.target.closest('[data-drill-group]');
    if (drillGrp) { hist.group = drillGrp.dataset.drillGroup; hist.pageLimit = PAGE_SIZE; renderHistory(); return; }
    if (e.target.closest('[data-load-more]')) { hist.pageLimit += PAGE_SIZE; renderFeed(); return; }

    const copyTarget = e.target.closest('[data-copy-target]');
    if (copyTarget) { void copyText(copyTarget.dataset.copyTarget, t.copiedTarget); return; }
    const copyJson = e.target.closest('[data-copy-json]');
    if (copyJson) {
      const rec = hist.records.find((r) => r.id === copyJson.dataset.copyJson);
      if (rec) void copyText(JSON.stringify(BarkHistory.buildDiagnosticPayload(rec), null, 2), t.copiedJson);
      return;
    }
    const copyBody = e.target.closest('[data-copy-body]');
    if (copyBody) {
      const rec = hist.records.find((r) => r.id === copyBody.dataset.copyBody);
      if (rec) void copyText(`${rec.title}\n${rec.body || rec.markdown || ''}`, t.copiedText);
      return;
    }
    const delOne = e.target.closest('[data-delete-one]');
    if (delOne) {
      const id = delOne.dataset.deleteOne;
      const target = hist.records.find((r) => r.id === id);
      if (!target) return;
      const delRevBefore = remoteDeleteRevision;
      try {
        await BarkHistory.deleteByIds([id]);
        postSettingsMessage({ type: 'history-deleted', ids: [id] });
        const hasDeleteConflict = remoteDeleteRevision !== delRevBefore;
        if (hasDeleteConflict) {
          hist.lastDeleted = null;
          await loadHistory();
        } else {
          hist.lastDeleted = { records: [target], expandedId: hist.expandedId, delRev: remoteDeleteRevision };
          hist.records = hist.records.filter((r) => r.id !== id);
          if (hist.expandedId === id) hist.expandedId = null;
          showHistoryError('');
          renderHistory();
        }
        showToast(t.deletedOne, { undo: !hasDeleteConflict });
      } catch {
        showHistoryError(t.historyWriteError);
      }
      return;
    }
    if (e.target.closest('[data-go-token]')) { switchTab('config'); token.focus(); return; }
    if (e.target.closest('[data-go-config]') || e.target.closest('[data-empty-config]')) { switchTab('config'); return; }
    if (e.target.closest('[data-empty-reset]')) { resetAllFilters(); }
  });

  byId('toast-undo').addEventListener('click', async () => {
    if (!hist.lastDeleted?.records?.length || hist.lastDeleted.delRev !== remoteDeleteRevision) {
      hist.lastDeleted = null;
      byId('toast-undo').hidden = true;
      return;
    }
    const restored = hist.lastDeleted.records;
    const prevExpanded = hist.lastDeleted.expandedId;
    hist.lastDeleted = null;
    try {
      await BarkHistory.putRecords(restored);
      postSettingsMessage({ type: 'history-restored' });
      hist.expandedId = prevExpanded;
      await loadHistory();
      showToast(t.restored);
    } catch {
      showHistoryError(t.historyWriteError);
    }
  });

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
