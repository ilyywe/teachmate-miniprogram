'use strict';
/**
 * scoreAnalytics.js — 成绩分析功能优化模块（小张01 交付，任务板 id=6）
 * 纯逻辑、零依赖、不含任何界面样式，可直接合并进现有成绩页 utils。
 * 微信小程序（CommonJS）与 Node 自测均可 require。
 *
 * 口径（与验收数据一致）：
 *  - 及格线 = 满分 × 60%（含线本身）；优秀线 = 满分 × 85%（含线本身）。
 *    验收：满分120，112/105/98/90/84/72/68 + 1缺考
 *          平均 89.86，及格率 6/7=85.71%，优秀率 2/7=28.57%。
 *  - 缺考不计入平均/及格率/优秀率分母，单独计数。
 *  - 分数段按满分比例：≥90% / 80%–90% / 70%–80% / 60%–70% / <60%。
 *  - 临界生：距及格线或优秀线下方 margin（默认满分5%）以内者；
 *    刚过线 margin 以内者单列为「刚过线需稳住」，不与临界混同。
 */

var DEFAULTS = {
  passRatio: 0.6,
  excellentRatio: 0.85,
  criticalMarginRatio: 0.05, // 临界带宽：满分的5%（120分卷=6分）
  weakRateThreshold: 0.7,    // 逐题得分率低于70%视为薄弱
  progressDeltaRatio: 0.05   // 与上次比，进/退步认定线：满分的5%
};

function r2(n) { return Math.round(n * 100) / 100; }
function fmt(n) { return (Math.round(n * 100) / 100).toFixed(2); }
function fmtTrim(n) { return String(Math.round(n * 100) / 100); }
function isNum(v) { return typeof v === 'number' && isFinite(v); }
function normName(s) { return String(s == null ? '' : s).trim(); }

/** 把一条成绩记录归一化：{name, score|null, absent:boolean, id} */
function normalizeStudent(raw) {
  if (!raw) return null;
  var name = normName(raw.name || raw.studentName || raw['姓名']);
  if (!name) return null;
  var score = raw.score != null ? raw.score : raw['分数'];
  var absent = raw.absent === true || score == null || score === '' ||
    score === '缺考' || score === '缺' || score === '-';
  var num = absent ? null : Number(score);
  if (!absent && !isNum(num)) { absent = true; num = null; }
  return { id: raw.id || raw.studentId || null, name: name, score: num, absent: absent };
}

function keyOf(s) { return s.id ? 'id:' + s.id : 'name:' + s.name; }

/**
 * 名单对齐：缺考 / 重名 / 名单外 / 有名无分，一次说清，不静默吞。
 * roster: [{name,id?}] 或 ['姓名',...]；students: 已归一化成绩数组。
 */
function alignRoster(roster, students) {
  var result = {
    rosterCount: 0, absentNames: [], duplicateInScores: [],
    duplicateInRoster: [], notInRoster: [], noScoreNames: []
  };
  var seenScore = {}, dupScore = {};
  students.forEach(function (s) {
    if (seenScore[s.name]) dupScore[s.name] = true;
    seenScore[s.name] = true;
  });
  result.duplicateInScores = Object.keys(dupScore);
  if (!roster || !roster.length) {
    result.absentNames = students.filter(function (s) { return s.absent; })
      .map(function (s) { return s.name; });
    return result;
  }
  var rosterNames = roster.map(function (r) {
    return normName(typeof r === 'string' ? r : (r.name || r.studentName));
  }).filter(Boolean);
  result.rosterCount = rosterNames.length;
  var seenRoster = {}, dupRoster = {}, rosterSet = {};
  rosterNames.forEach(function (n) {
    if (seenRoster[n]) dupRoster[n] = true;
    seenRoster[n] = true; rosterSet[n] = true;
  });
  result.duplicateInRoster = Object.keys(dupRoster);
  var byName = {};
  students.forEach(function (s) { if (!byName[s.name]) byName[s.name] = s; });
  rosterNames.forEach(function (n) {
    var s = byName[n];
    if (!s) result.noScoreNames.push(n);            // 名单里有、成绩里没有
    else if (s.absent) result.absentNames.push(n);  // 明确缺考
  });
  students.forEach(function (s) {
    if (!rosterSet[s.name]) result.notInRoster.push(s.name);
  });
  // 名单里有但成绩缺失的，按缺考口径提示（与明确缺考分开列，合并计数由调用方决定）
  return result;
}

/** 分数段分布（按满分比例），返回可直接喂柱状图的数据。 */
function scoreBands(present, fullScore) {
  var defs = [
    { label: '90%以上', min: 0.9, max: Infinity },
    { label: '80%–90%', min: 0.8, max: 0.9 },
    { label: '70%–80%', min: 0.7, max: 0.8 },
    { label: '60%–70%', min: 0.6, max: 0.7 },
    { label: '60%以下', min: -Infinity, max: 0.6 }
  ];
  return defs.map(function (d) {
    var lo = d.min === -Infinity ? 0 : Math.ceil(fullScore * d.min);
    var hi = d.max === Infinity ? fullScore : Math.ceil(fullScore * d.max) - 1;
    var names = present.filter(function (s) {
      var ratio = s.score / fullScore;
      return ratio >= d.min && ratio < d.max;
    }).map(function (s) { return s.name; });
    return {
      label: d.label,
      rangeText: d.min === -Infinity ? (hi + '分及以下')
        : d.max === Infinity ? (lo + '分及以上') : (lo + '–' + hi + '分'),
      count: names.length,
      percent: present.length ? r2(names.length / present.length * 100) : 0,
      names: names
    };
  });
}

/** 临界生识别（及格临界 / 优秀临界 / 刚过线需稳住）。 */
function findCritical(present, fullScore, opt) {
  var passLine = fullScore * opt.passRatio;
  var excLine = fullScore * opt.excellentRatio;
  var margin = fullScore * opt.criticalMarginRatio;
  function pick(pred) {
    return present.filter(pred).map(function (s) {
      return { name: s.name, id: s.id, score: s.score };
    }).sort(function (a, b) { return b.score - a.score; });
  }
  return {
    passLine: r2(passLine), excellentLine: r2(excLine), margin: r2(margin),
    passCritical: pick(function (s) { return s.score < passLine && s.score >= passLine - margin; }),
    excellentCritical: pick(function (s) { return s.score < excLine && s.score >= excLine - margin; }),
    justPassed: pick(function (s) { return s.score >= passLine && s.score < passLine + margin; }),
    justExcellent: pick(function (s) { return s.score >= excLine && s.score < excLine + margin; })
  };
}

/**
 * 临界生持久化快照：每次分析后存一份，下次自动对比过线情况。
 * 建议存储键：scoreCritical:<班级>:<考试名>，或统一键 scoreCriticalHistory 数组追加。
 */
function buildCriticalSnapshot(meta, critical) {
  return {
    version: 1,
    className: meta.className || '', examName: meta.examName || '',
    date: meta.date || '', fullScore: meta.fullScore,
    passLine: critical.passLine, excellentLine: critical.excellentLine,
    passCritical: critical.passCritical,
    excellentCritical: critical.excellentCritical,
    justPassed: critical.justPassed
  };
}

/** 与上次临界名单对比：谁过线了、谁还在临界、谁掉下来了。currentScores: 本次成绩数组。 */
function compareCriticalFollowUp(prevSnapshot, currentStudents, fullScore, opt) {
  if (!prevSnapshot) return null;
  var byName = {};
  currentStudents.forEach(function (s) { if (!byName[s.name]) byName[s.name] = s; });
  var passLine = fullScore * opt.passRatio;
  var excLine = fullScore * opt.excellentRatio;
  function judge(list, line, lineName) {
    return (list || []).map(function (p) {
      var cur = byName[p.name];
      if (!cur || cur.absent) {
        return { name: p.name, prevScore: p.score, curScore: null, status: '本次缺考/无成绩', line: lineName };
      }
      return {
        name: p.name, prevScore: p.score, curScore: cur.score,
        delta: r2(cur.score - p.score),
        status: cur.score >= line ? '已过' + lineName : '仍未过' + lineName,
        line: lineName
      };
    });
  }
  var pass = judge(prevSnapshot.passCritical, passLine, '及格线');
  var exc = judge(prevSnapshot.excellentCritical, excLine, '优秀线');
  function count(list, st) { return list.filter(function (x) { return x.status === st; }).length; }
  return {
    prevExamName: prevSnapshot.examName || '',
    passFollowUp: pass, excellentFollowUp: exc,
    summary: '上次及格临界生' + pass.length + '人，本次已过及格线' +
      count(pass, '已过及格线') + '人、仍未过' + count(pass, '仍未过及格线') + '人；' +
      '上次优秀临界生' + exc.length + '人，本次已达优秀' +
      count(exc, '已过优秀线') + '人、仍未达' + count(exc, '仍未过优秀线') + '人。'
  };
}

/**
 * 薄弱知识点 → 自动喂组题 / 复习提纲。
 * questionStats: [{no, type, knowledge(或knowledgePoint/知识点), fullScore, avgScore 或 rate(0-1或0-100)}]
 */
function weakKnowledgeFeed(questionStats, opt) {
  var items = (questionStats || []).map(function (q) {
    var rate = null;
    if (isNum(q.rate)) rate = q.rate > 1 ? q.rate / 100 : q.rate;
    else if (isNum(q.scoreRate)) rate = q.scoreRate > 1 ? q.scoreRate / 100 : q.scoreRate;
    else if (isNum(q.avgScore) && isNum(q.fullScore) && q.fullScore > 0) rate = q.avgScore / q.fullScore;
    return {
      no: q.no != null ? q.no : (q.id != null ? q.id : ''),
      type: q.type || '',
      knowledge: q.knowledge || q.knowledgePoint || q['知识点'] || '未标注知识点',
      rate: rate == null ? null : r2(rate)
    };
  }).filter(function (q) { return q.rate != null; })
    .sort(function (a, b) { return a.rate - b.rate; });

  // 同知识点多题合并（按题数平均），避免组题时重复喂
  var merged = {};
  items.forEach(function (q) {
    if (!merged[q.knowledge]) merged[q.knowledge] = { knowledge: q.knowledge, rates: [], nos: [], types: {} };
    merged[q.knowledge].rates.push(q.rate);
    merged[q.knowledge].nos.push(q.no);
    if (q.type) merged[q.knowledge].types[q.type] = true;
  });
  var points = Object.keys(merged).map(function (k) {
    var m = merged[k];
    var avg = m.rates.reduce(function (a, b) { return a + b; }, 0) / m.rates.length;
    return {
      knowledge: k, avgRate: r2(avg), questionNos: m.nos,
      types: Object.keys(m.types), weak: avg < opt.weakRateThreshold
    };
  }).sort(function (a, b) { return a.avgRate - b.avgRate; });

  var weak = points.filter(function (p) { return p.weak; });
  // 组题权重：越薄弱权重越高（1-得分率），归一化后给出建议题量占比
  var totalW = weak.reduce(function (a, p) { return a + (1 - p.avgRate); }, 0);
  var forPaper = weak.map(function (p) {
    return {
      knowledge: p.knowledge, avgRate: p.avgRate,
      weight: totalW ? r2((1 - p.avgRate) / totalW) : 0,
      suggestedTypes: p.types
    };
  });
  return {
    allPoints: points,
    weakPoints: weak,
    // 直接喂组题引擎：knowledgePoints + weights 对齐传入即可
    forPaper: { knowledgePoints: forPaper.map(function (p) { return p.knowledge; }), items: forPaper },
    // 直接喂复习提纲：每条一行
    forOutline: weak.map(function (p) {
      return '重点复习「' + p.knowledge + '」（本次得分率' + fmt(p.avgRate * 100) +
        '%，涉及第' + p.questionNos.join('、') + '题），讲练结合并配同类变式题巩固。';
    })
  };
}

/** 与上次考试对比（班级层面 + 个人进退步）。previous: {avg, passRate, excellentRate, students} */
function compareWithPrevious(cur, previous, fullScore, opt) {
  if (!previous) return null;
  var out = {
    avgDelta: isNum(previous.avg) ? r2(cur.avg - previous.avg) : null,
    passRateDelta: isNum(previous.passRate) ? r2(cur.passRate - previous.passRate) : null,
    excellentRateDelta: isNum(previous.excellentRate) ? r2(cur.excellentRate - previous.excellentRate) : null,
    progressed: [], regressed: []
  };
  if (previous.students && previous.students.length) {
    var prevByName = {};
    previous.students.map(normalizeStudent).filter(Boolean).forEach(function (s) {
      if (!prevByName[s.name]) prevByName[s.name] = s;
    });
    var line = fullScore * opt.progressDeltaRatio;
    cur.present.forEach(function (s) {
      var p = prevByName[s.name];
      if (!p || p.absent) return;
      var d = r2(s.score - p.score);
      if (d >= line) out.progressed.push({ name: s.name, prev: p.score, cur: s.score, delta: d });
      else if (d <= -line) out.regressed.push({ name: s.name, prev: p.score, cur: s.score, delta: d });
    });
    out.progressed.sort(function (a, b) { return b.delta - a.delta; });
    out.regressed.sort(function (a, b) { return a.delta - b.delta; });
  }
  return out;
}

/**
 * 家长话术：全班逐人分层生成（优秀/良好/及格临界/未及格/进步/退步/缺考），
 * 不再只有第一位示例。口径：先肯定、再说具体问题、最后给可配合的动作；不报排名。
 */
function parentMessages(cur, critical, comparison, meta) {
  var passLine = critical.passLine, excLine = critical.excellentLine;
  var margin = critical.margin;
  var progNames = {}, regNames = {};
  if (comparison) {
    comparison.progressed.forEach(function (p) { progNames[p.name] = p; });
    comparison.regressed.forEach(function (p) { regNames[p.name] = p; });
  }
  var exam = meta.examName || '本次考试';
  var msgs = cur.present.map(function (s) {
    var tier, text;
    var head = s.name + '家长您好，' + exam + '孩子得分' + s.score + '分（满分' + meta.fullScore +
      '分，班级平均' + fmt(cur.avg) + '分）。';
    if (regNames[s.name]) {
      tier = '退步需关注';
      text = head + '这次比上次低了' + Math.abs(regNames[s.name].delta) +
        '分，我已在课堂上留意孩子的状态，薄弱点主要在基础题的稳定性上。' +
        '建议这周陪孩子把错题逐题订正、说清错因，周末我再用同类题复测，咱们一起把状态拉回来。';
    } else if (s.score >= excLine) {
      tier = '优秀';
      text = head + '成绩处于班级优秀行列，基础扎实、答题规范。下一步重点是冲刺难题的完整表达和限时训练的稳定性，' +
        '家里保持现有节奏即可，可适当增加一篇限时阅读。';
    } else if (s.score >= excLine - margin) {
      tier = '优秀临界';
      text = head + '离优秀线只差' + r2(excLine - s.score) + '分，非常接近。失分多在细节和个别薄弱知识点上，' +
        '这周我会针对性讲练，家里请督促孩子订正错题并复述解题思路，冲一冲完全有希望。';
    } else if (s.score >= passLine + margin) {
      tier = '良好';
      text = head + '整体掌握较好，基础题比较稳。提升空间在中档题的准确率上，' +
        '建议每天固定20分钟限时练习并订正错题，坚持两周会有明显变化。';
    } else if (s.score >= passLine) {
      tier = '刚过及格线';
      text = head + '这次刚过及格线，说明基础还有不牢固的地方。我已把孩子列入重点跟进名单，' +
        '课上多提问、作业面批；家里请配合检查每天的订正是否真正弄懂，而不是抄答案。';
    } else if (s.score >= passLine - margin) {
      tier = '及格临界';
      text = head + '离及格线只差' + r2(passLine - s.score) + '分，属于临界状态，努努力就能过线。' +
        '我会安排基础题专项练习和面批，家里请每天陪孩子过一遍当天错题，先把基础分稳稳拿住。';
    } else {
      tier = '未及格需帮扶';
      text = head + '这次基础部分失分较多，我已为孩子制定分层练习，先从课本例题和核心词汇抓起，' +
        '目标是下次先站稳及格线。希望家里配合督促完成每日小练习，有困难随时和我沟通，我们一起帮孩子。';
    }
    if (progNames[s.name] && tier !== '退步需关注') {
      text += '另外值得表扬：这次比上次提高了' + progNames[s.name].delta + '分，进步明显，请家里也及时肯定孩子。';
    }
    return { name: s.name, score: s.score, tier: tier, text: text };
  });
  cur.absentStudents.forEach(function (s) {
    msgs.push({
      name: s.name, score: null, tier: '缺考',
      text: s.name + '家长您好，孩子本次' + exam + '缺考。返校后我会安排补测并同步讲评重点，' +
        '请督促孩子先把试卷题目独立做一遍，带着疑问来听讲评。'
    });
  });
  return msgs;
}

function namesText(list) { return list.map(function (x) { return x.name || x; }).join('、'); }

/**
 * 学校成绩分析报告正文：可直接上交的段落，不是数据罗列。
 * 返回 [{heading, paragraphs:[...]}]，导出与页面预览共用同一份。
 */
function buildReportSections(cur, bands, critical, comparison, weakFeed, followUp, meta) {
  var sections = [];
  var className = meta.className || '本班';
  var examName = meta.examName || '本次考试';

  // 一、整体情况
  var p1 = className + examName + '应考' + (cur.present.length + cur.absentStudents.length) +
    '人，实考' + cur.present.length + '人' +
    (cur.absentStudents.length ? '，缺考' + cur.absentStudents.length + '人（' + namesText(cur.absentStudents) + '）' : '') +
    '。满分' + meta.fullScore + '分，班级平均分' + fmt(cur.avg) + '分，中位分' + fmtTrim(cur.median) +
    '分，最高分' + cur.max + '分，最低分' + cur.min + '分；及格率' + fmt(cur.passRate) +
    '%，优秀率' + fmt(cur.excellentRate) + '%。';
  var judge;
  if (cur.passRate >= 90 && cur.excellentRate >= 30) {
    judge = '从整体看，本次考试班级基础掌握扎实，高分段人数较多，教学目标达成情况良好。';
  } else if (cur.passRate >= 80) {
    judge = '从整体看，班级大多数学生已掌握本阶段基础知识，但高分段人数仍有提升空间，中等生向优秀转化的工作需继续加强。';
  } else if (cur.passRate >= 60) {
    judge = '从整体看，班级及格率尚可，但低分段人数偏多，基础知识的落实还不够均衡，需在后续教学中加大分层帮扶力度。';
  } else {
    judge = '从整体看，本次考试暴露出班级基础掌握不够牢固的问题，及格率偏低，后续需放慢进度、夯实基础，并对低分段学生逐一跟进。';
  }
  var spread = cur.stdDev >= meta.fullScore * 0.15
    ? '成绩标准差为' + fmt(cur.stdDev) + '分，班级内部两极分化较为明显，优等生与学困生之间的差距需要重点关注。'
    : '成绩标准差为' + fmt(cur.stdDev) + '分，班级成绩分布相对集中，整体水平较为均衡。';
  sections.push({ heading: '一、整体情况', paragraphs: [p1 + judge + spread] });

  // 二、分数段分布
  var bandText = bands.map(function (b) {
    return b.rangeText + '（' + b.label + '）' + b.count + '人，占' + fmt(b.percent) + '%';
  }).join('；');
  var lowBand = bands[bands.length - 1];
  var bandJudge = lowBand.count === 0
    ? '各分数段分布较为合理，无不及格学生。'
    : '其中60%以下' + lowBand.count + '人（' + lowBand.names.join('、') +
      '），是后续帮扶的重点对象；70%–90%分数段学生人数较多，这部分学生通过针对性训练有望整体上移一个分数段。';
  sections.push({
    heading: '二、分数段分布',
    paragraphs: ['本次考试各分数段人数分布为：' + bandText + '。' + bandJudge]
  });

  // 三、与上次对比（无上次数据时不硬凑）
  if (comparison && (comparison.avgDelta != null || comparison.progressed.length || comparison.regressed.length)) {
    var parts = [];
    if (comparison.avgDelta != null) {
      parts.push('与上次考试相比，班级平均分' +
        (comparison.avgDelta >= 0 ? '提高' : '下降') + Math.abs(comparison.avgDelta) + '分' +
        (comparison.passRateDelta != null
          ? '，及格率' + (comparison.passRateDelta >= 0 ? '提高' : '下降') + Math.abs(comparison.passRateDelta) + '个百分点' : '') +
        (comparison.excellentRateDelta != null
          ? '，优秀率' + (comparison.excellentRateDelta >= 0 ? '提高' : '下降') + Math.abs(comparison.excellentRateDelta) + '个百分点' : '') + '。');
    }
    if (comparison.progressed.length) {
      parts.push('进步明显的学生有' + comparison.progressed.map(function (p) {
        return p.name + '（+' + p.delta + '分）';
      }).join('、') + '，应在班级中及时表扬，树立榜样。');
    }
    if (comparison.regressed.length) {
      parts.push('退步明显的学生有' + comparison.regressed.map(function (p) {
        return p.name + '（' + p.delta + '分）';
      }).join('、') + '，需逐一谈话了解原因，并与家长沟通配合。');
    }
    if (parts.length) sections.push({ heading: '三、与上次考试对比', paragraphs: [parts.join('')] });
  }

  // 四、逐题与薄弱知识点
  if (weakFeed && weakFeed.allPoints.length) {
    var weakText = weakFeed.weakPoints.length
      ? '从逐题得分率看，薄弱知识点主要集中在：' + weakFeed.weakPoints.map(function (p) {
          return '「' + p.knowledge + '」（得分率' + fmtTrim(p.avgRate * 100) + '%）';
        }).join('、') + '。这些内容将在讲评课中重点讲解，并在后续组题与复习提纲中自动加大练习比重，直至得分率回升至70%以上。'
      : '从逐题得分率看，各知识点得分率均在70%以上，无明显薄弱环节，后续以保持与提升为主。';
    sections.push({ heading: '四、逐题分析与薄弱知识点', paragraphs: [weakText] });
  }

  // 五、临界生情况
  var critParts = [];
  if (critical.passCritical.length) {
    critParts.push('及格临界生' + critical.passCritical.length + '人（' +
      critical.passCritical.map(function (s) { return s.name + ' ' + s.score + '分'; }).join('、') +
      '），距及格线均在' + critical.margin + '分以内，是下阶段提分见效最快的群体。');
  }
  if (critical.excellentCritical.length) {
    critParts.push('优秀临界生' + critical.excellentCritical.length + '人（' +
      critical.excellentCritical.map(function (s) { return s.name + ' ' + s.score + '分'; }).join('、') +
      '），距优秀线在' + critical.margin + '分以内，通过细节训练有望进入优秀行列。');
  }
  if (followUp) critParts.push(followUp.summary);
  if (critParts.length) {
    sections.push({ heading: '五、临界生情况与跟进', paragraphs: [critParts.join('')] });
  }

  // 六、问题与改进措施（按数据自动生成，不写空话）
  var measures = [];
  if (weakFeed && weakFeed.weakPoints.length) {
    measures.push('针对薄弱知识点「' + weakFeed.weakPoints.map(function (p) { return p.knowledge; }).join('、') +
      '」安排专项讲练，组题时自动提高其出现频次，复习提纲中单列重点，一周后用同类题复测。');
  }
  if (critical.passCritical.length || critical.justPassed.length) {
    measures.push('对及格临界生与刚过线学生实行名单化跟进：课堂多提问、作业面批、错题逐题过关，下次考试逐人核对是否站稳及格线。');
  }
  if (critical.excellentCritical.length) {
    measures.push('对优秀临界生加强限时训练与答题规范指导，减少非知识性失分，力争下次进入优秀行列。');
  }
  if (lowBand.count) {
    measures.push('对60%以下学生实行分层作业，先抓课本例题与核心词汇，每日小练习、每周一小测，目标先站稳及格线，并与家长保持沟通。');
  }
  if (comparison && comparison.regressed.length) {
    measures.push('对退步明显学生逐一谈话，分析是知识、态度还是状态问题，家校配合共同督促。');
  }
  if (!measures.length) {
    measures.push('继续保持现有教学节奏，适度增加限时训练与难题拓展，巩固优势分数段。');
  }
  sections.push({
    heading: (sections.length + 1 === 6 ? '六' : ['一', '二', '三', '四', '五', '六'][sections.length]) + '、存在的问题与改进措施',
    paragraphs: measures.map(function (m, i) { return (i + 1) + '. ' + m; })
  });
  return sections;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * 导出报告版式：标题 / 班级 / 考试名 / 日期 / 汇总表 / 分数段表 / 正文段落。
 * 返回 Word 可直接打开的 HTML（存为 .doc 即可），与现有 Word 导出合并时替换其模板即可。
 */
function buildReportHtml(cur, bands, sections, meta) {
  var title = (meta.className || '') + (meta.examName || '考试') + '成绩分析报告';
  var rows = [
    ['班级', meta.className || '—'], ['考试', meta.examName || '—'],
    ['日期', meta.date || '—'], ['满分', meta.fullScore + '分'],
    ['实考/缺考', cur.present.length + '人 / ' + cur.absentStudents.length + '人'],
    ['平均分', fmt(cur.avg)], ['中位分', fmt(cur.median)],
    ['最高分/最低分', cur.max + ' / ' + cur.min],
    ['及格率', fmt(cur.passRate) + '%'], ['优秀率', fmt(cur.excellentRate) + '%']
  ];
  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8">' +
    '<title>' + escapeHtml(title) + '</title><style>' +
    'body{font-family:SimSun,serif;font-size:14pt;line-height:1.8}' +
    'h1{text-align:center;font-size:20pt}h2{font-size:15pt;margin:18pt 0 6pt}' +
    'p{text-indent:2em;margin:6pt 0}table{border-collapse:collapse;width:100%;margin:8pt 0}' +
    'td,th{border:1pt solid #999;padding:4pt 8pt;text-align:center;font-size:12pt}' +
    '.meta td{text-align:left}</style></head><body>';
  html += '<h1>' + escapeHtml(title) + '</h1>';
  html += '<table class="meta">' + rows.map(function (r) {
    return '<tr><td style="width:28%"><b>' + escapeHtml(r[0]) + '</b></td><td>' + escapeHtml(r[1]) + '</td></tr>';
  }).join('') + '</table>';
  html += '<h2>分数段分布表</h2><table><tr><th>分数段</th><th>人数</th><th>占比</th><th>学生</th></tr>' +
    bands.map(function (b) {
      return '<tr><td>' + escapeHtml(b.rangeText + '（' + b.label + '）') + '</td><td>' + b.count +
        '</td><td>' + fmt(b.percent) + '%</td><td>' + escapeHtml(b.names.join('、') || '—') + '</td></tr>';
    }).join('') + '</table>';
  sections.forEach(function (sec) {
    html += '<h2>' + escapeHtml(sec.heading) + '</h2>' +
      sec.paragraphs.map(function (p) { return '<p>' + escapeHtml(p) + '</p>'; }).join('');
  });
  html += '</body></html>';
  return html;
}

function buildReportText(sections, meta) {
  var title = (meta.className || '') + (meta.examName || '考试') + '成绩分析报告';
  var lines = [title, '班级：' + (meta.className || '—') + '　考试：' + (meta.examName || '—') +
    '　日期：' + (meta.date || '—'), ''];
  sections.forEach(function (sec) {
    lines.push(sec.heading);
    sec.paragraphs.forEach(function (p) { lines.push('　　' + p); });
    lines.push('');
  });
  return lines.join('\n');
}

/**
 * 主入口。input:
 * { students, roster?, fullScore=120, className, examName, date,
 *   previous?: {avg,passRate,excellentRate,students}, questionStats?,
 *   prevCriticalSnapshot?, options? }
 */
function analyzeScores(input) {
  input = input || {};
  var opt = Object.assign({}, DEFAULTS, input.options || {});
  var fullScore = isNum(input.fullScore) && input.fullScore > 0 ? input.fullScore : 120;
  var meta = {
    className: input.className || '', examName: input.examName || '',
    date: input.date || '', fullScore: fullScore
  };
  var students = (input.students || []).map(normalizeStudent).filter(Boolean);
  var present = students.filter(function (s) { return !s.absent; })
    .sort(function (a, b) { return b.score - a.score; });
  var absentStudents = students.filter(function (s) { return s.absent; });
  var scores = present.map(function (s) { return s.score; });
  var n = present.length;
  var sum = scores.reduce(function (a, b) { return a + b; }, 0);
  var avg = n ? sum / n : 0;
  var sortedAsc = scores.slice().sort(function (a, b) { return a - b; });
  var median = n ? (n % 2 ? sortedAsc[(n - 1) / 2]
    : (sortedAsc[n / 2 - 1] + sortedAsc[n / 2]) / 2) : 0;
  var variance = n ? scores.reduce(function (a, s) { return a + (s - avg) * (s - avg); }, 0) / n : 0;
  var passLine = fullScore * opt.passRatio;
  var excLine = fullScore * opt.excellentRatio;
  var passCount = present.filter(function (s) { return s.score >= passLine; }).length;
  var excCount = present.filter(function (s) { return s.score >= excLine; }).length;

  var cur = {
    present: present, absentStudents: absentStudents,
    avg: r2(avg), median: r2(median),
    max: n ? Math.max.apply(null, scores) : 0,
    min: n ? Math.min.apply(null, scores) : 0,
    stdDev: r2(Math.sqrt(variance)),
    passCount: passCount, excellentCount: excCount,
    passRate: n ? r2(passCount / n * 100) : 0,
    excellentRate: n ? r2(excCount / n * 100) : 0
  };

  var alignment = alignRoster(input.roster, students);
  var bands = scoreBands(present, fullScore);
  var critical = findCritical(present, fullScore, opt);
  var comparison = compareWithPrevious(cur, input.previous, fullScore, opt);
  var weakFeed = weakKnowledgeFeed(input.questionStats, opt);
  var followUp = compareCriticalFollowUp(input.prevCriticalSnapshot, students, fullScore, opt);
  var sections = buildReportSections(cur, bands, critical, comparison, weakFeed, followUp, meta);
  var snapshot = buildCriticalSnapshot(meta, critical);

  return {
    meta: meta, summary: cur, alignment: alignment, bands: bands,
    critical: critical, comparison: comparison, weakFeed: weakFeed,
    criticalFollowUp: followUp,
    criticalSnapshot: snapshot, // 存本地，下次分析时作为 prevCriticalSnapshot 传入
    parentMessages: parentMessages(cur, critical, comparison, meta),
    reportSections: sections,
    reportText: buildReportText(sections, meta),
    reportHtml: buildReportHtml(cur, bands, sections, meta) // 存 .doc 即 Word 版式
  };
}

/** 可选：小程序本地持久化临界快照（非小程序环境自动跳过，不报错）。 */
function saveCriticalSnapshot(snapshot) {
  try {
    if (typeof wx !== 'undefined' && wx.setStorageSync) {
      var key = 'scoreCriticalHistory';
      var list = wx.getStorageSync(key) || [];
      list.push(snapshot);
      wx.setStorageSync(key, list.slice(-20)); // 只留最近20次
      return true;
    }
  } catch (e) { /* 本地存储失败不阻断分析 */ }
  return false;
}
function loadLastCriticalSnapshot(className) {
  try {
    if (typeof wx !== 'undefined' && wx.getStorageSync) {
      var list = wx.getStorageSync('scoreCriticalHistory') || [];
      for (var i = list.length - 1; i >= 0; i--) {
        if (!className || list[i].className === className) return list[i];
      }
    }
  } catch (e) { /* 同上 */ }
  return null;
}

module.exports = {
  analyzeScores: analyzeScores,
  alignRoster: alignRoster,
  scoreBands: scoreBands,
  findCritical: findCritical,
  buildCriticalSnapshot: buildCriticalSnapshot,
  compareCriticalFollowUp: compareCriticalFollowUp,
  weakKnowledgeFeed: weakKnowledgeFeed,
  compareWithPrevious: compareWithPrevious,
  parentMessages: parentMessages,
  buildReportSections: buildReportSections,
  buildReportHtml: buildReportHtml,
  buildReportText: buildReportText,
  saveCriticalSnapshot: saveCriticalSnapshot,
  loadLastCriticalSnapshot: loadLastCriticalSnapshot,
  DEFAULTS: DEFAULTS
};
