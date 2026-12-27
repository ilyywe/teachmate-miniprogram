// logicGuards.js — 任务#39 逻辑/数据一致性增量（纯 JS 零依赖，CommonJS）
// 用法：把本文件放进 app/utils/，页面与 utils 按《页面与utils补丁.md》逐处接入。
// 不改 wxml/wxss，不碰 docx 管线参数，不改 store load/save 签名。
'use strict';

/* ---------- 1. 本地日期（修 UTC 日期错位：北京时间 0:00–7:59 toISOString 是前一天） ---------- */
function pad2(n) { return String(n).padStart(2, '0'); }
function localDateStr(d) {
  d = d instanceof Date ? d : new Date(d == null ? Date.now() : d);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function localMonthStr(d) { return localDateStr(d).slice(0, 7); }
function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  var p = String(s).split('-').map(Number);
  var d = new Date(p[0], p[1] - 1, p[2]);
  return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
}
function addDaysStr(dateStr, days) {
  if (!isValidDateStr(dateStr)) return '';
  var p = dateStr.split('-').map(Number);
  return localDateStr(new Date(p[0], p[1] - 1, p[2] + (days | 0)));
}
// 跨月/跨年安全的月份加减：addMonthsStr('2026-12',1)='2027-01'
function addMonthsStr(monthStr, delta) {
  var m = /^(\d{4})-(\d{2})$/.exec(String(monthStr || ''));
  if (!m) return '';
  var total = Number(m[1]) * 12 + (Number(m[2]) - 1) + (delta | 0);
  return Math.floor(total / 12) + '-' + pad2(total % 12 + 1);
}

/* ---------- 2. 课表 grid 防护（修 grid 行缺失/临时课表过期与重叠导致 onShow 抛错白屏） ---------- */
// 把任意形状的 grid 归一为 rows×7 字符串矩阵；缺行补空行，超长截断，非字符串转空。
function normalizeGrid(grid, rows) {
  rows = rows > 0 ? rows : (Array.isArray(grid) ? grid.length : 0);
  var out = [];
  for (var i = 0; i < rows; i++) {
    var row = Array.isArray(grid) && Array.isArray(grid[i]) ? grid[i] : [];
    var r = [];
    for (var j = 0; j < 7; j++) r.push(typeof row[j] === 'string' ? row[j] : (row[j] == null ? '' : String(row[j])));
    out.push(r);
  }
  return out;
}
function gridCell(grid, i, j) {
  if (!Array.isArray(grid) || !Array.isArray(grid[i])) return '';
  var v = grid[i][j];
  return v == null ? '' : String(v);
}
// 生效临时课表：校验日期合法且 start<=end；多张重叠时取 start 最晚的一张（确定性，不依赖数组顺序）；过期自动不生效。
function activeTempSchedule(tempSchedules, todayStr) {
  var today = isValidDateStr(todayStr) ? todayStr : localDateStr();
  var hits = (Array.isArray(tempSchedules) ? tempSchedules : []).filter(function (t) {
    return t && isValidDateStr(t.start) && isValidDateStr(t.end) && t.start <= t.end &&
      t.start <= today && today <= t.end && Array.isArray(t.grid);
  });
  hits.sort(function (a, b) { return a.start < b.start ? 1 : a.start > b.start ? -1 : 0; });
  return hits[0] || null;
}
function effectiveGrid(state, todayStr, rows) {
  state = state || {};
  var temp = activeTempSchedule(state.tempSchedules, todayStr);
  return { temp: temp, grid: normalizeGrid(temp ? temp.grid : state.schedule, rows) };
}

/* ---------- 3. 成绩解析与校验（修逐题分永远解析不到、超满分/负分/重名静默进统计） ---------- */
// 支持三种行格式（姓名后数字个数>=2 时，最后一个为总分、其余为逐题分——与 analyzeItems 对齐）：
//   张三 68            张三 8 9 10 68（逐题…总分）   张三 缺考   1 张三 68（带学号）
function parseScoresV2(text) {
  var rows = [], errors = [];
  String(text || '').split(/\r?\n/).forEach(function (line, li) {
    var t = line.trim(); if (!t) return;
    var parts = t.split(/[\t,，;；\s]+/).filter(Boolean);
    if (/姓名|学号|总分/.test(t) && !parts.some(function (p) { return /^-?\d+(\.\d+)?$/.test(p); })) return; // 表头
    if (parts.indexOf('缺考') >= 0) {
      var nm = parts.filter(function (p) { return p !== '缺考' && !/^-?\d+(\.\d+)?$/.test(p); }).join(' ');
      rows.push({ name: nm || ('学生' + (rows.length + 1)), score: null, absent: true, items: [] });
      return;
    }
    var nums = [], nameParts = [], seenNum = false;
    parts.forEach(function (p) {
      if (/^-?\d+(\.\d+)?$/.test(p)) { nums.push(parseFloat(p)); seenNum = true; }
      else if (!seenNum) nameParts.push(p);
      else errors.push({ line: li + 1, text: t, reason: '数字后出现非数字「' + p + '」，已忽略该段' });
    });
    if (!nums.length) { errors.push({ line: li + 1, text: t, reason: '没有识别到分数' }); return; }
    // 带学号：姓名前是纯数字且后面还有数字时，第一段数字视为学号而非逐题分
    var no = '';
    if (!nameParts.length && nums.length >= 2 && parts.length >= 3 && /^\d+$/.test(parts[0]) && !/^\d+(\.\d+)?$/.test(parts[1])) {
      no = parts[0]; nameParts = [parts[1]]; nums = nums.slice(1);
    }
    rows.push({
      no: no,
      name: nameParts.join(' ') || ('学生' + (rows.length + 1)),
      score: nums[nums.length - 1],
      items: nums.slice(0, -1),
      absent: false
    });
  });
  return { rows: rows, errors: errors };
}
// 校验：超满分/负分/NaN/重名/逐题分超逐题满分，全部显式报出，不静默吞、不擅自改分。
function validateScoreRows(rows, fullScore, itemFulls) {
  var problems = [], seen = {};
  var full = Number(fullScore) > 0 ? Number(fullScore) : 75;
  (rows || []).forEach(function (r, i) {
    if (!r || !r.name) { problems.push({ index: i, reason: '缺少姓名' }); return; }
    var key = r.no ? ('no:' + r.no) : ('name:' + r.name);
    if (seen[key]) problems.push({ index: i, name: r.name, reason: '重复记录（同' + (r.no ? '学号' : '姓名') + '出现两次），请确认是否录重' });
    seen[key] = true;
    if (r.absent || r.score == null) return;
    if (typeof r.score !== 'number' || isNaN(r.score)) problems.push({ index: i, name: r.name, reason: '分数不是数字' });
    else if (r.score < 0) problems.push({ index: i, name: r.name, reason: '分数为负数（' + r.score + '）' });
    else if (r.score > full) problems.push({ index: i, name: r.name, reason: '分数 ' + r.score + ' 超过满分 ' + full });
    if (Array.isArray(itemFulls) && Array.isArray(r.items)) {
      r.items.forEach(function (v, j) {
        if (itemFulls[j] != null && (v < 0 || v > itemFulls[j])) {
          problems.push({ index: i, name: r.name, reason: '第' + (j + 1) + '题得分 ' + v + ' 超出该题满分 ' + itemFulls[j] });
        }
      });
      if (r.items.length && Math.abs(r.items.reduce(function (a, b) { return a + b; }, 0) - r.score) > 0.51) {
        problems.push({ index: i, name: r.name, reason: '逐题分合计与总分不一致（差 ' +
          Math.round((r.items.reduce(function (a, b) { return a + b; }, 0) - r.score) * 10) / 10 + '），请核对' });
      }
    }
  });
  return problems;
}
// 名单对齐：优先学号、其次姓名；同名多人在名单中时标 ambiguous，绝不把成绩安到同名另一人头上。
function alignScoresToRosterV2(roster, rows) {
  var byNo = {}, byName = {};
  (roster || []).forEach(function (s) {
    if (s && s.no) byNo[String(s.no)] = s;
    if (s && s.name) (byName[s.name] = byName[s.name] || []).push(s);
  });
  var matched = [], unmatched = [], ambiguous = [], absentNames = [];
  var used = {};
  (rows || []).forEach(function (r) {
    var stu = r.no && byNo[String(r.no)] ? byNo[String(r.no)] : null;
    if (!stu && r.name) {
      var cands = (byName[r.name] || []).filter(function (s) { return !used[s.no || s.name]; });
      if (cands.length === 1) stu = cands[0];
      else if (cands.length > 1) { ambiguous.push(r); return; }
    }
    if (!stu) { unmatched.push(r); return; }
    used[stu.no || stu.name] = true;
    matched.push({ no: stu.no || '', name: stu.name, score: r.absent ? null : r.score, absent: !!r.absent, items: r.items || [] });
  });
  (roster || []).forEach(function (s) {
    if (s && !used[s.no || s.name]) absentNames.push(s.name);
  });
  return { matched: matched, unmatched: unmatched, ambiguous: ambiguous, notInScores: absentNames };
}

/* ---------- 4. 统计安全形状（修空数据/全缺考时 analyzeScores 返回 {n:0}、reportText 读 bands.map 崩） ---------- */
function emptyStats(fullScore) {
  var full = Number(fullScore) > 0 ? Number(fullScore) : 75;
  return {
    n: 0, absent: 0, sum: 0, avg: 0, median: 0, max: 0, min: 0,
    passCount: 0, passRate: 0, passRateExact: 0,
    excellentCount: 0, excellentRate: 0, excellentRateExact: 0,
    bands: [0, 0, 0, 0, 0], passLine: full * 0.6, excellentLine: full * 0.85,
    criticalPass: [], criticalExcellent: [], top: [], bottom: [], fullScore: full, empty: true
  };
}
// 包一层现行 algo.analyzeScores：补齐空形状；top/bottom/critical 剔除缺考（null 参与排序会污染名次）。
function safeAnalyzeScores(algoAnalyze, rows, fullScore) {
  var present = (rows || []).filter(function (r) { return r && !r.absent && typeof r.score === 'number' && !isNaN(r.score); });
  if (!present.length) {
    var e = emptyStats(fullScore);
    e.absent = (rows || []).length;
    return e;
  }
  var st = algoAnalyze(rows, fullScore);
  if (!st || !st.n) { var e2 = emptyStats(fullScore); e2.absent = (rows || []).length; return e2; }
  ['top', 'bottom', 'criticalPass', 'criticalExcellent'].forEach(function (k) {
    st[k] = (st[k] || []).filter(function (r) { return r && typeof r.score === 'number' && !isNaN(r.score); });
  });
  return st;
}
// 进步/退步对比：缺考不算退步（旧版 null-70=-70 把缺考算成大退步）；重名按学号优先、重名无学号跳过并报出。
function progressCompareV2(prevRows, currRows) {
  function index(rows) {
    var byKey = {}, dup = {};
    (rows || []).forEach(function (r) {
      if (!r || r.absent || typeof r.score !== 'number' || isNaN(r.score)) return;
      var key = r.no ? ('no:' + r.no) : ('name:' + r.name);
      if (byKey[key]) dup[key] = true; else byKey[key] = r;
    });
    Object.keys(dup).forEach(function (k) { delete byKey[k]; });
    return { byKey: byKey, dup: Object.keys(dup) };
  }
  var prev = index(prevRows), curr = index(currRows);
  var up = [], down = [], skippedDup = prev.dup.concat(curr.dup);
  Object.keys(curr.byKey).forEach(function (k) {
    var c = curr.byKey[k], p = prev.byKey[k];
    if (!p) return;
    var d = Math.round((c.score - p.score) * 10) / 10;
    if (d > 0) up.push({ name: c.name, from: p.score, to: c.score, diff: d });
    else if (d < 0) down.push({ name: c.name, from: p.score, to: c.score, diff: d });
  });
  up.sort(function (a, b) { return b.diff - a.diff; });
  down.sort(function (a, b) { return a.diff - b.diff; });
  return { up: up.slice(0, 10), down: down.slice(0, 10), skippedDup: skippedDup };
}

/* ---------- 5. 请假（修非法日期/负小时静默入账、同一条记录超次+超时双重扣费） ---------- */
function validateLeaveRecord(rec) {
  var problems = [];
  if (!rec || !isValidDateStr(rec.date)) problems.push('请假日期不合法，请重新选择日期');
  if (rec && rec.type !== 'temp' && rec.type !== 'half') problems.push('请假类型不合法');
  if (rec && rec.type === 'temp') {
    var h = Number(rec.hours);
    if (!(h > 0)) problems.push('临时假小时数应大于 0');
    else if (h > 24) problems.push('单次临时假小时数超过 24，请核对');
  }
  return problems;
}
// 扣费口径（二选一，config.deductMode 决定，默认 'record' 与现行兼容但不双算）：
//  record：每条超额记录只扣一次（超次或超时，取其一）——修旧版 (overTimes+overHoursCount) 同一条扣两次；
//  hours ：按超出总小时折算（超出 maxTimes*maxHoursEach 的部分，每 maxHoursEach 小时扣 tempOverFee，向上取整）。
// 注：学校到底按次还是按小时仍待确认（沿用既有待决项），此处只消除双算并把口径做成可切换。
function leaveDeductionV2(records, month, config) {
  config = Object.assign({ maxTimes: 4, maxHoursEach: 2, halfDayFee: 50, tempOverFee: 0, deductMode: 'record' }, config || {});
  var list = (records || []).filter(function (r) { return r && isValidDateStr(r.date) && r.date.slice(0, 7) === month; });
  var temp = list.filter(function (r) { return r.type === 'temp'; })
    .slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  var half = list.filter(function (r) { return r.type === 'half'; });
  var overRecords = temp.filter(function (r, i) { return i >= config.maxTimes || Number(r.hours) > config.maxHoursEach; });
  var tempFee;
  if (config.deductMode === 'hours') {
    var totalHours = temp.reduce(function (s, r) { return s + Math.max(0, Number(r.hours) || 0); }, 0);
    var overHours = Math.max(0, totalHours - config.maxTimes * config.maxHoursEach);
    tempFee = Math.ceil(overHours / config.maxHoursEach) * (config.tempOverFee || 0);
  } else {
    tempFee = overRecords.length * (config.tempOverFee || 0);
  }
  return {
    month: month, tempCount: temp.length, halfCount: half.length,
    overRecordCount: overRecords.length,
    deduction: half.length * config.halfDayFee + tempFee,
    deductMode: config.deductMode
  };
}

/* ---------- 6. 调课欠课净额（修 insights 把互抵的代课报成 2 节未结清） ---------- */
function netSwapSummary(records) {
  var by = {};
  (records || []).forEach(function (r) {
    if (!r || r.settled) return;
    var k = r.colleague || '未填写';
    by[k] = by[k] || { colleague: k, oweMe: 0, iOwe: 0, unknown: 0 };
    if (r.type === 'coverForOther') by[k].oweMe++;
    else if (r.type === 'coverForMe') by[k].iOwe++;
    else by[k].unknown++;
  });
  var list = Object.keys(by).map(function (k) {
    var x = by[k];
    x.net = x.oweMe - x.iOwe; // >0 对方欠我，<0 我欠对方
    return x;
  });
  var openNet = list.reduce(function (s, x) { return s + Math.abs(x.net) + x.unknown; }, 0);
  var parts = list.filter(function (x) { return x.net !== 0 || x.unknown; }).map(function (x) {
    return x.colleague + (x.net > 0 ? ' 欠我' + x.net + '节' : x.net < 0 ? ' 我欠' + (-x.net) + '节' : ' 有' + x.unknown + '节类型未明');
  });
  return {
    list: list, openNet: openNet,
    message: openNet ? ('调课/代课未结清（净额）：' + parts.join('、')) : '调课代课已全部结清。'
  };
}

/* ---------- 7. 组题校验（修难度配比不归一、阅读凑不满 15 题时静默发卷） ---------- */
function normalizeDifficulty(target) {
  var t = (Array.isArray(target) ? target : [70, 20, 10]).map(function (x) {
    var n = Number(x); return isFinite(n) && n > 0 ? n : 0;
  });
  while (t.length < 3) t.push(0);
  var sum = t[0] + t[1] + t[2];
  if (!sum) return [70, 20, 10];
  return t.slice(0, 3).map(function (x) { return Math.round(x / sum * 1000) / 10; });
}
// 发卷前校验：题量/分值/题块重复/难度标签合法，任一不满足返回 problems，页面应拦截导出并提示。
function validatePaper(paper, sectionsSpec) {
  var problems = [];
  if (!paper || !Array.isArray(paper.sections)) return ['试卷数据为空'];
  var seenBlock = {};
  paper.sections.forEach(function (sec, si) {
    var spec = (sectionsSpec || [])[si];
    var qs = [];
    (sec.blocks || []).forEach(function (b) {
      if (b.id) { if (seenBlock[b.id]) problems.push('题块重复：' + b.id); seenBlock[b.id] = true; }
      (b.qs || []).forEach(function (q) { qs.push(q); });
    });
    if (spec && qs.length !== spec.count) {
      problems.push((spec.title || sec.key) + ' 应有 ' + spec.count + ' 题，实际 ' + qs.length + ' 题');
    }
    qs.forEach(function (q, qi) {
      if ([1, 2, 3].indexOf(q.d) < 0) problems.push((sec.key || si) + ' 第' + (qi + 1) + '题难度标签不合法（' + q.d + '）');
      if (!Array.isArray(q.k)) problems.push((sec.key || si) + ' 第' + (qi + 1) + '题缺知识点标签');
    });
  });
  return problems;
}

/* ---------- 8. 重复点击 / 并发保存 / 保存防抖 ---------- */
// 同一 key 的异步操作未完成时，后续调用直接复用同一 Promise（防连点导出/保存生成重复记录）。
function onceGuard() {
  var pending = {};
  return function (key, fn) {
    if (pending[key]) return pending[key];
    var p;
    try { p = Promise.resolve(fn()); } catch (e) { p = Promise.reject(e); }
    pending[key] = p;
    var clear = function () { if (pending[key] === p) delete pending[key]; };
    p.then(clear, clear);
    return p;
  };
}
// 保存防抖：课表格子连点等高频 save 合并为一次落盘；flush() 在页面 onHide/onUnload 时调用防丢。
function debounceSave(saveFn, waitMs) {
  var timer = null, lastState = null, lastError = null;
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (lastState == null) return { ok: true, skipped: true };
    var s = lastState; lastState = null;
    try { return saveFn(s); } catch (e) { lastError = e; throw e; }
  }
  function schedule(state) {
    lastState = state;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { timer = null; try { flush(); } catch (e) { /* saveFn 内部已 toast/抛错记录 */ } }, waitMs == null ? 400 : waitMs);
  }
  return { schedule: schedule, flush: flush, pending: function () { return lastState != null; }, lastError: function () { return lastError; } };
}
// 串行队列：多个 load→改→save 依次执行，避免后写覆盖先写（文件导入回调与手动保存并发时）。
function serialQueue() {
  var chain = Promise.resolve();
  return function (fn) {
    var run = chain.then(fn, fn);
    chain = run.then(function () {}, function () {});
    return run;
  };
}

/* ---------- 9. 启动/渲染减负 ---------- */
// 大列表 setData 前截断：只把渲染需要的字段与条数送进视图层（全量仍留在 this 上）。
function slimList(list, limit, pick) {
  var arr = Array.isArray(list) ? list : [];
  var n = limit > 0 ? limit : 100;
  return {
    items: arr.slice(0, n).map(pick || function (x) { return x; }),
    total: arr.length,
    truncated: arr.length > n
  };
}
// onShow 安全壳：任一模块抛错不白屏，返回 fallback 并把错误交给 onError（toast/上报），不静默吞。
function safeRefresh(fn, fallback, onError) {
  try { return fn(); } catch (e) {
    if (onError) onError(e);
    return fallback;
  }
}
// 薄弱点预填归一：去重、去空、限长，弱点词与题库标签做包含匹配时避免单字误命中（如「时」命中一切）。
function normalizeWeakTags(tags) {
  var seen = {}, out = [];
  (Array.isArray(tags) ? tags : String(tags || '').split(/[,，、\s]+/)).forEach(function (t) {
    t = String(t || '').trim();
    if (t.length < 2 || seen[t]) return;
    seen[t] = true; out.push(t);
  });
  return out.slice(0, 20);
}
function weakHit(knowledgeTags, weakTags) {
  var weak = normalizeWeakTags(weakTags);
  return (knowledgeTags || []).some(function (k) {
    return weak.some(function (w) { return String(k).indexOf(w) >= 0 || w.indexOf(String(k)) >= 0; });
  });
}
// 得分率夹紧到 0–100（修 weakKnowledgeReport 出现 150% 还判「掌握较好」）。
function clampRate(x) {
  var n = Number(x);
  if (!isFinite(n)) return null;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

module.exports = {
  localDateStr: localDateStr, localMonthStr: localMonthStr,
  isValidDateStr: isValidDateStr, addDaysStr: addDaysStr, addMonthsStr: addMonthsStr,
  normalizeGrid: normalizeGrid, gridCell: gridCell,
  activeTempSchedule: activeTempSchedule, effectiveGrid: effectiveGrid,
  parseScoresV2: parseScoresV2, validateScoreRows: validateScoreRows,
  alignScoresToRosterV2: alignScoresToRosterV2,
  emptyStats: emptyStats, safeAnalyzeScores: safeAnalyzeScores,
  progressCompareV2: progressCompareV2,
  validateLeaveRecord: validateLeaveRecord, leaveDeductionV2: leaveDeductionV2,
  netSwapSummary: netSwapSummary,
  normalizeDifficulty: normalizeDifficulty, validatePaper: validatePaper,
  onceGuard: onceGuard, debounceSave: debounceSave, serialQueue: serialQueue,
  slimList: slimList, safeRefresh: safeRefresh,
  normalizeWeakTags: normalizeWeakTags, weakHit: weakHit, clampRate: clampRate
};
