'use strict';
/**
 * 成绩智能分析（纯本地 JS，无依赖，可直接进微信小程序）。
 * 输入 exams：历次考试数组，时间从旧到新：
 *   [{ examName, date, fullScore,
 *      scores: [{ name, score, knowledge: { 知识点: 得分率0-100 或 {got,full} } }]
 *              或纯数字数组（只有班级统计，无个人趋势）,
 *      itemAnalysis: [{ label, scoreRate, knowledge }] }]
 * 与 templates.generateScoreReport 兼容：analyzeScores 返回可直接喂给它的字段。
 */
function r1(x) { return Math.round(x * 10) / 10; }
function pct(part, total) { return total ? r1(part / total * 100) : 0; }

function normScores(exam) {
  return (exam.scores || []).map(function (s) {
    if (typeof s === 'number') return { name: null, score: s, knowledge: null };
    return { name: s.name || s.studentName || null, score: s.score, knowledge: s.knowledge || s.knowledgeScores || null };
  }).filter(function (s) { return typeof s.score === 'number' && !isNaN(s.score); });
}

function examStats(exam) {
  var full = exam.fullScore || 100;
  var list = normScores(exam);
  if (!list.length) return null;
  var vals = list.map(function (s) { return s.score; });
  var sum = vals.reduce(function (a, b) { return a + b; }, 0);
  var sorted = vals.slice().sort(function (a, b) { return a - b; });
  var mid = Math.floor(sorted.length / 2);
  var median = sorted.length % 2 ? sorted[mid] : r1((sorted[mid - 1] + sorted[mid]) / 2);
  var pass = vals.filter(function (x) { return x >= full * 0.6; }).length;
  var good = vals.filter(function (x) { return x >= full * 0.85; }).length;
  return {
    examName: exam.examName || exam.name || '考试', date: exam.date || null, fullScore: full,
    count: vals.length, average: r1(sum / vals.length), median: median,
    max: Math.max.apply(null, vals), min: Math.min.apply(null, vals),
    passRate: pct(pass, vals.length), goodRate: pct(good, vals.length)
  };
}

/** 历次趋势对比：每次统计 + 与上次差值 + 整体方向判断 */
function analyzeTrends(exams) {
  var stats = (exams || []).map(examStats).filter(Boolean);
  stats.forEach(function (st, i) {
    if (i === 0) { st.averageChange = null; st.passRateChange = null; return; }
    st.averageChange = r1(st.average - stats[i - 1].average);
    st.passRateChange = r1(st.passRate - stats[i - 1].passRate);
  });
  var direction = '数据不足';
  if (stats.length >= 2) {
    var diff = r1(stats[stats.length - 1].average - stats[0].average);
    direction = diff > 1 ? '整体上升' : (diff < -1 ? '整体下降' : '整体平稳');
  }
  return { exams: stats, direction: direction };
}

/** 每名学生历次成绩序列 { name: [{examName, score, fullScore}] } */
function studentSeries(exams) {
  var map = {};
  (exams || []).forEach(function (exam) {
    normScores(exam).forEach(function (s) {
      if (!s.name) return;
      if (!map[s.name]) map[s.name] = [];
      map[s.name].push({ examName: exam.examName || exam.name || '考试', score: s.score, fullScore: exam.fullScore || 100, knowledge: s.knowledge });
    });
  });
  return map;
}

/**
 * 连续退步预警：最近连续 drops 次下降（默认连续2次、每次至少降 minDrop 分，默认1）。
 * 按归一化百分制比较，避免满分不同误报。返回按总降幅排序。
 */
function decliningWarnings(exams, options) {
  options = options || {};
  var needDrops = options.consecutiveDrops || 2;
  var minDrop = options.minDrop == null ? 1 : options.minDrop;
  var series = studentSeries(exams);
  var out = [];
  Object.keys(series).forEach(function (name) {
    var list = series[name];
    if (list.length < needDrops + 1) return;
    var norm = list.map(function (x) { return r1(x.score / x.fullScore * 100); });
    var drops = 0;
    for (var i = norm.length - 1; i > 0; i--) {
      if (norm[i - 1] - norm[i] >= minDrop) drops++; else break;
    }
    if (drops >= needDrops) {
      out.push({
        name: name, consecutiveDrops: drops,
        scores: list.map(function (x) { return x.score; }),
        totalDrop: r1(norm[norm.length - 1 - drops] - norm[norm.length - 1]),
        latest: list[list.length - 1].score,
        suggestion: '建议单独面批一次，确认是知识点问题还是状态问题，并与家长同步近期情况。'
      });
    }
  });
  return out.sort(function (a, b) { return b.totalDrop - a.totalDrop; });
}

/** 进步名单：与上次相比上升最多的学生 */
function improvingStudents(exams, limit) {
  var series = studentSeries(exams);
  var out = [];
  Object.keys(series).forEach(function (name) {
    var list = series[name];
    if (list.length < 2) return;
    var a = list[list.length - 2], b = list[list.length - 1];
    var change = r1(b.score / b.fullScore * 100 - a.score / a.fullScore * 100);
    if (change > 0) out.push({ name: name, change: change, from: a.score, to: b.score });
  });
  return out.sort(function (x, y) { return y.change - x.change; }).slice(0, limit || 10);
}

/**
 * 临界生冲刺名单：距及格线/优秀线 gapRange 分以内（默认10分）。
 * 返回 [{name, score, targetLine, targetLabel, gap, sprintAdvice}]，gap 小的排前。
 */
function criticalSprintList(exam, options) {
  options = options || {};
  var full = (exam && exam.fullScore) || 100;
  var gapRange = options.gapRange == null ? full * 0.1 : options.gapRange;
  var lines = options.lines || [
    { value: full * 0.6, label: '及格线' },
    { value: full * 0.85, label: '优秀线' }
  ];
  var out = [];
  normScores(exam || {}).forEach(function (s) {
    if (!s.name) return;
    lines.forEach(function (line) {
      var gap = r1(line.value - s.score);
      if (gap > 0 && gap <= gapRange) {
        out.push({
          name: s.name, score: s.score, targetLine: line.value, targetLabel: line.label, gap: gap,
          sprintAdvice: gap <= full * 0.03
            ? '只差临门一脚：抓基础题准确率，面批错题一次。'
            : '安排同类题限时练习，先补最薄弱题型。'
        });
      }
    });
  });
  return out.sort(function (a, b) { return a.gap - b.gap; });
}

/**
 * 薄弱知识点报告：聚合历次 itemAnalysis 与学生 knowledge 得分率。
 * knowledge 值可为得分率数字，或 {got, full}。返回按得分率升序，含趋势。
 */
function weakKnowledgeReport(exams, options) {
  options = options || {};
  var agg = {};
  function add(k, rate, examIdx) {
    if (!k || typeof rate !== 'number' || isNaN(rate)) return;
    if (!agg[k]) agg[k] = { knowledge: k, rates: [], byExam: {} };
    agg[k].rates.push(rate);
    if (!agg[k].byExam[examIdx]) agg[k].byExam[examIdx] = [];
    agg[k].byExam[examIdx].push(rate);
  }
  (exams || []).forEach(function (exam, idx) {
    (exam.itemAnalysis || []).forEach(function (it) {
      add(it.knowledge || it.label, it.scoreRate, idx);
    });
    normScores(exam).forEach(function (s) {
      if (!s.knowledge) return;
      Object.keys(s.knowledge).forEach(function (k) {
        var v = s.knowledge[k];
        var rate = typeof v === 'number' ? v : (v && v.full ? v.got / v.full * 100 : null);
        add(k, rate, idx);
      });
    });
  });
  var out = Object.keys(agg).map(function (k) {
    var a = agg[k];
    var avg = r1(a.rates.reduce(function (x, y) { return x + y; }, 0) / a.rates.length);
    var idxs = Object.keys(a.byExam).map(Number).sort(function (x, y) { return x - y; });
    var trend = '平稳';
    if (idxs.length >= 2) {
      var first = a.byExam[idxs[0]], last = a.byExam[idxs[idxs.length - 1]];
      var fa = first.reduce(function (x, y) { return x + y; }, 0) / first.length;
      var la = last.reduce(function (x, y) { return x + y; }, 0) / last.length;
      trend = la - fa > 3 ? '改善中' : (fa - la > 3 ? '在退步' : '平稳');
    }
    return {
      knowledge: k, averageRate: avg, samples: a.rates.length, trend: trend,
      level: avg < 50 ? '严重薄弱' : (avg < 65 ? '薄弱' : (avg < 80 ? '一般' : '掌握较好')),
      suggestion: avg < 65 ? '安排专题讲评 + 同类题限时训练，下次考试重点盯。' : '保持练习，讲评时点到即可。'
    };
  }).sort(function (a, b) { return a.averageRate - b.averageRate; });
  return options.limit ? out.slice(0, options.limit) : out;
}

/**
 * 给家长的话术：input {name, latestScore, fullScore, previousScore, weakPoints[], progress, teacherName}
 * 语气：先肯定、再说问题、最后给具体配合事项。不夸大、不贴标签。
 */
function parentMessage(input) {
  input = input || {};
  var name = input.name || '孩子';
  var full = input.fullScore || 100;
  var lines = [];
  lines.push('您好，我是英语老师' + (input.teacherName ? input.teacherName : '') + '，和您同步一下' + name + '近期的英语学习情况。');
  if (typeof input.latestScore === 'number') {
    var seg = '本次考试' + name + '得了 ' + input.latestScore + ' 分（满分 ' + full + '）';
    if (typeof input.previousScore === 'number') {
      var diff = r1(input.latestScore - input.previousScore);
      if (diff > 0) seg += '，比上次进步了 ' + diff + ' 分，值得肯定';
      else if (diff < 0) seg += '，比上次低了 ' + Math.abs(diff) + ' 分，我们一起找找原因';
      else seg += '，和上次基本持平';
    }
    lines.push(seg + '。');
  }
  if (input.progress) lines.push('进步方面：' + input.progress + '。');
  if (input.weakPoints && input.weakPoints.length) {
    lines.push('目前相对薄弱的是：' + input.weakPoints.join('、') + '。课堂上我会针对性讲评和练习。');
  }
  lines.push('在家麻烦您配合两件小事：一是每天留 15 分钟让孩子读一遍当天课文或错题；二是作业完成后请孩子自己检查一遍再交。');
  lines.push('有任何情况随时和我沟通，我们一起帮孩子稳步进步。谢谢您的配合！');
  return lines.join('\n');
}

/** 一站式分析：返回趋势、预警、临界生、薄弱点，以及可直接喂 generateScoreReport 的字段 */
function analyzeScores(exams, options) {
  options = options || {};
  var trends = analyzeTrends(exams);
  var latest = (exams || [])[ (exams || []).length - 1 ] || {};
  var prev = trends.exams.length >= 2 ? trends.exams[trends.exams.length - 2] : null;
  var critical = criticalSprintList(latest, options);
  var weak = weakKnowledgeReport(exams, options);
  return {
    trends: trends,
    decliningWarnings: decliningWarnings(exams, options),
    improvingStudents: improvingStudents(exams, options.improvingLimit),
    criticalSprintList: critical,
    weakKnowledge: weak,
    // 与 templates.generateScoreReport 兼容的入参
    reportInput: {
      examName: latest.examName || latest.name || '英语考试',
      className: options.className || latest.className || '',
      fullScore: latest.fullScore || 100,
      scores: normScores(latest).map(function (s) { return s.score; }),
      lastAverage: prev ? prev.average : undefined,
      itemAnalysis: weak.map(function (w) {
        return { label: w.knowledge, scoreRate: w.averageRate, note: w.level + '，' + w.trend };
      }),
      criticalStudents: critical.map(function (c) {
        return { name: c.name, score: c.score, gap: c.gap };
      })
    }
  };
}

module.exports = {
  examStats: examStats,
  analyzeTrends: analyzeTrends,
  decliningWarnings: decliningWarnings,
  improvingStudents: improvingStudents,
  criticalSprintList: criticalSprintList,
  weakKnowledgeReport: weakKnowledgeReport,
  parentMessage: parentMessage,
  analyzeScores: analyzeScores
};
