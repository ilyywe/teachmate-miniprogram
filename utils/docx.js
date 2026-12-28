'use strict';
/**
 * docx.js — 真 .docx 生成（纯 JS，零依赖，可在微信小程序内运行）
 *
 * 替代旧 word.js 的 HTML 冒充 .doc 导出。docx 本质是 zip + XML，
 * 这里自写最小 zip 打包（store 不压缩 + CRC32）与 document.xml 生成，
 * 不依赖 Node Buffer / TextEncoder（小程序环境只有 ArrayBuffer/Uint8Array）。
 *
 * 版式严格复刻学校模板 U5-U6A.docx（统筹者核对的真实参数）:
 *   B4 横版 pgSz 20636×14570 twips landscape；两栏 cols num=2，
 *   栏宽 9386/9385、栏距 425、带分隔线；页边距 720 twips（1.27cm）；
 *   英文字体 Times New Roman；字号 21/24/28/32 半磅（10.5/12/14/16pt）；
 *   完形选项表格排版；选择题题号前（    ）；阅读 A-D 四篇标注；
 *   卷头标题 + 命制人/考查范围/使用时间40mins/审核人。
 *
 * 用法（集成方替换 paperToHtml 导出路径）:
 *   const { buildPaperDocx, assembleDocxPaper } = require('./docx.js');
 *   // 推荐: 用 assembleDocxPaper 从题库+抽题结果组装（篇章与题目交错排版，
 *   // 阅读 A 篇文章后紧跟 A 篇题目，而不是四篇文章堆完再出题）
 *   const paper = assembleDocxPaper(bank, picked, {
 *     title: '初二英语限时训练', maker: '张老师', scope: 'Unit 9',
 *     reviewer: '李老师', timeLimitMin: 40 });
 *   const studentBytes = buildPaperDocx(paper, { withAnswers: false }); // Uint8Array
 *   const teacherBytes = buildPaperDocx(paper, { withAnswers: true });
 *   // 小程序写文件: fs.writeFile({ filePath, data: studentBytes.buffer, ... })
 *   // Node 写文件: fs.writeFileSync(path, Buffer.from(studentBytes))
 *
 * 也兼容旧 smart.assemblePaper() 的 paper 结构（sections[].instruction
 * 里塞篇章文本、questions 平铺），但阅读篇章与题目无法交错，建议换新组装。
 *
 * v4（任务#30 退回增量）: 自动适配改按最终渲染文本估算排版高度选档
 *   （计入 sec.instruction 篇章、卷头/标题/答题横线，对话选项库只计一次），
 *   sections 无 type 时按大题标题推断题型（完形走选项表、对话选项库
 *   只印一次），instruction 在 passages+questions 并存时只印一次；
 *   超长卷逐级降至 sz20/line202 下限。版式其余同 v3。
 * v3（任务#30 重点返工，按统筹逐页对比模板 U5-U6A 定稿差异改）:
 *   卷头只在左栏内两行（圆徽+卷名+命制人 / 考查范围+使用时间+审核人，
 *   横线只在左栏卷头下），不再全宽居中、无学校名横幅；
 *   正文 sz24(12pt) 为主、行距 line250/300 附近，按内容总字数自动选
 *   字号/行距档位（chooseFit），目标学生版正好 2 页（B4 横版两栏）；
 *   完形空号下划线内数字、选项「（    ）1. A.…」；阅读「（    ）11.」选项
 *   A-D 两列；任务型答题横线；词语运用空号+括号提示词；补全对话空号
 *   在句末「46. ______」式。校徽支持 emblem.crop 裁剪（横幅图裁圆徽）
 *   与内联排版（默认宽 30pt，与卷名同行）。
 *
 * v2（任务#5 退回增量，贴合学校模板）:
 *   卷头全宽单栏节（加粗、左上校徽槽位、下整宽横线）+ 连续分节符切两栏；
 *   题型标题半角紧凑「一、完形填空(共10题，每小题1分，计10分)」；
 *   默认不打印题型指令行（options.showDirections=true 可开；篇章文本照常印）；
 *   阅读 A/B/C/D 居中加粗；行距约1.6倍，学生版样卷 4 页（同模板）。
 *   校徽注入: paper.emblem 或 options.emblem =
 *     { data: Uint8Array|base64字符串, ext: 'png'|'jpg'|'jpeg'|'gif',
 *       widthPt?: 默认48, heightPt?: 默认按图片宽高比推算 }
 *   无图时槽位留空，不伪造校徽。
 *
 * paper 结构（新）:
 *   { title, maker?, scope?, reviewer?, timeLimitMin?(默认40), emblem?,
 *     showStudentInfo?: boolean,   // true 时卷头下加班级/姓名/得分行（模板无此行，默认关）
 *     className?,
 *     sections: [{ type?, title?, instruction?,
 *       passages?: [{ label?, title?, text, questions: [q...] }],
 *       questions?: [q...] }] }
 *   q: { stem, options?: ['A. ...', ...] | [{label,text}], answer?, explanation?, score? }
 *   type: cloze 完形 / reading 阅读 / task 任务型 / vocab 词语运用 / dialogue 补全对话
 */

// ---------- 模板版式常量（twips；字号为半磅） ----------
var TEMPLATE = {
  pageW: 20636, pageH: 14570, orient: 'landscape', // B4 横版
  margin: 720, headerDist: 360, footerDist: 360,
  colWidths: [9386, 9385], colSpace: 425, colSep: true,
  fontAscii: 'Times New Roman', fontEastAsia: 'SimSun',
  sizeBody: 24,      // 12pt 正文/题目/选项（模板 sz24 为主）
  sizeMeta: 24,      // 12pt 卷头信息行/阅读篇目标注
  sizeSection: 28,   // 14pt 大题标题（自动适配时随正文字号缩放）
  sizeTitle: 32,     // 14pt 卷名（与圆徽、命制人同在左栏第一行）
  lineBody: 275,     // 模板 line250/300 之间，自动适配档位见 FIT_TIERS
  lineTable: 250     // 选项表格行距（模板 line250）
};
var TYPE_LABEL = {
  cloze: '一、完形填空', reading: '二、阅读理解', task: '三、任务型阅读',
  vocab: '四、词语运用', dialogue: '五、补全对话'
};
var TYPE_ORDER = ['cloze', 'reading', 'task', 'vocab', 'dialogue'];
var TYPE_DIRECTION = {
  cloze: '阅读下面短文，从每小题所给的A、B、C、D四个选项中，选出可以填入空白处的最佳选项。',
  reading: '阅读下列短文，从每小题所给的A、B、C、D四个选项中，选出最佳选项。',
  task: '阅读下面短文，根据短文内容回答问题。',
  vocab: '根据句意，写出所缺单词的正确形式。',
  dialogue: '从方框中选出适当的选项补全对话。'
};

// ---------- 自动适配档位（学生版正好 2 页） ----------
// v4（任务#30 退回增量）: 不再按「内容字数」选档——真实管线
// smart.assemblePaper 把篇章放在 sec.instruction、sections 无 type，
// v3 的 paperChars 不计 instruction（少算约 4000 字），且无 type 时
// 完形不走选项表、补全对话选项逐题重复印，实际渲染远长于估算，
// U5+U6 混组与初二下 Unit1 因此溢出到 3 页。
// v4 改为按「最终渲染文本」估算排版高度选档: walkRendered 逐项镜像
// buildDocumentXml 真正印出的内容（卷头/大题标题/instruction 篇章/
// 篇目标注/题干前缀/选项表/对话选项库只印一次/任务型答题横线），
// 用 Times/SimSun 字宽近似折行，算总高（pt），从最宽松档开始选
// 第一个能装进 2 页（4 栏）预算的档位；超长卷逐级降行距/字号，
// 下限 sz20(10pt)/line202 仍可读。options.fit 可手动覆盖。
var FIT_TIERS = [
  { sizeBody: 28, lineBody: 415, lineTable: 378 },
  { sizeBody: 28, lineBody: 407, lineTable: 371 },
  { sizeBody: 28, lineBody: 400, lineTable: 365 },
  { sizeBody: 27, lineBody: 405, lineTable: 368 },
  { sizeBody: 27, lineBody: 397, lineTable: 361 },
  { sizeBody: 27, lineBody: 390, lineTable: 355 },
  { sizeBody: 27, lineBody: 382, lineTable: 348 },
  { sizeBody: 27, lineBody: 375, lineTable: 342 },
  { sizeBody: 26, lineBody: 375, lineTable: 342 },
  { sizeBody: 26, lineBody: 367, lineTable: 336 },
  { sizeBody: 26, lineBody: 360, lineTable: 330 },
  { sizeBody: 26, lineBody: 352, lineTable: 324 },
  { sizeBody: 26, lineBody: 345, lineTable: 318 },
  { sizeBody: 25, lineBody: 345, lineTable: 318 },
  { sizeBody: 25, lineBody: 330, lineTable: 305 },
  { sizeBody: 25, lineBody: 315, lineTable: 292 },
  { sizeBody: 24, lineBody: 315, lineTable: 295 },
  { sizeBody: 24, lineBody: 300, lineTable: 280 },
  { sizeBody: 24, lineBody: 285, lineTable: 265 },
  { sizeBody: 24, lineBody: 270, lineTable: 252 },
  { sizeBody: 24, lineBody: 255, lineTable: 238 },
  { sizeBody: 24, lineBody: 242, lineTable: 226 },
  { sizeBody: 24, lineBody: 230, lineTable: 215 },
  { sizeBody: 24, lineBody: 220, lineTable: 206 },
  { sizeBody: 23, lineBody: 228, lineTable: 214 },
  { sizeBody: 23, lineBody: 218, lineTable: 205 },
  { sizeBody: 22, lineBody: 224, lineTable: 210 },
  { sizeBody: 22, lineBody: 214, lineTable: 201 },
  { sizeBody: 21, lineBody: 218, lineTable: 205 },
  { sizeBody: 21, lineBody: 208, lineTable: 196 },
  { sizeBody: 20, lineBody: 212, lineTable: 200 },
  { sizeBody: 20, lineBody: 202, lineTable: 190 }
];
// 一栏可用高度 pt: (页高14570 - 上下边距720*2) twips / 20
var COL_HEIGHT_PT = (TEMPLATE.pageH - TEMPLATE.margin * 2) / 20; // 656.5
var COL_WIDTH_PT = TEMPLATE.colWidths[0] / 20; // 469.3
// 安全系数: keepNext/表格行不跨栏等会浪费栏尾空间，估算高度须留余量。
// 经 LibreOffice 多组合实测校准（见 页数实测表.md）。
var FIT_SAFETY = 1.00;
var FIT = { sizeBody: TEMPLATE.sizeBody, lineBody: TEMPLATE.lineBody,
  lineTable: TEMPLATE.lineTable, chars: 0, tier: -1 };

/** 题型推断: 真实管线 assemblePaper 的 sections 无 type，只有标题
 *  「一、完形填空（共10小题…）」，按标题前缀推断，避免完形/对话
 *  退化成逐题平铺（选项重复印、高度翻倍）。 */
function inferSectionType(sec) {
  if (sec && TYPE_LABEL[sec.type]) return sec.type;
  var title = String((sec && sec.title) || '');
  for (var i = 0; i < TYPE_ORDER.length; i++) {
    if (title.indexOf(TYPE_LABEL[TYPE_ORDER[i]]) === 0) return TYPE_ORDER[i];
  }
  return (sec && sec.type) || null;
}
/** 多题共用同一套 >4 个选项 = 补全对话选项库，只印一次。 */
function isSharedBank(questions) {
  if (!questions || questions.length < 2) return false;
  var first = normalizeOptions(questions[0]);
  if (first.length <= 4) return false;
  var key = first.join('\u0001');
  return questions.every(function (q) {
    return normalizeOptions(q).join('\u0001') === key;
  });
}
/** 篇章空号重编号后的渲染文本（与 passageParas 一致）。 */
function renderedPassageText(text, startNo, questionCount, type) {
  var t = String(text || '');
  if (type === 'dialogue') t = t.replace(/(\d+)\.\s*_{3,}/g, function (m, n) { return n + '.\u0001'; });
  return t.replace(/__(\d+)__/g, function (m, n) {
    var idx = parseInt(n, 10);
    var no = (startNo && idx >= 1 && idx <= questionCount) ? startNo + idx - 1 : idx;
    if (type === 'dialogue') return no + '.\u0001';
    return '__' + no + '__';
  });
}
/**
 * 逐项遍历最终渲染内容（学生版正文，不含教师版答案页），镜像
 * buildDocumentXml/renderQuestions 的打印逻辑。visitor:
 *   para(text, style)  style: {size:'body'|'section'|半磅数, line:'body'|'table'|数,
 *                             before, after（twips）, indent, firstIndent（twips）,
 *                             bold, prefixPt, minHeightPt}
 *   table(rows, widthsTwips)  选项表格，单元格段落 after=10 line=lineTable
 *   answerLine()       任务型答题横线段落
 */
function walkRendered(paper, renderOpts, visitor) {
  var o = renderOpts || {};
  var emblem = o.emblem || (paper && paper.emblem);
  visitor.para((paper.title || '初二英语限时训练') +
    '          命制人：' + (paper.maker || '______'),
    { size: TEMPLATE.sizeTitle, line: 300, before: 0, after: 20, bold: true,
      prefixPt: emblem ? 60 : 0,
      minHeightPt: emblem ? (emblem.heightPt || 30) : 0 });
  visitor.para('        考查范围：' + (normalizeScope(paper.scope) || '______') +
    '        使用时间：' + (paper.timeLimitMin || 40) + 'mins' +
    '    审核人：' + (paper.reviewer || '______'),
    { size: TEMPLATE.sizeMeta, line: 300, before: 0, after: 80, bold: true });
  if (paper.showStudentInfo) {
    visitor.para('班级：' + (paper.className || '________') +
      '    姓名：____________    得分：____________',
      { size: TEMPLATE.sizeMeta, line: 300, before: 0, after: 80, bold: true });
  }
  var no = 1;
  function walkPassageText(text, startNo, qCount, type) {
    renderedPassageText(text, startNo, qCount, type)
      .split(/\n+/).filter(function (p) { return p.trim() !== ''; })
      .forEach(function (p) {
        visitor.para(p.trim(), { size: 'body', line: 'body', before: 0,
          after: 20, firstIndent: 420 });
      });
  }
  function walkQuestions(questions, startNo, type) {
    if (type === 'cloze') {
      var colW = TEMPLATE.colWidths[0], noW = 1150;
      var optW = Math.floor((colW - noW) / 4);
      var widths = [noW, optW, optW, optW, colW - noW - optW * 3];
      var rows = questions.map(function (q, i) {
        var opts = normalizeOptions(q);
        while (opts.length < 4) opts.push('');
        return ['（    ）' + (startNo + i) + '.'].concat(opts.slice(0, 4));
      });
      visitor.table(rows, widths);
      return startNo + questions.length;
    }
    if (type === 'vocab') {
      // 词语运用空号已在短文中（31. ______），不逐题印裸题号
      return startNo + questions.length;
    }
    if (type === 'dialogue' || isSharedBank(questions)) {
      var bank = questions.length ? normalizeOptions(questions[0]) : [];
      bank.forEach(function (op) {
        visitor.para(op, { size: 'body', line: 'body', before: 0,
          after: 20, indent: 420 });
      });
      if (type !== 'dialogue') {
        questions.forEach(function (q, i) {
          if (!isBlankStem(q.stem) && String(q.stem || '').trim()) {
            visitor.para((startNo + i) + '. ' + q.stem,
              { size: 'body', line: 'body', before: 30, after: 10 });
          }
        });
      }
      return startNo + questions.length;
    }
    questions.forEach(function (q, i) {
      var opts = normalizeOptions(q);
      var prefix = opts.length ? '（    ）' + (startNo + i) + '. '
        : (startNo + i) + '. ';
      var stem = isBlankStem(q.stem) ? '' : String(q.stem || '');
      visitor.para(prefix + stem,
        { size: 'body', line: 'body', before: 30, after: 10 });
      if (opts.length === 4) {
        var w2 = Math.floor(TEMPLATE.colWidths[0] / 2);
        visitor.table([[opts[0], opts[1]], [opts[2], opts[3]]],
          [w2, TEMPLATE.colWidths[0] - w2]);
      } else if (opts.length) {
        opts.forEach(function (op) {
          visitor.para(op, { size: 'body', line: 'body', before: 0,
            after: 20, indent: 420 });
        });
      } else if (type === 'task') {
        visitor.answerLine();
      }
    });
    return startNo + questions.length;
  }
  (paper.sections || []).forEach(function (sec) {
    var type = inferSectionType(sec);
    visitor.para(sectionTitle(sec), { size: 'section', line: 'body',
      before: 100, after: 30, bold: true });
    var instructionPrinted = false;
    function walkInstruction(qCount) {
      if (instructionPrinted) return;
      if (isPassageText(sec.instruction)) {
        walkPassageText(sec.instruction, no, qCount, type);
        instructionPrinted = true;
      } else if (o.showDirections) {
        var direction = sec.instruction || TYPE_DIRECTION[type];
        if (direction) {
          visitor.para(direction, { size: 'body', line: 'body',
            before: 0, after: 40 });
          instructionPrinted = true;
        }
      }
    }
    if (sec.passages && sec.passages.length) {
      walkInstruction(sec.passages.reduce(function (s2, p2) {
        return s2 + (p2.questions || []).length;
      }, 0));
      sec.passages.forEach(function (p) {
        var qs = p.questions || [];
        var label = p.label || p.title || '';
        var m = /^([A-D])篇?$/.exec(String(label).trim());
        if (m) {
          visitor.para(m[1], { size: TEMPLATE.sizeMeta, line: 'body',
            before: 60, after: 20, bold: true });
        } else if (label) {
          visitor.para(label, { size: TEMPLATE.sizeMeta, line: 'body',
            before: 60, after: 20, bold: true });
        }
        if (p.text) walkPassageText(p.text, no, qs.length, type);
        no = walkQuestions(qs, no, type);
      });
    }
    if (sec.questions && sec.questions.length) {
      walkInstruction(sec.questions.length);
      no = walkQuestions(sec.questions, no, type);
    }
  });
}
/** 最终渲染文本总字数（卷头/标题/instruction/题干/选项/选项库只计一次）。 */
function paperChars(paper, renderOpts) {
  var n = 0;
  walkRendered(paper, renderOpts, {
    para: function (text) { n += String(text).length; },
    table: function (rows) {
      rows.forEach(function (row) {
        row.forEach(function (cell) { n += String(cell).length; });
      });
    },
    answerLine: function () {}
  });
  return n;
}
// 字宽近似（em）: Times New Roman 英文 + SimSun 中文（全角 1em）
function charEm(ch) {
  var c = ch.charCodeAt(0);
  if (c === 0x20 || c === 0xA0) return 0.25;
  if (c >= 0x1100) return 1; // CJK/全角标点/全角低线
  if (c >= 0x41 && c <= 0x5A) return ch === 'I' ? 0.33 : (ch === 'M' || ch === 'W') ? 0.89 : 0.67;
  if (c >= 0x61 && c <= 0x7A) {
    if ('ijl'.indexOf(ch) >= 0) return 0.28;
    if ('ftr'.indexOf(ch) >= 0) return 0.36;
    if (ch === 'm' || ch === 'w') return 0.78;
    return 0.5;
  }
  if (c >= 0x30 && c <= 0x39) return 0.5;
  if (".,;:!?'".indexOf(ch) >= 0) return 0.28;
  if ('()[]{}'.indexOf(ch) >= 0) return 0.33;
  if (ch === '-') return 0.33;
  if (ch === '_') return 0.5;
  if (ch === '/') return 0.28;
  if (ch === '"') return 0.35;
  return 0.5;
}
function textEm(text) {
  // __12__ 渲染为带下划线「  12  」；____ 渲染为 8 个不换行空格
  var s = String(text == null ? '' : text)
    .replace(/__(\d+)__/g, '  $1  ')
    .replace(/_{3,}/g, '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0');
  var w = 0;
  for (var i = 0; i < s.length; i++) w += charEm(s[i]);
  return w;
}
/** 贪心折行估算行数（英文按词、CJK 逐字可断）。 */
function wrapLines(text, widthPt, fontPt, firstWidthPt, bold) {
  var s = String(text == null ? '' : text)
    .replace(/__(\d+)__/g, '  $1  ')
    .replace(/_{3,}/g, '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0');
  var factor = bold ? 1.02 : 1;
  var cap = Math.max(4, widthPt / fontPt / factor);
  var firstCap = Math.max(4, (firstWidthPt == null ? widthPt : firstWidthPt) / fontPt / factor);
  // 切 token: 英文词 / 空格 / 单个 CJK 或标点
  var tokens = [], cur = '';
  function flush() { if (cur) { tokens.push(cur); cur = ''; } }
  for (var i = 0; i < s.length; i++) {
    var ch = s[i], c = ch.charCodeAt(0);
    if (ch === ' ' || ch === '\u00A0') { flush(); tokens.push(' '); }
    else if (c >= 0x1100) { flush(); tokens.push(ch); }
    else cur += ch;
  }
  flush();
  var lines = 1, used = 0, lineCap = firstCap;
  tokens.forEach(function (tok) {
    var w = 0;
    for (var j = 0; j < tok.length; j++) w += charEm(tok[j]);
    if (tok === ' ') {
      if (used === 0) return;
      if (used + w > lineCap) { lines++; used = 0; lineCap = cap; return; }
      used += w; return;
    }
    if (used > 0 && used + w > lineCap) { lines++; used = 0; lineCap = cap; }
    while (w > lineCap - used) { // 超长词硬断
      w -= (lineCap - used); lines++; used = 0; lineCap = cap;
    }
    used += w;
  });
  return lines;
}
function lineHeightPt(line, fontPt) {
  // w:line auto: 240=单倍行距；LibreOffice/Word 单倍约 1.22em
  return (line / 240) * 1.22 * fontPt;
}
/** 按给定档位估算学生版正文总高 pt（4 栏预算 = COL_HEIGHT_PT*4）。 */
function estimateHeightPt(paper, fit, renderOpts) {
  var total = 0;
  function paraHeight(text, style) {
    var fontPt = (style.size === 'body' ? fit.sizeBody
      : style.size === 'section' ? fit.sizeBody + 4 : style.size) / 2;
    var line = style.line === 'body' ? fit.lineBody
      : style.line === 'table' ? fit.lineTable : style.line;
    var widthPt = COL_WIDTH_PT - (style.indent || 0) / 20;
    var firstWidthPt = widthPt - (style.firstIndent || 0) / 20 -
      (style.prefixPt || 0);
    var lines = wrapLines(text, widthPt, fontPt, firstWidthPt, style.bold);
    var h = lines * lineHeightPt(line, fontPt) +
      ((style.before || 0) + (style.after || 0)) / 20;
    return Math.max(h, (style.minHeightPt || 0) +
      ((style.before || 0) + (style.after || 0)) / 20);
  }
  walkRendered(paper, renderOpts, {
    para: function (text, style) { total += paraHeight(text, style); },
    table: function (rows, widths) {
      rows.forEach(function (row) {
        var rowH = 0;
        row.forEach(function (cell, ci) {
          var fontPt = fit.sizeBody / 2;
          var cellWidthPt = widths[ci] / 20 - 4; // 单元格左右边距各 40 twips
          var lines = wrapLines(cell, cellWidthPt, fontPt, cellWidthPt, false);
          var h = lines * lineHeightPt(fit.lineTable, fontPt) + 10 / 20;
          if (h > rowH) rowH = h;
        });
        total += rowH;
      });
    },
    answerLine: function () {
      total += (140 + 60) / 20 + lineHeightPt(fit.lineBody, fit.sizeBody / 2);
    }
  });
  return total;
}
function chooseFit(paper, override, renderOpts) {
  var chars = paperChars(paper, renderOpts);
  var budget = COL_HEIGHT_PT * 4 * FIT_SAFETY; // 正好 2 页 = 4 栏
  var tier = FIT_TIERS.length - 1, fit = null;
  for (var i = 0; i < FIT_TIERS.length; i++) {
    var t = FIT_TIERS[i];
    var h = estimateHeightPt(paper, t, renderOpts);
    if (h <= budget) { tier = i; fit = t; break; }
    if (i === FIT_TIERS.length - 1) fit = t;
  }
  var out = { sizeBody: fit.sizeBody, lineBody: fit.lineBody,
    lineTable: fit.lineTable, chars: chars, tier: tier,
    estHeightPt: Math.round(estimateHeightPt(paper, fit, renderOpts)),
    estColumns: Math.round(estimateHeightPt(paper, fit, renderOpts) /
      COL_HEIGHT_PT * 100) / 100 };
  if (override) {
    if (override.sizeBody) out.sizeBody = override.sizeBody;
    if (override.lineBody) out.lineBody = override.lineBody;
    if (override.lineTable) out.lineTable = override.lineTable;
    out.estHeightPt = Math.round(estimateHeightPt(paper, out, renderOpts));
    out.estColumns = Math.round(out.estHeightPt / COL_HEIGHT_PT * 100) / 100;
  }
  return out;
}

// ---------- 基础工具 ----------
function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 手写 UTF-8 编码（不依赖 TextEncoder，兼容小程序）。 */
function utf8Encode(str) {
  var bytes = [];
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
    } else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < str.length) {
      var next = str.charCodeAt(i + 1);
      if (next >= 0xDC00 && next <= 0xDFFF) {
        var cp = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00);
        bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
          0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
        i++;
      } else {
        bytes.push(0xEF, 0xBF, 0xBD); // 孤立代理 -> U+FFFD
      }
    } else {
      bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
    }
  }
  return new Uint8Array(bytes);
}

var CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c >>> 0;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/**
 * 最小 zip 打包（store 存储模式，不压缩）。
 * files: [{ name, data: Uint8Array }] -> Uint8Array
 * docx 是 zip 容器，store 模式 Word/WPS/LibreOffice 均可正常打开；
 * 文件体积约等于 XML 原文（样卷几十 KB），可接受。
 */
function zipStore(files) {
  var chunks = [], central = [], offset = 0;
  // 固定 DOS 时间 2024-01-01 00:00:00，保证输出可复现
  var dosTime = 0, dosDate = ((2024 - 1980) << 9) | (1 << 5) | 1;
  function u16(v) { return [v & 0xFF, (v >>> 8) & 0xFF]; }
  function u32(v) { return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }
  files.forEach(function (f) {
    var nameBytes = utf8Encode(f.name);
    var crc = crc32(f.data);
    var local = [].concat(
      u32(0x04034B50), u16(20), u16(0x0800), u16(0), // 签名/版本/UTF-8标志/方法store
      u16(dosTime), u16(dosDate), u32(crc),
      u32(f.data.length), u32(f.data.length),
      u16(nameBytes.length), u16(0));
    chunks.push(new Uint8Array(local), nameBytes, f.data);
    var cen = [].concat(
      u32(0x02014B50), u16(20), u16(20), u16(0x0800), u16(0),
      u16(dosTime), u16(dosDate), u32(crc),
      u32(f.data.length), u32(f.data.length),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0),
      u32(0), u32(offset));
    central.push(new Uint8Array(cen), nameBytes);
    offset += local.length + nameBytes.length + f.data.length;
  });
  var centralSize = central.reduce(function (s, c) { return s + c.length; }, 0);
  var end = new Uint8Array([].concat(
    u32(0x06054B50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(centralSize), u32(offset), u16(0)));
  var all = chunks.concat(central, [end]);
  var total = all.reduce(function (s, c) { return s + c.length; }, 0);
  var out = new Uint8Array(total), pos = 0;
  all.forEach(function (c) { out.set(c, pos); pos += c.length; });
  return out;
}

// ---------- document.xml 生成 ----------
function rPr(opts) {
  var o = opts || {};
  var size = o.size || FIT.sizeBody;
  return '<w:rPr>' +
    '<w:rFonts w:ascii="' + TEMPLATE.fontAscii + '" w:hAnsi="' + TEMPLATE.fontAscii +
    '" w:eastAsia="' + TEMPLATE.fontEastAsia + '" w:cs="' + TEMPLATE.fontAscii + '"/>' +
    (o.bold ? '<w:b/><w:bCs/>' : '') +
    (o.underline ? '<w:u w:val="single"/>' : '') +
    '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr>';
}
function run(text, opts) {
  if (text == null || text === '') return '';
  return '<w:r>' + rPr(opts) + '<w:t xml:space="preserve">' + escXml(text) + '</w:t></w:r>';
}
/**
 * 把带空号的文本拆成 runs：__12__ 保留为带下划线的空号标记，
 * ____（3 个以上下划线）渲染为下划线空格，其余原样。
 */
function textRuns(text, opts) {
  var s = String(text == null ? '' : text);
  var parts = s.split(/(__\d+__|_{3,})/g);
  return parts.map(function (p) {
    if (/^__\d+__$/.test(p)) {
      var o = Object.assign({}, opts, { underline: true });
      return run('  ' + p.slice(2, -2) + '  ', o);
    }
    if (/^_{3,}$/.test(p)) {
      var o2 = Object.assign({}, opts, { underline: true });
      return run('\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0', o2);
    }
    return run(p, opts);
  }).join('');
}
function para(runsXml, opts) {
  var o = opts || {};
  // pPr 子元素按 OOXML schema 顺序: keepNext, pBdr, spacing, ind, jc, sectPr
  var pPr = '<w:pPr>';
  if (o.tabs) pPr += '<w:tabs>' + o.tabs.map(function (tb) {
    return '<w:tab w:val="' + (tb.val || 'right') + '" w:leader="' + (tb.leader || 'none') +
      '" w:pos="' + tb.pos + '"/>';
  }).join('') + '</w:tabs>';
  if (o.keepNext) pPr += '<w:keepNext/>';
  if (o.bottomBorder) {
    var bb = o.bottomBorder === true ? {} : o.bottomBorder;
    pPr += '<w:pBdr><w:bottom w:val="single" w:sz="' + (bb.sz || 12) +
      '" w:space="' + (bb.space != null ? bb.space : 4) +
      '" w:color="' + (bb.color || 'auto') + '"/></w:pBdr>';
  }
  var before = o.before != null ? o.before : 0;
  var after = o.after != null ? o.after : 40;
  var line = o.line || FIT.lineBody;
  pPr += '<w:spacing w:before="' + before + '" w:after="' + after +
    '" w:line="' + line + '" w:lineRule="auto"/>';
  if (o.firstLineIndent || o.leftIndent) {
    pPr += '<w:ind' +
      (o.leftIndent ? ' w:left="' + o.leftIndent + '"' : '') +
      (o.hanging ? ' w:hanging="' + o.hanging + '"' : '') +
      (o.firstLineIndent ? ' w:firstLine="' + o.firstLineIndent + '"' : '') + '/>';
  }
  if (o.align) pPr += '<w:jc w:val="' + o.align + '"/>';
  if (o.sectPr) pPr += o.sectPr; // 本段结束处分节（卷头单栏节用）
  pPr += '</w:pPr>';
  return '<w:p>' + pPr + runsXml + '</w:p>';
}

/** 节属性。注意 w:type 描述「本节如何开始」: 正文两栏节写 continuous
 *  表示紧接卷头单栏节同页开始；写到卷头节里 Word/LibreOffice 都会分页。 */
function sectPrXml(twoCol, continuous) {
  var xml = '<w:sectPr>';
  if (continuous) xml += '<w:type w:val="continuous"/>';
  xml += '<w:pgSz w:w="' + TEMPLATE.pageW + '" w:h="' + TEMPLATE.pageH +
    '" w:orient="' + TEMPLATE.orient + '"/>' +
    '<w:pgMar w:top="' + TEMPLATE.margin + '" w:right="' + TEMPLATE.margin +
    '" w:bottom="' + TEMPLATE.margin + '" w:left="' + TEMPLATE.margin +
    '" w:header="' + TEMPLATE.headerDist + '" w:footer="' + TEMPLATE.footerDist +
    '" w:gutter="0"/>';
  if (twoCol) {
    xml += '<w:cols w:num="2" w:space="' + TEMPLATE.colSpace + '" w:sep="1">' +
      '<w:col w:w="' + TEMPLATE.colWidths[0] + '" w:space="' + TEMPLATE.colSpace + '"/>' +
      '<w:col w:w="' + TEMPLATE.colWidths[1] + '"/>' +
      '</w:cols>';
  } else {
    xml += '<w:cols w:num="1" w:space="0"/>';
  }
  // 不写 docGrid: 避免 Word 按网格吸附行距、与正文行距打架
  return xml + '</w:sectPr>';
}
function textPara(text, opts) {
  var o = opts || {};
  return para(textRuns(text, o), o);
}

function normalizeOptions(q) {
  return (q.options || []).map(function (op, i) {
    if (typeof op === 'string') return op;
    return (op.label || 'ABCDEFG'[i]) + '. ' + (op.text || '');
  });
}
function isBlankStem(stem) { return /^第\s*\d+\s*空$/.test(String(stem || '').trim()); }

/** 无边框表格：rows 为单元格文本二维数组，widths 为列宽（twips）。 */
function optionTable(rows, widths, firstColBold) {
  var total = widths.reduce(function (s, w) { return s + w; }, 0);
  var borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(function (b) { return '<w:' + b + ' w:val="nil" w:sz="0" w:space="0" w:color="auto"/>'; }).join('');
  var xml = '<w:tbl><w:tblPr><w:tblW w:w="' + total + '" w:type="dxa"/>' +
    '<w:tblBorders>' + borders + '</w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblInd w:w="-80" w:type="dxa"/>' +
    '<w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/>' +
    '<w:top w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr>';
  xml += '<w:tblGrid>' + widths.map(function (w) {
    return '<w:gridCol w:w="' + w + '"/>';
  }).join('') + '</w:tblGrid>';
  rows.forEach(function (row) {
    xml += '<w:tr>';
    row.forEach(function (cell, ci) {
      xml += '<w:tc><w:tcPr><w:tcW w:w="' + widths[ci] + '" w:type="dxa"/></w:tcPr>' +
        para(textRuns(cell, { bold: !!(firstColBold && ci === 0) }),
          { after: 10, line: FIT.lineTable }) + '</w:tc>';
    });
    xml += '</w:tr>';
  });
  return xml + '</w:tbl>';
}

/** 完形：整组题目一张表，每行 （    ）题号 + A/B/C/D 四列选项。 */
function clozeTable(questions, startNo) {
  var colW = TEMPLATE.colWidths[0];
  var noW = 1150;
  var optW = Math.floor((colW - noW) / 4);
  var widths = [noW, optW, optW, optW, colW - noW - optW * 3];
  var rows = questions.map(function (q, i) {
    var opts = normalizeOptions(q);
    while (opts.length < 4) opts.push('');
    return ['（    ）' + (startNo + i) + '.'].concat(opts.slice(0, 4));
  });
  return optionTable(rows, widths, false);
}

/** 普通选择题选项：短选项四列一行，中等两列两行，长选项逐行。 */
function choiceOptions(q) {
  var opts = normalizeOptions(q);
  if (!opts.length) return '';
  var colW = TEMPLATE.colWidths[0];
  // 模板: 阅读选项 A-D 两列（A B / C D），长选项在单元格内换行
  if (opts.length === 4) {
    var w2 = Math.floor(colW / 2);
    return optionTable([[opts[0], opts[1]], [opts[2], opts[3]]], [w2, colW - w2], false);
  }
  return opts.map(function (op) {
    return textPara(op, { leftIndent: 420, after: 20 });
  }).join('');
}

/** 篇章文本段落；空号 __n__ 按全局题号重编号（startNo 为本篇第一题题号）。 */
function passageParas(text, startNo, questionCount, type) {
  // 补全对话: 空号在句末「46. ______」式（全角低线，行末不被裁掉）；
  // 完形等: 下划线内数字 __46__。与估算共用 renderedPassageText。
  var renumbered = renderedPassageText(text, startNo, questionCount, type);
  return renumbered.split(/\n+/).filter(function (p) { return p.trim() !== ''; })
    .map(function (p) {
      var t = p.trim();
      if (type === 'dialogue' && t.indexOf('\u0001') >= 0) {
        var parts = t.split('\u0001');
        return para(run(parts[0], {}) + '<w:r><w:tab/></w:r>' +
          (parts[1] ? run(parts[1].trim(), {}) : ''),
          { firstLineIndent: 420, after: 20, tabs: [{ pos: 9386, leader: 'underscore' }] });
      }
      return textPara(t, { firstLineIndent: 420, after: 20, align: 'both' });
    }).join('');
}

function questionPara(q, no, keepWithNext) {
  var hasOptions = q.options && q.options.length;
  var prefix = hasOptions ? '（    ）' + no + '. ' : no + '. ';
  var stem = isBlankStem(q.stem) ? '' : String(q.stem || '');
  // keepNext 只在后面跟着选项/答题线时开；无选项题全开会连成一串，
  // 整组被推到下一栏/页，留大片空白（词语运用曾因此整组跳页）
  return para(run(prefix, {}) + textRuns(stem, {}),
    { before: 30, after: 10, keepNext: !!keepWithNext });
}

/**
 * 渲染一组题目（同一篇章或同一大题的平铺题），返回 { xml, nextNo }。
 * answers 收集 { no, answer, explanation } 供教师版附后。
 */
function renderQuestions(questions, startNo, type, answers) {
  var xml = '', no = startNo;
  questions.forEach(function (q) {
    if (q.answer != null) {
      answers.push({ no: no, answer: q.answer, explanation: q.explanation || '' });
    }
    no++;
  });
  no = startNo;
  if (type === 'cloze') {
    // 完形题干是“第X空”，不重复打印；整组选项表格排版
    xml += clozeTable(questions, startNo);
    no = startNo + questions.length;
    return { xml: xml, nextNo: no };
  }
  if (type === 'vocab') {
    // 词语运用：空号在短文中，不逐题重复打印（曾印出32.-45.裸题号占栏）
    no = startNo + questions.length;
    return { xml: xml, nextNo: no };
  }
  if (type === 'dialogue' || isSharedBank(questions)) {
    // 补全对话：选项方框只印一次，空号已在对话原文中，不再逐题重复打印。
    // type 缺失/误标但多题共用同一套 >4 选项时同样只印一次选项库，
    // 非空题干随后逐题印（与 walkRendered 估算一致）。
    var bank = questions.length ? normalizeOptions(questions[0]) : [];
    bank.forEach(function (op) {
      xml += textPara(op, { leftIndent: 420, after: 20 });
    });
    if (type !== 'dialogue') {
      questions.forEach(function (q, i) {
        if (!isBlankStem(q.stem) && String(q.stem || '').trim()) {
          xml += questionPara(q, startNo + i, false);
        }
      });
    }
    no = startNo + questions.length;
    return { xml: xml, nextNo: no };
  }
  questions.forEach(function (q) {
    xml += questionPara(q, no, (q.options && q.options.length) || type === 'task');
    if (q.options && q.options.length) {
      xml += choiceOptions(q);
    } else if (type === 'task') {
      // 答题横线：段落下边框，整栏宽（下划线空格在两栏里会缩成短横）
      xml += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>' +
        '<w:spacing w:before="100" w:after="160" w:line="' + FIT.lineBody + '" w:lineRule="auto"/>' +
        '<w:ind w:left="420"/></w:pPr></w:p>';
    }
    no++;
  });
  return { xml: xml, nextNo: no };
}

function fmtNum(n) {
  var r = Math.round(n * 10) / 10;
  return (r % 1 === 0) ? String(r) : String(r);
}
/** 模板格式: 「一、完形填空(共10题，每小题1分，计10分)」半角括号紧凑。
 *  分值不均一时省略每小题分: 「四、词语运用(共15题，计15分)」。 */
function compactTitle(label, count, per, total) {
  if (!count) return label;
  var s = label + '(共' + count + '题';
  if (per) s += '，每小题' + fmtNum(per) + '分';
  if (total) s += '，计' + fmtNum(total) + '分';
  return s + ')';
}
function sectionTitle(sec) {
  var label = TYPE_LABEL[inferSectionType(sec)];
  var qs = [];
  (sec.passages || []).forEach(function (p) { qs = qs.concat(p.questions || []); });
  qs = qs.concat(sec.questions || []);
  if (label && qs.length && (!sec.title || sec.title.indexOf(label) === 0)) {
    // 已知题型且标题是自动生成的（新旧格式都算）: 按实际题数/分值重生成
    var total = qs.reduce(function (s, q) { return s + (q.score || 0); }, 0);
    var per = qs[0].score;
    var uniform = per && qs.every(function (q) { return q.score === per; });
    return compactTitle(label, qs.length, uniform ? per : 0, total);
  }
  if (sec.title) {
    // 旧结构标题归一: 「一、完形填空（共10小题，每小题1分）」-> 半角紧凑并补计分
    var m = /^(.+?)（共(\d+)小题(?:，每小题([\d.]+)分)?(?:，满分([\d.]+)分)?）$/
      .exec(String(sec.title).trim());
    if (m) {
      var count = parseInt(m[2], 10);
      var per2 = m[3] ? parseFloat(m[3]) : 0;
      var total2 = m[4] ? parseFloat(m[4]) : (per2 ? count * per2 : 0);
      return compactTitle(m[1], count, per2, total2);
    }
    return sec.title; // 自定义标题原样保留
  }
  return label || '题目';
}
/** instruction 是篇章文本（要印）还是纯指令行（默认不印）。 */
function isPassageText(s) {
  return !!s && (s.length > 120 || /__\d+__/.test(s));
}

// ---------- 校徽图片（左上槽位，真嵌入 docx） ----------
var EMBLEM_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' };
/** 手写 base64 解码（不依赖 Buffer/atob，兼容小程序）。 */
function base64Decode(str) {
  var clean = String(str).replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  var table = {};
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (var i = 0; i < chars.length; i++) table[chars[i]] = i;
  var bytes = [], buf = 0, bits = 0;
  for (var j = 0; j < clean.length; j++) {
    var ch = clean[j];
    if (ch === '=') break;
    if (!(ch in table)) throw new TypeError('emblem.data: base64 字符串不合法');
    buf = (buf << 6) | table[ch]; bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buf >>> bits) & 0xFF); }
  }
  return new Uint8Array(bytes);
}
/** 从文件头读图片像素尺寸（PNG/GIF/JPEG），读不出返回 null。 */
function imageSize(data, ext) {
  function be16(o) { return (data[o] << 8) | data[o + 1]; }
  function be32(o) { return ((data[o] << 24) | (data[o + 1] << 16) | (data[o + 2] << 8) | data[o + 3]) >>> 0; }
  try {
    if (ext === 'png' && data.length > 24) return { w: be32(16), h: be32(20) };
    if (ext === 'gif' && data.length > 10) {
      return { w: data[6] | (data[7] << 8), h: data[8] | (data[9] << 8) };
    }
    if ((ext === 'jpg' || ext === 'jpeg') && data.length > 4) {
      var o = 2;
      while (o + 9 < data.length) {
        if (data[o] !== 0xFF) break;
        var marker = data[o + 1];
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
          return { w: be16(o + 7), h: be16(o + 5) };
        }
        o += 2 + be16(o + 2);
      }
    }
  } catch (e) { /* 落到 null */ }
  return null;
}
/**
 * 归一校徽入参 -> { data, ext, contentType, widthPt, heightPt } 或 null（无图）。
 * emblem: { data: Uint8Array|ArrayBuffer|base64字符串, ext, widthPt?, heightPt? }
 */
function normalizeEmblem(emblem) {
  if (!emblem) return null;
  var ext = String(emblem.ext || '').toLowerCase().replace(/^\./, '');
  if (!EMBLEM_TYPES[ext]) {
    throw new TypeError('emblem.ext 只支持 png/jpg/jpeg/gif，收到: ' + emblem.ext);
  }
  var data = emblem.data;
  if (typeof data === 'string') data = base64Decode(data);
  else if (data instanceof ArrayBuffer) data = new Uint8Array(data);
  if (!data || typeof data.length !== 'number' || !data.length) {
    throw new TypeError('emblem.data 不能为空（Uint8Array 或 base64 字符串）');
  }
  data = (data instanceof Uint8Array) ? data : new Uint8Array(data);
  var widthPt = emblem.widthPt || 52; // 圆徽与卷名同行，约 1.06cm；可传参调整
  var heightPt = emblem.heightPt || 0;
  if (!heightPt) {
    var dim = imageSize(data, ext);
    heightPt = (dim && dim.w > 0) ? widthPt * dim.h / dim.w : widthPt;
  }
  // crop: {left,top,right,bottom} 百分比（0-100），横幅校徽图裁圆形徽部分用；
  // 裁后宽高比按裁剪区修正（未显式给 heightPt 时）
  var crop = null;
  if (emblem.crop) {
    crop = { left: +emblem.crop.left || 0, top: +emblem.crop.top || 0,
      right: +emblem.crop.right || 0, bottom: +emblem.crop.bottom || 0 };
    var dim2 = imageSize(data, ext);
    if (dim2 && !emblem.heightPt) {
      var cw = dim2.w * (100 - crop.left - crop.right) / 100;
      var ch = dim2.h * (100 - crop.top - crop.bottom) / 100;
      if (cw > 0) heightPt = widthPt * ch / cw;
    }
  }
  return { data: data, ext: ext, contentType: EMBLEM_TYPES[ext], crop: crop,
    widthPt: widthPt, heightPt: Math.round(heightPt * 10) / 10 };
}
/** 校徽 drawing: 内联在卷头第一行行首（圆徽+卷名+命制人同行），rId2 指向 media。
 *  crop 时写 a:srcRect（单位千分之一百分比），只显示裁剪区（圆形徽）。 */
function emblemRunXml(emb) {
  var cx = Math.round(emb.widthPt * 12700), cy = Math.round(emb.heightPt * 12700);
  var srcRect = '';
  if (emb.crop) {
    srcRect = '<a:srcRect l="' + Math.round(emb.crop.left * 1000) +
      '" t="' + Math.round(emb.crop.top * 1000) +
      '" r="' + Math.round(emb.crop.right * 1000) +
      '" b="' + Math.round(emb.crop.bottom * 1000) + '"/>';
  }
  return '<w:r><w:drawing>' +
    '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="paragraph"><wp:posOffset>-63500</wp:posOffset></wp:positionV>' +
    '<wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>' +
    '<wp:docPr id="1" name="School emblem"/>' +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="emblem.' + emb.ext + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId2"/>' + srcRect +
    '<a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
}

/** 考查范围归一为模板格式: 去「初二上/下」等前缀、去空格，如 Unit5-U6A。 */
function normalizeScope(scope) {
  return String(scope || '')
    .replace(/^(初二|八年级|grade\s*8)[上下册]?\s*/i, '')
    .replace(/\s+/g, '');
}

function buildDocumentXml(paper, options) {
  var o = options || {};
  var withAnswers = !!o.withAnswers;
  if (!paper || !Array.isArray(paper.sections) || !paper.sections.length) {
    throw new TypeError('buildPaperDocx: paper.sections 不能为空');
  }
  FIT = chooseFit(paper, o.fit, o);
  var body = '';
  // 卷头（v3 贴模板）: 只在左栏内两行——第一行圆徽+卷名+命制人，
  // 第二行考查范围+使用时间+审核人，横线只在左栏卷头下（段落下边框
  // 天然只到栏宽）。全篇一个两栏节，不再全宽居中。无校徽图时不伪造。
  var emblem = normalizeEmblem(o.emblem || paper.emblem);
  var titleRuns = (emblem ? emblemRunXml(emblem) : '') +
    run(paper.title || '初二英语限时训练', { bold: true, size: TEMPLATE.sizeTitle }) +
    '<w:r><w:tab/></w:r>' +
    run('命制人：' + (paper.maker || ''),
      { bold: true, size: TEMPLATE.sizeMeta });
  body += para(titleRuns, { before: 120, after: 40, line: 300, leftIndent: 2700,
    tabs: [{ pos: 6200, val: 'left' }] });
  var metaRuns =
    run('考查范围：' + (normalizeScope(paper.scope) || ''), { bold: true, size: 28 }) +
    '<w:r><w:tab/></w:r>' +
    run('使用时间：' + (paper.timeLimitMin || 40) + 'mins', { bold: true, size: 28 }) +
    '<w:r><w:tab/></w:r>' +
    run('审核人：' + (paper.reviewer || ''), { bold: true, size: TEMPLATE.sizeMeta });
  body += para(metaRuns, { after: 60, line: 300, leftIndent: 2500,
    tabs: [{ pos: 5600, val: 'left' }, { pos: 7800, val: 'left' }],
    bottomBorder: { sz: 18, space: 8 } });
  if (paper.showStudentInfo) {
    body += para(run('班级：' + (paper.className || '________') +
      '    姓名：____________    得分：____________',
      { bold: true, size: TEMPLATE.sizeMeta }),
      { after: 80, line: 300 });
  }

  var answers = []; // { sectionTitle, items: [] }
  var no = 1;
  paper.sections.forEach(function (sec) {
    var secType = inferSectionType(sec);
    var title = sectionTitle(sec);
    body += para(run(title, { bold: true, size: FIT.sizeBody + 4 }),
      { before: 100, after: 30, keepNext: true });
    var secAnswers = { sectionTitle: title, items: [] };
    answers.push(secAnswers);

    var instructionPrinted = false;
    if (sec.passages && sec.passages.length) {
      // 模板无题型指令行: 默认不印（options.showDirections=true 才印）；
      // 但 instruction 若塞的是篇章文本，照常打印不丢内容
      if (isPassageText(sec.instruction)) {
        body += passageParas(sec.instruction, no,
          sec.passages.reduce(function (s2, p2) { return s2 + (p2.questions || []).length; }, 0), secType);
        instructionPrinted = true;
      } else if (o.showDirections) {
        var direction = sec.instruction || TYPE_DIRECTION[secType];
        if (direction) { body += textPara(direction, { after: 40 }); instructionPrinted = true; }
      }
      sec.passages.forEach(function (p) {
        var qs = p.questions || [];
        var label = p.label || p.title || '';
        var m = /^([A-D])篇?$/.exec(String(label).trim());
        if (m) {
          // 模板: 阅读篇目标题 A/B/C/D 居中加粗
          body += para(run(m[1], { bold: true, size: TEMPLATE.sizeMeta }),
            { align: 'center', before: 60, after: 20, keepNext: true });
        } else if (label) {
          body += para(run(label, { bold: true, size: TEMPLATE.sizeMeta }),
            { before: 60, after: 20, keepNext: true });
        }
        if (p.text) body += passageParas(p.text, no, qs.length, secType);
        var r = renderQuestions(qs, no, secType, secAnswers.items);
        body += r.xml;
        no = r.nextNo;
      });
    }
    if (sec.questions && sec.questions.length) {
      // 兼容旧结构：instruction 可能是方向说明（默认不印），也可能是篇章文本（照印）；
      // passages 分支已印过同一 instruction 时不重复印（v4 防双印溢页）
      if (sec.instruction && !instructionPrinted) {
        if (isPassageText(sec.instruction)) {
          body += passageParas(sec.instruction, no, sec.questions.length, secType);
        } else if (o.showDirections) {
          body += textPara(sec.instruction, { after: 40 });
        }
      }
      var r2 = renderQuestions(sec.questions, no, secType, secAnswers.items);
      body += r2.xml;
      no = r2.nextNo;
    }
  });

  if (withAnswers) {
    body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    body += para(run('参考答案', { bold: true, size: TEMPLATE.sizeSection }),
      { align: 'center', after: 100 });
    // 先只列全部答案，再逐题详细解析（用户2026-12-27定稿）
    answers.forEach(function (sec) {
      if (!sec.items.length) return;
      body += para(run(sec.sectionTitle, { bold: true, size: TEMPLATE.sizeMeta }),
        { before: 120, after: 40, keepNext: true });
      body += textPara(sec.items.map(function (a) {
        return a.no + '. ' + a.answer;
      }).join('　　'), { after: 40 });
    });
    body += para(run('详细解析', { bold: true, size: TEMPLATE.sizeSection }),
      { align: 'center', before: 200, after: 100 });
    answers.forEach(function (sec) {
      if (!sec.items.length) return;
      body += para(run(sec.sectionTitle, { bold: true, size: TEMPLATE.sizeMeta }),
        { before: 120, after: 40, keepNext: true });
      sec.items.forEach(function (a) {
        body += textPara(a.no + '. ' + a.answer +
          (a.explanation ? '　' + a.explanation : ''), { after: 40 });
      });
    });
  }

  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<w:body>' + body + sectPrXml(true, false) + '</w:body></w:document>';
}

function buildStylesXml() {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' + rPr({}) + '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="40" w:line="' + FIT.lineBody +
    '" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '</w:styles>';
}

function contentTypesXml(emblem) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    (emblem ? '<Default Extension="' + emblem.ext + '" ContentType="' + emblem.contentType + '"/>' : '') +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '</Types>';
}
var ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  '</Relationships>';
function docRelsXml(emblem) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    (emblem ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/emblem.' + emblem.ext + '"/>' : '') +
    '</Relationships>';
}
function coreXml(title) {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<dc:title>' + escXml(title || '初二英语限时训练') + '</dc:title>' +
    '<dc:creator>TeachMate</dc:creator></cp:coreProperties>';
}

/**
 * 生成真 .docx，返回 Uint8Array。
 * options: { withAnswers: false 学生版 / true 教师版,
 *            emblem?: 校徽图（覆盖 paper.emblem）, showDirections?: 默认 false }
 */
function buildPaperDocx(paper, options) {
  var o = options || {};
  var emblem = normalizeEmblem(o.emblem || (paper && paper.emblem));
  var documentXml = buildDocumentXml(paper, o);
  var files = [
    { name: '[Content_Types].xml', data: utf8Encode(contentTypesXml(emblem)) },
    { name: '_rels/.rels', data: utf8Encode(ROOT_RELS) },
    { name: 'word/document.xml', data: utf8Encode(documentXml) },
    { name: 'word/styles.xml', data: utf8Encode(buildStylesXml()) },
    { name: 'word/_rels/document.xml.rels', data: utf8Encode(docRelsXml(emblem)) },
    { name: 'docProps/core.xml', data: utf8Encode(coreXml(paper && paper.title)) }
  ];
  if (emblem) files.push({ name: 'word/media/emblem.' + emblem.ext, data: emblem.data });
  return zipStore(files);
}

/**
 * 从题库 + 抽题结果组装 docx 版 paper（篇章与题目交错，阅读 A-D 分篇）。
 * bank: { meta, passages:[{id,type,title,text}], questions:[...] }（同 smart.js 约定）
 * picked: smart.recommend() 的返回值，或题目数组。
 * meta: { title, maker, scope, reviewer, timeLimitMin, className, showStudentInfo }
 */
function assembleDocxPaper(bank, picked, meta) {
  var m = meta || {};
  var passageOf = {};
  (bank.passages || []).forEach(function (p) { passageOf[p.id] = p; });
  var qs = (picked && picked.questions ? picked.questions : picked || []).slice();
  var sections = TYPE_ORDER.map(function (type) {
    var inType = qs.filter(function (q) { return q.type === type; });
    if (!inType.length) return null;
    var passages = [], seen = {}, loose = [];
    inType.forEach(function (q) {
      if (q.passageId && passageOf[q.passageId]) {
        if (!seen[q.passageId]) {
          seen[q.passageId] = { label: passageOf[q.passageId].title || '',
            text: passageOf[q.passageId].text || '', questions: [] };
          passages.push(seen[q.passageId]);
        }
        seen[q.passageId].questions.push(q);
      } else {
        loose.push(q);
      }
    });
    var sec = { type: type };
    if (passages.length) sec.passages = passages;
    if (loose.length) sec.questions = loose;
    sec.title = sectionTitle(sec);
    return sec;
  }).filter(Boolean);
  return {
    title: m.title || '初二英语限时训练',
    maker: m.maker || '', scope: m.scope || '',
    reviewer: m.reviewer || '', timeLimitMin: m.timeLimitMin || 40,
    className: m.className || '', showStudentInfo: !!m.showStudentInfo,
    emblem: m.emblem || null,
    sections: sections,
    questionCount: qs.length,
    fullScore: qs.reduce(function (s, q) { return s + (q.score || 0); }, 0)
  };
}

module.exports = {
  buildPaperDocx: buildPaperDocx,
  buildStudentDocx: function (paper) { return buildPaperDocx(paper, { withAnswers: false }); },
  buildTeacherDocx: function (paper) { return buildPaperDocx(paper, { withAnswers: true }); },
  assembleDocxPaper: assembleDocxPaper,
  buildDocumentXml: buildDocumentXml,
  normalizeEmblem: normalizeEmblem,
  normalizeScope: normalizeScope,
  chooseFit: chooseFit,
  paperChars: paperChars,
  estimateHeightPt: estimateHeightPt,
  inferSectionType: inferSectionType,
  FIT_TIERS: FIT_TIERS,
  sectionTitle: sectionTitle,
  zipStore: zipStore,
  crc32: crc32,
  utf8Encode: utf8Encode,
  TEMPLATE: TEMPLATE
};
