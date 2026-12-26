'use strict';
/**
 * xlsx.js — 真 .xlsx 直读（纯 JS，零依赖，手写 ZIP + DEFLATE 解压 + XML 解析）
 *
 * 用法（微信小程序）:
 *   const { parseXlsx, parseWorkbook } = require('./xlsx.js');
 *   // 页面层: wx.chooseMessageFile -> fs.readFile({}) 拿到 ArrayBuffer
 *   const rows = parseXlsx(arrayBuffer);            // 第一个工作表二维数组
 *   const wb = parseWorkbook(arrayBuffer);          // { sheetNames, sheets:{名:二维数组} }
 *   // 之后直接喂 excel.js 的 parseScoreSheet(rows)
 *
 * 支持: Excel/WPS 生成的标准 .xlsx；共享字符串、内联字符串、数字、
 *       布尔、公式（取文件里缓存的计算结果）、日期单元格转 yyyy-mm-dd、
 *       多工作表、稀疏单元格（空位补 ''）。
 * 限制:
 *   - 不支持老式 .xls（二进制格式）、加密工作簿、ZIP64（>4GB，与本场景无关）。
 *   - 公式只读缓存值：文件若由程序生成且没写缓存值，该格为空。
 *   - 合并单元格只有左上角有值，其余为空（与 Excel 导出 CSV 行为一致）。
 *   - 图表、图片、批注、条件格式忽略；超大表（数万行）内存占用与行数成正比，
 *     成绩表量级（几百行）毫无压力。
 * 体积: 本文件约 15KB，未压缩；对比 SheetJS 数百 KB，可放主包。
 */

/* ---------- UTF-8 解码（不依赖 TextDecoder，小程序环境更稳） ---------- */
function utf8Decode(bytes) {
  let out = '';
  let i = 0;
  const CHUNK = 8192;
  let codes = [];
  function flush() {
    if (codes.length) { out += String.fromCharCode.apply(null, codes); codes = []; }
  }
  while (i < bytes.length) {
    const b = bytes[i++];
    let cp;
    if (b < 0x80) cp = b;
    else if ((b & 0xE0) === 0xC0) cp = ((b & 0x1F) << 6) | (bytes[i++] & 0x3F);
    else if ((b & 0xF0) === 0xE0) {
      cp = ((b & 0x0F) << 12) | ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F);
    } else {
      cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3F) << 12) |
           ((bytes[i++] & 0x3F) << 6) | (bytes[i++] & 0x3F);
    }
    if (cp > 0xFFFF) {
      cp -= 0x10000;
      codes.push(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
    } else codes.push(cp);
    if (codes.length >= CHUNK) flush();
  }
  flush();
  return out;
}

/* ---------- DEFLATE 解压（RFC 1951） ---------- */
const LENGTH_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
const LENGTH_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
const DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
const DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
const CLEN_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

function buildHuffman(lengths) {
  const counts = new Array(16).fill(0);
  lengths.forEach((l) => { counts[l]++; });
  counts[0] = 0;
  const offsets = new Array(16).fill(0);
  for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
  const symbols = new Array(lengths.length);
  lengths.forEach((l, sym) => { if (l) symbols[offsets[l]++] = sym; });
  return { counts, symbols };
}

function inflate(data) {
  let pos = 0, bitBuf = 0, bitCnt = 0;
  function bits(n) {
    while (bitCnt < n) {
      bitBuf |= (data[pos++] || 0) << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>= n; bitCnt -= n;
    return v;
  }
  function decode(huff) {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = huff.counts[len];
      if (code - first < count) return huff.symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error('DEFLATE 数据损坏（霍夫曼编码）');
  }
  let out = new Uint8Array(Math.max(1024, data.length * 3));
  let outLen = 0;
  function ensure(n) {
    if (outLen + n > out.length) {
      const bigger = new Uint8Array(Math.max(out.length * 2, outLen + n));
      bigger.set(out.subarray(0, outLen));
      out = bigger;
    }
  }
  let finalBlock = false;
  while (!finalBlock) {
    finalBlock = bits(1) === 1;
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      const len = data[pos] | (data[pos + 1] << 8);
      pos += 4;
      ensure(len);
      out.set(data.subarray(pos, pos + len), outLen);
      outLen += len; pos += len;
      continue;
    }
    let litHuff, distHuff;
    if (type === 1) {
      const litLen = [];
      for (let i = 0; i < 288; i++) litLen.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
      litHuff = buildHuffman(litLen);
      distHuff = buildHuffman(new Array(32).fill(5));
    } else if (type === 2) {
      const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
      const clen = new Array(19).fill(0);
      for (let i = 0; i < hclen; i++) clen[CLEN_ORDER[i]] = bits(3);
      const clenHuff = buildHuffman(clen);
      const lengths = [];
      while (lengths.length < hlit + hdist) {
        const sym = decode(clenHuff);
        if (sym < 16) lengths.push(sym);
        else if (sym === 16) {
          const prev = lengths[lengths.length - 1];
          const rep = 3 + bits(2);
          for (let i = 0; i < rep; i++) lengths.push(prev);
        } else if (sym === 17) {
          const rep = 3 + bits(3);
          for (let i = 0; i < rep; i++) lengths.push(0);
        } else {
          const rep = 11 + bits(7);
          for (let i = 0; i < rep; i++) lengths.push(0);
        }
      }
      litHuff = buildHuffman(lengths.slice(0, hlit));
      distHuff = buildHuffman(lengths.slice(hlit));
    } else {
      throw new Error('DEFLATE 数据损坏（块类型）');
    }
    for (;;) {
      const sym = decode(litHuff);
      if (sym < 256) {
        ensure(1);
        out[outLen++] = sym;
      } else if (sym === 256) break;
      else {
        const li = sym - 257;
        const length = LENGTH_BASE[li] + bits(LENGTH_EXTRA[li]);
        const dsym = decode(distHuff);
        const dist = DIST_BASE[dsym] + bits(DIST_EXTRA[dsym]);
        ensure(length);
        let from = outLen - dist;
        for (let i = 0; i < length; i++) out[outLen++] = out[from++];
      }
    }
  }
  return out.subarray(0, outLen);
}

/* ---------- ZIP 读取 ---------- */
function unzip(arrayBuffer) {
  const data = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  if (data.length < 22 || view.getUint32(0, true) !== 0x04034b50) {
    throw new Error('不是有效的 .xlsx 文件（文件头不对，老式 .xls 请另存为 .xlsx 或 CSV）');
  }
  let eocd = -1;
  const scanFrom = Math.max(0, data.length - 65557);
  for (let i = data.length - 22; i >= scanFrom; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('xlsx 文件损坏（找不到目录）');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = utf8Decode(data.subarray(p + 46, p + 46 + nameLen));
    if (flags & 0x1) throw new Error('工作簿已加密，请先在 Excel 里取消密码再导入');
    if (compSize === 0xFFFFFFFF || localOffset === 0xFFFFFFFF) {
      throw new Error('文件过大（ZIP64），请拆分后再导入');
    }
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const comp = data.subarray(dataStart, dataStart + compSize);
    if (method === 0) files[name] = comp;
    else if (method === 8) files[name] = inflate(comp);
    else throw new Error('不支持的压缩方式: ' + method);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/* ---------- XML 辅助 ---------- */
function xmlUnescape(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function attr(tag, name) {
  const m = new RegExp('(?:^|\\s)' + name.replace(':', '\\:') + '="([^"]*)"').exec(tag);
  return m ? xmlUnescape(m[1]) : null;
}
function textOf(xmlFragment) {
  // 拼接所有 <t> 文本（共享字符串/内联字符串的富文本分段）
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let m;
  while ((m = re.exec(xmlFragment))) out += xmlUnescape(m[1]);
  return out;
}

/* ---------- 日期单元格 ---------- */
const DATE_FMT_IDS = { 14:1,15:1,16:1,17:1,18:1,19:1,20:1,21:1,22:1,27:1,28:1,29:1,30:1,31:1,32:1,33:1,34:1,35:1,36:1,45:1,46:1,47:1,50:1,57:1 };
function parseStyles(files) {
  const raw = files['xl/styles.xml'];
  if (!raw) return [];
  const xml = utf8Decode(raw);
  const custom = {};
  const fmtRe = /<numFmt\b[^>]*\/>/g;
  let m;
  while ((m = fmtRe.exec(xml))) {
    const id = attr(m[0], 'numFmtId');
    const code = attr(m[0], 'formatCode') || '';
    // 含年月日/时分秒且不是纯数字格式的，视为日期
    custom[id] = /[ymdhHs]/.test(code.replace(/"[^"]*"/g, '')) && !/^[#0.,%\s]+$/.test(code);
  }
  const xfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!xfsMatch) return [];
  const result = [];
  const xfRe = /<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g;
  while ((m = xfRe.exec(xfsMatch[1]))) {
    const id = Number(attr(m[0], 'numFmtId') || 0);
    result.push(!!DATE_FMT_IDS[id] || !!custom[id]);
  }
  return result;
}
function excelSerialToDate(serial) {
  // Excel 1900 日期系统（含 1900-02-29 的历史 bug 修正）
  const days = Math.floor(serial);
  const frac = serial - days;
  const base = Date.UTC(1899, 11, 31);
  const ms = base + (days > 59 ? days - 1 : days) * 86400000;
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  let s = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  if (frac > 0.00001) {
    const secs = Math.round(frac * 86400);
    s += ' ' + pad(Math.floor(secs / 3600)) + ':' + pad(Math.floor(secs % 3600 / 60)) + ':' + pad(secs % 60);
  }
  return s;
}

/* ---------- 工作表解析 ---------- */
function colToIndex(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}
function parseSheet(xml, sharedStrings, dateStyles) {
  const cells = {}; // "row,col" -> value
  let maxRow = -1, maxCol = -1;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  while ((m = cellRe.exec(xml))) {
    const attrs = m[1];
    const inner = m[2] || '';
    const ref = attr(attrs, 'r') || '';
    const refMatch = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!refMatch) continue;
    const col = colToIndex(refMatch[1]);
    const row = Number(refMatch[2]) - 1;
    const type = attr(attrs, 't');
    const styleIdx = attr(attrs, 's');
    let value = '';
    const vMatch = /<v>([\s\S]*?)<\/v>/.exec(inner);
    if (type === 's') {
      const idx = vMatch ? Number(vMatch[1]) : -1;
      value = sharedStrings[idx] != null ? sharedStrings[idx] : '';
    } else if (type === 'inlineStr') {
      value = textOf(inner);
    } else if (type === 'str' || type === 'e') {
      value = vMatch ? xmlUnescape(vMatch[1]) : '';
    } else if (type === 'b') {
      value = vMatch && vMatch[1] === '1';
    } else if (vMatch) {
      const num = Number(vMatch[1]);
      if (!isNaN(num)) {
        value = (styleIdx != null && dateStyles[Number(styleIdx)] && num > 0)
          ? excelSerialToDate(num) : num;
      } else value = xmlUnescape(vMatch[1]);
    }
    cells[row + ',' + col] = value;
    if (row > maxRow) maxRow = row;
    if (col > maxCol) maxCol = col;
  }
  const rows = [];
  for (let r = 0; r <= maxRow; r++) {
    const rowArr = [];
    for (let c = 0; c <= maxCol; c++) {
      const v = cells[r + ',' + c];
      rowArr.push(v === undefined ? '' : v);
    }
    rows.push(rowArr);
  }
  // 去掉尾部全空行
  while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
  return rows;
}

/** 解析整个工作簿 -> { sheetNames:[], sheets:{ 名称: 二维数组 } } */
function parseWorkbook(arrayBuffer) {
  const files = unzip(arrayBuffer);
  const workbookRaw = files['xl/workbook.xml'];
  if (!workbookRaw) throw new Error('xlsx 结构异常（缺 workbook.xml），可能不是 Excel 生成的文件');
  const workbookXml = utf8Decode(workbookRaw);

  const rels = {};
  const relsRaw = files['xl/_rels/workbook.xml.rels'];
  if (relsRaw) {
    const relRe = /<Relationship\b[^>]*\/>/g;
    let m;
    const relsXml = utf8Decode(relsRaw);
    while ((m = relRe.exec(relsXml))) {
      rels[attr(m[0], 'Id')] = attr(m[0], 'Target');
    }
  }

  let sharedStrings = [];
  if (files['xl/sharedStrings.xml']) {
    const ssXml = utf8Decode(files['xl/sharedStrings.xml']);
    const siRe = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(ssXml))) sharedStrings.push(textOf(m[1]));
  }

  const dateStyles = parseStyles(files);
  const sheetNames = [];
  const sheets = {};
  const sheetRe = /<sheet\b[^>]*\/>/g;
  let m;
  let fallbackIdx = 1;
  while ((m = sheetRe.exec(workbookXml))) {
    const name = attr(m[0], 'name') || ('Sheet' + fallbackIdx);
    const rid = attr(m[0], 'r:id');
    let target = rels[rid] || ('worksheets/sheet' + fallbackIdx + '.xml');
    target = target.replace(/^\//, '');
    if (target.indexOf('xl/') !== 0) target = 'xl/' + target;
    fallbackIdx++;
    const raw = files[target];
    if (!raw) continue;
    sheetNames.push(name);
    sheets[name] = parseSheet(utf8Decode(raw), sharedStrings, dateStyles);
  }
  if (!sheetNames.length) throw new Error('工作簿里没有可读的工作表');
  return { sheetNames, sheets };
}

/**
 * 读一个工作表 -> 二维数组（可直接喂 excel.js parseScoreSheet）。
 * sheet 可传名称或下标，默认第一个。
 */
function parseXlsx(arrayBuffer, sheet) {
  const wb = parseWorkbook(arrayBuffer);
  if (sheet == null) return wb.sheets[wb.sheetNames[0]];
  if (typeof sheet === 'number') {
    const name = wb.sheetNames[sheet];
    if (!name) throw new Error('工作表下标不存在: ' + sheet);
    return wb.sheets[name];
  }
  if (!wb.sheets[sheet]) throw new Error('工作表不存在: ' + sheet);
  return wb.sheets[sheet];
}

module.exports = { parseXlsx, parseWorkbook };
