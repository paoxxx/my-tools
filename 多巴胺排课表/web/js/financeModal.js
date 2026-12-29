// 计价规则 + 记账本（周/月/年/日统计）+ 学员对账单中心弹窗模块
import { minutesToTime, formatMoney, addDays, parseDateISO } from './timeUtils.js';
import { escapeHtml } from './grid.js';
import { saveCsvFile, copyToClipboard } from './bridge.js';

const overlay = document.getElementById('modalOverlay');
const card = document.getElementById('modalCard');

function shiftAnchor(periodType, anchorDate, delta) {
  const d = new Date(anchorDate);
  if (periodType === 'day') return addDays(d, delta);
  if (periodType === 'week') return addDays(d, delta * 7);
  if (periodType === 'month') return new Date(d.getFullYear(), d.getMonth() + delta, 1);
  if (periodType === 'year') return new Date(d.getFullYear() + delta, 0, 1);
  return d;
}

function buildWeChatBillText(bill, periodLabel) {
  const lines = [
    `📋【课时账单】${bill.studentName}`,
    `统计周期：${periodLabel}`,
    `────────────────`,
  ];
  bill.items.forEach((it, idx) => {
    const l = it.lesson;
    const hrs = +it.hours.toFixed(1);
    const feeText = it.fee > 0 ? formatMoney(it.fee) : (it.detail.isTrial ? '免费试听 ¥0' : '¥0');
    lines.push(
      `${idx + 1}. ${l.date.slice(5)} ${minutesToTime(l.startMin)}–${minutesToTime(l.endMin)} (${hrs}h) ${l.title} · ${feeText}`
    );
  });
  lines.push(`────────────────`);
  lines.push(`共 ${bill.totalCount} 节（${+bill.totalHours.toFixed(1)} 小时）`);
  lines.push(`费用合计：${formatMoney(bill.totalFee)}`);
  return lines.join('\n');
}

function buildCsvString(report) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['日期', '开始时间', '结束时间', '时长(h)', '学员', '课程名称', '课型分类', '计价说明', '金额(元)', '上课状态', '备注'];
  const rows = [headers.map(esc).join(',')];
  const statusMap = { planned: '待上课', done: '已完成', rescheduled: '已调课', canceled: '请假取消' };
  for (const it of report.items) {
    const l = it.lesson;
    rows.push([
      l.date,
      minutesToTime(l.startMin),
      minutesToTime(l.endMin),
      it.hours.toFixed(2),
      l.studentName || '',
      l.title || '',
      it.detail.label,
      it.detail.ruleDesc,
      it.fee,
      statusMap[l.status] || l.status,
      l.note || '',
    ].map(esc).join(','));
  }
  return rows.join('\n');
}

export function openFinanceModal(store, options = {}) {
  const {
    initialTab = 'stats',      // 'stats' | 'ledger' | 'bills' | 'pricing'
    focusDateIso = '',
    onEditLesson,
    onToast,
  } = options;

  let activeTab = initialTab;
  let periodType = focusDateIso ? 'day' : 'week'; // 'day' | 'week' | 'month' | 'year' | 'all'
  let anchorDate = focusDateIso ? parseDateISO(focusDateIso) : new Date(store.ui.weekStart || new Date());
  let typeFilter = 'all';      // all | regular | paid_trial | free_trial
  const expandedBills = new Set();

  // 计价规则编辑草稿
  let pricingDraft = JSON.parse(JSON.stringify(store.getPricing()));

  function closeFinance() {
    card.classList.remove('is-wide');
    overlay.classList.add('hidden');
    card.innerHTML = '';
  }

  function renderPeriodBar(report) {
    const canNav = periodType !== 'all';
    return `
      <div class="fin-period-bar">
        <div class="fin-period-pills">
          <button type="button" class="fin-p-btn${periodType === 'week' ? ' active' : ''}" data-period="week">周统计</button>
          <button type="button" class="fin-p-btn${periodType === 'month' ? ' active' : ''}" data-period="month">月统计</button>
          <button type="button" class="fin-p-btn${periodType === 'year' ? ' active' : ''}" data-period="year">年统计</button>
          <button type="button" class="fin-p-btn${periodType === 'all' ? ' active' : ''}" data-period="all">全部</button>
          ${periodType === 'day' ? `<button type="button" class="fin-p-btn active" data-period="day">单日</button>` : ''}
        </div>
        <div class="fin-period-nav">
          ${canNav ? `<button type="button" class="fin-nav-arrow" data-shift="-1" title="上一周期">‹</button>` : ''}
          <span class="fin-period-title">${escapeHtml(report.periodLabel)}</span>
          ${canNav ? `<button type="button" class="fin-nav-arrow" data-shift="1" title="下一周期">›</button>` : ''}
          ${canNav ? `<button type="button" class="fin-now-btn" data-jump-now>回到当前</button>` : ''}
        </div>
      </div>
    `;
  }

  function renderStatsTab(report) {
    const s = report.stats;
    const maxBarRev = Math.max(1, ...report.bars.map(b => b.revenue));
    const totalTrialCount = s.trialPaidCount + s.trialFreeCount;

    const regPct = s.totalRevenue > 0 ? Math.round((s.regularRevenue / s.totalRevenue) * 100) : 0;
    const trialPct = s.totalRevenue > 0 ? Math.max(0, 100 - regPct) : 0;

    return `
      ${renderPeriodBar(report)}

      <div class="fin-kpi-grid">
        <div class="ledger-stat-card c-gold">
          <span class="ledger-stat-label">🪙 本期总收入</span>
          <span class="ledger-stat-val">${formatMoney(s.totalRevenue)}</span>
          <span class="ledger-stat-sub">共 ${s.totalCount} 节 · ${s.totalHours.toFixed(1)} 小时</span>
        </div>
        <div class="ledger-stat-card c-cyan">
          <span class="ledger-stat-label">📘 正式课收入</span>
          <span class="ledger-stat-val">${formatMoney(s.regularRevenue)}</span>
          <span class="ledger-stat-sub">共 ${s.regularCount} 节 · ${s.regularHours.toFixed(1)} 小时</span>
        </div>
        <div class="ledger-stat-card c-pink">
          <span class="ledger-stat-label">🎁 试听课统计</span>
          <span class="ledger-stat-val">${totalTrialCount} 节</span>
          <span class="ledger-stat-sub">付费 ${s.trialPaidCount}节(${formatMoney(s.trialPaidRevenue)}) · 免费 ${s.trialFreeCount}节</span>
        </div>
        <div class="ledger-stat-card c-mint">
          <span class="ledger-stat-label">✓ 已上课产值</span>
          <span class="ledger-stat-val">${formatMoney(s.doneRevenue)}</span>
          <span class="ledger-stat-sub">已打卡 ${s.doneHours.toFixed(1)} 小时</span>
        </div>
      </div>

      <!-- 趋势柱状图 -->
      <div class="fin-panel-box">
        <div class="fin-panel-head">
          <span class="fin-panel-title">📈 ${periodType === 'week' ? '本周每日收入分布' : (periodType === 'month' ? '本月各周收入趋势' : (periodType === 'year' ? '全年12个月收入趋势' : '各月历史收入趋势'))}</span>
          <span class="fin-panel-sub">当前规则：${escapeHtml(store.getPricingSummaryText())}</span>
        </div>
        ${report.bars.length ? `
          <div class="fin-chart-bars ${report.bars.length > 8 ? 'is-dense' : ''}">
            ${report.bars.map(b => {
              const hPct = b.revenue > 0 ? Math.max(10, Math.round((b.revenue / maxBarRev) * 100)) : 3;
              return `
                <div class="fin-bar-col" title="${b.label} ${b.subLabel || ''}：收入 ${formatMoney(b.revenue)}，共 ${b.count} 节 ${b.hours.toFixed(1)}h">
                  <span class="fin-bar-val">${b.revenue > 0 ? formatMoney(b.revenue) : ''}</span>
                  <div class="fin-bar-track">
                    <div class="fin-bar-fill${b.revenue <= 0 ? ' is-empty' : ''}" style="height:${hPct}%;"></div>
                  </div>
                  <span class="fin-bar-lbl">${escapeHtml(b.label)}</span>
                  ${b.subLabel ? `<span class="fin-bar-sub">${escapeHtml(b.subLabel)}</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div class="empty-state">该周期暂无排课记录</div>`}
      </div>

      <!-- 收入结构占比 -->
      <div class="fin-panel-box">
        <div class="fin-panel-head">
          <span class="fin-panel-title">🧩 收入构成（正式课 vs 付费试听）</span>
          <button type="button" class="mp-mini-pill" data-goto-tab="pricing">⚙️ 调整正式/试听价</button>
        </div>
        <div class="fin-ratio-row">
          <span>正式课 ${formatMoney(s.regularRevenue)} (${regPct}%)</span>
          <span>付费试听 ${formatMoney(s.trialPaidRevenue)} (${trialPct}%)</span>
        </div>
        <div class="fin-progress-track">
          <div class="fin-progress-seg is-reg" style="width:${regPct}%"></div>
          <div class="fin-progress-seg is-trial" style="width:${trialPct}%"></div>
        </div>
      </div>
    `;
  }

  function renderLedgerTab(report) {
    const filteredRev = report.items.reduce((s, it) => s + it.fee, 0);
    const filteredHrs = report.items.reduce((s, it) => s + it.hours, 0);

    return `
      ${renderPeriodBar(report)}

      <div class="fin-filter-bar">
        <div class="fin-filter-group">
          <button type="button" class="fin-chip${typeFilter === 'all' ? ' active' : ''}" data-tf="all">全部课型</button>
          <button type="button" class="fin-chip${typeFilter === 'regular' ? ' active' : ''}" data-tf="regular">📘 正式课</button>
          <button type="button" class="fin-chip${typeFilter === 'paid_trial' ? ' active' : ''}" data-tf="paid_trial">💰 付费试听</button>
          <button type="button" class="fin-chip${typeFilter === 'free_trial' ? ' active' : ''}" data-tf="free_trial">🆓 免费试听</button>
        </div>
        <button type="button" class="fin-act-btn" id="btnExportCsv">📊 导出 CSV 账本</button>
      </div>

      <div class="fin-ledger-summary-bar">
        <span>共 <strong>${report.items.length}</strong> 笔记录 · <strong>${filteredHrs.toFixed(1)}h</strong> · 收入合计 <strong style="color:#b86200;">${formatMoney(filteredRev)}</strong></span>
        <span class="field-hint">点击任意一条可修改课程或单独调价</span>
      </div>

      <div class="fin-scroll-list">
        ${!report.items.length
          ? `<div class="empty-state">当前条件下暂无账本流水记录</div>`
          : report.items.map(it => {
              const l = it.lesson;
              const hrs = +it.hours.toFixed(1);
              const typeBadgeClass = it.detail.isTrial
                ? (it.fee > 0 ? 'is-trial-paid' : 'is-trial-free')
                : (it.detail.lessonType === 'other' ? 'is-other' : 'is-reg');
              return `
                <div class="fin-ledger-row">
                  <div class="fin-ledger-main" data-edit-lesson="${l.id}" title="点击编辑课程或单独改价">
                    <div class="fin-ledger-top">
                      <span class="fin-type-badge ${typeBadgeClass}">${escapeHtml(it.detail.label)}</span>
                      <strong class="fin-stu-name">${escapeHtml(l.studentName || '未填学员')}</strong>
                      <span class="fin-course-title">${escapeHtml(l.title)}</span>
                    </div>
                    <div class="fin-ledger-sub">
                      <span>${l.date} ${minutesToTime(l.startMin)}–${minutesToTime(l.endMin)} (${hrs}h)</span>
                      <span>·</span>
                      <span>${escapeHtml(it.detail.ruleDesc)}</span>
                      ${l.status === 'done' ? '<span class="fin-done-tag">✓已上课</span>' : ''}
                    </div>
                  </div>
                  <div class="fin-ledger-right">
                    <span class="fin-money-val${it.fee <= 0 ? ' is-zero' : ''}">${it.fee > 0 ? `🪙 ${formatMoney(it.fee)}` : '¥0 免费'}</span>
                  </div>
                </div>
              `;
            }).join('')
        }
      </div>
    `;
  }

  function renderBillsTab(report) {
    return `
      ${renderPeriodBar(report)}

      <div class="fin-ledger-summary-bar">
        <span>共 <strong>${report.bills.length}</strong> 位学员 · 本期账单合计 <strong style="color:#b86200;">${formatMoney(report.stats.totalRevenue)}</strong></span>
        <span class="field-hint">点击「复制微信账单」可直接发给学员/家长核对课时与费用</span>
      </div>

      <div class="fin-scroll-list">
        ${!report.bills.length
          ? `<div class="empty-state">本周期内暂无学员账单记录</div>`
          : report.bills.map(b => {
              const isExpanded = expandedBills.has(b.studentName);
              return `
                <div class="fin-bill-card">
                  <div class="fin-bill-head" data-expand-bill="${escapeHtml(b.studentName)}">
                    <div class="fin-bill-info">
                      <div class="fin-bill-name-row">
                        <span class="fin-bill-stu">👤 ${escapeHtml(b.studentName)}</span>
                        <span class="fin-bill-pill">${b.totalCount}节 · ${b.totalHours.toFixed(1)}h</span>
                        ${b.trialFreeCount > 0 ? `<span class="fin-type-badge is-trial-free">免费试听×${b.trialFreeCount}</span>` : ''}
                        ${b.trialPaidCount > 0 ? `<span class="fin-type-badge is-trial-paid">付费试听×${b.trialPaidCount}</span>` : ''}
                      </div>
                      <div class="fin-bill-money-sub">
                        本期合计 <strong style="color:#b86200;">${formatMoney(b.totalFee)}</strong>
                        ${b.regularCount > 0 ? ` · 正式课 ${b.regularCount} 节` : ''}
                      </div>
                    </div>
                    <div class="fin-bill-btns" onclick="event.stopPropagation()">
                      <button type="button" class="fin-act-btn" data-copy-bill="${escapeHtml(b.studentName)}">📋 复制微信账单</button>
                      <button type="button" class="fin-expand-btn" data-expand-bill="${escapeHtml(b.studentName)}">${isExpanded ? '收起▴' : '明细▾'}</button>
                    </div>
                  </div>
                  ${isExpanded ? `
                    <div class="fin-bill-details">
                      ${b.items.map(it => {
                        const l = it.lesson;
                        return `
                          <div class="fin-bill-detail-row">
                            <span>${l.date.slice(5)} ${minutesToTime(l.startMin)}–${minutesToTime(l.endMin)} · ${escapeHtml(l.title)} (${escapeHtml(it.detail.label)})</span>
                            <strong>${it.fee > 0 ? formatMoney(it.fee) : '免费 ¥0'}</strong>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')
        }
      </div>
    `;
  }

  function renderPricingTab() {
    const p = pricingDraft;
    const regPreview1 = p.regularMode === 'per_lesson' ? p.regularRate : p.regularRate;
    const regPreview2 = p.regularMode === 'per_lesson' ? p.regularRate : p.regularRate * 2;

    return `
      <div class="fin-pricing-wrap">
        <!-- 1. 正式课计价规则 -->
        <div class="fin-rule-card">
          <div class="fin-rule-head">
            <div>
              <h4 class="fin-rule-title">📘 正式课计价规则</h4>
              <p class="fin-rule-desc">所有普通正式排课默认按此标准自动计费</p>
            </div>
            <div class="segmented" id="regModeSeg">
              <button type="button" class="${p.regularMode === 'hourly' ? 'active' : ''}" data-reg-mode="hourly">按小时</button>
              <button type="button" class="${p.regularMode === 'per_lesson' ? 'active' : ''}" data-reg-mode="per_lesson">按节一口价</button>
            </div>
          </div>
          <div class="fin-rule-inputs">
            <div class="field" style="flex:1;">
              <label>${p.regularMode === 'hourly' ? '正式课每小时单价（元/小时）' : '正式课每节一口价（元/节）'}</label>
              <input id="prRegRate" type="number" min="0" step="10" value="${p.regularRate}" />
            </div>
            <div class="fin-preview-pill">
              <span>1h课 = <strong>${formatMoney(regPreview1)}</strong></span>
              <span>2h连堂 = <strong>${formatMoney(regPreview2)}</strong></span>
            </div>
          </div>
        </div>

        <!-- 2. 试听课计价规则（免费 / 付费自由切） -->
        <div class="fin-rule-card is-trial">
          <div class="fin-rule-head">
            <div>
              <h4 class="fin-rule-title">🎁 试听课计价规则（支持免费 / 付费灵活切换）</h4>
              <p class="fin-rule-desc">决定新排试听课默认免费还是收费；单节试听课仍可随时单独切换免费/收费</p>
            </div>
            <div class="fin-trial-switch" id="trialDefaultSeg">
              <button type="button" class="fin-ts-btn${!p.trialDefaultPaid ? ' active is-free' : ''}" data-trial-paid="0">🆓 默认免费 (¥0)</button>
              <button type="button" class="fin-ts-btn${p.trialDefaultPaid ? ' active is-paid' : ''}" data-trial-paid="1">💰 默认收费</button>
            </div>
          </div>
          <div class="fin-rule-inputs">
            <div class="field" style="width:165px;">
              <label>付费试听计价方式</label>
              <select id="prTrialMode">
                <option value="per_lesson" ${p.trialMode === 'per_lesson' ? 'selected' : ''}>按次一口价（元/次）</option>
                <option value="hourly" ${p.trialMode === 'hourly' ? 'selected' : ''}>按小时计价（元/小时）</option>
              </select>
            </div>
            <div class="field" style="flex:1;">
              <label>${p.trialMode === 'hourly' ? '付费试听每小时单价（元/h）' : '付费试听每次价格（元/次）'}</label>
              <input id="prTrialRate" type="number" min="0" step="10" value="${p.trialRate}" />
            </div>
            <div class="field" style="justify-content:flex-end;">
              <button type="button" id="btnSyncTrials" class="fin-act-btn" style="height:38px;" title="把已有试听课全部重置为遵循当前默认试听规则">🔄 同步现有试听课</button>
            </div>
          </div>
        </div>

        <!-- 3. 自定义课型价目表（按课程名关键词自动生效） -->
        <div class="fin-rule-card">
          <div class="fin-rule-head">
            <div>
              <h4 class="fin-rule-title">✨ 自定义专项课型价目（可选）</h4>
              <p class="fin-rule-desc">勾选启用后，正式课名称包含对应关键词时自动优先按此单价计算</p>
            </div>
            <button type="button" id="btnAddCustomRule" class="mini-add-btn">+ 新增课型价</button>
          </div>
          <div class="fin-custom-rule-list">
            ${!(p.customRules || []).length
              ? `<div class="field-hint" style="padding:6px 2px;">暂无自定义课型价，点击右上角「+ 新增课型价」可按需添加。</div>`
              : p.customRules.map((r, idx) => `
                  <div class="fin-crule-row" data-ridx="${idx}">
                    <input type="checkbox" class="fin-cr-chk" data-cr="enabled" data-ridx="${idx}" ${r.enabled ? 'checked' : ''} title="启用此规则" />
                    <input type="text" class="fin-cr-inp" data-cr="name" data-ridx="${idx}" value="${escapeHtml(r.name)}" placeholder="规则名称" style="width:110px;" />
                    <input type="text" class="fin-cr-inp" data-cr="keyword" data-ridx="${idx}" value="${escapeHtml(r.keyword)}" placeholder="匹配关键词" style="width:92px;" />
                    <select class="fin-cr-sel" data-cr="mode" data-ridx="${idx}">
                      <option value="hourly" ${r.mode === 'hourly' ? 'selected' : ''}>元/小时</option>
                      <option value="per_lesson" ${r.mode === 'per_lesson' ? 'selected' : ''}>元/节</option>
                    </select>
                    <input type="number" min="0" step="10" class="fin-cr-inp" data-cr="rate" data-ridx="${idx}" value="${r.rate}" style="width:82px;" />
                    <button type="button" class="mark-mini-btn del" data-del-rule="${idx}" title="删除规则">×</button>
                  </div>
                `).join('')
            }
          </div>
        </div>

        <div class="fin-pricing-save-bar">
          <span class="field-hint">💡 提示：排课弹窗和左下角文字排课台（如写“免费试听”或“收费试听100元”）都支持单节随时覆盖规则。</span>
          <button type="button" id="btnSavePricing" class="btn-submit">💾 保存计价规则并重算</button>
        </div>
      </div>
    `;
  }

  function render() {
    card.classList.add('is-wide');
    const report = store.getPeriodFinanceReport(periodType, anchorDate, { typeFilter });

    let bodyHtml = '';
    if (activeTab === 'stats') bodyHtml = renderStatsTab(report);
    else if (activeTab === 'ledger') bodyHtml = renderLedgerTab(report);
    else if (activeTab === 'bills') bodyHtml = renderBillsTab(report);
    else bodyHtml = renderPricingTab();

    card.innerHTML = `
      <div class="modal-header fin-modal-header">
        <div class="fin-header-left">
          <h3 class="modal-title">🪙 财务账本 · 账单与计价规则</h3>
          <div class="fin-tabs">
            <button type="button" class="fin-tab${activeTab === 'stats' ? ' active' : ''}" data-fin-tab="stats">📊 统计概览</button>
            <button type="button" class="fin-tab${activeTab === 'ledger' ? ' active' : ''}" data-fin-tab="ledger">📒 流水账本</button>
            <button type="button" class="fin-tab${activeTab === 'bills' ? ' active' : ''}" data-fin-tab="bills">🧾 学员账单</button>
            <button type="button" class="fin-tab${activeTab === 'pricing' ? ' active' : ''}" data-fin-tab="pricing">💰 计价规则</button>
          </div>
        </div>
        <button type="button" class="modal-close" data-fin-close>×</button>
      </div>
      <div class="fin-body">
        ${bodyHtml}
      </div>
    `;

    overlay.classList.remove('hidden');

    // 绑定通用事件
    card.querySelector('[data-fin-close]')?.addEventListener('click', closeFinance);

    card.querySelectorAll('[data-fin-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.finTab;
        if (activeTab === 'pricing') {
          pricingDraft = JSON.parse(JSON.stringify(store.getPricing()));
        }
        render();
      });
    });

    card.querySelectorAll('[data-goto-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.gotoTab;
        if (activeTab === 'pricing') {
          pricingDraft = JSON.parse(JSON.stringify(store.getPricing()));
        }
        render();
      });
    });

    card.querySelectorAll('[data-period]').forEach(btn => {
      btn.addEventListener('click', () => {
        periodType = btn.dataset.period;
        render();
      });
    });

    card.querySelectorAll('[data-shift]').forEach(btn => {
      btn.addEventListener('click', () => {
        anchorDate = shiftAnchor(periodType, anchorDate, Number(btn.dataset.shift));
        render();
      });
    });

    card.querySelector('[data-jump-now]')?.addEventListener('click', () => {
      anchorDate = new Date();
      render();
    });

    // 流水账本筛选与操作
    card.querySelectorAll('[data-tf]').forEach(btn => {
      btn.addEventListener('click', () => {
        typeFilter = btn.dataset.tf;
        render();
      });
    });

    card.querySelectorAll('[data-edit-lesson]').forEach(el => {
      el.addEventListener('click', () => {
        const lesson = store.data.lessons.find(l => l.id === el.dataset.editLesson);
        if (lesson && onEditLesson) {
          closeFinance();
          onEditLesson(lesson);
        }
      });
    });

    card.querySelector('#btnExportCsv')?.addEventListener('click', async () => {
      const csv = buildCsvString(report);
      const safeName = report.periodLabel.replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, '_');
      const res = await saveCsvFile(`多巴胺排课账本-${safeName}.csv`, csv);
      if (res?.ok) onToast?.('📊 CSV 账本已导出（可用 Excel / Numbers 直接打开）', 'success');
    });

    // 学员账单展开 / 复制微信账单
    card.querySelectorAll('[data-expand-bill]').forEach(el => {
      el.addEventListener('click', () => {
        const name = el.dataset.expandBill;
        if (expandedBills.has(name)) expandedBills.delete(name);
        else expandedBills.add(name);
        render();
      });
    });

    card.querySelectorAll('[data-copy-bill]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const name = btn.dataset.copyBill;
        const bill = report.bills.find(b => b.studentName === name);
        if (!bill) return;
        const text = buildWeChatBillText(bill, report.periodLabel);
        const ok = await copyToClipboard(text);
        onToast?.(ok ? `📋 已复制「${name}」微信账单，可直接粘贴发送！` : '复制失败，请重试', ok ? 'pink' : 'default');
      });
    });

    // 计价规则 Tab 事件绑定
    if (activeTab === 'pricing') {
      card.querySelectorAll('[data-reg-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          pricingDraft.regularMode = btn.dataset.regMode;
          render();
        });
      });

      card.querySelector('#prRegRate')?.addEventListener('input', (e) => {
        pricingDraft.regularRate = Math.max(0, Number(e.target.value) || 0);
      });

      card.querySelectorAll('[data-trial-paid]').forEach(btn => {
        btn.addEventListener('click', () => {
          pricingDraft.trialDefaultPaid = btn.dataset.trialPaid === '1';
          render();
        });
      });

      card.querySelector('#prTrialMode')?.addEventListener('change', (e) => {
        pricingDraft.trialMode = e.target.value;
        render();
      });

      card.querySelector('#prTrialRate')?.addEventListener('input', (e) => {
        pricingDraft.trialRate = Math.max(0, Number(e.target.value) || 0);
      });

      card.querySelectorAll('[data-cr]').forEach(el => {
        const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(evt, () => {
          const idx = Number(el.dataset.ridx);
          const field = el.dataset.cr;
          const rule = pricingDraft.customRules[idx];
          if (!rule) return;
          if (field === 'enabled') rule.enabled = el.checked;
          else if (field === 'rate') rule.rate = Math.max(0, Number(el.value) || 0);
          else rule[field] = el.value;
        });
      });

      card.querySelector('#btnAddCustomRule')?.addEventListener('click', () => {
        pricingDraft.customRules = pricingDraft.customRules || [];
        pricingDraft.customRules.push({
          id: `rule_${Date.now().toString(36)}`,
          name: '专项课型',
          keyword: '专项',
          mode: 'hourly',
          rate: 220,
          enabled: true,
        });
        render();
      });

      card.querySelectorAll('[data-del-rule]').forEach(btn => {
        btn.addEventListener('click', () => {
          pricingDraft.customRules.splice(Number(btn.dataset.delRule), 1);
          render();
        });
      });

      card.querySelector('#btnSyncTrials')?.addEventListener('click', () => {
        store.updatePricing(pricingDraft);
        const cnt = store.resetTrialLessonsToAuto();
        onToast?.(`🔄 已保存规则，并将 ${cnt} 节试听课同步按当前默认规则计价`, 'pink');
        render();
      });

      card.querySelector('#btnSavePricing')?.addEventListener('click', () => {
        store.updatePricing(pricingDraft);
        onToast?.(`💰 计价规则已生效：${store.getPricingSummaryText()}`, 'success');
        render();
      });
    }
  }

  render();
}
