// 弹窗管理模块：课程编辑（含正式/试听计价、收款状态与冲突预警）、学员档案编辑、课程积木编辑、时间标尺设置
import { DOPAMINE_PALETTE, getColorById, FLUORESCENT_PRESETS, DEFAULT_FLUORESCENT_MARKS } from './palette.js';
import { minutesToTime, timeToMinutes, formatMoney, getWeekDates } from './timeUtils.js';
import { inferLessonType } from './store.js';
import { escapeHtml } from './grid.js';

const overlay = document.getElementById('modalOverlay');
const card = document.getElementById('modalCard');

export function closeModal() {
  card.classList.remove('is-wide');
  overlay.classList.add('hidden');
  card.innerHTML = '';
}

overlay.addEventListener('click', (e) => {
  if (e.target === overlay) closeModal();
});

function renderColorPickerHtml(selectedId) {
  return `
    <div class="color-picker-grid" data-color-picker>
      ${DOPAMINE_PALETTE.map(c => `
        <button type="button" class="color-swatch${c.id === selectedId ? ' selected' : ''}"
          data-color-id="${c.id}" title="${c.name}"
          style="background:${c.grad};box-shadow:0 3px 10px ${c.shadow};"></button>
      `).join('')}
    </div>
  `;
}

function bindColorPicker(container, onChange) {
  container.addEventListener('click', (e) => {
    const sw = e.target.closest('.color-swatch');
    if (!sw) return;
    container.querySelectorAll('.color-swatch').forEach(el => el.classList.remove('selected'));
    sw.classList.add('selected');
    onChange(sw.dataset.colorId);
  });
}

// 1. 排课 / 编辑课程弹窗（含正式/试听课计价、收款状态、荧光特殊标记 & 实时重复时间检测）
export function openLessonModal(store, initialData, onSubmit, onDelete) {
  const isEdit = Boolean(initialData.id);
  let selectedColor = initialData.colorId || 'pink';
  let selectedStatus = initialData.status || 'planned';
  let selectedMarkId = initialData.markId || '';
  let selectedType = inferLessonType(initialData);
  let selectedPricingMode = initialData.pricingMode || (
    initialData.billable === false
      ? 'free'
      : (initialData.customFee !== null && initialData.customFee !== undefined && initialData.customFee !== '' ? 'custom' : 'auto')
  );
  const students = store.data.students;
  const marks = store.data.marks || [];
  const pricing = store.getPricing();

  card.classList.remove('is-wide');
  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${isEdit ? '编辑课程安排' : '快速排一节新课'}</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <form id="lessonForm" class="form-grid">
      <div id="modalConflictWarn" class="nlp-feedback is-warning hidden"></div>

      <div class="field">
        <label>学员姓名（输入新名字会自动记住到学员名册）</label>
        <input id="fStudent" type="text" placeholder="如：张大大 / 巴旦木（自习备课可留空）" value="${escapeHtml(initialData.studentName || '')}" autocomplete="off" />
        ${students.length ? `
          <div id="stuQuickPills" class="student-suggest-pills">
            ${students.slice(0, 10).map(s => {
              const sc = getColorById(s.colorId);
              return `<button type="button" class="stu-quick-pill" data-stu-name="${escapeHtml(s.name)}" data-stu-color="${s.colorId}" data-stu-course="${escapeHtml(s.defaultCourse || '')}">
                <span class="stu-quick-dot" style="background:${sc.main}"></span>${escapeHtml(s.name)}
              </button>`;
            }).join('')}
          </div>
        ` : ''}
      </div>

      <div class="field">
        <label>课程名称</label>
        <input id="fTitle" type="text" required placeholder="如：一对一结构化精讲" value="${escapeHtml(initialData.title || '')}" />
        ${!isEdit && store.data.modules.length ? `
          <div class="preset-row">
            ${store.data.modules.slice(0, 5).map(m => `
              <button type="button" class="preset-btn" data-mod-fill="${m.id}">${escapeHtml(m.title)}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="form-row-3">
        <div class="field">
          <label>日期</label>
          <input id="fDate" type="date" required value="${initialData.date}" />
        </div>
        <div class="field">
          <label>开始时间</label>
          <input id="fStart" type="time" required value="${minutesToTime(initialData.startMin)}" />
        </div>
        <div class="field">
          <label>结束时间</label>
          <input id="fEnd" type="time" required value="${minutesToTime(initialData.endMin)}" />
        </div>
      </div>

      <div class="preset-row">
        <span class="field-hint" style="line-height:26px;">快速时长：</span>
        <button type="button" class="preset-btn" data-dur="30">30分</button>
        <button type="button" class="preset-btn" data-dur="60">1小时</button>
        <button type="button" class="preset-btn" data-dur="90">1.5小时</button>
        <button type="button" class="preset-btn" data-dur="120">2小时</button>
      </div>

      <!-- 课型与计价规则区 -->
      <div class="lesson-pricing-box">
        <div class="field">
          <label>课型分类与计价方式</label>
          <div class="status-pills" id="lessonTypePills">
            <button type="button" class="status-opt${selectedType === 'regular' ? ' active' : ''}" data-ltype="regular">📘 正式课</button>
            <button type="button" class="status-opt${selectedType === 'trial' ? ' active' : ''}" data-ltype="trial">🎁 试听课</button>
            <button type="button" class="status-opt${selectedType === 'other' ? ' active' : ''}" data-ltype="other">📝 教研/不计费</button>
          </div>
        </div>

        <div id="pricingModeRow" class="field" style="margin-top:8px;">
          <div class="status-pills" id="pricingModePills"></div>
        </div>

        <div class="field" style="margin-top:8px;">
          <label id="feeInputLabel">🪙 本节费用（留空按规则自动计算）</label>
          <input id="fCustomFee" type="number" min="0" step="10" placeholder="自动计算" value="${initialData.customFee ?? ''}" />
        </div>
        <div id="liveFeePreview" class="live-fee-preview"></div>
      </div>

      <div class="field">
        <label>课程状态</label>
        <div class="status-pills" id="statusPills">
          <button type="button" class="status-opt${selectedStatus === 'planned' ? ' active' : ''}" data-status="planned">待上课</button>
          <button type="button" class="status-opt${selectedStatus === 'done' ? ' active' : ''}" data-status="done">✓ 已完成</button>
          <button type="button" class="status-opt${selectedStatus === 'rescheduled' ? ' active' : ''}" data-status="rescheduled">已调课</button>
          <button type="button" class="status-opt${selectedStatus === 'canceled' ? ' active' : ''}" data-status="canceled">请假取消</button>
        </div>
      </div>

      <div class="field">
        <label>⚡ 荧光粗框特殊标记（底色自动按8色2小时彩虹渐变显示）</label>
        <div class="status-pills" id="markSelectPills">
          <button type="button" class="status-opt${!selectedMarkId ? ' active' : ''}" data-pick-mark="">无标记</button>
          ${marks.map(m => `
            <button type="button" class="status-opt${selectedMarkId === m.id ? ' active' : ''}" data-pick-mark="${m.id}"
              style="border-color:${m.color};box-shadow:inset 0 0 0 1.5px ${m.color};">
              ${escapeHtml(m.emoji || '⚡')} ${escapeHtml(m.name)}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label>课程备注 / 教学重点</label>
        <textarea id="fNote" placeholder="如：第5节 · 综合分析串子法练习">${escapeHtml(initialData.note || '')}</textarea>
      </div>

      <div class="modal-footer">
        ${isEdit ? `<button type="button" id="btnDelLesson" class="btn-danger">删除此课</button>` : '<span></span>'}
        <div class="modal-footer-right">
          <button type="button" class="btn-secondary" data-close>取消</button>
          <button type="submit" class="btn-submit">${isEdit ? '保存修改' : '确认排课'}</button>
        </div>
      </div>
    </form>
  `;

  overlay.classList.remove('hidden');

  const fStudent = card.querySelector('#fStudent');
  const fTitle = card.querySelector('#fTitle');
  const fDate = card.querySelector('#fDate');
  const fStart = card.querySelector('#fStart');
  const fEnd = card.querySelector('#fEnd');
  const fCustomFee = card.querySelector('#fCustomFee');
  const warnBox = card.querySelector('#modalConflictWarn');
  const pricingModePills = card.querySelector('#pricingModePills');
  const liveFeePreview = card.querySelector('#liveFeePreview');

  function renderPricingModePills() {
    if (selectedType === 'trial') {
      const defText = pricing.trialDefaultPaid
        ? `默认收费(¥${pricing.trialRate}${pricing.trialMode === 'hourly' ? '/h' : '/次'})`
        : '默认免费(¥0)';
      pricingModePills.innerHTML = `
        <button type="button" class="status-opt${selectedPricingMode === 'auto' ? ' active' : ''}" data-pmode="auto">⚙️ ${defText}</button>
        <button type="button" class="status-opt${selectedPricingMode === 'free' ? ' active' : ''}" data-pmode="free">🆓 本节免费试听</button>
        <button type="button" class="status-opt${selectedPricingMode === 'paid_trial' ? ' active' : ''}" data-pmode="paid_trial">💰 本节付费试听</button>
        <button type="button" class="status-opt${selectedPricingMode === 'custom' ? ' active' : ''}" data-pmode="custom">✎ 一口价</button>
      `;
    } else if (selectedType === 'other') {
      pricingModePills.innerHTML = `
        <button type="button" class="status-opt active" data-pmode="free">📝 教研/内部事务不计费 (¥0)</button>
      `;
    } else {
      pricingModePills.innerHTML = `
        <button type="button" class="status-opt${selectedPricingMode === 'auto' ? ' active' : ''}" data-pmode="auto">⚙️ 按正式课规则</button>
        <button type="button" class="status-opt${selectedPricingMode === 'free' ? ' active' : ''}" data-pmode="free">🆓 本节免单(¥0)</button>
        <button type="button" class="status-opt${selectedPricingMode === 'custom' ? ' active' : ''}" data-pmode="custom">✎ 自定义一口价</button>
      `;
    }
  }

  const checkLiveConflictAndFee = () => {
    const sMin = timeToMinutes(fStart.value);
    const eMin = timeToMinutes(fEnd.value);
    if (eMin > sMin) {
      const customRaw = fCustomFee.value.trim();
      const simLesson = {
        title: fTitle.value.trim() || '一对一课程',
        studentName: fStudent.value.trim(),
        startMin: sMin,
        endMin: eMin,
        status: selectedStatus,
        lessonType: selectedType,
        pricingMode: customRaw !== '' ? 'custom' : selectedPricingMode,
        billable: selectedType !== 'other' && selectedPricingMode !== 'free',
        customFee: customRaw !== '' ? Number(customRaw) : null,
      };
      const detail = store.getLessonPricingDetail(simLesson);
      fCustomFee.placeholder = detail.fee > 0 ? `当前按规则：${formatMoney(detail.fee)}` : '当前：¥0（免费）';
      liveFeePreview.innerHTML = `<span>计费预览：<strong>${detail.fee > 0 ? formatMoney(detail.fee) : '¥0 免费'}</strong>（${escapeHtml(detail.ruleDesc)}）</span>`;

      const hits = store.findConflicts(fDate.value, sMin, eMin, initialData.id || null);
      if (hits.length) {
        warnBox.classList.remove('hidden');
        warnBox.innerHTML = `<div class="fb-text">⚠️ <strong>时间重叠提示</strong>：该时段已有「${escapeHtml(hits[0].studentName || hits[0].title)}」(${minutesToTime(hits[0].startMin)}–${minutesToTime(hits[0].endMin)})，保存后将并排显示。</div>`;
      } else {
        warnBox.classList.add('hidden');
      }
    }
  };

  renderPricingModePills();
  fDate.addEventListener('change', checkLiveConflictAndFee);
  fStart.addEventListener('change', checkLiveConflictAndFee);
  fEnd.addEventListener('change', checkLiveConflictAndFee);
  fCustomFee.addEventListener('input', () => {
    if (fCustomFee.value.trim() !== '') {
      selectedPricingMode = 'custom';
      renderPricingModePills();
    } else if (selectedPricingMode === 'custom') {
      selectedPricingMode = 'auto';
      renderPricingModePills();
    }
    checkLiveConflictAndFee();
  });
  fTitle.addEventListener('input', () => {
    if (/试听/.test(fTitle.value) && selectedType !== 'trial') {
      selectedType = 'trial';
      selectedPricingMode = 'auto';
      card.querySelectorAll('#lessonTypePills .status-opt').forEach(b => b.classList.toggle('active', b.dataset.ltype === 'trial'));
      renderPricingModePills();
    }
    checkLiveConflictAndFee();
  });
  checkLiveConflictAndFee();

  const selectColorUI = (cid) => {
    selectedColor = cid;
  };

  card.querySelector('#lessonTypePills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ltype]');
    if (!btn) return;
    selectedType = btn.dataset.ltype;
    if (selectedType === 'other') {
      selectedPricingMode = 'free';
      fCustomFee.value = '';
    } else if (selectedPricingMode === 'paid_trial' && selectedType !== 'trial') {
      selectedPricingMode = 'auto';
    } else if (selectedType !== 'other' && selectedPricingMode === 'free') {
      selectedPricingMode = 'auto';
    }
    card.querySelectorAll('#lessonTypePills .status-opt').forEach(b => b.classList.toggle('active', b === btn));
    renderPricingModePills();
    checkLiveConflictAndFee();
  });

  pricingModePills.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pmode]');
    if (!btn) return;
    selectedPricingMode = btn.dataset.pmode;
    if (selectedPricingMode !== 'custom') {
      fCustomFee.value = '';
    } else {
      fCustomFee.focus();
    }
    renderPricingModePills();
    checkLiveConflictAndFee();
  });

  card.querySelector('#markSelectPills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-mark]');
    if (!btn) return;
    selectedMarkId = btn.dataset.pickMark;
    card.querySelectorAll('#markSelectPills .status-opt').forEach(b => b.classList.toggle('active', b === btn));
  });

  card.querySelector('#stuQuickPills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('.stu-quick-pill');
    if (!pill) return;
    fStudent.value = pill.dataset.stuName;
    if (pill.dataset.stuColor) selectColorUI(pill.dataset.stuColor);
    if (!fTitle.value.trim() && pill.dataset.stuCourse) {
      fTitle.value = pill.dataset.stuCourse;
    }
    checkLiveConflictAndFee();
  });

  fStudent.addEventListener('input', () => {
    const q = fStudent.value.trim().toLowerCase();
    card.querySelectorAll('.stu-quick-pill').forEach(p => {
      const hit = !q || p.dataset.stuName.toLowerCase().includes(q);
      p.style.display = hit ? '' : 'none';
    });
  });

  card.querySelectorAll('[data-mod-fill]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mod = store.data.modules.find(m => m.id === btn.dataset.modFill);
      if (!mod) return;
      fTitle.value = mod.title;
      selectColorUI(mod.colorId);
      selectedType = inferLessonType({ title: mod.title, studentName: fStudent.value.trim() });
      selectedPricingMode = mod.billable === false ? 'free' : 'auto';
      card.querySelectorAll('#lessonTypePills .status-opt').forEach(b => b.classList.toggle('active', b.dataset.ltype === selectedType));
      renderPricingModePills();
      const startM = timeToMinutes(fStart.value);
      fEnd.value = minutesToTime(Math.min(24 * 60, startM + mod.duration));
      if (!card.querySelector('#fNote').value.trim() && mod.note) {
        card.querySelector('#fNote').value = mod.note;
      }
      checkLiveConflictAndFee();
    });
  });

  card.querySelectorAll('[data-dur]').forEach(btn => {
    btn.addEventListener('click', () => {
      const dur = Number(btn.dataset.dur);
      const startM = timeToMinutes(fStart.value);
      fEnd.value = minutesToTime(Math.min(24 * 60, startM + dur));
      checkLiveConflictAndFee();
    });
  });

  card.querySelector('#statusPills').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    selectedStatus = btn.dataset.status;
    card.querySelectorAll('#statusPills .status-opt').forEach(b => b.classList.toggle('active', b === btn));
    checkLiveConflictAndFee();
  });

  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));

  card.querySelector('#btnDelLesson')?.addEventListener('click', () => {
    onDelete(initialData.id);
    closeModal();
  });

  card.querySelector('#lessonForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const sMin = timeToMinutes(fStart.value);
    let eMin = timeToMinutes(fEnd.value);
    if (eMin <= sMin) eMin = Math.min(24 * 60, sMin + store.data.settings.snapMinutes);

    const customFeeRaw = fCustomFee.value.trim();
    const finalPricingMode = customFeeRaw !== '' ? 'custom' : selectedPricingMode;
    const isBillable = selectedType !== 'other' && finalPricingMode !== 'free';

    onSubmit({
      id: initialData.id,
      studentName: fStudent.value.trim(),
      title: fTitle.value.trim() || '一对一课程',
      date: fDate.value,
      startMin: sMin,
      endMin: eMin,
      status: selectedStatus,
      colorId: selectedColor,
      markId: selectedMarkId,
      note: card.querySelector('#fNote').value.trim(),
      lessonType: selectedType,
      pricingMode: finalPricingMode,
      billable: isBillable,
      customFee: customFeeRaw === '' ? null : Number(customFeeRaw),
    });
    closeModal();
  });

  setTimeout(() => (initialData.studentName ? fTitle.focus() : fStudent.focus()), 40);
}

// 2. 排课收入记账本弹窗
export function openLedgerModal(store, focusDateIso = '', onSaveRate) {
  const weekDates = getWeekDates(store.ui.weekStart);
  const summary = store.getRevenueSummary(weekDates);
  const rate = store.data.settings.hourlyRate || 200;

  const listLessons = store.data.lessons
    .filter(l => {
      if (l.status === 'canceled') return false;
      if (focusDateIso) return l.date === focusDateIso;
      return weekDates.some(d => d.iso === l.date);
    })
    .sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date.localeCompare(b.date)));

  const focusTotal = listLessons.reduce((s, l) => s + store.getLessonFee(l), 0);
  const focusHrs = listLessons.reduce((s, l) => s + (l.endMin - l.startMin) / 60, 0);

  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">🪙 排课收入记账本</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <div class="form-grid">
      <div class="ledger-cards">
        <div class="ledger-stat-card c-gold">
          <span class="ledger-stat-label">🪙 本周排课收入</span>
          <span class="ledger-stat-val">${formatMoney(summary.weekTotal)}</span>
          <span class="ledger-stat-sub">已打卡实收 ${formatMoney(summary.weekDone)}</span>
        </div>
        <div class="ledger-stat-card c-pink">
          <span class="ledger-stat-label">📅 本月累计收入</span>
          <span class="ledger-stat-val">${formatMoney(summary.monthTotal)}</span>
          <span class="ledger-stat-sub">今日收入 ${formatMoney(summary.todayTotal)}</span>
        </div>
        <div class="ledger-stat-card c-cyan">
          <span class="ledger-stat-label">💎 历史总计收入</span>
          <span class="ledger-stat-val">${formatMoney(summary.allTotal)}</span>
          <span class="ledger-stat-sub">全部已上 ${formatMoney(summary.allDone)}</span>
        </div>
        <div class="ledger-stat-card c-mint">
          <span class="ledger-stat-label">⚡ 当前课时单价</span>
          <span class="ledger-stat-val">${formatMoney(rate)}/h</span>
          <span class="ledger-stat-sub">2小时连堂 = ${formatMoney(rate * 2)}</span>
        </div>
      </div>

      <form id="rateForm" class="form-row" style="align-items:flex-end;">
        <div class="field">
          <label>修改每小时标准单价（元/小时）</label>
          <input id="lRate" type="number" min="0" step="10" value="${rate}" />
        </div>
        <button type="submit" class="btn-submit" style="height:38px;">更新单价</button>
      </form>

      <div class="field">
        <label>${focusDateIso ? `${focusDateIso} 当日收入明细（共 ${focusHrs.toFixed(1)}h · 🪙 ${formatMoney(focusTotal)}）` : `本周收入流水明细（共 ${focusHrs.toFixed(1)}h · 🪙 ${formatMoney(focusTotal)}）`}</label>
        <div class="ledger-list">
          ${!listLessons.length
            ? `<div class="empty-state" style="padding:14px;">暂无计费课程记录</div>`
            : listLessons.map(l => {
                const fee = store.getLessonFee(l);
                const hrs = +((l.endMin - l.startMin) / 60).toFixed(1);
                return `
                  <div class="ledger-row">
                    <div class="ledger-row-left">
                      <span class="ledger-row-title">${escapeHtml(l.studentName || '无学员')} · ${escapeHtml(l.title)}</span>
                      <span class="ledger-row-sub">${l.date} ${minutesToTime(l.startMin)}–${minutesToTime(l.endMin)} (${hrs}h)${l.status === 'done' ? ' · ✓已上' : ''}</span>
                    </div>
                    <span class="ledger-row-money">🪙 ${formatMoney(fee)}</span>
                  </div>
                `;
              }).join('')
          }
        </div>
      </div>

      ${summary.studentRanking.length ? `
        <div class="field">
          <label>学员累计收入贡献</label>
          <div class="ledger-list" style="max-height:130px;">
            ${summary.studentRanking.slice(0, 10).map(r => `
              <div class="ledger-row">
                <div class="ledger-row-left">
                  <span class="ledger-row-title">👤 ${escapeHtml(r.name)}</span>
                  <span class="ledger-row-sub">共 ${r.count} 节 · ${r.hours.toFixed(1)} 小时</span>
                </div>
                <span class="ledger-row-money">🪙 ${formatMoney(r.revenue)}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="modal-footer">
        ${focusDateIso ? `<button type="button" id="btnShowWeekLedger" class="btn-secondary">看本周全部</button>` : '<span></span>'}
        <button type="button" class="btn-secondary" data-close>关闭</button>
      </div>
    </div>
  `;

  overlay.classList.remove('hidden');
  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  card.querySelector('#btnShowWeekLedger')?.addEventListener('click', () => {
    openLedgerModal(store, '', onSaveRate);
  });
  card.querySelector('#rateForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const newRate = Math.max(0, Number(card.querySelector('#lRate').value) || 0);
    onSaveRate(newRate);
    openLedgerModal(store, focusDateIso, onSaveRate);
  });
}

// 3. 时间标尺与吸附规格弹窗
export function openRulerModal(store, onSave) {
  const s = store.data.settings;
  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">⏱️ 时间标尺与吸附规格</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <form id="rulerForm" class="form-grid">
      <div class="field">
        <label>拖拽/缩放吸附精度（分钟）</label>
        <div class="preset-row" style="margin-bottom:6px;">
          <button type="button" class="preset-btn" data-set-snap="15">15 分钟</button>
          <button type="button" class="preset-btn" data-set-snap="30">30 分钟（默认）</button>
          <button type="button" class="preset-btn" data-set-snap="45">45 分钟</button>
          <button type="button" class="preset-btn" data-set-snap="60">60 分钟</button>
        </div>
        <input id="rSnap" type="number" min="5" max="120" step="5" value="${s.snapMinutes}" />
        <span class="field-hint">可自由输入 5–120 分钟（如 10、15、20、30、45）</span>
      </div>

      <div class="field">
        <label>网格辅助刻度线间隔（分钟）</label>
        <div class="preset-row" style="margin-bottom:6px;">
          <button type="button" class="preset-btn" data-set-grid="15">每 15 分钟</button>
          <button type="button" class="preset-btn" data-set-grid="30">每 30 分钟</button>
          <button type="button" class="preset-btn" data-set-grid="60">仅整点</button>
        </div>
        <input id="rGridStep" type="number" min="10" max="60" step="5" value="${s.gridStepMinutes}" />
      </div>

      <div class="field">
        <label>时间标尺大小（每小时行高像素 px，纵向可自由滚动放大）</label>
        <div class="preset-row" style="margin-bottom:6px;">
          <button type="button" class="preset-btn" data-set-height="96">紧凑 96px</button>
          <button type="button" class="preset-btn" data-set-height="128">大字舒适 128px</button>
          <button type="button" class="preset-btn" data-set-height="160">宽敞 160px</button>
          <button type="button" class="preset-btn" data-set-height="196">超大 196px</button>
        </div>
        <div class="form-row">
          <input id="rHeightRange" type="range" min="64" max="220" step="4" value="${s.hourHeight}" style="padding:0;" />
          <input id="rHeightNum" type="number" min="64" max="220" step="4" value="${s.hourHeight}" />
        </div>
        <span class="field-hint">数值越大，半小时卡片越高，时间和学员大字越舒展</span>
      </div>

      <div class="form-row">
        <div class="field">
          <label>每日最早小时（0–12）</label>
          <input id="rStartHour" type="number" min="0" max="12" value="${s.startHour}" />
        </div>
        <div class="field">
          <label>每日最晚小时（18–24）</label>
          <input id="rEndHour" type="number" min="18" max="24" value="${s.endHour}" />
        </div>
      </div>

      <div class="modal-footer">
        <span></span>
        <div class="modal-footer-right">
          <button type="button" class="btn-secondary" data-close>取消</button>
          <button type="submit" class="btn-submit">应用标尺规格</button>
        </div>
      </div>
    </form>
  `;

  overlay.classList.remove('hidden');

  const rSnap = card.querySelector('#rSnap');
  const rGridStep = card.querySelector('#rGridStep');
  const rHeightRange = card.querySelector('#rHeightRange');
  const rHeightNum = card.querySelector('#rHeightNum');

  card.querySelectorAll('[data-set-snap]').forEach(b => {
    b.addEventListener('click', () => { rSnap.value = b.dataset.setSnap; });
  });
  card.querySelectorAll('[data-set-grid]').forEach(b => {
    b.addEventListener('click', () => { rGridStep.value = b.dataset.setGrid; });
  });
  card.querySelectorAll('[data-set-height]').forEach(b => {
    b.addEventListener('click', () => {
      rHeightRange.value = b.dataset.setHeight;
      rHeightNum.value = b.dataset.setHeight;
    });
  });

  rHeightRange.addEventListener('input', () => { rHeightNum.value = rHeightRange.value; });
  rHeightNum.addEventListener('input', () => { rHeightRange.value = rHeightNum.value; });

  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));

  card.querySelector('#rulerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const snapMinutes = Math.max(5, Math.min(120, Number(rSnap.value) || 30));
    const gridStepMinutes = Math.max(10, Math.min(60, Number(rGridStep.value) || 30));
    const hourHeight = Math.max(64, Math.min(220, Number(rHeightNum.value) || 128));
    const startHour = Math.max(0, Math.min(12, Number(card.querySelector('#rStartHour').value) || 6));
    const endHour = Math.max(startHour + 6, Math.min(24, Number(card.querySelector('#rEndHour').value) || 24));
    onSave({ snapMinutes, gridStepMinutes, hourHeight, startHour, endHour });
    closeModal();
  });
}

// 4. 学员档案新建/编辑弹窗
export function openStudentModal(stu, onSave) {
  const isEdit = Boolean(stu?.id);
  let selectedColor = stu?.colorId || 'pink';

  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${isEdit ? '编辑学员档案' : '添加新学员'}</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <form id="studentForm" class="form-grid">
      <div class="form-row">
        <div class="field">
          <label>学员姓名</label>
          <input id="sName" type="text" required placeholder="如：张大大" value="${escapeHtml(stu?.name || '')}" />
        </div>
        <div class="field">
          <label>总购课时（选填，用于算剩余）</label>
          <input id="sPkg" type="number" min="0" max="999" value="${stu?.totalPackage || 0}" />
        </div>
      </div>

      <div class="field">
        <label>常用默认课程（拖学员排课时自动填入）</label>
        <input id="sCourse" type="text" placeholder="如：一对一结构化精讲" value="${escapeHtml(stu?.defaultCourse || '一对一课程')}" />
      </div>

      <div class="field">
        <label>学员专属多巴胺颜色</label>
        ${renderColorPickerHtml(selectedColor)}
      </div>

      <div class="field">
        <label>学员备注（考情、进度、偏好时段等）</label>
        <textarea id="sNote" placeholder="如：省考在职 · 工作日晚上19:30后方便">${escapeHtml(stu?.note || '')}</textarea>
      </div>

      <div class="modal-footer">
        <span></span>
        <div class="modal-footer-right">
          <button type="button" class="btn-secondary" data-close>取消</button>
          <button type="submit" class="btn-submit">${isEdit ? '保存档案' : '加入名册'}</button>
        </div>
      </div>
    </form>
  `;

  overlay.classList.remove('hidden');
  bindColorPicker(card.querySelector('[data-color-picker]'), (cid) => { selectedColor = cid; });
  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));

  card.querySelector('#studentForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = card.querySelector('#sName').value.trim();
    if (!name) return;
    onSave({
      id: stu?.id,
      name,
      totalPackage: Number(card.querySelector('#sPkg').value) || 0,
      defaultCourse: card.querySelector('#sCourse').value.trim() || '一对一课程',
      colorId: selectedColor,
      note: card.querySelector('#sNote').value.trim(),
    });
    closeModal();
  });

  setTimeout(() => card.querySelector('#sName').focus(), 40);
}

// 5. 课程积木新建/编辑弹窗
export function openModuleModal(mod, onSave) {
  const isEdit = Boolean(mod?.id);
  let selectedColor = mod?.colorId || 'cyan';

  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">${isEdit ? '编辑课程积木' : '新建课程积木'}</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <form id="modForm" class="form-grid">
      <div class="form-row">
        <div class="field">
          <label>积木名称</label>
          <input id="mTitle" type="text" required placeholder="如：真题冲刺课" value="${escapeHtml(mod?.title || '')}" />
        </div>
        <div class="field">
          <label>默认时长（分钟）</label>
          <input id="mDur" type="number" min="15" max="360" step="15" value="${mod?.duration || 60}" />
        </div>
      </div>

      <div class="field">
        <label>积木颜色</label>
        ${renderColorPickerHtml(selectedColor)}
      </div>

      <div class="field">
        <label>默认备注</label>
        <input id="mNote" type="text" placeholder="如：含作业点评" value="${escapeHtml(mod?.note || '')}" />
      </div>

      <div class="modal-footer">
        <span></span>
        <div class="modal-footer-right">
          <button type="button" class="btn-secondary" data-close>取消</button>
          <button type="submit" class="btn-submit">${isEdit ? '保存积木' : '创建积木'}</button>
        </div>
      </div>
    </form>
  `;

  overlay.classList.remove('hidden');
  bindColorPicker(card.querySelector('[data-color-picker]'), (cid) => { selectedColor = cid; });
  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));

  card.querySelector('#modForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = card.querySelector('#mTitle').value.trim();
    if (!title) return;
    onSave({
      id: mod?.id,
      title,
      duration: Math.max(15, Number(card.querySelector('#mDur').value) || 60),
      colorId: selectedColor,
      note: card.querySelector('#mNote').value.trim(),
    });
    closeModal();
  });

  setTimeout(() => card.querySelector('#mTitle').focus(), 40);
}

// 6. 选择导出哪位学员的专属课表
export function openExportStudentModal(students, onPick) {
  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">🎯 选择要导出专属课表的学员</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <div class="form-grid">
      ${!students.length
        ? `<div class="empty-state">学员名册还是空的，先给学员排一节课吧～</div>`
        : `<div class="student-suggest-pills">
            ${students.map(s => {
              const sc = getColorById(s.colorId);
              return `<button type="button" class="stu-quick-pill" data-pick-stu="${escapeHtml(s.name)}" style="padding:8px 14px;font-size:13px;">
                <span class="stu-quick-dot" style="background:${sc.main};width:9px;height:9px;"></span>${escapeHtml(s.name)}
              </button>`;
            }).join('')}
          </div>`
      }
      <div class="modal-footer">
        <span></span>
        <button type="button" class="btn-secondary" data-close>取消</button>
      </div>
    </div>
  `;

  overlay.classList.remove('hidden');
  card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  card.querySelectorAll('[data-pick-stu]').forEach(btn => {
    btn.addEventListener('click', () => {
      const name = btn.dataset.pickStu;
      closeModal();
      onPick(name);
    });
  });
}

// 7. 荧光特殊标记管理与自由排序弹窗（可编辑颜色/名称/图标、增删、上下键与拖拽自由排序）
function contrastTextForHex(hex) {
  const c = (hex || '#E8FF00').replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) || 232;
  const g = parseInt(c.slice(2, 4), 16) || 255;
  const b = parseInt(c.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? '#1a1f36' : '#FFFFFF';
}

export function openMarksManagerModal(store, onSaveMarks) {
  let working = (store.data.marks || []).map(m => ({ ...m }));
  let dragFromIdx = null;

  function renderList() {
    card.innerHTML = `
      <div class="modal-header">
        <h3 class="modal-title">⚡ 荧光特殊标记与顺序管理</h3>
        <button type="button" class="modal-close" data-close>×</button>
      </div>
      <div class="form-grid">
        <div class="field-hint">
          拖拽左侧 ⋮⋮ 或点击 ↑↓ 自由调整顺手顺序；右键任意课程卡片时会按此顺序弹出，选中后会在课程模块内部加上不占空间的荧光粗框。
        </div>

        <div id="markMgrList" class="mark-mgr-list">
          ${working.map((m, idx) => `
            <div class="mark-mgr-row" draggable="true" data-idx="${idx}">
              <span class="mark-drag-grip" title="按住上下拖动排序">⋮⋮</span>
              <input type="color" class="mark-color-input" data-field="color" data-idx="${idx}" value="${m.color}" title="选择荧光色" />
              <input type="text" class="mark-emoji-input" data-field="emoji" data-idx="${idx}" value="${escapeHtml(m.emoji || '⚡')}" maxlength="2" title="图标" />
              <input type="text" class="mark-name-input" data-field="name" data-idx="${idx}" value="${escapeHtml(m.name)}" placeholder="标记名称" />
              <div class="mark-sort-btns">
                <button type="button" class="mark-mini-btn" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
                <button type="button" class="mark-mini-btn" data-move-down="${idx}" ${idx === working.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                <button type="button" class="mark-mini-btn del" data-del-mk="${idx}" title="删除">×</button>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="field">
          <label>点一个标准荧光色快速新增标记：</label>
          <div class="fluo-preset-row">
            ${FLUORESCENT_PRESETS.map(hex => `
              <button type="button" class="fluo-dot" data-add-preset="${hex}" style="background:${hex};box-shadow:0 0 8px ${hex};" title="新增 ${hex} 荧光标记"></button>
            `).join('')}
          </div>
        </div>

        <div class="modal-footer">
          <button type="button" id="btnResetDefaultMarks" class="btn-secondary">恢复默认荧光色</button>
          <div class="modal-footer-right">
            <button type="button" class="btn-secondary" data-close>取消</button>
            <button type="button" id="btnSaveMarks" class="btn-submit">保存并生效</button>
          </div>
        </div>
      </div>
    `;

    card.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));

    card.querySelectorAll('[data-field]').forEach(inp => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.idx);
        const field = inp.dataset.field;
        working[idx][field] = inp.value;
        if (field === 'color') {
          working[idx].textColor = contrastTextForHex(inp.value);
        }
      });
    });

    card.querySelectorAll('[data-move-up]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.moveUp);
        if (i > 0) {
          [working[i - 1], working[i]] = [working[i], working[i - 1]];
          renderList();
        }
      });
    });

    card.querySelectorAll('[data-move-down]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.moveDown);
        if (i < working.length - 1) {
          [working[i + 1], working[i]] = [working[i], working[i + 1]];
          renderList();
        }
      });
    });

    card.querySelectorAll('[data-del-mk]').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.delMk);
        working.splice(i, 1);
        renderList();
      });
    });

    card.querySelectorAll('[data-add-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hex = btn.dataset.addPreset;
        working.push({
          id: `mk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          name: `荧光标记 ${working.length + 1}`,
          color: hex,
          textColor: contrastTextForHex(hex),
          emoji: '⚡',
        });
        renderList();
      });
    });

    card.querySelector('#btnResetDefaultMarks').addEventListener('click', () => {
      working = DEFAULT_FLUORESCENT_MARKS.map(m => ({ ...m }));
      renderList();
    });

    card.querySelector('#btnSaveMarks').addEventListener('click', () => {
      onSaveMarks(working);
      closeModal();
    });

    // 原生拖拽行排序
    const rows = card.querySelectorAll('.mark-mgr-row');
    rows.forEach(row => {
      row.addEventListener('dragstart', () => {
        dragFromIdx = Number(row.dataset.idx);
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        row.classList.add('is-drag-over');
      });
      row.addEventListener('dragleave', () => {
        row.classList.remove('is-drag-over');
      });
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('is-drag-over');
        const toIdx = Number(row.dataset.idx);
        if (dragFromIdx !== null && dragFromIdx !== toIdx) {
          const [moved] = working.splice(dragFromIdx, 1);
          working.splice(toIdx, 0, moved);
          dragFromIdx = null;
          renderList();
        }
      });
    });
  }

  overlay.classList.remove('hidden');
  renderList();
}

// 7. 清空所有课程与学员确认弹窗（保留个人设置、计价规则、荧光标记与课程积木，支持 ⌘Z 撤销）
export function openClearAllModal(store, onConfirm) {
  const lessonCount = store.data.lessons.length;
  const studentCount = store.data.students.length;

  card.classList.remove('is-wide');
  card.innerHTML = `
    <div class="modal-header">
      <h3 class="modal-title">🧹 清空所有课程与学员</h3>
      <button type="button" class="modal-close" data-close>×</button>
    </div>
    <div class="form-grid">
      <p style="margin:0;font-size:13px;line-height:1.6;color:var(--text-secondary);">
        当前共有 <strong>${lessonCount}</strong> 节课程、<strong>${studentCount}</strong> 名学员。清空后将保留你的皮肤配色、计价规则、荧光标记与课程积木，且支持按 <strong>⌘Z</strong> 立即撤销。
      </p>
      <label class="checkbox-row" style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;padding:8px 10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-light);color:var(--text-primary);">
        <input id="chkClearStudents" type="checkbox" checked />
        <span>同时清空学员名册（共 ${studentCount} 人）</span>
      </label>
      <div class="modal-footer" style="margin-top:4px;">
        <button type="button" class="btn-secondary" data-close>取消</button>
        <div class="modal-footer-right">
          <button type="button" id="btnConfirmClearAll" class="btn-danger">确认清空</button>
        </div>
      </div>
    </div>
  `;

  overlay.classList.remove('hidden');
  card.querySelectorAll('[data-close]').forEach(btn => btn.addEventListener('click', closeModal));
  card.querySelector('#btnConfirmClearAll').addEventListener('click', () => {
    const clearStudents = Boolean(card.querySelector('#chkClearStudents')?.checked);
    closeModal();
    onConfirm({ clearStudents });
  });
}
