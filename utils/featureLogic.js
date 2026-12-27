// featureLogic.js — 任务#39 新增功能逻辑层（纯 JS 零依赖，CommonJS）
// 只给逻辑层+字段契约，不碰 wxml/wxss。新字段进 store 的归一/迁移见《新增功能字段契约.md》。
// 依赖 logicGuards（同目录）做日期/校验/净额，口径与审计包一致。
'use strict';
var G = require('./logicGuards.js');

function arr(x) { return Array.isArray(x) ? x : []; }
function r1(x) { return Math.round(x * 10) / 10; }
function uid(prefix) { return (prefix || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

/* ---------- 1. 换单题算法 ----------
   在同题型候选块里换掉一个块：避开当前卷已有块与近期用过的块，优先薄弱点命中、
   难度分布接近目标；无可换候选时返回 null 并说明原因（不静默换成重复块）。
   candidates: [{id, qs:[{d,k}]}]；paper: composeSmart 返回值；sectionKey/ blockIndex 定位要换的块。 */
function replaceBlock(paper, sectionKey, blockIndex, candidates, opts) {
  opts = opts || {};
  if (!paper || !arr(paper.sections).length) return { ok: false, reason: '试卷为空' };
  var sec = paper.sections.filter(function (s) { return s.key === sectionKey; })[0];
  if (!sec || !arr(sec.blocks)[blockIndex]) return { ok: false, reason: '找不到要换的题块' };
  var usedIds = {};
  paper.sections.forEach(function (s) { arr(s.blocks).forEach(function (b) { if (b.id) usedIds[b.id] = true; }); });
  var recent = {};
  arr(opts.recentIds).forEach(function (id) { recent[id] = true; });
  var weak = G.normalizeWeakTags(opts.weak);
  var target = G.normalizeDifficulty(opts.difficulty);
  var pool = arr(candidates).filter(function (b) {
    return b && b.id && !usedIds[b.id] && arr(b.qs).length === arr(sec.blocks[blockIndex].qs).length;
  });
  if (!pool.length) return { ok: false, reason: '同题型没有可换的新题块（候选已用完或题量不一致）' };
  function score(b) {
    var dc = [0, 0, 0], weakHit = 0;
    arr(b.qs).forEach(function (q) {
      if (q.d >= 1 && q.d <= 3) dc[q.d - 1]++;
      if (G.weakHit(q.k, weak)) weakHit++;
    });
    var n = Math.max(1, arr(b.qs).length);
    var dev = dc.reduce(function (s, c, i) { return s + Math.abs(c / n * 100 - target[i]); }, 0);
    return dev - weakHit * 3 + (recent[b.id] ? 50 : 0);
  }
  pool.sort(function (a, b) { return score(a) - score(b) || String(a.id).localeCompare(String(b.id)); });
  var chosen = pool[0];
  var newSections = paper.sections.map(function (s) {
    if (s.key !== sectionKey) return s;
    return Object.assign({}, s, {
      blocks: s.blocks.map(function (b, i) { return i === blockIndex ? chosen : b; })
    });
  });
  var ids = [];
  newSections.forEach(function (s) { arr(s.blocks).forEach(function (b) { if (b.id) ids.push(b.id); }); });
  return {
    ok: true,
    paper: Object.assign({}, paper, { sections: newSections, ids: ids }),
    replacedId: sec.blocks[blockIndex].id, newId: chosen.id,
    recentRepeat: !!recent[chosen.id]
  };
}

/* ---------- 2. 上次组题参数持久化复用 ----------
   store 新字段 examParams: {unitKeys, difficulty, weak, avoidRecent, maker, reviewer, updatedAt} */
function sanitizeExamParams(p, validUnitKeys) {
  p = p || {};
  var valid = {};
  arr(validUnitKeys).forEach(function (k) { valid[k] = true; });
  var unitKeys = arr(p.unitKeys).filter(function (k) { return !validUnitKeys || valid[k]; });
  return {
    unitKeys: unitKeys,
    difficulty: G.normalizeDifficulty(p.difficulty),
    weak: G.normalizeWeakTags(p.weak),
    avoidRecent: p.avoidRecent !== false,
    maker: String(p.maker || '').slice(0, 20),
    reviewer: String(p.reviewer || '').slice(0, 20),
    updatedAt: p.updatedAt || null
  };
}
function saveExamParams(state, params, validUnitKeys) {
  var clean = sanitizeExamParams(params, validUnitKeys);
  clean.updatedAt = Date.now();
  state.examParams = clean;
  return clean;
}
function loadExamParams(state, validUnitKeys) {
  return sanitizeExamParams(state && state.examParams, validUnitKeys);
}

/* ---------- 3. 错题本：逐题低分收集 + 组重练卷 ----------
   store 新字段 wrongBook: [{id, className, examName, date, itemIndex, knowledge, rate, full, avg, done, createdAt}]
   收集口径：逐题得分率 < threshold（默认60）入本；同班同考试同题号去重（更新 rate 不重复加）。 */
function collectWrongItems(state, input) {
  input = input || {};
  var threshold = input.threshold == null ? 60 : input.threshold;
  state.wrongBook = arr(state.wrongBook);
  var added = 0, updated = 0;
  arr(input.items).forEach(function (it) {
    var rate = G.clampRate(it.rate);
    if (rate == null || rate >= threshold) return;
    var key = [input.className || '', input.examName || '', it.index].join('|');
    var exist = state.wrongBook.filter(function (w) { return w.key === key; })[0];
    if (exist) { exist.rate = rate; exist.done = false; updated++; return; }
    state.wrongBook.unshift({
      id: uid('wrong'), key: key,
      className: input.className || '', examName: input.examName || '',
      date: G.isValidDateStr(input.date) ? input.date : G.localDateStr(),
      itemIndex: it.index, knowledge: it.point || it.knowledge || '',
      rate: rate, full: it.full || null, avg: it.avg == null ? null : it.avg,
      done: false, createdAt: Date.now()
    });
    added++;
  });
  if (state.wrongBook.length > 200) state.wrongBook = state.wrongBook.slice(0, 200);
  return { added: added, updated: updated, total: state.wrongBook.length };
}
// 重练卷参数：从未完成错题提取薄弱知识点（按出现次数+低分程度排序），直接喂 composeSmart 的 weak。
function wrongBookDrillParams(state, opts) {
  opts = opts || {};
  var open = arr(state && state.wrongBook).filter(function (w) {
    return !w.done && (!opts.className || w.className === opts.className);
  });
  var agg = {};
  open.forEach(function (w) {
    if (!w.knowledge) return;
    agg[w.knowledge] = agg[w.knowledge] || { knowledge: w.knowledge, count: 0, worstRate: 100 };
    agg[w.knowledge].count++;
    agg[w.knowledge].worstRate = Math.min(agg[w.knowledge].worstRate, w.rate);
  });
  var weak = Object.keys(agg).map(function (k) { return agg[k]; })
    .sort(function (a, b) { return b.count - a.count || a.worstRate - b.worstRate; })
    .slice(0, 10);
  return {
    weak: weak.map(function (x) { return x.knowledge; }),
    detail: weak, openCount: open.length,
    ready: weak.length > 0,
    hint: weak.length ? '已按错题本薄弱点加重组卷' : '错题本暂无带知识点的未完成错题，先做一次逐题分析'
  };
}
function markWrongDone(state, id, done) {
  var hit = arr(state && state.wrongBook).filter(function (w) { return w.id === id; })[0];
  if (!hit) return false;
  hit.done = done !== false;
  hit.doneAt = hit.done ? Date.now() : null;
  return true;
}

/* ---------- 4. 导入预览校验：错行标记不入库 ----------
   返回逐行状态，页面预览后只把 ok 行入库；error 行带原因，绝不静默丢弃或整批失败。 */
function importPreviewScores(text, fullScore, itemFulls) {
  var parsed = G.parseScoresV2(text);
  var problems = G.validateScoreRows(parsed.rows, fullScore, itemFulls);
  var badIdx = {};
  problems.forEach(function (p) { (badIdx[p.index] = badIdx[p.index] || []).push(p.reason); });
  var lines = parsed.rows.map(function (row, i) {
    return { row: row, status: badIdx[i] ? 'error' : 'ok', reasons: badIdx[i] || [] };
  });
  return {
    lines: lines,
    okRows: lines.filter(function (l) { return l.status === 'ok'; }).map(function (l) { return l.row; }),
    errorCount: lines.filter(function (l) { return l.status === 'error'; }).length,
    parseErrors: parsed.errors
  };
}
function importPreviewRoster(text) {
  var seenNo = {}, seenName = {}, lines = [];
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var t = line.trim(); if (!t) return;
    var parts = t.split(/[\t,，;；\s]+/).filter(Boolean);
    if (/姓名|学号/.test(t) && !parts.some(function (p) { return /^\d+$/.test(p); })) return;
    var row, reasons = [];
    if (/^\d+$/.test(parts[0]) && parts.length > 1) row = { no: parts[0], name: parts.slice(1).join(' ') };
    else row = { no: '', name: parts.join(' ') };
    if (!row.name) reasons.push('缺少姓名');
    if (row.no && seenNo[row.no]) reasons.push('学号重复');
    if (row.name && seenName[row.name] && !row.no) reasons.push('同名且无学号，导入后成绩对齐会歧义');
    if (row.no) seenNo[row.no] = true;
    if (row.name) seenName[row.name] = true;
    lines.push({ row: row, status: reasons.length ? 'error' : 'ok', reasons: reasons });
  });
  return {
    lines: lines,
    okRows: lines.filter(function (l) { return l.status === 'ok'; }).map(function (l) { return l.row; }),
    errorCount: lines.filter(function (l) { return l.status === 'error'; }).length
  };
}

/* ---------- 5. 班级对比计算 ----------
   输入两班同一次（或各自最近）考试 rows+fullScore，输出均分/及格率/优秀率/中位数差与结论句。 */
function classStats(rows, fullScore) {
  var full = Number(fullScore) > 0 ? Number(fullScore) : 75;
  var scores = arr(rows).filter(function (r) { return r && !r.absent && typeof r.score === 'number' && !isNaN(r.score); })
    .map(function (r) { return r.score; }).sort(function (a, b) { return a - b; });
  if (!scores.length) return { n: 0, fullScore: full };
  var mid = Math.floor(scores.length / 2);
  return {
    n: scores.length, fullScore: full,
    avg: r1(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length),
    median: scores.length % 2 ? scores[mid] : r1((scores[mid - 1] + scores[mid]) / 2),
    passRate: r1(scores.filter(function (s) { return s >= full * 0.6; }).length / scores.length * 100),
    excellentRate: r1(scores.filter(function (s) { return s >= full * 0.85; }).length / scores.length * 100),
    max: scores[scores.length - 1], min: scores[0]
  };
}
function compareClasses(a, b) {
  // a/b: {className, rows, fullScore}
  var sa = classStats(a.rows, a.fullScore), sb = classStats(b.rows, b.fullScore);
  if (!sa.n || !sb.n) return { ok: false, reason: '有一班暂无有效成绩，无法对比', a: sa, b: sb };
  // 满分不同时按得分率对比，避免原始分误导
  var rateA = r1(sa.avg / sa.fullScore * 100), rateB = r1(sb.avg / sb.fullScore * 100);
  var diff = {
    avgRate: r1(rateA - rateB),
    passRate: r1(sa.passRate - sb.passRate),
    excellentRate: r1(sa.excellentRate - sb.excellentRate)
  };
  var leader = Math.abs(diff.avgRate) < 1 ? null : (diff.avgRate > 0 ? a.className : b.className);
  return {
    ok: true, a: Object.assign({ className: a.className, avgRate: rateA }, sa),
    b: Object.assign({ className: b.className, avgRate: rateB }, sb),
    diff: diff, leader: leader,
    conclusion: leader
      ? leader + ' 平均得分率领先 ' + Math.abs(diff.avgRate) + ' 个百分点（及格率差 ' + Math.abs(diff.passRate) + '，优秀率差 ' + Math.abs(diff.excellentRate) + '）'
      : '两班平均得分率接近（差 ' + Math.abs(diff.avgRate) + ' 个百分点以内）'
  };
}

/* ---------- 6. 学生历次曲线数据 ----------
   exams 按 store 约定新→旧；输出旧→新点列（得分率归一），缺考断点保留 null 不连线造假。 */
function studentCurve(exams, student, className) {
  var list = arr(exams).filter(function (ex) { return !className || ex.className === className; })
    .slice().reverse();
  var points = list.map(function (ex) {
    var row = arr(ex.rows).filter(function (r) {
      return student.no && r.no ? String(r.no) === String(student.no) : r.name === student.name;
    })[0];
    var full = Number(ex.fullScore) > 0 ? Number(ex.fullScore) : 75;
    if (!row || row.absent || typeof row.score !== 'number') {
      return { examName: ex.name, date: ex.date || null, score: null, rate: null, absent: true };
    }
    return { examName: ex.name, date: ex.date || null, score: row.score, fullScore: full, rate: r1(row.score / full * 100), absent: false };
  });
  var valid = points.filter(function (p) { return p.rate != null; });
  return {
    name: student.name, no: student.no || '', points: points,
    trend: valid.length > 1 ? r1(valid[valid.length - 1].rate - valid[0].rate) : 0,
    best: valid.length ? Math.max.apply(null, valid.map(function (p) { return p.rate; })) : null,
    latest: valid.length ? valid[valid.length - 1] : null
  };
}

/* ---------- 7. 明日预告计算 ---------- */
function tomorrowPreview(state, periods, todayStr) {
  var tomorrow = G.addDaysStr(G.isValidDateStr(todayStr) ? todayStr : G.localDateStr(), 1);
  var p = tomorrow.split('-').map(Number);
  var wd = new Date(p[0], p[1] - 1, p[2]).getDay() - 1; if (wd < 0) wd = 6;
  var eff = G.effectiveGrid(state, tomorrow, arr(periods).length);
  var lessons = [];
  arr(periods).forEach(function (per, i) {
    var v = G.gridCell(eff.grid, i, wd);
    if (v) lessons.push({ period: per[0], time: per[1] || '', cell: v });
  });
  var todos = dueTodos(state, tomorrow).filter(function (t) { return t.dueDate === tomorrow; });
  return {
    date: tomorrow, weekdayIdx: wd, isTempSchedule: !!eff.temp,
    tempName: eff.temp ? eff.temp.name : '',
    lessons: lessons, lessonCount: lessons.length, todosDue: todos,
    message: lessons.length
      ? '明日 ' + lessons.length + ' 节课：' + lessons.map(function (l) { return l.period + ' ' + l.cell; }).join('、')
      : '明日无课'
  };
}

/* ---------- 8. 待办到期 / 关联班级 ----------
   store todos 字段扩展：{id,title,dueDate,className,done,createdAt}（老待办无新字段按未到期处理） */
function normalizeTodo(t) {
  t = t || {};
  return {
    id: t.id || uid('todo'), title: String(t.title || '').slice(0, 100),
    dueDate: G.isValidDateStr(t.dueDate) ? t.dueDate : '',
    className: String(t.className || ''), done: !!t.done,
    createdAt: t.createdAt || Date.now()
  };
}
function dueTodos(state, todayStr) {
  var today = G.isValidDateStr(todayStr) ? todayStr : G.localDateStr();
  return arr(state && state.todos).map(normalizeTodo)
    .filter(function (t) { return !t.done && t.dueDate && t.dueDate <= G.addDaysStr(today, 1); })
    .map(function (t) {
      return Object.assign({}, t, {
        overdue: t.dueDate < today, dueToday: t.dueDate === today,
        label: (t.dueDate < today ? '已过期 ' : t.dueDate === today ? '今天到期 ' : '明日到期 ') +
          t.title + (t.className ? '（' + t.className + '）' : '')
      });
    })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; });
}

/* ---------- 9. 调课首页标注数据 ---------- */
function swapHomeBadge(state, todayStr) {
  var today = G.isValidDateStr(todayStr) ? todayStr : G.localDateStr();
  var net = G.netSwapSummary(arr(state && state.swaps));
  var todaySwaps = arr(state && state.swaps).filter(function (s) { return s && !s.settled && s.date === today; });
  return {
    openNet: net.openNet, message: net.message,
    todayCount: todaySwaps.length,
    todayLabel: todaySwaps.length
      ? '今日调课/代课 ' + todaySwaps.length + ' 节：' + todaySwaps.map(function (s) {
          return (s.period || '') + ' ' + (s.colleague || '') +
            (s.type === 'coverForMe' ? '（对方替我）' : s.type === 'coverForOther' ? '（我替对方）' : '');
        }).join('、')
      : '',
    showBadge: net.openNet > 0 || todaySwaps.length > 0
  };
}

/* ---------- 10. 教案按课表排期匹配 ----------
   给定未来 N 天课表与教案存档，按标题含班级/单元关键词匹配到具体日期节次；
   未匹配的课次列出提醒备课，已匹配教案标 usedDate 防重复排。 */
function matchLessonsToSchedule(state, periods, opts) {
  opts = opts || {};
  var days = opts.days > 0 ? opts.days : 7;
  var start = G.isValidDateStr(opts.startDate) ? opts.startDate : G.localDateStr();
  var lessons = arr(state && state.lessons).slice();
  var plan = [], unmatchedSlots = [];
  for (var d = 0; d < days; d++) {
    var date = G.addDaysStr(start, d);
    var p = date.split('-').map(Number);
    var wd = new Date(p[0], p[1] - 1, p[2]).getDay() - 1; if (wd < 0) wd = 6;
    var eff = G.effectiveGrid(state, date, arr(periods).length);
    arr(periods).forEach(function (per, i) {
      var cell = G.gridCell(eff.grid, i, wd);
      if (!cell) return;
      var idx = lessons.findIndex(function (l) {
        return l && !l.usedDate && (String(l.title || '').indexOf(cell) >= 0 ||
          (opts.unitKeyword && String(l.title || '').indexOf(opts.unitKeyword) >= 0));
      });
      if (idx >= 0) {
        var lesson = lessons.splice(idx, 1)[0];
        plan.push({ date: date, period: per[0], cell: cell, lessonId: lesson.id, lessonTitle: lesson.title });
      } else {
        unmatchedSlots.push({ date: date, period: per[0], cell: cell });
      }
    });
  }
  return { plan: plan, unmatchedSlots: unmatchedSlots, unusedLessons: lessons.length };
}

/* ---------- 11. 提纲打卡进度持久化 ----------
   store 新字段 outlineProgress: { [unitKey]: {items:{[itemId]:true}, updatedAt} } */
function setOutlineCheck(state, unitKey, itemId, checked) {
  state.outlineProgress = (state.outlineProgress && typeof state.outlineProgress === 'object') ? state.outlineProgress : {};
  var rec = state.outlineProgress[unitKey] || { items: {}, updatedAt: null };
  if (checked) rec.items[itemId] = true; else delete rec.items[itemId];
  rec.updatedAt = Date.now();
  state.outlineProgress[unitKey] = rec;
  return rec;
}
function outlineProgressOf(state, unitKey, totalItems) {
  var rec = state && state.outlineProgress && state.outlineProgress[unitKey];
  var done = rec ? Object.keys(rec.items || {}).length : 0;
  var total = totalItems > 0 ? totalItems : 0;
  return {
    done: done, total: total,
    pct: total ? Math.min(100, Math.round(done / total * 100)) : 0,
    checkedIds: rec ? Object.keys(rec.items || {}) : []
  };
}

/* ---------- 12. 全局搜索索引（学生/教案/试卷） ----------
   内存索引、数据变更时重建；搜索做包含匹配+类型分组，空关键词返回空不全表刷屏。 */
function buildSearchIndex(state) {
  var entries = [];
  arr(state && state.classes).forEach(function (c) {
    arr(c.students).forEach(function (s) {
      entries.push({ type: 'student', title: s.name || '', sub: (c.name || '') + (s.no ? ' · 学号' + s.no : ''),
        key: ((s.name || '') + ' ' + (s.no || '') + ' ' + (c.name || '')).toLowerCase(), ref: { className: c.name, no: s.no || '', name: s.name } });
    });
  });
  arr(state && state.lessons).forEach(function (l) {
    entries.push({ type: 'lesson', title: l.title || '', sub: l.kind === 'research' ? '教研笔记' : '教案',
      key: ((l.title || '') + ' ' + String(l.content || '').slice(0, 200)).toLowerCase(), ref: { id: l.id } });
  });
  arr(state && state.exams).forEach(function (ex) {
    entries.push({ type: 'exam', title: (ex.className || '') + ' ' + (ex.name || ''), sub: '成绩考试',
      key: ((ex.className || '') + ' ' + (ex.name || '')).toLowerCase(), ref: { id: ex.id, className: ex.className } });
  });
  arr(state && state.savedExams).forEach(function (ex) {
    entries.push({ type: 'paper', title: '组题存档 ' + (ex.range || ''), sub: '试卷',
      key: ('组题 ' + (ex.range || '')).toLowerCase(), ref: { id: ex.id } });
  });
  return entries;
}
function searchAll(index, keyword, limit) {
  var kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return { student: [], lesson: [], exam: [], paper: [], total: 0 };
  var out = { student: [], lesson: [], exam: [], paper: [] };
  arr(index).forEach(function (e) { if (e.key.indexOf(kw) >= 0 && out[e.type]) out[e.type].push(e); });
  var n = limit > 0 ? limit : 20;
  Object.keys(out).forEach(function (k) { out[k] = out[k].slice(0, n); });
  out.total = out.student.length + out.lesson.length + out.exam.length + out.paper.length;
  return out;
}

/* ---------- 13. 删除撤销（软删 + 恢复窗口） ----------
   store 新字段 trash: [{id, collection, item, deletedAt}]；窗口默认 7 天，过期 purge 才真删。 */
function softDelete(state, collection, predicate, opts) {
  opts = opts || {};
  var list = arr(state && state[collection]);
  var idx = list.findIndex(predicate);
  if (idx < 0) return { ok: false, reason: '找不到要删除的记录' };
  var item = list.splice(idx, 1)[0];
  state.trash = arr(state.trash);
  var rec = { id: uid('trash'), collection: collection, item: item, index: idx, deletedAt: Date.now() };
  state.trash.unshift(rec);
  return { ok: true, trashId: rec.id, item: item, undoWindowDays: opts.windowDays || 7 };
}
function undoDelete(state, trashId) {
  state.trash = arr(state && state.trash);
  var idx = state.trash.findIndex(function (t) { return t.id === trashId; });
  if (idx < 0) return { ok: false, reason: '撤销记录不存在或已过期清理' };
  var rec = state.trash.splice(idx, 1)[0];
  state[rec.collection] = arr(state[rec.collection]);
  var at = Math.min(rec.index == null ? 0 : rec.index, state[rec.collection].length);
  state[rec.collection].splice(at, 0, rec.item);
  return { ok: true, collection: rec.collection, item: rec.item };
}
function purgeTrash(state, windowDays, nowMs) {
  var cutoff = (nowMs || Date.now()) - (windowDays || 7) * 86400000;
  var before = arr(state && state.trash).length;
  state.trash = arr(state.trash).filter(function (t) { return t.deletedAt >= cutoff; });
  return { purged: before - state.trash.length, remain: state.trash.length };
}

/* ---------- 14. 数据健康检查（备份时间/存储用量） ----------
   store 新字段 lastBackupAt（导出备份时写入）；storageInfo 由 store v2 提供，传入即可。 */
function dataHealth(state, storageInfo, nowMs) {
  var now = nowMs || Date.now();
  var warnings = [];
  var lastBackupAt = state && state.lastBackupAt;
  var backupAgeDays = lastBackupAt ? Math.floor((now - lastBackupAt) / 86400000) : null;
  if (backupAgeDays == null) warnings.push('从未导出过备份，换机/清缓存会丢全部数据');
  else if (backupAgeDays >= 30) warnings.push('上次备份已是 ' + backupAgeDays + ' 天前，建议重新导出');
  var bytes = storageInfo && storageInfo.bytes;
  if (bytes != null && storageInfo.warnBytes && bytes >= storageInfo.warnBytes) {
    warnings.push('本地存储已达 ' + (bytes / 1048576).toFixed(1) + 'MB，接近上限，请导出备份并清理历史');
  }
  var counts = {
    classes: arr(state && state.classes).length,
    students: arr(state && state.classes).reduce(function (s, c) { return s + arr(c.students).length; }, 0),
    exams: arr(state && state.exams).length,
    lessons: arr(state && state.lessons).length,
    wrongBookOpen: arr(state && state.wrongBook).filter(function (w) { return !w.done; }).length,
    trash: arr(state && state.trash).length
  };
  if (counts.students === 0) warnings.push('尚未导入班级名单，成绩对齐/分组功能不可用');
  return {
    ok: warnings.length === 0, warnings: warnings, counts: counts,
    backupAgeDays: backupAgeDays,
    storageMB: bytes == null ? null : Math.round(bytes / 104857.6) / 10
  };
}
function markBackupDone(state) { state.lastBackupAt = Date.now(); return state.lastBackupAt; }

module.exports = {
  replaceBlock: replaceBlock,
  sanitizeExamParams: sanitizeExamParams, saveExamParams: saveExamParams, loadExamParams: loadExamParams,
  collectWrongItems: collectWrongItems, wrongBookDrillParams: wrongBookDrillParams, markWrongDone: markWrongDone,
  importPreviewScores: importPreviewScores, importPreviewRoster: importPreviewRoster,
  classStats: classStats, compareClasses: compareClasses, studentCurve: studentCurve,
  tomorrowPreview: tomorrowPreview, normalizeTodo: normalizeTodo, dueTodos: dueTodos,
  swapHomeBadge: swapHomeBadge, matchLessonsToSchedule: matchLessonsToSchedule,
  setOutlineCheck: setOutlineCheck, outlineProgressOf: outlineProgressOf,
  buildSearchIndex: buildSearchIndex, searchAll: searchAll,
  softDelete: softDelete, undoDelete: undoDelete, purgeTrash: purgeTrash,
  dataHealth: dataHealth, markBackupDone: markBackupDone
};
