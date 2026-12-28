// 组题结果 -> 真 .docx 适配层（任务#5 整合）
// 把 smartExam.composeSmart 的 paper（sections[].blocks[].qs，q={s,o,a,p,k,d}）
// 转成 utils/docx.js 的 paper 结构，版式与学校模板 U5-U6A.docx 一致：
// B4 横版两栏、卷头加粗+校徽+横线、半角紧凑题型标题、阅读 A-D 居中。
const docx = require('./docx.js');
const emblem = require('./emblem.js');

const TYPE_MAP = { cloze: 'cloze', reading: 'reading', task: 'task', word: 'vocab', dialogue: 'dialogue' };
const LET = 'ABCDEFG';

/**
 * 把篇章里各种空号写法统一成 __n__（本地序号），docx 渲染时按全局题号重编号：
 *   __1__ / (1) ______ / 46. ____ / ____（无号，按顺序）
 * 只有空号个数与题目数一致时才改写，避免误伤正文里的下划线。
 */
function normalizeBlankText(text, qCount, opts) {
  const t = String(text || '');
  if (!t || !qCount) return t;
  const re = /__\d+__|\(\d+\)\s*_{2,}|\d+\.\s*_{2,}|_{3,}/g;
  const hits = t.match(re);
  if (!hits || hits.length !== qCount) return t;
  let i = 0;
  // 词语运用/补全对话用「31. ______」长空可书写；完形用带下划线的空号
  if (opts && opts.numbered) {
    const start = opts.startNo || 1;
    return t.replace(re, () => (start + (i++)) + '. ____________________');
  }
  return t.replace(re, () => '__' + (++i) + '__');
}

function convertQuestion(q, each) {
  return {
    stem: q.s || '',
    options: (q.o || []).map((o, i) => LET[i] + '. ' + o),
    answer: q.a != null ? String(q.a) : undefined,
    explanation: q.p || '',
    score: each
  };
}

/** 考查范围文案：同册连续单元写 Unit5-U6，跨册/不连续逐个列。 */
function scopeText(unitKeys) {
  const keys = unitKeys || [];
  if (!keys.length) return '';
  const parsed = keys.map(k => {
    const m = /^g8([ab])-u(\d+)$/.exec(k);
    return m ? { term: m[1], n: +m[2] } : null;
  });
  if (parsed.some(p => !p)) return keys.join('、');
  const terms = [...new Set(parsed.map(p => p.term))];
  const label = t => (t === 'a' ? '初二上' : '初二下');
  if (terms.length === 1) {
    const ns = parsed.map(p => p.n).sort((x, y) => x - y);
    const contiguous = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
    if (ns.length > 1 && contiguous) return 'Unit' + ns[0] + '-U' + ns[ns.length - 1] + (terms[0]==='a'?'A':'B');
    return ns.map(n => 'Unit' + n).join('、');
  }
  return parsed.map(p => label(p.term) + 'Unit' + p.n).join('、');
}

/**
 * paper: composeSmart 结果；meta: {maker, reviewer, scope?}
 * 返回 docx.js 的 paper 结构（带校徽）。
 */
function toDocxPaper(paper, meta) {
  meta = meta || {};
  let nextNo = 1;
  const sections = paper.sections.map(sec => {
    const type = TYPE_MAP[sec.key] || sec.key;
    const passages = sec.blocks.map((b, bi) => {
      const startNo = nextNo;
      nextNo += b.qs.length;
      return {
        // 阅读篇目标题按模板强制 A/B/C/D（居中加粗由 docx.js 处理）；
        // 其他题型不印块标题（题库 title 多为空，模板也无此行）
        label: sec.key === 'reading' ? LET[bi] : '',
        text: normalizeBlankText(b.text || (sec.key==='word' ? b.qs.map(q=>q.s).join('\n') : ''), b.qs.length,
          (sec.key === 'word' || sec.key === 'dialogue') ? { numbered: true, startNo } : null),
        questions: b.qs.map(q => convertQuestion(q, sec.each))
      };
    });
    return { type, passages };
  });
  return {
    title: '初二英语限时训练',
    maker: meta.maker || '',
    reviewer: meta.reviewer || '',
    scope: meta.scope || scopeText(paper.unitKeys),
    timeLimitMin: 40,
    emblem: { data: emblem.data, ext: emblem.ext, widthPt: emblem.widthPt },
    sections
  };
}

/** 生成学生版/教师版真 .docx 字节（Uint8Array）。 */
function buildDocxBytes(paper, meta, withAnswers) {
  return docx.buildPaperDocx(toDocxPaper(paper, meta), { withAnswers: !!withAnswers });
}

module.exports = { toDocxPaper, buildDocxBytes, scopeText, normalizeBlankText };
