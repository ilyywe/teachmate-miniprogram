'use strict';
/**
 * paperPdf.js — 纯本地零依赖 PDF 生成（任务#44，可在微信小程序内运行）
 *
 * 与现行 docx（utils/docx.js + utils/paperDocx.js）一模一样的版式：
 *   B4 横版（20636×14570 twips = 1031.8×728.5pt）、页边距 720 twips、
 *   两栏（栏宽 9386/9385 twips、栏距 425 twips、带栏间分隔线）；
 *   卷头只在左栏两行：圆形校徽 + 初二英语限时训练 + 命制人 /
 *   考查范围 + 使用时间40mins + 审核人，横线只在左栏卷头下；
 *   题型标题半角紧凑「一、完形填空(共10题，每小题1分，计10分)」；
 *   完形选项五列排布（题号 + A/B/C/D）、阅读选项两列、阅读 A-D 居中加粗、
 *   任务型答题横线、词语运用/补全对话空号在篇章内；
 *   字号/行距档位与 docx 共用 FIT_TIERS 自动适配，学生版正好 2 页；
 *   教师版在学生版后另起页：先全部答案，再逐题详细解析。
 *
 * 中文用 PDF 标准 CJK 字体 STSong-Light / UniGB-UCS2-H（阅读器自带，
 * 不嵌入大字体文件）；英文 Times-Roman / Times-Bold，与 docx 的
 * Times New Roman + SimSun 对应。校徽 PNG 在本地解码后嵌入（真图，
 * 不是占位）。不联网、不引第三方库、不依赖 Buffer/TextEncoder。
 *
 * 用法（paper 结构同 paperDocx 入参，即 smartExam.composeSmart 结果）：
 *   const { buildPaperPdf } = require('./paperPdf.js');
 *   const student = buildPaperPdf(paper, { withAnswers: false, range: 'Unit5-U6A' });
 *   const teacher = buildPaperPdf(paper, { withAnswers: true, range: 'Unit5-U6A',
 *                                          maker: '张老师', reviewer: '李老师' });
 *   // 返回 Uint8Array；小程序 fs.writeFile({ data: student.buffer })
 * 也兼容 docx.js 的 paper 结构（sections[].passages/questions），
 * 此时 range/maker/reviewer 缺省取 paper.scope/maker/reviewer。
 */
var docx = require('./docx.js');
var paperDocx = require('./paperDocx.js');

var T = docx.TEMPLATE;
var PAGE_W = T.pageW / 20;          // 1031.8pt
var PAGE_H = T.pageH / 20;          // 728.5pt
var MARGIN = T.margin / 20;         // 36pt
var COL_W = T.colWidths[0] / 20;    // 469.3pt
var COL_SPACE = T.colSpace / 20;    // 21.25pt
var COL_H = PAGE_H - MARGIN * 2;    // 656.5pt
var TYPE_DIRECTION = {
  cloze: '阅读下面短文，从每小题所给的A、B、C、D四个选项中，选出可以填入空白处的最佳选项。',
  reading: '阅读下列短文，从每小题所给的A、B、C、D四个选项中，选出最佳选项。',
  task: '阅读下面短文，根据短文内容回答问题。',
  vocab: '根据句意，写出所缺单词的正确形式。',
  dialogue: '从方框中选出适当的选项补全对话。'
};
// 与 docx 共用档位；两端各留余量，保证学生版正好 2 页：
// 内容偏短时向上放宽（避免只占 1 页），超长时向下收紧（避免溢到第 3 页）。
var FIT_TIERS = [
  { sizeBody: 24, lineBody: 340, lineTable: 320 },
  { sizeBody: 24, lineBody: 320, lineTable: 300 }
].concat(docx.FIT_TIERS).concat([
  { sizeBody: 20, lineBody: 192, lineTable: 182 },
  { sizeBody: 19, lineBody: 196, lineTable: 186 },
  { sizeBody: 19, lineBody: 186, lineTable: 176 },
  { sizeBody: 18, lineBody: 190, lineTable: 180 },
  { sizeBody: 18, lineBody: 180, lineTable: 170 }
]);

// ---------- 字宽（em）：与 docx charEm 同口径，中文/全角 1em ----------
function charEm(ch) {
  var c = ch.charCodeAt(0);
  if (c === 0x20 || c === 0xA0) return 0.25;
  if (c > 0x7F) return 1; // STSong-Light 全角字宽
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
function textWidthPt(text, fontPt, bold) {
  var w = 0;
  for (var i = 0; i < text.length; i++) w += charEm(text[i]);
  return w * fontPt * (bold ? 1.02 : 1);
}
function lineHeightPt(line, fontPt) { return (line / 240) * 1.22 * fontPt; }

// ---------- 富文本 token：空号 __n__ / 长下划线带下划线渲染，同 docx ----------
function parseSpans(text, bold) {
  var s = String(text == null ? '' : text);
  var parts = s.split(/(__\d+__|_{3,})/g);
  var spans = [];
  parts.forEach(function (p) {
    if (!p) return;
    if (/^__\d+__$/.test(p)) spans.push({ text: '  ' + p.slice(2, -2) + '  ', underline: true, bold: !!bold });
    else if (/^_{3,}$/.test(p)) spans.push({ text: '          ', underline: true, bold: !!bold });
    else spans.push({ text: p, underline: false, bold: !!bold });
  });
  return spans;
}
/** spans -> token 列表（英文词/空格/单个全角字/下划线空整体），带样式。 */
function tokenize(spans) {
  var tokens = [];
  spans.forEach(function (sp) {
    if (sp.underline) { tokens.push({ text: sp.text, underline: true, bold: sp.bold, blank: true }); return; }
    var cur = '';
    function flush() { if (cur) { tokens.push({ text: cur, underline: false, bold: sp.bold }); cur = ''; } }
    for (var i = 0; i < sp.text.length; i++) {
      var ch = sp.text[i];
      if (ch === ' ' || ch === '\u00A0' || ch === '\t') { flush(); tokens.push({ text: ' ', space: true, bold: sp.bold }); }
      else if (ch.charCodeAt(0) > 0x7F) { flush(); tokens.push({ text: ch, bold: sp.bold }); }
      else cur += ch;
    }
    flush();
  });
  return tokens;
}
/** 贪心折行：返回行数组，每行是 token 数组（已去行首尾空格）。 */
function wrapSpans(spans, widthPt, fontPt, firstWidthPt) {
  var tokens = tokenize(spans);
  var lines = [], line = [], used = 0;
  var cap = widthPt, firstCap = (firstWidthPt == null ? widthPt : firstWidthPt);
  function capNow() { return lines.length === 0 ? firstCap : cap; }
  function pushLine() {
    while (line.length && line[line.length - 1].space) line.pop();
    lines.push(line); line = []; used = 0;
  }
  tokens.forEach(function (tok) {
    var w = textWidthPt(tok.text, fontPt, tok.bold);
    if (tok.space) {
      if (!line.length) return;
      if (used + w > capNow()) { pushLine(); return; }
      line.push(tok); used += w; return;
    }
    if (line.length && used + w > capNow()) pushLine();
    // 超长词硬断
    while (w > capNow() - used && tok.text.length > 1 && !tok.blank) {
      var room = capNow() - used, n = 0, acc = 0;
      while (n < tok.text.length) {
        var cw = textWidthPt(tok.text[n], fontPt, tok.bold);
        if (acc + cw > room && n > 0) break;
        acc += cw; n++;
      }
      line.push({ text: tok.text.slice(0, n), bold: tok.bold, underline: tok.underline });
      pushLine();
      tok = { text: tok.text.slice(n), bold: tok.bold, underline: tok.underline };
      w = textWidthPt(tok.text, fontPt, tok.bold);
    }
    line.push(tok); used += w;
  });
  if (line.length || !lines.length) pushLine();
  return lines;
}
function lineWidthPt(line, fontPt) {
  return line.reduce(function (s, t) { return s + textWidthPt(t.text, fontPt, t.bold); }, 0);
}

// ---------- 卷面块（镜像 docx buildDocumentXml 的打印逻辑） ----------
// block: {kind:'para'|'table'|'answerLine'|'header', ...}
// para: {spans, sizeHalf, line:'body'|'table'|数, before, after(twips),
//        indent, firstIndent(twips), align, keepNext, bold}
// table:{rows:[[cellText]], widthsTwips}
function normalizeOptions(q) {
  return (q.options || []).map(function (op, i) {
    if (typeof op === 'string') return op;
    return (op.label || 'ABCDEFG'[i]) + '. ' + (op.text || '');
  });
}
function isBlankStem(stem) { return /^第\s*\d+\s*空$/.test(String(stem || '').trim()); }
function isSharedBank(questions) {
  if (!questions || questions.length < 2) return false;
  var first = normalizeOptions(questions[0]);
  if (first.length <= 4) return false;
  var key = first.join('\u0001');
  return questions.every(function (q) { return normalizeOptions(q).join('\u0001') === key; });
}
function renderedPassageText(text, startNo, questionCount, type) {
  var t = String(text || '');
  if (type === 'dialogue') t = t.replace(/(\d+)\.\s*_{3,}/g, function (m, n) { return n + '. ' + '\uFF3F'.repeat(28); });
  return t.replace(/__(\d+)__/g, function (m, n) {
    var idx = parseInt(n, 10);
    var no = (startNo && idx >= 1 && idx <= questionCount) ? startNo + idx - 1 : idx;
    if (type === 'dialogue') return no + '. ' + '\uFF3F'.repeat(28);
    return '__' + no + '__';
  });
}
function isPassageText(s) { return !!s && (s.length > 120 || /__\d+__/.test(s)); }

function paraBlock(text, style) {
  var st = style || {};
  return { kind: 'para', spans: parseSpans(text, st.bold),
    sizeHalf: st.sizeHalf || 'body', line: st.line || 'body',
    before: st.before || 0, after: st.after != null ? st.after : 40,
    indent: st.indent || 0, firstIndent: st.firstIndent || 0,
    align: st.align || 'left', keepNext: !!st.keepNext };
}
function passageBlocks(text, startNo, qCount, type, out) {
  renderedPassageText(text, startNo, qCount, type)
    .split(/\n+/).filter(function (p) { return p.trim() !== ''; })
    .forEach(function (p) {
      out.push(paraBlock(p.trim(), { before: 0, after: 20, firstIndent: 420, align: 'both' }));
    });
}
function questionBlocks(questions, startNo, type, out, answers, hasPassageText) {
  questions.forEach(function (q, i) {
    if (q.answer != null) answers.push({ no: startNo + i, answer: q.answer, explanation: q.explanation || '' });
  });
  if (type === 'cloze') {
    var colW = T.colWidths[0], noW = 1150;
    var optW = Math.floor((colW - noW) / 4);
    var widths = [noW, optW, optW, optW, colW - noW - optW * 3];
    var rows = questions.map(function (q, i) {
      var opts = normalizeOptions(q);
      while (opts.length < 4) opts.push('');
      return ['（    ）' + (startNo + i) + '.'].concat(opts.slice(0, 4));
    });
    out.push({ kind: 'table', rows: rows, widthsTwips: widths });
    return startNo + questions.length;
  }
  if (type === 'vocab' && hasPassageText) return startNo + questions.length; // 空号在短文中
  // 词语运用无篇章时（多数单元逐句填空、个别单元选择题）逐题印题干/选项，
  // 否则 31-45 题会整组丢失（现行 docx 对此形态同样丢题，见集成说明）。
  if (type === 'dialogue' || isSharedBank(questions)) {
    if (isSharedBank(questions)) {
      // 七选五选项库只印一次
      normalizeOptions(questions[0]).forEach(function (op) {
        out.push(paraBlock(op, { before: 0, after: 20, indent: 420 }));
      });
    } else if (type === 'dialogue') {
      // 每空自带 4 个选项时逐空印选项（只印第一题选项会丢其余 4 题选项）
      questions.forEach(function (q, i) {
        var opts = normalizeOptions(q);
        if (!opts.length) return;
        out.push(paraBlock('（    ）' + (startNo + i) + '.',
          { before: 30, after: 10, keepNext: true }));
        if (opts.length === 4) {
          var w2 = Math.floor(T.colWidths[0] / 2);
          out.push({ kind: 'table', rows: [[opts[0], opts[1]], [opts[2], opts[3]]],
            widthsTwips: [w2, T.colWidths[0] - w2] });
        } else {
          opts.forEach(function (op) { out.push(paraBlock(op, { before: 0, after: 20, indent: 420 })); });
        }
      });
    }
    if (type !== 'dialogue') {
      questions.forEach(function (q, i) {
        if (!isBlankStem(q.stem) && String(q.stem || '').trim()) {
          out.push(paraBlock((startNo + i) + '. ' + q.stem, { before: 30, after: 10 }));
        }
      });
    }
    return startNo + questions.length;
  }
  questions.forEach(function (q, i) {
    var no = startNo + i;
    var opts = normalizeOptions(q);
    var prefix = opts.length ? '（    ）' + no + '. ' : no + '. ';
    var stem = isBlankStem(q.stem) ? '' : String(q.stem || '');
    out.push(paraBlock(prefix + stem,
      { before: 30, after: 10, keepNext: !!(opts.length || type === 'task') }));
    if (opts.length === 4) {
      var w2 = Math.floor(T.colWidths[0] / 2);
      out.push({ kind: 'table', rows: [[opts[0], opts[1]], [opts[2], opts[3]]],
        widthsTwips: [w2, T.colWidths[0] - w2] });
    } else if (opts.length) {
      opts.forEach(function (op) { out.push(paraBlock(op, { before: 0, after: 20, indent: 420 })); });
    } else if (type === 'task') {
      out.push({ kind: 'answerLine' });
    }
  });
  return startNo + questions.length;
}

/** docx 结构 paper -> { studentBlocks, answerSections, emblem } */
function buildBlocks(paper, opts) {
  var blocks = [];
  blocks.push({ kind: 'header', paper: paper });
  var answers = [], no = 1;
  paper.sections.forEach(function (sec) {
    var type = docx.inferSectionType(sec);
    var title = docx.sectionTitle(sec);
    blocks.push(paraBlock(title,
      { sizeHalf: 'section', before: 100, after: 30, bold: true, keepNext: true }));
    var secAnswers = { sectionTitle: title, items: [] };
    answers.push(secAnswers);
    var instructionPrinted = false;
    function instruction(qCount) {
      if (instructionPrinted) return;
      if (isPassageText(sec.instruction)) {
        passageBlocks(sec.instruction, no, qCount, type, blocks);
        instructionPrinted = true;
      } else if (opts.showDirections) {
        var d = sec.instruction || TYPE_DIRECTION[type];
        if (d) { blocks.push(paraBlock(d, { before: 0, after: 40 })); instructionPrinted = true; }
      }
    }
    if (sec.passages && sec.passages.length) {
      instruction(sec.passages.reduce(function (s, p) { return s + (p.questions || []).length; }, 0));
      sec.passages.forEach(function (p) {
        var qs = p.questions || [];
        var label = p.label || p.title || '';
        var m = /^([A-D])篇?$/.exec(String(label).trim());
        if (m) {
          blocks.push(paraBlock(m[1], { sizeHalf: T.sizeMeta, before: 60, after: 20,
            bold: true, align: 'center', keepNext: true }));
        } else if (label) {
          blocks.push(paraBlock(label, { sizeHalf: T.sizeMeta, before: 60, after: 20,
            bold: true, keepNext: true }));
        }
        if (p.text) passageBlocks(p.text, no, qs.length, type, blocks);
        no = questionBlocks(qs, no, type, blocks, secAnswers.items, !!p.text);
      });
    }
    if (sec.questions && sec.questions.length) {
      instruction(sec.questions.length);
      no = questionBlocks(sec.questions, no, type, blocks, secAnswers.items);
    }
  });
  return { blocks: blocks, answers: answers, questionCount: no - 1 };
}
/** 教师版答案/解析块：先全部答案，再逐题详细解析（同 docx 定稿）。 */
function answerBlocks(answers) {
  var blocks = [];
  blocks.push(paraBlock('参考答案', { sizeHalf: T.sizeSection, before: 0, after: 100,
    bold: true, align: 'center', keepNext: true }));
  answers.forEach(function (sec) {
    if (!sec.items.length) return;
    blocks.push(paraBlock(sec.sectionTitle, { sizeHalf: T.sizeMeta, before: 120,
      after: 40, bold: true, keepNext: true }));
    blocks.push(paraBlock(sec.items.map(function (a) { return a.no + '. ' + a.answer; }).join('　　'),
      { before: 0, after: 40 }));
  });
  blocks.push(paraBlock('详细解析', { sizeHalf: T.sizeSection, before: 200, after: 100,
    bold: true, align: 'center', keepNext: true }));
  answers.forEach(function (sec) {
    if (!sec.items.length) return;
    blocks.push(paraBlock(sec.sectionTitle, { sizeHalf: T.sizeMeta, before: 120,
      after: 40, bold: true, keepNext: true }));
    sec.items.forEach(function (a) {
      blocks.push(paraBlock(a.no + '. ' + a.answer + (a.explanation ? '　' + a.explanation : ''),
        { before: 0, after: 40 }));
    });
  });
  return blocks;
}

// ---------- 排版：块 -> 行（row），两栏流式分页 ----------
function fontPtOf(sizeHalf, fit) {
  if (sizeHalf === 'body') return fit.sizeBody / 2;
  if (sizeHalf === 'section') return (fit.sizeBody + 4) / 2;
  return sizeHalf / 2;
}
function lineOf(line, fit) {
  return line === 'body' ? fit.lineBody : line === 'table' ? fit.lineTable : line;
}
/** header 块展开为两行 row（校徽+卷名+命制人 / 考查范围…+左栏横线）。 */
function headerRows(paper, emblem) {
  var titlePt = T.sizeTitle / 2, metaPt = T.sizeMeta / 2;
  var embW = emblem ? emblem.widthPt : 0;
  var embH = emblem ? emblem.heightPt : 0;
  var titleText = paper.title || '初二英语限时训练';
  var makerText = '          命制人：' + (paper.maker || '______');
  var metaText = '考查范围：' + (docx.normalizeScope(paper.scope) || '______') +
    '    使用时间：' + (paper.timeLimitMin || 40) + 'mins' +
    '    审核人：' + (paper.reviewer || '______');
  var rows = [{
    kind: 'headerTitle', height: Math.max(embH, lineHeightPt(300, titlePt)) + 20 / 20,
    before: 0, keepNext: true,
    draw: function (ops, x, yTop) {
      var baseline = yTop - Math.max(embH, lineHeightPt(300, titlePt)) + titlePt * 0.85;
      if (emblem) ops.image(x, yTop - embH, embW, embH);
      var tx = x + (emblem ? embW + 9 : 0); // distR 114300 EMU = 9pt
      tx = ops.text(parseSpans(titleText, true), tx, baseline, titlePt);
      ops.text(parseSpans(makerText, true), tx, baseline, metaPt);
    }
  }, {
    kind: 'headerMeta', height: lineHeightPt(300, metaPt) + 80 / 20,
    before: 0, keepNext: true,
    draw: function (ops, x, yTop) {
      var baseline = yTop - lineHeightPt(300, metaPt) + metaPt * 0.85;
      ops.text(parseSpans(metaText, true), x, baseline, metaPt);
      // 左栏卷头下横线（段落下边框 sz12=1.5pt，只到栏宽）
      ops.line(x, baseline - 4, x + COL_W, baseline - 4, 1.5);
    }
  }];
  if (paper.showStudentInfo) {
    var info = '班级：' + (paper.className || '________') +
      '    姓名：____________    得分：____________';
    rows.push({ kind: 'headerInfo', height: lineHeightPt(300, metaPt) + 80 / 20,
      before: 0, keepNext: true,
      draw: function (ops, x, yTop) {
        ops.text(parseSpans(info, true), x, yTop - lineHeightPt(300, metaPt) + metaPt * 0.85, metaPt);
      } });
  }
  return rows;
}
function blockRows(block, fit, emblem) {
  if (block.kind === 'header') return headerRows(block.paper, emblem);
  if (block.kind === 'answerLine') {
    return [{ kind: 'answerLine',
      height: (140 + 60) / 20 + lineHeightPt(fit.lineBody, fit.sizeBody / 2),
      before: 0, keepNext: false,
      draw: function (ops, x, yTop) {
        var y = yTop - 140 / 20 - lineHeightPt(fit.lineBody, fit.sizeBody / 2) + 2;
        ops.line(x + 420 / 20, y, x + COL_W, y, 0.75); // sz6
      } }];
  }
  if (block.kind === 'table') {
    var fontPt = fit.sizeBody / 2;
    var lh = lineHeightPt(fit.lineTable, fontPt);
    return block.rows.map(function (row) {
      var cells = row.map(function (cell, ci) {
        var cellW = block.widthsTwips[ci] / 20 - 4; // 左右边距各 40 twips
        return { lines: wrapSpans(parseSpans(cell, false), cellW, fontPt),
          xOff: block.widthsTwips.slice(0, ci).reduce(function (s, w) { return s + w; }, 0) / 20 + 2,
          width: cellW };
      });
      var nLines = Math.max.apply(null, cells.map(function (c) { return c.lines.length; }));
      return { kind: 'tableRow', height: nLines * lh + 10 / 20, before: 0, keepNext: false,
        draw: function (ops, x, yTop) {
          cells.forEach(function (c) {
            c.lines.forEach(function (line, li) {
              ops.lineTokens(line, x + c.xOff, yTop - lh * (li + 1) + fontPt * 0.85, fontPt, c.width, 'left');
            });
          });
        } };
    });
  }
  // para
  var fPt = fontPtOf(block.sizeHalf, fit);
  var lh2 = lineHeightPt(lineOf(block.line, fit), fPt);
  var indentPt = block.indent / 20, firstIndentPt = block.firstIndent / 20;
  var width = COL_W - indentPt;
  var lines = wrapSpans(block.spans, width, fPt, width - firstIndentPt);
  return lines.map(function (line, li) {
    var isFirst = li === 0, isLast = li === lines.length - 1;
    return { kind: 'paraLine',
      height: lh2 + (isLast ? block.after / 20 : 0),
      before: isFirst ? block.before / 20 : 0,
      keepNext: block.keepNext && isLast,
      draw: function (ops, x, yTop) {
        var lx = x + indentPt + (isFirst ? firstIndentPt : 0);
        var lw = width - (isFirst ? firstIndentPt : 0);
        ops.lineTokens(line, lx, yTop - lh2 + fPt * 0.85, fPt, lw,
          block.align === 'both' && !isLast ? 'justify' : block.align);
      } };
  });
}
function blocksToRows(blocks, fit, emblem) {
  var rows = [];
  blocks.forEach(function (b) { rows = rows.concat(blockRows(b, fit, emblem)); });
  return rows;
}
/** 把 rows 流入两栏；返回 { columns: [[{row,yTop}],...], colCount }。
 *  yTop 为栏内自顶向下偏移。keepNext 行与下一行同栏。 */
function flowRows(rows, startCol) {
  var columns = [], col = startCol || 0, y = 0;
  function ensure(c) { while (columns.length <= c) columns.push([]); }
  ensure(col);
  rows.forEach(function (row, i) {
    var before = (y === 0) ? 0 : row.before;
    var need = before + row.height;
    if (row.keepNext && rows[i + 1]) need += rows[i + 1].before + Math.min(rows[i + 1].height, COL_H);
    if (y > 0 && y + need > COL_H + 0.01) { col++; y = 0; before = 0; ensure(col); }
    y += before;
    columns[col].push({ row: row, yTop: y });
    y += row.height;
  });
  return { columns: columns, endCol: col, endY: y };
}

// ---------- 校徽 PNG 本地解码（自写 inflate，零依赖） ----------
function base64Decode(str) {
  var clean = String(str).replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  var table = {}, chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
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
function inflate(data) { // data: zlib 流（跳过 2 字节头，忽略 Adler32）
  var pos = 2, bitBuf = 0, bitLen = 0;
  function bits(n) {
    while (bitLen < n) { bitBuf |= data[pos++] << bitLen; bitLen += 8; }
    var v = bitBuf & ((1 << n) - 1); bitBuf >>>= n; bitLen -= n; return v;
  }
  function huffman(lengths) {
    var max = Math.max.apply(null, lengths), blCount = [], next = [], map = {};
    for (var i = 0; i <= max; i++) { blCount[i] = 0; }
    lengths.forEach(function (l) { if (l) blCount[l]++; });
    var code = 0;
    for (var b = 1; b <= max; b++) { code = (code + blCount[b - 1]) << 1; next[b] = code; }
    lengths.forEach(function (l, sym) { if (l) map[l + ':' + (next[l]++)] = sym; });
    return function () {
      var c = 0;
      for (var len = 1; len <= max; len++) {
        c = (c << 1) | bits(1);
        var key = len + ':' + c;
        if (key in map) return map[key];
      }
      throw new Error('inflate: 坏的 Huffman 码');
    };
  }
  var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  var LEN_EXT = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  var DIST_EXT = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  var out = [];
  for (;;) {
    var bfinal = bits(1), btype = bits(2);
    if (btype === 0) {
      bitBuf = 0; bitLen = 0;
      var len = data[pos] | (data[pos + 1] << 8); pos += 4;
      for (var i = 0; i < len; i++) out.push(data[pos++]);
    } else {
      var litDec, distDec;
      if (btype === 1) {
        var litLen = [], distLen = [], k;
        for (k = 0; k < 288; k++) litLen.push(k < 144 ? 8 : k < 256 ? 9 : k < 280 ? 7 : 8);
        for (k = 0; k < 32; k++) distLen.push(5);
        litDec = huffman(litLen); distDec = huffman(distLen);
      } else if (btype === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        var ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
        var codeLen = new Array(19).fill(0);
        for (var ci = 0; ci < hclen; ci++) codeLen[ORDER[ci]] = bits(3);
        var codeDec = huffman(codeLen);
        var all = [];
        while (all.length < hlit + hdist) {
          var sym = codeDec();
          if (sym < 16) all.push(sym);
          else if (sym === 16) { var rep = 3 + bits(2), prev = all[all.length - 1];
            while (rep--) all.push(prev); }
          else if (sym === 17) { var r17 = 3 + bits(3); while (r17--) all.push(0); }
          else { var r18 = 11 + bits(7); while (r18--) all.push(0); }
        }
        litDec = huffman(all.slice(0, hlit));
        distDec = huffman(all.slice(hlit, hlit + hdist));
      } else throw new Error('inflate: 坏的块类型');
      for (;;) {
        var s = litDec();
        if (s < 256) out.push(s);
        else if (s === 256) break;
        else {
          var li = s - 257;
          var length = LEN_BASE[li] + bits(LEN_EXT[li]);
          var ds = distDec();
          var dist = DIST_BASE[ds] + bits(DIST_EXT[ds]);
          var from = out.length - dist;
          for (var j = 0; j < length; j++) out.push(out[from + j]);
        }
      }
    }
    if (bfinal) break;
  }
  return new Uint8Array(out);
}
/** PNG（8bit，灰度/RGB/RGBA/调色板）-> {w,h,rgb,alpha|null}；不支持返回 null。 */
function decodePng(data) {
  if (data.length < 8 || data[0] !== 0x89 || data[1] !== 0x50) return null;
  var pos = 8, w = 0, h = 0, bitDepth = 0, colorType = -1, interlace = 0;
  var idat = [], palette = null, trns = null;
  function be32(o) { return ((data[o] << 24) | (data[o + 1] << 16) | (data[o + 2] << 8) | data[o + 3]) >>> 0; }
  while (pos + 8 <= data.length) {
    var len = be32(pos), type = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
    var body = pos + 8;
    if (type === 'IHDR') {
      w = be32(body); h = be32(body + 4);
      bitDepth = data[body + 8]; colorType = data[body + 9]; interlace = data[body + 12];
    } else if (type === 'PLTE') palette = data.slice(body, body + len);
    else if (type === 'tRNS') trns = data.slice(body, body + len);
    else if (type === 'IDAT') idat.push(data.slice(body, body + len));
    else if (type === 'IEND') break;
    pos = body + len + 4;
  }
  if (!w || bitDepth !== 8 || interlace !== 0) return null;
  var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) return null;
  var zlen = idat.reduce(function (s, c) { return s + c.length; }, 0);
  var z = new Uint8Array(zlen), zp = 0;
  idat.forEach(function (c) { z.set(c, zp); zp += c.length; });
  var raw = inflate(z);
  var stride = w * channels;
  if (raw.length < (stride + 1) * h) return null;
  var px = new Uint8Array(stride * h);
  for (var y = 0; y < h; y++) {
    var filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (var x = 0; x < stride; x++) {
      var a = x >= channels ? px[dst + x - channels] : 0;
      var b = y > 0 ? px[dst - stride + x] : 0;
      var c = (x >= channels && y > 0) ? px[dst - stride + x - channels] : 0;
      var v = raw[src + x];
      if (filter === 1) v = (v + a) & 0xFF;
      else if (filter === 2) v = (v + b) & 0xFF;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 0xFF;
      else if (filter === 4) {
        var p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 0xFF;
      }
      px[dst + x] = v;
    }
  }
  var rgb = new Uint8Array(w * h * 3), alpha = null;
  var hasAlpha = colorType === 4 || colorType === 6 || (colorType === 3 && trns);
  if (hasAlpha) alpha = new Uint8Array(w * h);
  for (var i = 0; i < w * h; i++) {
    var r, g, bl, al = 255;
    if (colorType === 0) { r = g = bl = px[i]; }
    else if (colorType === 2) { r = px[i * 3]; g = px[i * 3 + 1]; bl = px[i * 3 + 2]; }
    else if (colorType === 3) {
      var pi = px[i] * 3;
      r = palette[pi]; g = palette[pi + 1]; bl = palette[pi + 2];
      if (trns && px[i] < trns.length) al = trns[px[i]];
    } else if (colorType === 4) { r = g = bl = px[i * 2]; al = px[i * 2 + 1]; }
    else { r = px[i * 4]; g = px[i * 4 + 1]; bl = px[i * 4 + 2]; al = px[i * 4 + 3]; }
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = bl;
    if (alpha) alpha[i] = al;
  }
  if (alpha && alpha.every(function (v) { return v === 255; })) alpha = null;
  return { w: w, h: h, rgb: rgb, alpha: alpha };
}
function normalizeEmblemPdf(emblem) {
  if (!emblem) return null;
  var ext = String(emblem.ext || '').toLowerCase().replace(/^\./, '');
  var data = emblem.data;
  if (typeof data === 'string') data = base64Decode(data);
  else if (data instanceof ArrayBuffer) data = new Uint8Array(data);
  if (!data || !data.length) return null;
  data = (data instanceof Uint8Array) ? data : new Uint8Array(data);
  var widthPt = emblem.widthPt || 30;
  if (ext === 'png') {
    var img = decodePng(data);
    if (!img) return null; // 解不出不伪造校徽，卷头留空同 docx 无图
    return { img: img, widthPt: widthPt,
      heightPt: emblem.heightPt || Math.round(widthPt * img.h / img.w * 10) / 10 };
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    var dim = docx.normalizeEmblem(emblem);
    var imgW = 0, imgH = 0, o2 = 2;
    while (o2 + 9 < data.length && data[o2] === 0xFF) {
      var marker = data[o2 + 1];
      if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
        imgH = (data[o2 + 5] << 8) | data[o2 + 6];
        imgW = (data[o2 + 7] << 8) | data[o2 + 8];
        break;
      }
      o2 += 2 + ((data[o2 + 2] << 8) | data[o2 + 3]);
    }
    if (!imgW) return null;
    return { jpeg: data, widthPt: widthPt,
      heightPt: emblem.heightPt || (dim && dim.heightPt) || widthPt,
      imgW: imgW, imgH: imgH };
  }
  return null;
}

// ---------- PDF 内容流 ----------
function fmt(n) { return String(Math.round(n * 100) / 100); }
function escPdfAscii(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, '?');
}
function utf16beHex(s) {
  var hex = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    hex += ('000' + c.toString(16)).slice(-4);
  }
  return hex.toUpperCase();
}
var USED_CJK = {}; // 本次生成用到的非 ASCII 字符（ToUnicode 映射用）
/** 一页的绘图操作收集器。坐标系：PDF 原点左下，y 向上。 */
function pageOps(hasEmblem) {
  var parts = [];
  var ops = {
    line: function (x1, y1, x2, y2, w) {
      parts.push('q ' + fmt(w || 0.5) + ' w 0 G ' + fmt(x1) + ' ' + fmt(y1) +
        ' m ' + fmt(x2) + ' ' + fmt(y2) + ' l S Q');
    },
    image: function (x, y, w, h) {
      if (!hasEmblem) return;
      parts.push('q ' + fmt(w) + ' 0 0 ' + fmt(h) + ' ' + fmt(x) + ' ' + fmt(y) + ' cm /Im1 Do Q');
    },
    // spans 顺序绘制，返回结束 x。英文 Times，中文 STSong-Light；加粗中文描边加粗。
    text: function (spans, x, baseline, fontPt) {
      var cx = x;
      spans.forEach(function (sp) {
        // 按 ASCII / 非 ASCII 切段，分别选字体
        var runs = [], cur = '', curAscii = null;
        for (var i = 0; i < sp.text.length; i++) {
          var ch = sp.text[i], ascii = ch.charCodeAt(0) < 0x80;
          if (curAscii === null || ascii === curAscii) { cur += ch; curAscii = ascii; }
          else { runs.push({ text: cur, ascii: curAscii }); cur = ch; curAscii = ascii; }
        }
        if (cur) runs.push({ text: cur, ascii: curAscii });
        var startX = cx;
        runs.forEach(function (run) {
          var font = run.ascii ? (sp.bold ? '/F2' : '/F1') : '/F3';
          if (!run.ascii) {
            for (var ci = 0; ci < run.text.length; ci++) USED_CJK[run.text.charCodeAt(ci)] = true;
          }
          var show = run.ascii ? '(' + escPdfAscii(run.text) + ')'
            : '<' + utf16beHex(run.text) + '>';
          var boldCjk = !run.ascii && sp.bold;
          parts.push('BT ' + font + ' ' + fmt(fontPt) + ' Tf ' +
            (boldCjk ? '2 Tr ' + fmt(Math.max(0.25, fontPt * 0.03)) + ' w ' : '0 Tr ') +
            '0 g 1 0 0 1 ' + fmt(cx) + ' ' + fmt(baseline) + ' Tm ' + show + ' Tj ET');
          cx += textWidthPt(run.text, fontPt, sp.bold);
        });
        if (sp.underline) ops.line(startX, baseline - 2, cx, baseline - 2, 0.6);
      });
      return cx;
    },
    lineTokens: function (line, x, baseline, fontPt, widthPt, align) {
      var w = lineWidthPt(line, fontPt);
      var cx = x;
      if (align === 'center') cx = x + Math.max(0, (widthPt - w) / 2);
      var extra = 0;
      if (align === 'justify' && w < widthPt) {
        var gaps = line.filter(function (t) { return t.space; }).length;
        if (gaps > 0) extra = (widthPt - w) / gaps;
      }
      // 合并相邻同样式 token 成 span 绘制（空格在两端对齐时单独加宽）
      var spans = [];
      line.forEach(function (tok) {
        var last = spans[spans.length - 1];
        if (last && last.underline === !!tok.underline && last.bold === !!tok.bold && !tok.space && !last.spaceOnly) {
          last.text += tok.text;
        } else {
          spans.push({ text: tok.text, underline: !!tok.underline, bold: !!tok.bold,
            spaceOnly: !!tok.space });
        }
      });
      spans.forEach(function (sp) {
        cx = ops.text([sp], cx, baseline, fontPt);
        if (sp.spaceOnly) cx += extra;
      });
      return cx;
    },
    content: function () { return parts.join('\n'); }
  };
  return ops;
}

// ---------- PDF 组装 ----------
function asciiBytes(s) {
  var out = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xFF;
  return out;
}
function concatBytes(chunks) {
  var total = chunks.reduce(function (s, c) { return s + c.length; }, 0);
  var out = new Uint8Array(total), pos = 0;
  chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
  return out;
}
function assemblePdf(pageContents, emblem, title, pageW, pageH) {
  // 对象编号：1 Catalog, 2 Pages, 3 F1, 4 F2, 5 F3(Type0), 6 CIDFont,
  // 7 FontDescriptor, 8 ToUnicode, 9 图像(可选), 10 SMask(可选), 然后每页 Page+Contents
  var objects = []; // {num, body:Uint8Array}
  function obj(num, bodyStr) { objects.push({ num: num, body: asciiBytes(bodyStr) }); }
  function streamObj(num, dict, data) {
    objects.push({ num: num, body: concatBytes([
      asciiBytes(dict + '\nstream\n'), data, asciiBytes('\nendstream')]) });
  }
  var nextNum = 9, imageNum = 0, smaskNum = 0;
  if (emblem) {
    imageNum = nextNum++;
    if (emblem.img && emblem.img.alpha) smaskNum = nextNum++;
  }
  var pageNums = pageContents.map(function (_, i) { return nextNum + i * 2; });
  var infoNum = nextNum + pageContents.length * 2;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [' + pageNums.map(function (n) { return n + ' 0 R'; }).join(' ') +
    '] /Count ' + pageContents.length + ' >>');
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  obj(5, '<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light ' +
    '/Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] /ToUnicode 8 0 R >>');
  // ToUnicode：中文码位即 Unicode，复制/检索不乱码
  var codes = Object.keys(USED_CJK).map(Number).sort(function (a, b) { return a - b; });
  var cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\n' +
    'begincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
    '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
  for (var ci2 = 0; ci2 < codes.length; ci2 += 100) {
    var chunk = codes.slice(ci2, ci2 + 100);
    cmap += chunk.length + ' beginbfchar\n' + chunk.map(function (c) {
      var hex = ('000' + c.toString(16)).slice(-4).toUpperCase();
      return '<' + hex + '> <' + hex + '>';
    }).join('\n') + '\nendbfchar\n';
  }
  cmap += 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
  var cmapData = asciiBytes(cmap);
  streamObj(8, '<< /Length ' + cmapData.length + ' >>', cmapData);
  obj(6, '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light ' +
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ' +
    '/FontDescriptor 7 0 R /DW 1000 >>');
  obj(7, '<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 ' +
    '/FontBBox [0 -200 1000 900] /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>');
  if (emblem && emblem.img) {
    streamObj(imageNum, '<< /Type /XObject /Subtype /Image /Width ' + emblem.img.w +
      ' /Height ' + emblem.img.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8' +
      (smaskNum ? ' /SMask ' + smaskNum + ' 0 R' : '') +
      ' /Length ' + emblem.img.rgb.length + ' >>', emblem.img.rgb);
    if (smaskNum) {
      streamObj(smaskNum, '<< /Type /XObject /Subtype /Image /Width ' + emblem.img.w +
        ' /Height ' + emblem.img.h + ' /ColorSpace /DeviceGray /BitsPerComponent 8' +
        ' /Length ' + emblem.img.alpha.length + ' >>', emblem.img.alpha);
    }
  } else if (emblem && emblem.jpeg) {
    streamObj(imageNum, '<< /Type /XObject /Subtype /Image /Width ' + (emblem.imgW || 1) +
      ' /Height ' + (emblem.imgH || 1) + ' /ColorSpace /DeviceRGB /BitsPerComponent 8' +
      ' /Filter /DCTDecode /Length ' + emblem.jpeg.length + ' >>', emblem.jpeg);
  }
  var resources = '<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>' +
    (imageNum ? ' /XObject << /Im1 ' + imageNum + ' 0 R >>' : '') + ' >>';
  pageContents.forEach(function (content, i) {
    var pageNum = pageNums[i], contentNum = pageNum + 1;
    obj(pageNum, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + fmt(pageW || PAGE_W) + ' ' + fmt(pageH || PAGE_H) +
      '] /Resources ' + resources + ' /Contents ' + contentNum + ' 0 R >>');
    var data = asciiBytes(content);
    streamObj(contentNum, '<< /Length ' + data.length + ' >>', data);
  });
  obj(infoNum, '<< /Title <FEFF' + utf16beHex(title || '初二英语限时训练') +
    '> /Creator (TeachMate) /Producer (TeachMate paperPdf) >>');
  objects.sort(function (a, b) { return a.num - b.num; });
  var chunks = [asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
  var offsets = {}, pos = chunks[0].length;
  objects.forEach(function (o) {
    offsets[o.num] = pos;
    var head = asciiBytes(o.num + ' 0 obj\n'), tail = asciiBytes('\nendobj\n');
    chunks.push(head, o.body, tail);
    pos += head.length + o.body.length + tail.length;
  });
  var maxNum = infoNum;
  var xrefPos = pos;
  var xref = 'xref\n0 ' + (maxNum + 1) + '\n0000000000 65535 f \n';
  for (var n = 1; n <= maxNum; n++) {
    xref += ('0000000000' + (offsets[n] || 0)).slice(-10) + ' 00000 n \n';
  }
  xref += 'trailer\n<< /Size ' + (maxNum + 1) + ' /Root 1 0 R /Info ' + infoNum +
    ' 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
  chunks.push(asciiBytes(xref));
  return concatBytes(chunks);
}

// ---------- 入口 ----------
function isComposePaper(paper) {
  return !!(paper && paper.sections && paper.sections[0] && paper.sections[0].blocks);
}
/**
 * 生成 PDF 字节（Uint8Array）。
 * paper: composeSmart 结果（同 paperDocx 入参），或 docx.js paper 结构。
 * options: { withAnswers, range, maker, reviewer, emblem, showDirections, fit }
 */
function buildPaperPdf(paper, options) {
  var o = options || {};
  if (!paper || !Array.isArray(paper.sections) || !paper.sections.length) {
    throw new TypeError('buildPaperPdf: paper.sections 不能为空');
  }
  var docxPaper = isComposePaper(paper)
    ? paperDocx.toDocxPaper(paper, { maker: o.maker, reviewer: o.reviewer,
        scope: o.range || o.scope })
    : Object.assign({}, paper, {
        scope: o.range || o.scope || paper.scope,
        maker: o.maker != null ? o.maker : paper.maker,
        reviewer: o.reviewer != null ? o.reviewer : paper.reviewer });
  var emblem = normalizeEmblemPdf(o.emblem || docxPaper.emblem);
  var built = buildBlocks(docxPaper, o);
  USED_CJK = {};
  // 选档：优先与 Word 同档（docx.chooseFit），该档在 PDF 里也能装进
  // 4 栏（2 页）且超过 2 栏（不是 1 页）就用它，字号行距与 Word 一致；
  // 否则按离 Word 档的距离逐档试（偏短放宽、超长收紧），保证正好 2 页。
  var docxTier = docx.chooseFit(docxPaper, o.fit, o).tier + 2; // FIT_TIERS 前置了 2 个放宽档
  var order = FIT_TIERS.map(function (_, i) { return i; })
    .sort(function (a, b) { return Math.abs(a - docxTier) - Math.abs(b - docxTier) || a - b; });
  var chosen = null, chosenFlow = null, fallback = null;
  for (var oi = 0; oi < order.length; oi++) {
    var fit = o.fit ? Object.assign({}, FIT_TIERS[order[oi]], o.fit) : FIT_TIERS[order[oi]];
    var rows = blocksToRows(built.blocks, fit, emblem);
    var flow = flowRows(rows, 0);
    var cols = flow.endCol + 1;
    if (cols <= 4 && cols > 2) { chosen = fit; chosenFlow = flow; break; }
    if (!fallback || (cols <= 2 && fallback.cols > 4)) fallback = { fit: fit, flow: flow, cols: cols };
    if (o.fit) break;
  }
  if (!chosen) { chosen = fallback.fit; chosenFlow = fallback.flow; }
  var allColumns = chosenFlow.columns.slice();
  if (o.withAnswers) {
    var aRows = blocksToRows(answerBlocks(built.answers), chosen, emblem);
    // 另起一页：栏号向上取偶（学生版正好 4 栏时从第 5 栏=第 3 页左栏开始）
    var startCol = Math.ceil((chosenFlow.endCol + 1) / 2) * 2;
    var aFlow = flowRows(aRows, startCol);
    aFlow.columns.forEach(function (colRows, ci) {
      if (colRows && colRows.length) allColumns[ci] = colRows;
    });
  }
  var pageCount = Math.ceil(allColumns.length / 2);
  var pageContents = [];
  for (var p = 0; p < pageCount; p++) {
    var ops = pageOps(!!emblem);
    // 栏间分隔线（cols sep=1）
    var sepX = MARGIN + COL_W + COL_SPACE / 2;
    ops.line(sepX, MARGIN, sepX, PAGE_H - MARGIN, 0.5);
    for (var c = 0; c < 2; c++) {
      var colRows = allColumns[p * 2 + c] || [];
      var colX = MARGIN + c * (COL_W + COL_SPACE);
      colRows.forEach(function (item) {
        var yTop = PAGE_H - MARGIN - item.yTop;
        item.row.draw(ops, colX, yTop);
      });
    }
    pageContents.push(ops.content());
  }
  var bytes = assemblePdf(pageContents, emblem, docxPaper.title);
  bytes._meta = { fit: chosen, pages: pageCount,
    studentColumns: chosenFlow.endCol + 1, questions: built.questionCount };
  return bytes;
}
function buildTextPdf(title, text) {
  USED_CJK = {};
  var W = 595.28, H = 841.89, M = 56.7, fontPt = 12, lineH = 21;
  var maxW = W - M * 2;
  var lines = [];
  String(title || '').split(/\n/).forEach(function (l) { lines.push({ t: l, bold: true, size: 16 }); });
  lines.push({ t: '', bold: false, size: fontPt });
  String(text || '').split(/\n/).forEach(function (para) {
    if (!para.trim()) { lines.push({ t: '', bold: false, size: fontPt }); return; }
    var cur = '';
    for (var i = 0; i < para.length; i++) {
      var ch = para[i];
      if (textWidthPt(cur + ch, fontPt, false) > maxW && cur) { lines.push({ t: cur, bold: false, size: fontPt }); cur = ch; }
      else cur += ch;
    }
    if (cur) lines.push({ t: cur, bold: false, size: fontPt });
  });
  var perPage = Math.floor((H - M * 2) / lineH);
  var pageContents = [];
  for (var p0 = 0; p0 < lines.length; p0 += perPage) {
    var ops = pageOps(false);
    var y = H - M;
    lines.slice(p0, p0 + perPage).forEach(function (l) {
      if (l.t) ops.text([{ text: l.t, bold: l.bold }], M, y, l.size);
      y -= lineH;
    });
    pageContents.push(ops.content());
  }
  if (!pageContents.length) pageContents.push(pageOps(false).content());
  return assemblePdf(pageContents, null, title || '教案', W, H);
}
module.exports = {
  buildTextPdf: buildTextPdf,
  buildPaperPdf: buildPaperPdf,
  buildStudentPdf: function (paper, o) {
    return buildPaperPdf(paper, Object.assign({}, o, { withAnswers: false }));
  },
  buildTeacherPdf: function (paper, o) {
    return buildPaperPdf(paper, Object.assign({}, o, { withAnswers: true }));
  },
  decodePng: decodePng,
  FIT_TIERS: FIT_TIERS,
  PAGE: { w: PAGE_W, h: PAGE_H, margin: MARGIN, colW: COL_W, colSpace: COL_SPACE, colH: COL_H }
};
