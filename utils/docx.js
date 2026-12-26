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
 *   完形选项表格排版；选择题题号前（ ）；阅读 A-D 四篇标注；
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
  sizeBody: 21,      // 10.5pt 正文/题目/选项
  sizeMeta: 24,      // 12pt 卷头信息行/阅读篇目标注
  sizeSection: 28,   // 14pt 大题标题
  sizeTitle: 32,     // 16pt 卷名
  lineBody: 385,     // 约1.6倍行距（v2: 模板4页；旧1.25倍排3页，1.5倍末页仅溢6行）
  lineTable: 360     // 选项表格行距（略紧于正文，仍贴合 4 页）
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
  var size = o.size || TEMPLATE.sizeBody;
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
      // 整合适配：空线长度随下划线个数加长，补全对话可书写
      var n = Math.min(28, Math.max(8, p.length * 2)), sp = '';
      while (sp.length < n) sp += ' ';
      return run(sp, o2);
    }
    return run(p, opts);
  }).join('');
}
function para(runsXml, opts) {
  var o = opts || {};
  // pPr 子元素按 OOXML schema 顺序: keepNext, pBdr, spacing, ind, jc, sectPr
  var pPr = '<w:pPr>';
  if (o.keepNext) pPr += '<w:keepNext/>';
  if (o.bottomBorder) {
    var bb = o.bottomBorder === true ? {} : o.bottomBorder;
    pPr += '<w:pBdr><w:bottom w:val="single" w:sz="' + (bb.sz || 12) +
      '" w:space="' + (bb.space != null ? bb.space : 4) +
      '" w:color="' + (bb.color || 'auto') + '"/></w:pBdr>';
  }
  var before = o.before != null ? o.before : 0;
  var after = o.after != null ? o.after : 80;
  var line = o.line || TEMPLATE.lineBody;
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
    '<w:tblLayout w:type="fixed"/>' +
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
          { after: 40, line: TEMPLATE.lineTable }) + '</w:tc>';
    });
    xml += '</w:tr>';
  });
  return xml + '</w:tbl>';
}

/** 完形：整组题目一张表，每行 （ ）题号 + A/B/C/D 四列选项。 */
function clozeTable(questions, startNo) {
  var colW = TEMPLATE.colWidths[0];
  var noW = 1150;
  var optW = Math.floor((colW - noW) / 4);
  var widths = [noW, optW, optW, optW, colW - noW - optW * 3];
  var rows = questions.map(function (q, i) {
    var opts = normalizeOptions(q);
    while (opts.length < 4) opts.push('');
    return ['（  ）' + (startNo + i) + '.'].concat(opts.slice(0, 4));
  });
  return optionTable(rows, widths, false);
}

/** 普通选择题选项：短选项四列一行，中等两列两行，长选项逐行。 */
function choiceOptions(q) {
  var opts = normalizeOptions(q);
  if (!opts.length) return '';
  var maxLen = Math.max.apply(null, opts.map(function (s) { return s.length; }));
  var colW = TEMPLATE.colWidths[0];
  if (opts.length === 4 && maxLen <= 24) {
    var w = Math.floor(colW / 4);
    return optionTable([opts], [w, w, w, colW - w * 3], false);
  }
  if (opts.length === 4 && maxLen <= 48) {
    var w2 = Math.floor(colW / 2);
    return optionTable([[opts[0], opts[1]], [opts[2], opts[3]]], [w2, colW - w2], false);
  }
  return opts.map(function (op) {
    return textPara(op, { leftIndent: 420, after: 40 });
  }).join('');
}

/** 篇章文本段落；空号 __n__ 按全局题号重编号（startNo 为本篇第一题题号）。 */
function passageParas(text, startNo, questionCount) {
  var renumbered = String(text || '').replace(/__(\d+)__/g, function (m, n) {
    var idx = parseInt(n, 10);
    if (startNo && idx >= 1 && idx <= questionCount) return '__' + (startNo + idx - 1) + '__';
    return m;
  });
  return renumbered.split(/\n+/).filter(function (p) { return p.trim() !== ''; })
    .map(function (p) {
      return textPara(p.trim(), { firstLineIndent: 420, after: 100, align: 'both' });
    }).join('');
}

function questionPara(q, no, keepWithNext) {
  var hasOptions = q.options && q.options.length;
  var prefix = hasOptions ? '（  ）' + no + '. ' : no + '. ';
  var stem = isBlankStem(q.stem) ? '' : String(q.stem || '');
  // keepNext 只在后面跟着选项/答题线时开；无选项题全开会连成一串，
  // 整组被推到下一栏/页，留大片空白（词语运用曾因此整组跳页）
  return para(run(prefix, {}) + textRuns(stem, {}),
    { before: 120, after: 40, keepNext: !!keepWithNext });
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
  if (type === 'dialogue') {
    // 补全对话：选项方框只印一次，空号已在对话原文中，不再逐题重复打印
    var bank = questions.length ? normalizeOptions(questions[0]) : [];
    bank.forEach(function (op) {
      xml += textPara(op, { leftIndent: 420, after: 40 });
    });
    no = startNo + questions.length;
    return { xml: xml, nextNo: no };
  }
  questions.forEach(function (q) {
    // 整合补丁：词语运用篇章型（空号已在原文中、题干只是“第X空”且无选项）
    // 不再逐题打印空题号行，与模板一致；答案仍在上方收集进教师版
    if (type === 'vocab' && isBlankStem(q.stem) && !(q.options && q.options.length)) {
      no++;
      return;
    }
    xml += questionPara(q, no, (q.options && q.options.length) || type === 'task');
    if (q.options && q.options.length) {
      xml += choiceOptions(q);
    } else if (type === 'task') {
      // 答题横线：段落下边框，整栏宽（下划线空格在两栏里会缩成短横）
      xml += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>' +
        '<w:spacing w:before="240" w:after="120" w:line="' + TEMPLATE.lineBody + '" w:lineRule="auto"/>' +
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
  var label = TYPE_LABEL[sec.type];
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
  var widthPt = emblem.widthPt || 48; // 约 1.7cm，模板校徽量级；可传参调整
  var heightPt = emblem.heightPt || 0;
  if (!heightPt) {
    var dim = imageSize(data, ext);
    heightPt = (dim && dim.w > 0) ? widthPt * dim.h / dim.w : widthPt;
  }
  return { data: data, ext: ext, contentType: EMBLEM_TYPES[ext],
    widthPt: widthPt, heightPt: Math.round(heightPt * 10) / 10 };
}
/** 校徽 drawing: 锚定在页边距左上角（浮动，不挤占居中标题），rId2 指向 media。 */
function emblemRunXml(emb) {
  var cx = Math.round(emb.widthPt * 12700), cy = Math.round(emb.heightPt * 12700);
  return '<w:r><w:drawing>' +
    '<wp:anchor simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" ' +
    'layoutInCell="1" allowOverlap="1">' +
    '<wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="margin"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
    '<wp:positionV relativeFrom="margin"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
    '<wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
    '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
    '<wp:wrapNone/>' +
    '<wp:docPr id="1" name="School emblem"/>' +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="emblem.' + emb.ext + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
}

function buildDocumentXml(paper, options) {
  var o = options || {};
  var withAnswers = !!o.withAnswers;
  if (!paper || !Array.isArray(paper.sections) || !paper.sections.length) {
    throw new TypeError('buildPaperDocx: paper.sections 不能为空');
  }
  var body = '';
  // 卷头（v2 贴模板）: 全宽单栏节，文字加粗，左上校徽槽位，卷头下整宽横线；
  // 最后一行带连续分节符，其后正文切两栏。无校徽图时槽位留空不伪造。
  var emblem = normalizeEmblem(o.emblem || paper.emblem);
  var headerSect = sectPrXml(false, false);
  var titleRuns = (emblem ? emblemRunXml(emblem) : '') +
    run(paper.title || '初二英语限时训练', { bold: true, size: TEMPLATE.sizeTitle });
  body += para(titleRuns, { align: 'center', before: 0, after: 60, line: 300 });
  var meta = '命制人：' + (paper.maker || '________') +
    '    考查范围：' + (paper.scope || '________') +
    '    使用时间：' + (paper.timeLimitMin || 40) + 'mins' +
    '    审核人：' + (paper.reviewer || '________');
  if (paper.showStudentInfo) {
    body += para(run(meta, { bold: true, size: TEMPLATE.sizeMeta }),
      { align: 'center', after: 40, line: 300 });
    body += para(run('班级：' + (paper.className || '________') +
      '    姓名：____________    得分：____________',
      { bold: true, size: TEMPLATE.sizeMeta }),
      { align: 'center', after: 120, line: 300, bottomBorder: true, sectPr: headerSect });
  } else {
    body += para(run(meta, { bold: true, size: TEMPLATE.sizeMeta }),
      { align: 'center', after: 120, line: 300, bottomBorder: true, sectPr: headerSect });
  }

  var answers = []; // { sectionTitle, items: [] }
  var no = 1;
  paper.sections.forEach(function (sec) {
    var title = sectionTitle(sec);
    body += para(run(title, { bold: true, size: TEMPLATE.sizeSection }),
      { before: 200, after: 80, keepNext: true });
    var secAnswers = { sectionTitle: title, items: [] };
    answers.push(secAnswers);

    if (sec.passages && sec.passages.length) {
      // 模板无题型指令行: 默认不印（options.showDirections=true 才印）；
      // 但 instruction 若塞的是篇章文本，照常打印不丢内容
      if (isPassageText(sec.instruction)) {
        body += passageParas(sec.instruction, no,
          sec.passages.reduce(function (s2, p2) { return s2 + (p2.questions || []).length; }, 0));
      } else if (o.showDirections) {
        var direction = sec.instruction || TYPE_DIRECTION[sec.type];
        if (direction) body += textPara(direction, { after: 80 });
      }
      sec.passages.forEach(function (p) {
        var qs = p.questions || [];
        var label = p.label || p.title || '';
        var m = /^([A-D])篇?$/.exec(String(label).trim());
        if (m) {
          // 模板: 阅读篇目标题 A/B/C/D 居中加粗
          body += para(run(m[1], { bold: true, size: TEMPLATE.sizeMeta }),
            { align: 'center', before: 140, after: 60, keepNext: true });
        } else if (label) {
          body += para(run(label, { bold: true, size: TEMPLATE.sizeMeta }),
            { before: 140, after: 60, keepNext: true });
        }
        if (p.text) body += passageParas(p.text, no, qs.length);
        var r = renderQuestions(qs, no, sec.type, secAnswers.items);
        body += r.xml;
        no = r.nextNo;
      });
    }
    if (sec.questions && sec.questions.length) {
      // 兼容旧结构：instruction 可能是方向说明（默认不印），也可能是篇章文本（照印）
      if (sec.instruction) {
        if (isPassageText(sec.instruction)) {
          body += passageParas(sec.instruction, no, sec.questions.length);
        } else if (o.showDirections) {
          body += textPara(sec.instruction, { after: 80 });
        }
      }
      var r2 = renderQuestions(sec.questions, no, sec.type, secAnswers.items);
      body += r2.xml;
      no = r2.nextNo;
    }
  });

  if (withAnswers) {
    body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    body += para(run('参考答案', { bold: true, size: TEMPLATE.sizeSection }),
      { align: 'center', after: 100 });
    answers.forEach(function (sec) {
      if (!sec.items.length) return;
      body += para(run(sec.sectionTitle, { bold: true, size: TEMPLATE.sizeMeta }),
        { before: 120, after: 40, keepNext: true });
      sec.items.forEach(function (a) {
        var line = a.no + '. ' + a.answer +
          (a.explanation ? '　【解析】' + a.explanation : '');
        body += textPara(line, { after: 40 });
      });
    });
  }

  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<w:body>' + body + sectPrXml(true, true) + '</w:body></w:document>';
}

function buildStylesXml() {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' + rPr({}) + '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="' + TEMPLATE.lineBody +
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
  sectionTitle: sectionTitle,
  zipStore: zipStore,
  crc32: crc32,
  utf8Encode: utf8Encode,
  TEMPLATE: TEMPLATE
};
