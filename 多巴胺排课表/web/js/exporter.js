// 高清多巴胺课表 PNG 渲染导出器（同步8色2小时彩虹、档内淡化、跨档过渡与荧光粗框）+ JSON 备份
import { getLessonTimeStyle } from './palette.js';
import { getWeekDates, formatWeekRange, minutesToTime, computeOverlapLayout, pad2 } from './timeUtils.js';
import { savePngFile, saveJsonFile } from './bridge.js';

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export async function exportSchedulePng(store, studentFilter = '') {
  const weekDates = getWeekDates(store.ui.weekStart);
  const isoSet = new Set(weekDates.map(d => d.iso));
  const lessons = store.data.lessons.filter(l => {
    if (!isoSet.has(l.date) || l.status === 'canceled') return false;
    if (studentFilter && l.studentName !== studentFilter) return false;
    return true;
  });

  // 智能收缩导出时间范围，既整洁又覆盖所有课程
  let minHour = 8;
  let maxHour = 22;
  for (const l of lessons) {
    minHour = Math.min(minHour, Math.floor(l.startMin / 60));
    maxHour = Math.max(maxHour, Math.ceil(l.endMin / 60));
  }
  minHour = Math.max(store.data.settings.startHour, minHour);
  maxHour = Math.min(store.data.settings.endHour, Math.max(minHour + 6, maxHour));

  const scale = 2; // 2x Retina 高清图
  const pad = 32;
  const headerH = 88;
  const dayHeaderH = 54;
  const timeColW = 68;
  const colW = 164;
  const hourH = 66;
  const gridW = timeColW + colW * 7;
  const gridH = (maxHour - minHour) * hourH;
  const W = gridW + pad * 2;
  const H = pad * 2 + headerH + dayHeaderH + gridH + 20;

  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // 背景高亮多巴胺渐变
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#FFF5FA');
  bgGrad.addColorStop(0.5, '#F8FAFF');
  bgGrad.addColorStop(1, '#F0FDFF');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 顶部标题栏卡片
  const titleGrad = ctx.createLinearGradient(pad, pad, pad + gridW, pad);
  titleGrad.addColorStop(0, '#FF3D8B');
  titleGrad.addColorStop(0.5, '#8B5CF6');
  titleGrad.addColorStop(1, '#00B8E6');
  roundRect(ctx, pad, pad, gridW, headerH - 12, 18);
  ctx.fillStyle = titleGrad;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px -apple-system, "PingFang SC", sans-serif';
  const mainTitle = studentFilter ? `${studentFilter} · 专属课程表` : '多巴胺周排课表';
  ctx.fillText(mainTitle, pad + 24, pad + 36);

  ctx.font = '600 14px -apple-system, "PingFang SC", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  const totalMins = lessons.reduce((s, l) => s + (l.endMin - l.startMin), 0);
  const subText = `${formatWeekRange(weekDates)}   ·   共 ${lessons.length} 节课（${(totalMins / 60).toFixed(totalMins % 60 === 0 ? 0 : 1)} 小时）`;
  ctx.fillText(subText, pad + 24, pad + 60);

  // 主白色课表容器
  const boardY = pad + headerH;
  roundRect(ctx, pad, boardY, gridW, dayHeaderH + gridH, 18);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E4EAF6';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 周表头
  for (let i = 0; i < 7; i++) {
    const day = weekDates[i];
    const x = pad + timeColW + i * colW;
    if (day.isToday) {
      ctx.fillStyle = 'rgba(255, 61, 139, 0.08)';
      ctx.fillRect(x, boardY, colW, dayHeaderH + gridH);
    }
    ctx.strokeStyle = '#E8ECF7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, boardY);
    ctx.lineTo(x, boardY + dayHeaderH + gridH);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = day.isToday ? '#FF3D8B' : '#5A6482';
    ctx.font = 'bold 13px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText(day.weekday, x + colW / 2, boardY + 22);

    ctx.fillStyle = day.isToday ? '#FF3D8B' : '#1A1F36';
    ctx.font = 'bold 16px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText(`${day.month}/${day.dayNum}`, x + colW / 2, boardY + 44);
  }
  ctx.textAlign = 'left';

  // 横向分割线与时间刻度
  const bodyY = boardY + dayHeaderH;
  ctx.strokeStyle = '#E4EAF6';
  ctx.beginPath();
  ctx.moveTo(pad, bodyY);
  ctx.lineTo(pad + gridW, bodyY);
  ctx.stroke();

  for (let h = minHour; h <= maxHour; h++) {
    const y = bodyY + (h - minHour) * hourH;
    if (h > minHour && h < maxHour) {
      ctx.strokeStyle = '#E8ECF7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad + timeColW, y);
      ctx.lineTo(pad + gridW, y);
      ctx.stroke();

      // 半小时虚线
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#F2F5FC';
      ctx.beginPath();
      ctx.moveTo(pad + timeColW, y - hourH / 2);
      ctx.lineTo(pad + gridW, y - hourH / 2);
      ctx.stroke();
      ctx.restore();
    }
    if (h < maxHour) {
      ctx.fillStyle = '#8B95B3';
      ctx.font = '600 12px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${pad2(h)}:00`, pad + timeColW - 10, y + 14);
    }
  }
  ctx.textAlign = 'left';

  // 绘制课程卡片
  for (let i = 0; i < 7; i++) {
    const day = weekDates[i];
    const dayLessons = lessons.filter(l => l.date === day.iso);
    const positioned = computeOverlapLayout(dayLessons);
    const colX = pad + timeColW + i * colW;

    for (const { lesson, col, totalCols } of positioned) {
      const styleInfo = getLessonTimeStyle(lesson.startMin, lesson.endMin);
      const mark = store.getMarkById(lesson.markId);
      const cw = (colW - 8) / totalCols;
      const cx = colX + 4 + col * cw;
      const cy = bodyY + ((lesson.startMin - minHour * 60) / 60) * hourH + 2;
      const ch = Math.max(28, ((lesson.endMin - lesson.startMin) / 60) * hourH - 4);

      roundRect(ctx, cx, cy, cw - 2, ch, 11);
      const cardGrad = ctx.createLinearGradient(cx, cy, cx, cy + ch);
      cardGrad.addColorStop(0, styleInfo.topHex || styleInfo.main);
      if (styleInfo.bridgeHex) cardGrad.addColorStop(0.5, styleInfo.bridgeHex);
      cardGrad.addColorStop(1, styleInfo.endHex || styleInfo.main);
      ctx.fillStyle = cardGrad;
      ctx.fill();
      if (mark) {
        ctx.strokeStyle = mark.color;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }

      ctx.save();
      ctx.clip();
      const timeStr = `${minutesToTime(lesson.startMin)}–${minutesToTime(lesson.endMin)}`;
      ctx.font = '800 11.5px -apple-system, "PingFang SC", sans-serif';
      const tw = Math.min(cw - 14, ctx.measureText(timeStr).width + 12);
      roundRect(ctx, cx + 6, cy + 5, tw, 18, 6);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.fillText(timeStr, cx + 12, cy + 18);

      const fg = styleInfo.darkText ? '#2D1F00' : '#FFFFFF';
      ctx.fillStyle = fg;
      ctx.font = 'bold 13.5px -apple-system, "PingFang SC", sans-serif';
      ctx.fillText(lesson.studentName ? `👤 ${lesson.studentName}` : lesson.title, cx + 8, cy + 39);

      if (lesson.studentName && ch >= 58) {
        ctx.font = '600 11.5px -apple-system, "PingFang SC", sans-serif';
        ctx.fillText(lesson.title, cx + 8, cy + 56);
      }
      if (lesson.note && ch >= 72) {
        ctx.globalAlpha = 0.88;
        ctx.font = '500 10.5px -apple-system, "PingFang SC", sans-serif';
        ctx.fillText(lesson.note, cx + 8, cy + 66);
      }
      ctx.restore();
    }
  }

  const filename = studentFilter
    ? `${studentFilter}-课表-${weekDates[0].iso}.png`
    : `多巴胺排课表-${weekDates[0].iso}.png`;
  return await savePngFile(filename, canvas.toDataURL('image/png'));
}

export async function exportBackupJson(store) {
  const today = new Date().toISOString().slice(0, 10);
  const content = JSON.stringify(store.data, null, 2);
  return await saveJsonFile(`多巴胺排课表备份-${today}.json`, content);
}
