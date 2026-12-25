// 左下角精简「自然语言排课控制台」交互与重复时间冲突处理模块
import { parseNaturalCommand } from './nlpParser.js';
import { minutesToTime, formatMoney, parseDateISO } from './timeUtils.js';
import { escapeHtml } from './grid.js';

const EXAMPLE_PROMPTS = [
  {
    label: '✨ 明天8:30巴旦木试听(按1h排)',
    text: '帮我在明天早上8:30设置一次试听课，试听学员的名字叫做巴旦木，试听的时间是半小时，但我们按照一个小时进行排列，以防出现其他变故',
  },
  {
    label: '🌙 今晚7点到9点张大大',
    text: '在今天晚上7点到9点，给张大大上课',
  },
  {
    label: '🔁 26-30号每晚7-9点张大大',
    text: '在26号到30号，每天晚上的7点到9点，都给张大大上课',
  },
  {
    label: '✏️ 把明天巴旦木改到下午3点',
    text: '把明天巴旦木的课改到下午3点到4点',
  },
  {
    label: '🧪 27号周日15h满课样本',
    text: '27号周日排满15小时实验数据',
  },
];

export function setupCommandConsole(store, callbacks) {
  const inputEl = document.getElementById('nlpInput');
  const runBtn = document.getElementById('btnNlpRun');
  const examplesBtn = document.getElementById('btnNlpExamples');
  const examplesPop = document.getElementById('nlpExamplesPopover');
  const feedbackEl = document.getElementById('nlpFeedback');

  let pendingConflictPlan = null;

  examplesPop.innerHTML = EXAMPLE_PROMPTS.map((ex, i) => `
    <button type="button" class="example-pop-item" data-ex-idx="${i}">${escapeHtml(ex.label)}</button>
  `).join('');

  examplesBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    examplesPop.classList.toggle('hidden');
  });

  examplesPop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ex-idx]');
    if (!btn) return;
    const ex = EXAMPLE_PROMPTS[Number(btn.dataset.exIdx)];
    if (!ex) return;
    inputEl.value = ex.text;
    examplesPop.classList.add('hidden');
    inputEl.focus();
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#nlpExamplesPopover, #btnNlpExamples')) {
      examplesPop.classList.add('hidden');
    }
  });

  function hideFeedback() {
    feedbackEl.classList.add('hidden');
    feedbackEl.innerHTML = '';
    pendingConflictPlan = null;
  }

  function showInfoFeedback(type, html) {
    feedbackEl.className = `nlp-feedback floating-fb is-${type}`;
    feedbackEl.innerHTML = html;
  }

  function executeCreate(plan, mode = 'normal') {
    let itemsToCreate = plan.items;
    let replace = false;

    if (mode === 'replace') {
      replace = true;
    } else if (mode === 'shift') {
      itemsToCreate = [];
      for (const item of plan.items) {
        const dur = item.endMin - item.startMin;
        const hasHit = store.findConflicts(item.date, item.startMin, item.endMin).length > 0;
        if (!hasHit) {
          itemsToCreate.push(item);
        } else {
          const nextSlot = store.findNextAvailableSlot(item.date, item.startMin, dur);
          if (nextSlot) {
            itemsToCreate.push({ ...item, startMin: nextSlot.startMin, endMin: nextSlot.endMin });
          }
        }
      }
      if (!itemsToCreate.length) {
        showInfoFeedback('error', `<span>当天已无足够空档可顺延。</span><button class="fb-btn" data-fb="close">关闭</button>`);
        return;
      }
    }

    const created = store.addLessonsBatch(itemsToCreate, replace);
    const totalRev = created.reduce((s, l) => s + store.getLessonFee(l), 0);
    const firstDate = created[0]?.date;
    inputEl.value = '';
    pendingConflictPlan = null;

    showInfoFeedback('success', `
      <div class="fb-text">
        <strong>✅ 已排入 ${created.length} 节</strong>：${escapeHtml(plan.summary)}
        ${totalRev > 0 ? `<span class="fb-coin">🪙+${formatMoney(totalRev)}</span>` : ''}
      </div>
      <div class="fb-actions">
        ${firstDate ? `<button class="fb-btn fb-go" data-fb="jump" data-date="${firstDate}">定位</button>` : ''}
        <button class="fb-btn" data-fb="undo">撤销</button>
        <button class="fb-btn" data-fb="close">×</button>
      </div>
    `);

    if (firstDate) {
      callbacks.onFocusDate(parseDateISO(firstDate), created[0].startMin);
    }
  }

  function executeModify(plan, force = false) {
    if (!force && plan.conflicts.length) {
      renderConflictPrompt(plan);
      return;
    }
    store.updateLesson(plan.target.id, plan.patch);
    inputEl.value = '';
    pendingConflictPlan = null;
    showInfoFeedback('success', `
      <div class="fb-text"><strong>✏️ 已修改</strong>：${escapeHtml(plan.summary)}</div>
      <div class="fb-actions">
        <button class="fb-btn fb-go" data-fb="jump" data-date="${plan.patch.date}">定位</button>
        <button class="fb-btn" data-fb="undo">撤销</button>
        <button class="fb-btn" data-fb="close">×</button>
      </div>
    `);
    callbacks.onFocusDate(parseDateISO(plan.patch.date), plan.patch.startMin);
  }

  function renderConflictPrompt(plan) {
    pendingConflictPlan = plan;
    const previewLines = plan.conflicts.slice(0, 2).map(c =>
      `${c.date.slice(5)} ${minutesToTime(c.existing.startMin)}–${minutesToTime(c.existing.endMin)}「${escapeHtml(c.existing.studentName || c.existing.title)}」`
    ).join('、');
    const moreText = plan.conflicts.length > 2 ? ` 等${plan.conflicts.length}处` : '';

    showInfoFeedback('warning', `
      <div class="fb-text">
        <strong>⚠️ 时间重叠</strong>：与 ${previewLines}${moreText} 冲突
      </div>
      <div class="fb-actions" style="flex-wrap:wrap;">
        <button class="fb-btn fb-warn" data-fb="allow-overlap">仍并排</button>
        ${plan.intent === 'create' ? `<button class="fb-btn fb-go" data-fb="auto-shift">自动顺延</button>` : ''}
        ${plan.intent === 'create' ? `<button class="fb-btn fb-danger" data-fb="replace-conflict">覆盖原课</button>` : ''}
        <button class="fb-btn" data-fb="close">取消</button>
      </div>
    `);
  }

  function handleRun() {
    const raw = inputEl.value.trim();
    if (!raw) {
      inputEl.focus();
      return;
    }
    const plan = parseNaturalCommand(raw, store);
    if (!plan.ok) {
      showInfoFeedback('error', `
        <div class="fb-text"><strong>🤔 未识别</strong>：${escapeHtml(plan.error)}</div>
        <div class="fb-actions"><button class="fb-btn" data-fb="close">知道了</button></div>
      `);
      return;
    }

    if (plan.intent === 'seed27') {
      const cnt = store.seedDec27Experiment(true);
      inputEl.value = '';
      showInfoFeedback('success', `
        <div class="fb-text"><strong>🧪 已填充27日15h满课样本</strong>（${cnt}节 · 🪙¥3000）</div>
        <div class="fb-actions">
          <button class="fb-btn fb-go" data-fb="jump" data-date="2026-12-27">看27日</button>
          <button class="fb-btn" data-fb="close">×</button>
        </div>
      `);
      callbacks.onFocusDate(parseDateISO('2026-12-27'), 8 * 60 + 30);
      return;
    }

    if (plan.intent === 'delete') {
      store.deleteLessonsByIds(plan.targets.map(t => t.id));
      inputEl.value = '';
      showInfoFeedback('success', `
        <div class="fb-text"><strong>🗑️ 已删除</strong>：${escapeHtml(plan.summary)}</div>
        <div class="fb-actions">
          <button class="fb-btn" data-fb="undo">撤销</button>
          <button class="fb-btn" data-fb="close">×</button>
        </div>
      `);
      return;
    }

    if (plan.intent === 'modify') {
      executeModify(plan, false);
      return;
    }

    if (plan.intent === 'create') {
      if (plan.conflicts.length > 0) {
        renderConflictPrompt(plan);
      } else {
        executeCreate(plan, 'normal');
      }
    }
  }

  runBtn.addEventListener('click', handleRun);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleRun();
    }
  });

  feedbackEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-fb]');
    if (!btn) return;
    const act = btn.dataset.fb;
    if (act === 'close') {
      hideFeedback();
    } else if (act === 'undo') {
      store.undo();
      hideFeedback();
      callbacks.onToast('已撤销刚才的智能排课');
    } else if (act === 'jump') {
      const iso = btn.dataset.date;
      if (iso) callbacks.onFocusDate(parseDateISO(iso), 8 * 60 + 30);
    } else if (act === 'allow-overlap' && pendingConflictPlan) {
      if (pendingConflictPlan.intent === 'create') executeCreate(pendingConflictPlan, 'normal');
      else if (pendingConflictPlan.intent === 'modify') executeModify(pendingConflictPlan, true);
    } else if (act === 'auto-shift' && pendingConflictPlan) {
      executeCreate(pendingConflictPlan, 'shift');
    } else if (act === 'replace-conflict' && pendingConflictPlan) {
      executeCreate(pendingConflictPlan, 'replace');
    }
  });
}
