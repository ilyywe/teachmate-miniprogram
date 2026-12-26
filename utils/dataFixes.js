'use strict';
/**
 * data-fixes.js — 教师工作台数据层增量修复模块（纯 JS，零依赖，CommonJS）
 *
 * 定位：不改现有 store.js / analytics.js / excel.js / smart.js / insights.js，
 * 只提供可被集成方合并的纯函数，补齐任务#3 的数据层断点：
 *   1. alignScoresToRoster      名单-成绩对齐（以名单为准）
 *   2. borderlineSnapshot /
 *      compareBorderline        临界生快照（可持久化）+ 下次考试过线对比
 *   3. weakPointPrefill         薄弱点预填（组题权重入参 + 复习提纲，可改）
 *   4. detectScheduleConflicts  课表/调课/临时假冲突 + 临时课表生效/过期边界
 *   5. safeParseBackup /
 *      safeImportBackup         备份先校验后返回/导入，损坏不覆盖
 *      sanitizeScoreRows        Excel 异常行分类，不崩、不静默吞
 *      isEmptyData / safeInvoke 空数据调用守卫
 *   6. estimateStorageUsage     存储容量估算（微信单 key / 总量上限）
 *
 * 约定（与现有模块对齐）：
 *   - 学生 { id, name, studentNo, classId?, status?, deletedAt? }
 *   - 成绩行（excel.parseScoreSheet 的 rows）{ name, studentNo, className?,
 *     score, absent, itemScores? }；也兼容已落库成绩 { studentId, score, absent }
 *   - 考试 { id, classId, title, fullScore, examDate, items? }
 *   - 课表 schedules { weekday(0=周日), period, classId, subject, room }
 *     tempSchedules { date, period, classId, cancelled? }
 *     （本模块额外兼容 effectiveFrom/effectiveTo 区间型临时课表）
 *     swaps { type:'swap'|'substitute', classId, fromDate, fromPeriod,
 *             toDate, toPeriod, withTeacher, status }
 *     leaves { date, hours, periods?/period?（可选，无则按整天） }
 *   - 所有函数不修改入参、不抛异常（除非入参类型完全不可用时也返回
 *     结构化结果）；界面层负责展示提示并让老师确认，本模块不做决定。
 */

// 整合适配：现行 store 集合 + 原交付集合名并集校验（更严，两种备份都查）
var CURRENT_COLLECTIONS = [
  'classes', 'exams', 'lessons', 'tempSchedules',
  'leaves', 'swaps', 'savedExams', 'criticalSnapshots'
];
var KNOWN_COLLECTIONS = CURRENT_COLLECTIONS.concat([
  'students', 'scores', 'schedules', 'lessonPlans', 'papers', 'settings'
]);

function isPlainObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function asArray(x) { return Array.isArray(x) ? x : []; }
function round(n, digits) {
  var p = Math.pow(10, digits == null ? 2 : digits);
  return Math.round(n * p) / p;
}
function normStr(v) { return v == null ? '' : String(v).trim(); }
/** 姓名归一化：去全部空白（含全角空格），便于 "张 三" 与 "张三" 对齐。 */
function normName(v) { return normStr(v).replace(/[\s　]+/g, ''); }

/** 与 store.js checksum 完全相同的 FNV-1a，只防损坏不防篡改。 */
function legacyChecksum(str) { // 现行 store.js 的 djb2，与老备份兼容
  var h = 5381, s = String(str);
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}
function checksum(str) {
  var h = 0x811c9dc5;
  var s = String(str);
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/* ------------------------------------------------------------------ */
/* 空数据守卫                                                          */
/* ------------------------------------------------------------------ */

/** null/undefined/空数组/空对象/空字符串都算空。0 与 false 不算空。 */
function isEmptyData(x) {
  if (x == null) return true;
  if (typeof x === 'string') return x.trim() === '';
  if (Array.isArray(x)) return x.length === 0;
  if (isPlainObject(x)) return Object.keys(x).length === 0;
  return false;
}

/**
 * 安全调用：fn 抛错或返回 undefined 时给 fallback，永不向外抛。
 * 用法：var r = safeInvoke(function () { return smart.recommend(bank, opt); },
 *                         { questions: [], questionIds: [], shortfall: {} });
 * 返回 { ok, value, error }；ok=false 时 value===fallback。
 */
function safeInvoke(fn, fallback) {
  try {
    if (typeof fn !== 'function') throw new Error('safeInvoke: fn 不是函数');
    var v = fn();
    return { ok: true, value: v === undefined ? fallback : v, error: null };
  } catch (e) {
    return { ok: false, value: fallback, error: e && e.message ? e.message : String(e) };
  }
}

/* ------------------------------------------------------------------ */
/* (a) 名单-成绩对齐                                                    */
/* ------------------------------------------------------------------ */

/**
 * alignScoresToRoster(roster, scoreRows, options)
 *
 * 以名单（roster）为准对齐导入成绩行，替代/补强 excel.matchStudents：
 *   - 学号优先，其次姓名；重名且无学号可区分时不猜，进 ambiguous。
 *   - 同一学生出现多行成绩时只认第一行，其余进 duplicateRows。
 *   - 按学号匹配但姓名不一致 -> nameMismatches（仍算 matched，需老师核对）。
 *   - 名单里没出现成绩行的 -> missingStudents；有行但缺考 -> absentStudents
 *     （两者分开，不再像 matchStudents 那样混在 missingStudents 里）。
 *   - 成绩行里名单没有的人 -> unmatchedRows，并单独列为 transferredIn
 *     （转学生/新学生候选，界面可提供"加入名单"入口；本模块不自动加）。
 *   - 名单中 status 为 'transferredOut'/'left'/'转出' 的学生若仍有成绩行
 *     -> transferredOutWithScores 提示；无成绩行则不算 missing。
 *   - options: { className?, includeDeleted? }
 *     className 给定时，行内 className 不同 -> classMismatches。
 *
 * 返回 {
 *   matched: [{ student, row, matchedBy:'studentNo'|'name'|'studentId' }],
 *   unmatchedRows, ambiguous: [{ row, candidates:[student...], reason }],
 *   duplicateRows: [{ row, student, reason }],
 *   duplicateNames: [{ name, students:[...] }],   // 名单内部重名
 *   duplicateStudentNos: [{ studentNo, students:[...] }],
 *   absentStudents: [{ student, row }],
 *   missingStudents: [student...],
 *   transferredIn: [row...],        // == unmatchedRows 的候选视图
 *   transferredOut: [student...],
 *   transferredOutWithScores: [{ student, row }],
 *   nameMismatches: [{ student, row }],
 *   classMismatches: [{ student, row }],
 *   summary: { rosterCount, rowCount, matchedCount, ... },
 *   warnings: [字符串...]           // 可直接展示给老师
 * }
 */
function alignScoresToRoster(roster, scoreRows, options) {
  var o = options || {};
  var students = asArray(roster).filter(function (s) {
    return isPlainObject(s) && (o.includeDeleted || !s.deletedAt);
  });
  var rows = asArray(scoreRows).filter(isPlainObject);

  function isTransferredOut(s) {
    var st = normStr(s.status);
    return st === 'transferredOut' || st === 'left' || st === '转出' || !!s.transferredOut;
  }

  var byNo = {}, byName = {}, byId = {};
  students.forEach(function (s) {
    if (s.id != null) byId[s.id] = s;
    var no = normStr(s.studentNo);
    if (no) (byNo[no] = byNo[no] || []).push(s);
    var nm = normName(s.name);
    if (nm) (byName[nm] = byName[nm] || []).push(s);
  });

  var duplicateNames = Object.keys(byName)
    .filter(function (k) { return byName[k].length > 1; })
    .map(function (k) { return { name: byName[k][0].name, students: byName[k].slice() }; });
  var duplicateStudentNos = Object.keys(byNo)
    .filter(function (k) { return byNo[k].length > 1; })
    .map(function (k) { return { studentNo: k, students: byNo[k].slice() }; });

  var matched = [], unmatchedRows = [], ambiguous = [], duplicateRows = [];
  var nameMismatches = [], classMismatches = [], transferredOutWithScores = [];
  var seenStudentId = {};

  rows.forEach(function (row) {
    var student = null, matchedBy = null;

    if (row.studentId != null && byId[row.studentId]) {
      student = byId[row.studentId]; matchedBy = 'studentId';
    } else {
      var no = normStr(row.studentNo);
      var nm = normName(row.name);
      if (no && byNo[no]) {
        if (byNo[no].length === 1) { student = byNo[no][0]; matchedBy = 'studentNo'; }
        else {
          ambiguous.push({ row: row, candidates: byNo[no].slice(), reason: 'duplicate-studentNo' });
          return;
        }
      } else if (nm && byName[nm]) {
        if (byName[nm].length === 1) { student = byName[nm][0]; matchedBy = 'name'; }
        else {
          // 重名且学号帮不上忙：不猜（旧 matchStudents 会静默取最后一个）
          ambiguous.push({ row: row, candidates: byName[nm].slice(), reason: 'duplicate-name' });
          return;
        }
      }
    }

    if (!student) { unmatchedRows.push(row); return; }

    if (seenStudentId[student.id]) {
      duplicateRows.push({ row: row, student: student, reason: 'duplicate-score-row' });
      return;
    }
    seenStudentId[student.id] = true;

    if (matchedBy === 'studentNo' && normName(row.name) &&
        normName(row.name) !== normName(student.name)) {
      nameMismatches.push({ student: student, row: row });
    }
    if (o.className && normStr(row.className) &&
        normStr(row.className) !== normStr(o.className)) {
      classMismatches.push({ student: student, row: row });
    }
    if (isTransferredOut(student)) {
      transferredOutWithScores.push({ student: student, row: row });
    }
    matched.push({ student: student, row: row, matchedBy: matchedBy });
  });

  var absentStudents = matched
    .filter(function (m) { return m.row.absent || m.row.score == null; })
    .map(function (m) { return { student: m.student, row: m.row }; });
  var transferredOut = students.filter(isTransferredOut);
  var missingStudents = students.filter(function (s) {
    return !seenStudentId[s.id] && !isTransferredOut(s);
  });

  var warnings = [];
  if (duplicateNames.length) warnings.push('名单中有重名：' +
    duplicateNames.map(function (d) { return d.name + '(' + d.students.length + '人)'; }).join('、') +
    '，导入时请带学号区分');
  if (ambiguous.length) warnings.push(ambiguous.length + ' 行成绩因重名/重学号无法自动匹配，需手动指定学生');
  if (duplicateRows.length) warnings.push(duplicateRows.length + ' 行是同一学生的重复成绩行，已只保留第一行');
  if (unmatchedRows.length) warnings.push(unmatchedRows.length +
    ' 行成绩不在名单中（可能是转学生或姓名有误）：' +
    unmatchedRows.map(function (r) { return normStr(r.name) || '(无姓名)'; }).join('、'));
  if (missingStudents.length) warnings.push(missingStudents.length +
    ' 名学生没有成绩行（缺考未登记/漏导入/已转出）：' +
    missingStudents.map(function (s) { return s.name; }).join('、'));
  if (nameMismatches.length) warnings.push(nameMismatches.length + ' 行学号匹配但姓名与名单不一致，请核对');
  if (classMismatches.length) warnings.push(classMismatches.length + ' 行的班级与当前班级不一致，可能是串班导入');

  return {
    matched: matched,
    unmatchedRows: unmatchedRows,
    ambiguous: ambiguous,
    duplicateRows: duplicateRows,
    duplicateNames: duplicateNames,
    duplicateStudentNos: duplicateStudentNos,
    absentStudents: absentStudents,
    missingStudents: missingStudents,
    transferredIn: unmatchedRows.slice(),
    transferredOut: transferredOut,
    transferredOutWithScores: transferredOutWithScores,
    nameMismatches: nameMismatches,
    classMismatches: classMismatches,
    summary: {
      rosterCount: students.length,
      rowCount: rows.length,
      matchedCount: matched.length,
      unmatchedCount: unmatchedRows.length,
      ambiguousCount: ambiguous.length,
      duplicateRowCount: duplicateRows.length,
      absentCount: absentStudents.length,
      missingCount: missingStudents.length
    },
    warnings: warnings
  };
}

/* ------------------------------------------------------------------ */
/* (b) 临界生快照与过线对比                                              */
/* ------------------------------------------------------------------ */

function borderlineLines(full, options) {
  var o = options || {};
  if (Array.isArray(o.lines) && o.lines.length) return o.lines;
  return [
    { label: '及格临界', line: full * 0.6 },
    { label: '优秀临界', line: full * 0.85 }
  ];
}
function validScoreOf(s) {
  if (!isPlainObject(s) || s.absent || s.score == null || isNaN(Number(s.score))) return null;
  return Number(s.score);
}

/**
 * borderlineSnapshot(exam, scores, students, options)
 * 生成可直接存进 store（建议新集合 borderlineSnapshots，或 settings/
 * papers 附带字段，见 ISSUES.md）的临界生快照。判定口径与
 * analytics.borderlineStudents 一致：线下 margin 内、线上 margin/2 内，
 * margin 默认满分 5%。
 * options: { margin?, lines?, now? }  now 可传时间戳便于测试/补录。
 * 空数据（无考试/无成绩）返回 entries:[] 的完整快照，不崩。
 */
function borderlineSnapshot(exam, scores, students, options) {
  var o = options || {};
  var ex = isPlainObject(exam) ? exam : {};
  var full = Number(ex.fullScore) || 100;
  var margin = o.margin != null ? Number(o.margin) : full * 0.05;
  var lines = borderlineLines(full, o);
  var nameOf = {};
  asArray(students).forEach(function (s) { if (isPlainObject(s)) nameOf[s.id] = s.name; });

  var entries = [];
  asArray(scores).forEach(function (s) {
    var v = validScoreOf(s);
    if (v == null || s.studentId == null) return;
    lines.forEach(function (L) {
      var gap = round(v - L.line);
      if (gap >= -margin && gap <= margin / 2) {
        entries.push({
          studentId: s.studentId,
          name: nameOf[s.studentId] || normStr(s.name),
          score: v,
          rate: round(v / full * 100, 1),
          lineLabel: L.label,
          line: L.line,
          gap: gap,
          side: gap < 0 ? 'below' : 'above'
        });
      }
    });
  });
  entries.sort(function (a, b) { return Math.abs(a.gap) - Math.abs(b.gap); });

  return {
    version: 1,
    examId: ex.id || '',
    examTitle: ex.title || '',
    examDate: ex.examDate || '',
    classId: ex.classId || '',
    fullScore: full,
    margin: margin,
    lines: lines.map(function (l) { return { label: l.label, line: l.line }; }),
    createdAt: o.now != null ? o.now : Date.now(),
    entries: entries
  };
}

/**
 * compareBorderline(snapshot, currExam, currScores, students, options)
 * 下次考试时拿旧快照逐人对比是否过线：
 *   status: 'crossedUp' 线下->过线 | 'fellBelow' 线上->掉线下 |
 *           'stillBelow' 仍在线下 | 'stillAbove' 仍在线上 |
 *           'absent' 本次缺考 | 'missing' 本次无成绩记录（转出/漏录）
 * 满分不同时按比例折算目标线（lineScaled），并在结果里注明口径；
 * 同分恰好压线算过线（>= 线），与 analytics 及格/优秀计数口径一致。
 * 另外给出 newBorderline：本次新进入临界区、旧快照里没有的人。
 * options: { margin?, lines? } 影响 newBorderline 的判定，默认沿用快照。
 */
function compareBorderline(snapshot, currExam, currScores, students, options) {
  var o = options || {};
  var snap = isPlainObject(snapshot) ? snapshot : { entries: [], fullScore: 100 };
  var ex = isPlainObject(currExam) ? currExam : {};
  var currFull = Number(ex.fullScore) || 100;
  var snapFull = Number(snap.fullScore) || currFull;
  var ratio = currFull / snapFull;

  var scoreById = {}, presentById = {};
  asArray(currScores).forEach(function (s) {
    if (!isPlainObject(s) || s.studentId == null) return;
    presentById[s.studentId] = true;
    var v = validScoreOf(s);
    if (v != null) scoreById[s.studentId] = v;
  });
  var rosterIds = {};
  asArray(students).forEach(function (s) { if (isPlainObject(s)) rosterIds[s.id] = true; });
  var hasRoster = Object.keys(rosterIds).length > 0;

  var seenKey = {};
  var rows = [];
  asArray(snap.entries).forEach(function (e) {
    if (!isPlainObject(e) || e.studentId == null) return;
    var key = e.studentId + '|' + e.lineLabel;
    if (seenKey[key]) return;
    seenKey[key] = true;
    var lineScaled = round((Number(e.line) || 0) * ratio);
    var curr = scoreById[e.studentId];
    var status;
    if (curr == null) {
      status = presentById[e.studentId] ? 'absent' : 'missing';
    } else if (e.side === 'below') {
      status = curr >= lineScaled ? 'crossedUp' : 'stillBelow';
    } else {
      status = curr >= lineScaled ? 'stillAbove' : 'fellBelow';
    }
    rows.push({
      studentId: e.studentId,
      name: e.name || '',
      lineLabel: e.lineLabel,
      prevScore: e.score, prevGap: e.gap, prevSide: e.side,
      currScore: curr == null ? null : curr,
      line: lineScaled,
      currGap: curr == null ? null : round(curr - lineScaled),
      status: status,
      inRoster: hasRoster ? !!rosterIds[e.studentId] : null
    });
  });

  var summary = { total: rows.length, crossedUp: 0, fellBelow: 0, stillBelow: 0,
    stillAbove: 0, absent: 0, missing: 0 };
  rows.forEach(function (r) { summary[r.status]++; });

  // 本次新临界：用本次满分重算临界区，剔除快照中已有 (studentId+线) 的
  var currSnap = borderlineSnapshot(ex, currScores, students, {
    margin: o.margin != null ? o.margin
      : (snap.margin != null ? snap.margin * ratio : undefined),
    lines: o.lines
  });
  var newBorderline = currSnap.entries.filter(function (e) {
    return !seenKey[e.studentId + '|' + e.lineLabel];
  });

  return {
    prevExamId: snap.examId || '',
    currExamId: ex.id || '',
    scaled: ratio !== 1,
    scaleNote: ratio !== 1
      ? '两次满分不同（' + snapFull + ' -> ' + currFull + '），目标线已按比例折算'
      : '',
    rows: rows,
    summary: summary,
    newBorderline: newBorderline
  };
}

/* ------------------------------------------------------------------ */
/* (c) 薄弱点预填：逐题分析 -> 组题权重 + 复习提纲（可改）                */
/* ------------------------------------------------------------------ */

/**
 * weakPointPrefill(itemAnalysis, options)
 *
 * 输入 analytics.analyzeItems 的输出 [{key,label,fullScore,count,average,
 * scoreRate,fullRate,zeroRate}]（也兼容 smart 的 attempts 形状
 * [{knowledge:[标签], scoreRate, count, date}]）。
 * 现有断点：analyzeItems 只有大题 key/label、没有知识点标签，
 * weakKnowledgeWeights 却要 knowledge 标签——中间靠 options 桥接：
 *   options.itemKnowledgeMap: { [itemKey 或 label]: [知识点标签...] }
 *   条目自带 knowledge/tags 时优先用自带的；都没有时用 label 本身作标签
 *   （权重仍可算，但题库标签对不上时组题不会命中，warnings 会提示）。
 * options: {
 *   threshold=70   得分率低于此值算薄弱（百分点）
 *   topN=8         提纲最多条数
 *   alpha=2        权重公式与 smart.weakKnowledgeWeights 一致：
 *                  1 + alpha*(1-得分率)*n/(n+5)
 *   overrides: { [标签]: 权重数字 | {weight?, enabled?} }
 *                  老师改过的值，覆盖自动预填；enabled:false 表示去掉
 * }
 * 返回 {
 *   weakItems: [{key,label,scoreRate,count,knowledge:[...]}...] 按得分率升序,
 *   weakWeights: {标签: 权重},          // 直接喂 smart.recommend 的 weakWeights
 *   recommendOptions: { weakWeights },  // 同上，方便 Object.assign
 *   reviewOutline: [{order, knowledge, label, scoreRate, count,
 *                    suggestion, enabled:true, editable:true}...],
 *   editable: true, warnings: [...]
 * }
 * 空输入返回空结构不崩。所有字段都是普通数据，界面改完再传 overrides 回来
 * 即可重算（或直接改 weakWeights 后传给 recommend）。
 */
function weakPointPrefill(itemAnalysis, options) {
  var o = options || {};
  var threshold = o.threshold != null ? Number(o.threshold) : 70;
  var topN = o.topN != null ? Number(o.topN) : 8;
  var alpha = o.alpha != null ? Number(o.alpha) : 2;
  var map = isPlainObject(o.itemKnowledgeMap) ? o.itemKnowledgeMap : {};
  var overrides = isPlainObject(o.overrides) ? o.overrides : {};
  var warnings = [];

  var items = [];
  asArray(itemAnalysis).forEach(function (it) {
    if (!isPlainObject(it)) return;
    var rate = it.scoreRate != null ? Number(it.scoreRate)
      : (it.fullScore && it.average != null ? Number(it.average) / Number(it.fullScore) * 100 : null);
    if (rate == null || isNaN(rate)) {
      warnings.push('「' + (it.label || it.key || '未知题') + '」没有得分率数据，已跳过');
      return;
    }
    var tags = asArray(it.knowledge).length ? asArray(it.knowledge)
      : asArray(it.tags).length ? asArray(it.tags)
      : asArray(map[it.key]).length ? asArray(map[it.key])
      : asArray(map[it.label]).length ? asArray(map[it.label])
      : [normStr(it.label || it.key)].filter(Boolean);
    items.push({
      key: it.key || '', label: it.label || it.key || '',
      scoreRate: round(rate, 1),
      count: it.count != null ? Number(it.count) : null,
      knowledge: tags.slice()
    });
  });

  var weakItems = items
    .filter(function (it) { return it.scoreRate < threshold; })
    .sort(function (a, b) { return a.scoreRate - b.scoreRate; });

  // 同一标签被多个大题命中时取最弱（得分率最低）的一次，避免重复加权
  var bestByTag = {};
  weakItems.forEach(function (it) {
    it.knowledge.forEach(function (tag) {
      if (!bestByTag[tag] || it.scoreRate < bestByTag[tag].scoreRate) {
        bestByTag[tag] = it;
      }
    });
  });

  var weakWeights = {};
  Object.keys(bestByTag).forEach(function (tag) {
    var it = bestByTag[tag];
    var n = it.count != null && it.count > 0 ? it.count : 5; // 无样本数按中性置信度
    var confidence = n / (n + 5);
    weakWeights[tag] = round(1 + alpha * (1 - it.scoreRate / 100) * confidence, 3);
  });

  var outlineTags = Object.keys(bestByTag)
    .sort(function (a, b) { return bestByTag[a].scoreRate - bestByTag[b].scoreRate; })
    .slice(0, Math.max(0, topN));

  var reviewOutline = outlineTags.map(function (tag, i) {
    var it = bestByTag[tag];
    return {
      order: i + 1,
      knowledge: tag,
      label: it.label,
      scoreRate: it.scoreRate,
      count: it.count,
      suggestion: '复习「' + tag + '」：本次得分率 ' + it.scoreRate +
        '%，建议讲评错题后用限时训练加重练习',
      enabled: true,
      editable: true
    };
  });

  // 老师手动修改优先：改权重 / 关掉某条
  Object.keys(overrides).forEach(function (tag) {
    var ov = overrides[tag];
    var weight = typeof ov === 'number' ? ov
      : (isPlainObject(ov) && ov.weight != null ? Number(ov.weight) : null);
    var enabled = !(isPlainObject(ov) && ov.enabled === false);
    if (!enabled || weight === 0) {
      delete weakWeights[tag];
    } else if (weight != null && !isNaN(weight)) {
      weakWeights[tag] = weight;
    }
    reviewOutline.forEach(function (r) {
      if (r.knowledge === tag) r.enabled = enabled && weight !== 0;
    });
  });

  if (weakItems.length && !Object.keys(map).length &&
      !asArray(itemAnalysis).some(function (it) {
        return isPlainObject(it) && (asArray(it.knowledge).length || asArray(it.tags).length);
      })) {
    warnings.push('未提供大题->知识点标签映射，权重标签暂用大题名；' +
      '若与题库 knowledge 标签不一致，组题加重不会命中，请补 itemKnowledgeMap');
  }
  if (!items.length) warnings.push('没有可用的逐题分析数据，薄弱点预填为空');

  return {
    weakItems: weakItems,
    weakWeights: weakWeights,
    recommendOptions: { weakWeights: weakWeights },
    reviewOutline: reviewOutline,
    editable: true,
    threshold: threshold,
    warnings: warnings
  };
}

/* ------------------------------------------------------------------ */
/* (d) 课表冲突检测                                                     */
/* ------------------------------------------------------------------ */

/** 'yyyy-mm-dd' -> {y,m,d,weekday}（UTC 算星期，避免时区漂移）；非法返回 null。 */
function parseDateStr(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normStr(s));
  if (!m) return null;
  var y = +m[1], mo = +m[2], d = +m[3];
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return { y: y, m: mo, d: d, weekday: dt.getUTCDay(), time: dt.getTime() };
}
function addDays(dateStr, n) {
  var p = parseDateStr(dateStr);
  if (!p) return null;
  var dt = new Date(p.time + n * 86400000);
  function pad(x) { return String(x).padStart(2, '0'); }
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}
function todayStr() {
  var d = new Date();
  function pad(x) { return String(x).padStart(2, '0'); }
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

/**
 * detectScheduleConflicts(input, options)
 *
 * input: { schedules, tempSchedules, swaps, leaves }（均为 store 集合的 list 结果）
 * options: { from?, to?, today?, periodTimes? }
 *   from/to 限定检查日期窗（默认：所有记录涉及的日期 + today）；
 *   periodTimes: [{period,start,end}]，请假带 startTime/endTime 时用它换算节次。
 *
 * 检查项（severity: error 必改 / warning 应确认 / info 仅提示）：
 *   - invalid-date / invalid-period / invalid-range：日期、节次、区间非法
 *   - temp-expired / temp-not-yet-effective：区间型临时课表已过期/未生效
 *     （单日型 tempSchedules.date 在过去只记 info，不算错）
 *   - temp-duplicate：同一天同一节多条临时课表互相打架（error）
 *   - temp-overrides-regular：临时课表覆盖常规课（info，现有
 *     scheduleForDate 是静默覆盖，这里把覆盖关系显式列出来）
 *   - temp-cancelled-but-swap-in：临时停课的节次又有调课调入（warning）
 *   - swap-in-occupied：调入节次已有别的班的课，scheduleForDate 会静默
 *     覆盖掉原课（error）；同班则 info
 *   - swap-from-empty：调出节次当天根本没课（warning，可能是日期填错）
 *   - swap-duplicate-target：两条调课调到同一天同一节（error）
 *   - swap-overdue：调课 toDate 已过且未完成（warning，与
 *     insights.swapDebtSummary 口径一致）
 *   - leave-overlaps-lesson：临时假与当天课程重叠（warning）；
 *     请假无节次信息时按整天，列出当天全部课程
 *   - swap-during-leave：调入日期落在请假日（warning）
 * 返回 { conflicts: [{type,severity,date,period,message,refs}], summary }
 * refs 里放原始记录引用，界面可定位到具体记录。
 */
function detectScheduleConflicts(input, options) {
  var inp = isPlainObject(input) ? input : {};
  var o = options || {};
  var today = parseDateStr(o.today) ? o.today : todayStr();
  var schedules = asArray(inp.schedules).filter(function (s) { return isPlainObject(s) && !s.deletedAt; });
  var temps = asArray(inp.tempSchedules).filter(function (s) { return isPlainObject(s) && !s.deletedAt; });
  var swaps = asArray(inp.swaps).filter(function (s) { return isPlainObject(s) && !s.deletedAt; });
  var leaves = asArray(inp.leaves).filter(function (s) { return isPlainObject(s) && !s.deletedAt; });

  var conflicts = [];
  function add(type, severity, date, period, message, refs) {
    conflicts.push({ type: type, severity: severity, date: date || '',
      period: period == null ? null : period, message: message, refs: refs || [] });
  }
  function validPeriod(p) { return Number.isInteger(Number(p)) && Number(p) >= 1 && Number(p) <= 20; }

  // 展开临时课表：单日型 {date} 与区间型 {effectiveFrom,effectiveTo}
  // （兼容 startDate/endDate、from/to 命名）。展开上限 366 天防死循环。
  var tempBySlot = {}; // 'date|period' -> [temp...]
  temps.forEach(function (t) {
    if (!validPeriod(t.period)) {
      add('invalid-period', 'error', t.date || t.effectiveFrom || '', t.period,
        '临时课表节次非法：' + t.period, [t]);
      return;
    }
    var from = t.effectiveFrom || t.startDate || t.from || t.date;
    var to = t.effectiveTo || t.endDate || t.to || t.date;
    var pf = parseDateStr(from), pt = parseDateStr(to);
    if (!pf || !pt) {
      add('invalid-date', 'error', normStr(from), t.period,
        '临时课表日期非法：' + from + (to !== from ? ' ~ ' + to : ''), [t]);
      return;
    }
    var isRange = from !== to || !!(t.effectiveFrom || t.startDate || t.from);
    if (pf.time > pt.time) {
      add('invalid-range', 'error', from, t.period,
        '临时课表生效区间起止颠倒：' + from + ' ~ ' + to, [t]);
      return;
    }
    if (isRange && to < today) {
      add('temp-expired', 'warning', to, t.period,
        '临时课表已过期（生效至 ' + to + '），可归档删除，避免误以为仍生效', [t]);
    }
    if (isRange && from > today) {
      add('temp-not-yet-effective', 'info', from, t.period,
        '临时课表尚未生效（' + from + ' 起）', [t]);
    }
    var days = Math.min(366, Math.round((pt.time - pf.time) / 86400000) + 1);
    for (var i = 0; i < days; i++) {
      var ds = addDays(from, i);
      if (o.from && ds < o.from) continue;
      if (o.to && ds > o.to) continue;
      var key = ds + '|' + t.period;
      (tempBySlot[key] = tempBySlot[key] || []).push(t);
    }
  });

  // 某日某节的"实际课"（常规 + 临时覆盖，不含调课），供后续检查复用
  function slotLesson(date, period) {
    var p = parseDateStr(date);
    if (!p) return null;
    var tempList = tempBySlot[date + '|' + period] || [];
    if (tempList.length) {
      var t = tempList[tempList.length - 1];
      return t.cancelled ? null : { classId: t.classId, source: 'temp', ref: t };
    }
    var reg = null;
    schedules.forEach(function (s) {
      if (Number(s.weekday) === p.weekday && Number(s.period) === Number(period)) reg = s;
    });
    return reg ? { classId: reg.classId, source: 'regular', ref: reg } : null;
  }
  function dayLessons(date) {
    var p = parseDateStr(date);
    if (!p) return [];
    var periods = {};
    schedules.forEach(function (s) {
      if (Number(s.weekday) === p.weekday) periods[s.period] = true;
    });
    Object.keys(tempBySlot).forEach(function (k) {
      var parts = k.split('|');
      if (parts[0] === date) periods[parts[1]] = true;
    });
    return Object.keys(periods).map(Number).sort(function (a, b) { return a - b; })
      .map(function (period) {
        var lesson = slotLesson(date, period);
        return lesson ? { period: period, classId: lesson.classId, source: lesson.source } : null;
      }).filter(Boolean);
  }

  // 临时课表内部打架 + 覆盖常规课
  Object.keys(tempBySlot).forEach(function (key) {
    var parts = key.split('|');
    var date = parts[0], period = Number(parts[1]);
    var list = tempBySlot[key];
    if (list.length > 1) {
      var sig = list.map(function (t) { return t.cancelled ? 'cancelled' : String(t.classId || ''); });
      var allSame = sig.every(function (x) { return x === sig[0]; });
      add('temp-duplicate', allSame ? 'warning' : 'error', date, period,
        date + ' 第' + period + '节有 ' + list.length + ' 条临时课表' +
        (allSame ? '（内容相同，疑似重复录入）' : '且内容不一致，实际生效的是最后一条'),
        list.slice());
    }
    var t = list[list.length - 1];
    var p = parseDateStr(date);
    var reg = null;
    schedules.forEach(function (s) {
      if (Number(s.weekday) === p.weekday && Number(s.period) === period) reg = s;
    });
    if (reg && !t.cancelled && String(reg.classId || '') !== String(t.classId || '')) {
      add('temp-overrides-regular', 'info', date, period,
        date + ' 第' + period + '节临时课表覆盖了常规课（班级不同），确认是否本意',
        [t, reg]);
    }
  });

  // 调课检查
  var swapTargets = {};
  swaps.forEach(function (s) {
    if (s.type !== 'swap') return; // substitute 只记人情账，不占节次
    var fromOk = parseDateStr(s.fromDate), toOk = s.toDate ? parseDateStr(s.toDate) : null;
    if (!fromOk || (s.toDate && !toOk)) {
      add('invalid-date', 'error', normStr(s.fromDate), s.fromPeriod,
        '调课日期非法：' + s.fromDate + ' -> ' + (s.toDate || ''), [s]);
      return;
    }
    if (!validPeriod(s.fromPeriod) || (s.toDate && !validPeriod(s.toPeriod))) {
      add('invalid-period', 'error', s.fromDate, s.fromPeriod,
        '调课节次非法：' + s.fromPeriod + ' -> ' + s.toPeriod, [s]);
      return;
    }
    if (!slotLesson(s.fromDate, s.fromPeriod)) {
      add('swap-from-empty', 'warning', s.fromDate, Number(s.fromPeriod),
        s.fromDate + ' 第' + s.fromPeriod + '节当天没有课，却登记了调出，确认日期/节次',
        [s]);
    }
    if (s.toDate) {
      var tkey = s.toDate + '|' + s.toPeriod;
      (swapTargets[tkey] = swapTargets[tkey] || []).push(s);
      var occupied = slotLesson(s.toDate, s.toPeriod);
      var tempList = tempBySlot[tkey] || [];
      var cancelled = tempList.length && tempList[tempList.length - 1].cancelled;
      if (cancelled) {
        add('temp-cancelled-but-swap-in', 'warning', s.toDate, Number(s.toPeriod),
          s.toDate + ' 第' + s.toPeriod + '节已被临时停课，又有调课调入，确认哪条为准',
          [s].concat(tempList));
      } else if (occupied && String(occupied.classId || '') !== String(s.classId || '')) {
        add('swap-in-occupied', 'error', s.toDate, Number(s.toPeriod),
          '调入的 ' + s.toDate + ' 第' + s.toPeriod + '节已有其他班级的课，' +
          '现有课表逻辑会静默覆盖原课', [s, occupied.ref]);
      }
      if (s.status !== 'done' && s.toDate < today) {
        add('swap-overdue', 'warning', s.toDate, Number(s.toPeriod),
          '调课补课日期 ' + s.toDate + ' 已过且未标记完成，欠课待处理', [s]);
      }
    }
  });
  Object.keys(swapTargets).forEach(function (key) {
    if (swapTargets[key].length > 1) {
      var parts = key.split('|');
      add('swap-duplicate-target', 'error', parts[0], Number(parts[1]),
        parts[0] + ' 第' + parts[1] + '节被 ' + swapTargets[key].length +
        ' 条调课同时调入', swapTargets[key].slice());
    }
  });

  // 临时假检查
  var leaveDates = {};
  leaves.forEach(function (l) {
    if (!parseDateStr(l.date)) {
      add('invalid-date', 'error', normStr(l.date), null,
        '临时假日期非法：' + l.date, [l]);
      return;
    }
    leaveDates[l.date] = true;
    var lessons = dayLessons(l.date);
    if (!lessons.length) return;
    var periods = null;
    if (Array.isArray(l.periods) && l.periods.length) periods = l.periods.map(Number);
    else if (l.period != null) periods = [Number(l.period)];
    else if (l.startPeriod != null && l.endPeriod != null) {
      periods = [];
      for (var p = Number(l.startPeriod); p <= Number(l.endPeriod); p++) periods.push(p);
    } else if (l.startTime && l.endTime && Array.isArray(o.periodTimes)) {
      periods = o.periodTimes
        .filter(function (t) { return t.start < l.endTime && t.end > l.startTime; })
        .map(function (t) { return Number(t.period); });
    }
    var hit = periods
      ? lessons.filter(function (x) { return periods.indexOf(x.period) >= 0; })
      : lessons;
    if (hit.length) {
      add('leave-overlaps-lesson', 'warning', l.date, hit[0].period,
        l.date + ' 临时假' + (periods ? '' : '（未填节次，按整天）') +
        '与第 ' + hit.map(function (x) { return x.period; }).join('、') +
        ' 节课重叠，需安排调课/代课', [l]);
    }
  });
  swaps.forEach(function (s) {
    if (s.type === 'swap' && s.toDate && leaveDates[s.toDate] && s.status !== 'done') {
      add('swap-during-leave', 'warning', s.toDate, Number(s.toPeriod) || null,
        '调课补课日 ' + s.toDate + ' 当天登记了临时假，确认能否上课', [s]);
    }
  });

  var order = { error: 0, warning: 1, info: 2 };
  conflicts.sort(function (a, b) {
    return order[a.severity] - order[b.severity] ||
      String(a.date).localeCompare(String(b.date)) ||
      (a.period || 0) - (b.period || 0);
  });
  var summary = { error: 0, warning: 0, info: 0, total: conflicts.length };
  conflicts.forEach(function (c) { summary[c.severity]++; });
  return { conflicts: conflicts, summary: summary };
}

/* ------------------------------------------------------------------ */
/* (e) 异常安全：备份校验 / Excel 异常行 / 空数据守卫（见上）             */
/* ------------------------------------------------------------------ */

/**
 * safeParseBackup(text, options)
 * 只校验、不落盘：全部通过才返回 { ok:true, pkg, data, counts, warnings }，
 * 任一失败返回 { ok:false, code, error }，调用方据此决定不覆盖现有数据。
 * 相比 store.importBackup 的内建校验，本函数更严：
 *   - checksum 缺失默认拒绝（旧 importBackup 是"有才校验"）；
 *     确认是老版本备份时传 { allowMissingChecksum:true } 放行并警告。
 *   - data 里每个已知集合必须是数组、每条记录必须是带 id 的对象、
 *     同集合 id 不得重复（旧逻辑 replace 模式遇到非数组会静默清空该集合）。
 *   - counts 与 data 实际条数不一致时警告（counts 不在 checksum 覆盖内）。
 * options: { currentSchemaVersion=1, allowMissingChecksum?, maxBytes? }
 */
function safeParseBackup(text, options) {
  var o = options || {};
  var currentSchema = o.currentSchemaVersion != null ? o.currentSchemaVersion : 1;
  function fail(code, error) { return { ok: false, code: code, error: error }; }

  if (typeof text !== 'string' || !text.trim()) {
    return fail('empty', '备份内容为空');
  }
  if (o.maxBytes != null && utf8ByteLength(text) > o.maxBytes) {
    return fail('too-large', '备份文件超过大小上限（' + o.maxBytes + ' 字节）');
  }
  var pkg;
  try { pkg = JSON.parse(text); } catch (e) {
    return fail('invalid-json', '备份文件不是有效的 JSON');
  }
  if (!isPlainObject(pkg) || (pkg.app !== 'teacher-workbench' && pkg.app !== 'english-teacher-helper') || !isPlainObject(pkg.data)) {
    return fail('not-backup', '这不是教师工作台的备份文件');
  }
  if (pkg.schemaVersion != null && pkg.schemaVersion > currentSchema) {
    return fail('schema-too-new', '备份来自更新版本，请先升级小程序');
  }
  var warnings = [];
  if (!pkg.checksum) {
    if (!o.allowMissingChecksum) {
      return fail('missing-checksum', '备份缺少校验和，无法确认是否损坏，已拒绝导入');
    }
    warnings.push('备份缺少校验和（可能是老版本导出），已按放行选项继续，请核对数据');
  } else if (pkg.checksum !== checksum(JSON.stringify(pkg.data)) &&
             pkg.checksum !== legacyChecksum(JSON.stringify(pkg.data))) {
    // 整合适配：现行 store.js 用 djb2 校验和，老备份两种算法都接受
    return fail('checksum-mismatch', '备份文件已损坏（校验和不一致）');
  }

  var data = pkg.data;
  for (var i = 0; i < KNOWN_COLLECTIONS.length; i++) {
    var name = KNOWN_COLLECTIONS[i];
    if (data[name] === undefined) continue; // 缺集合按空处理，但要提示
    if (!Array.isArray(data[name])) {
      return fail('bad-collection', '备份中集合 ' + name + ' 不是数组，文件可能损坏');
    }
    var ids = {};
    for (var j = 0; j < data[name].length; j++) {
      var rec = data[name][j];
      if (!isPlainObject(rec) || rec.id == null || rec.id === '') {
        return fail('bad-record', '备份中集合 ' + name + ' 第 ' + (j + 1) + ' 条记录缺少 id');
      }
      if (ids[rec.id]) {
        return fail('duplicate-id', '备份中集合 ' + name + ' 存在重复 id：' + rec.id);
      }
      ids[rec.id] = true;
    }
  }
  var missingCollections = CURRENT_COLLECTIONS.filter(function (n) { return data[n] === undefined; });
  if (missingCollections.length) {
    warnings.push('备份缺少集合：' + missingCollections.join('、') + '，导入时这些集合按空处理');
  }
  if (isPlainObject(pkg.counts)) {
    KNOWN_COLLECTIONS.forEach(function (n) {
      if (pkg.counts[n] == null || !Array.isArray(data[n])) return;
      var actual = data[n].filter(function (r) { return !r.deletedAt; }).length;
      if (actual !== pkg.counts[n]) {
        warnings.push('集合 ' + n + ' 条数与备份头不一致（头：' + pkg.counts[n] +
          '，实际：' + actual + '），请核对');
      }
    });
  }
  return { ok: true, pkg: pkg, data: data, counts: pkg.counts || {}, warnings: warnings };
}

/**
 * safeImportBackup(store, text, options)
 * 先 safeParseBackup 全量校验，通过后才调用 store.importBackup；
 * 校验失败时完全不碰 store（不覆盖、不半覆盖），返回 { ok:false, ... }。
 * options 透传 safeParseBackup，并支持 { mode:'merge'|'replace' }。
 * 注意：store.importBackup 内部逐集合落盘，若中途存储写满仍可能部分
 * 写入——它返回的 snapshotBefore 应由集成方先持久化，见 ISSUES.md。
 */
function safeImportBackup(store, text, options) {
  var o = options || {};
  var parsed = safeParseBackup(text, o);
  if (!parsed.ok) return parsed;
  if (!store || typeof store.importBackup !== 'function') {
    return { ok: false, code: 'no-store', error: 'store 不可用，未导入' };
  }
  try {
    var result = store.importBackup(text, { mode: o.mode || 'merge' });
    return { ok: true, warnings: parsed.warnings,
      snapshotBefore: result && result.snapshotBefore,
      counts: result && result.counts };
  } catch (e) {
    return { ok: false, code: 'import-failed',
      error: e && e.message ? e.message : String(e) };
  }
}

/**
 * sanitizeScoreRows(rows, options)
 * 对 excel.parseScoreSheet 的 rows（或同形状原始行）做异常分类，
 * 不抛错、不静默吞：每行要么进 valid，要么进 invalid 并带 reasons。
 * options: { fullScore?, itemFullScores?: {label: 满分}, sumTolerance=0.5 }
 * reasons: 'empty-row' | 'missing-name' | 'non-numeric-score' |
 *   'score-out-of-range' | 'item-score-out-of-range' |
 *   'item-sum-mismatch'（逐题和与总分对不上，warning 级仍进 valid）|
 *   'duplicate-row'（同学号或同姓名重复，后出现的行）
 * 缺考（absent 或 score 为 null 且无逐题分）是合法行，进 valid 并标 absent。
 * 返回 { valid, invalid: [{row,index,reasons}], warnings: [{row,index,reasons}],
 *        summary: {total, validCount, invalidCount, absentCount} }
 */
function sanitizeScoreRows(rows, options) {
  var o = options || {};
  var full = o.fullScore != null ? Number(o.fullScore) : null;
  var itemFull = isPlainObject(o.itemFullScores) ? o.itemFullScores : {};
  var tol = o.sumTolerance != null ? Number(o.sumTolerance) : 0.5;
  var valid = [], invalid = [], warnings = [];
  var seenKeys = {};
  var list = Array.isArray(rows) ? rows : [];

  list.forEach(function (row, index) {
    if (!isPlainObject(row)) {
      invalid.push({ row: row, index: index, reasons: ['empty-row'] });
      return;
    }
    var name = normName(row.name);
    var no = normStr(row.studentNo);
    var hasItems = isPlainObject(row.itemScores) && Object.keys(row.itemScores).length > 0;
    if (!name && !no && row.score == null && !hasItems) {
      invalid.push({ row: row, index: index, reasons: ['empty-row'] });
      return;
    }
    var reasons = [];
    if (!name && !no) reasons.push('missing-name');

    var score = row.score;
    if (typeof score === 'string' && score.trim() !== '' && !isNaN(Number(score))) {
      score = Number(score); // 数字字符串容错，与 excel.toNumber 口径一致
    }
    var isAbsent = !!row.absent || score == null;
    if (!isAbsent && (typeof score !== 'number' || isNaN(score))) {
      reasons.push('non-numeric-score');
    }
    if (!isAbsent && typeof score === 'number' && !isNaN(score)) {
      if (score < 0 || (full != null && score > full)) reasons.push('score-out-of-range');
    }
    if (hasItems) {
      var itemSum = 0, itemBad = false;
      Object.keys(row.itemScores).forEach(function (k) {
        var v = Number(row.itemScores[k]);
        if (isNaN(v) || v < 0 || (itemFull[k] != null && v > Number(itemFull[k]))) {
          itemBad = true;
        } else itemSum += v;
      });
      if (itemBad) reasons.push('item-score-out-of-range');
      else if (!isAbsent && typeof score === 'number' &&
               Math.abs(itemSum - score) > tol) {
        warnings.push({ row: row, index: index, reasons: ['item-sum-mismatch'] });
      }
    }

    var dupKey = no ? 'no:' + no : (name ? 'name:' + name : '');
    if (dupKey && seenKeys[dupKey]) reasons.push('duplicate-row');
    else if (dupKey) seenKeys[dupKey] = true;

    if (reasons.length) invalid.push({ row: row, index: index, reasons: reasons });
    else valid.push(Object.assign({}, row, { score: isAbsent ? null : score, absent: isAbsent }));
  });

  return {
    valid: valid,
    invalid: invalid,
    warnings: warnings,
    summary: {
      total: list.length,
      validCount: valid.length,
      invalidCount: invalid.length,
      absentCount: valid.filter(function (r) { return r.absent; }).length
    }
  };
}

/* ------------------------------------------------------------------ */
/* (f) 存储容量估算                                                     */
/* ------------------------------------------------------------------ */

/** UTF-8 字节数（不依赖 Buffer/TextEncoder，小程序与 Node 都可用）。 */
function utf8ByteLength(str) {
  var s = String(str);
  var bytes = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

/**
 * estimateStorageUsage(collections, options)
 *
 * collections: { 集合名: 数组/对象/字符串 }，或备份包 { data:{...} }，
 *              或 [{ key, value }]（自定义 key，如 smart 的 twb_smart_usage）。
 * options: { prefix='twb_', perKeyLimit=1MB, totalLimit=10MB,
 *            warnBytes=700KB（与 store.persist 的警告线一致）,
 *            extraKeys?: [{key,value}] 一并计入总量 }
 *
 * 口径假设（界面提示时应注明）：
 *   - 微信小程序本地缓存单 key 上限 1MB、总量 10MB（store.js 头注口径）；
 *   - 占用按 JSON.stringify 后的 UTF-8 字节数估算。注意现有
 *     store.persist 用的是字符串 .length（UTF-16 码元数），中文会被
 *     低估约 3 倍，本函数按字节算是更保守的口径；
 *   - wx 内部存储编码与 JSON 文本可能不完全一致，结果是估算不是实测，
 *     真实占用以 wx.getStorageInfoSync() 为准（集成方可在真机核对）。
 * level: 'ok' | 'warn'（超 warnBytes 或总量 70%）|
 *        'critical'（单 key/总量超 90%）| 'over'（已超上限）
 * 返回 { perKey: [{key,collection,bytes,level,percentOfKeyLimit}...] 降序,
 *        totalBytes, totalLevel, percentOfTotal, warnings, recommendations }
 */
function estimateStorageUsage(collections, options) {
  var o = options || {};
  var prefix = o.prefix != null ? o.prefix : 'twb_';
  var perKeyLimit = o.perKeyLimit || 1024 * 1024;
  var totalLimit = o.totalLimit || 10 * 1024 * 1024;
  var warnBytes = o.warnBytes || 700 * 1024;

  var entries = [];
  if (Array.isArray(collections)) {
    collections.forEach(function (e) {
      if (isPlainObject(e) && e.key != null) entries.push({ key: String(e.key), value: e.value });
    });
  } else if (isPlainObject(collections)) {
    var data = isPlainObject(collections.data) ? collections.data : collections;
    Object.keys(data).forEach(function (name) {
      entries.push({ key: prefix + name, collection: name, value: data[name] });
    });
  }
  asArray(o.extraKeys).forEach(function (e) {
    if (isPlainObject(e) && e.key != null) entries.push({ key: String(e.key), value: e.value });
  });

  function levelOf(bytes, limit, warnAt) {
    if (bytes > limit) return 'over';
    if (bytes > limit * 0.9) return 'critical';
    if (bytes > warnAt) return 'warn';
    return 'ok';
  }

  var perKey = entries.map(function (e) {
    var text;
    try {
      text = typeof e.value === 'string' ? e.value : JSON.stringify(e.value);
    } catch (err) {
      text = '';
    }
    var bytes = utf8ByteLength(text || '');
    return {
      key: e.key,
      collection: e.collection || '',
      bytes: bytes,
      level: levelOf(bytes, perKeyLimit, warnBytes),
      percentOfKeyLimit: round(bytes / perKeyLimit * 100, 1)
    };
  }).sort(function (a, b) { return b.bytes - a.bytes; });

  var totalBytes = perKey.reduce(function (s, k) { return s + k.bytes; }, 0);
  var totalLevel = levelOf(totalBytes, totalLimit, totalLimit * 0.7);

  var warnings = [], recommendations = [];
  perKey.forEach(function (k) {
    if (k.level === 'over') warnings.push(k.key + ' 已超单 key 上限（' +
      k.bytes + ' / ' + perKeyLimit + ' 字节），写入会失败');
    else if (k.level === 'critical') warnings.push(k.key + ' 接近单 key 上限（' +
      k.percentOfKeyLimit + '%）');
    else if (k.level === 'warn') warnings.push(k.key + ' 超过警告线 ' + warnBytes + ' 字节');
  });
  if (totalLevel !== 'ok') {
    warnings.push('本地存储总量' + (totalLevel === 'over' ? '已超' : '接近') +
      '上限（' + totalBytes + ' / ' + totalLimit + ' 字节）');
  }
  if (perKey.length && perKey[0].level !== 'ok') {
    recommendations.push('最大占用是 ' + perKey[0].key +
      '，建议导出备份后归档/清理旧学期数据（软删除记录需 purge 才真正释放）');
  }
  if (totalLevel === 'critical' || totalLevel === 'over') {
    recommendations.push('总量告急：先导出全量备份，再清理 papers/scores 等大集合的历史数据');
  }

  return {
    perKey: perKey,
    totalBytes: totalBytes,
    totalLevel: totalLevel,
    percentOfTotal: round(totalBytes / totalLimit * 100, 1),
    limits: { perKeyLimit: perKeyLimit, totalLimit: totalLimit, warnBytes: warnBytes },
    warnings: warnings,
    recommendations: recommendations
  };
}

module.exports = {
  alignScoresToRoster,
  borderlineSnapshot,
  compareBorderline,
  weakPointPrefill,
  detectScheduleConflicts,
  safeParseBackup,
  safeImportBackup,
  sanitizeScoreRows,
  estimateStorageUsage,
  isEmptyData,
  safeInvoke,
  checksum,
  utf8ByteLength,
  KNOWN_COLLECTIONS
};
