// 文件导入：微信选文件 -> .xlsx 直读（xlsx.js）/ .csv 文本；老 .xls 明确报错
const { parseXlsx } = require('./xlsx.js');

// 二维数组 -> 制表符文本（喂现有 parseScores/parseRoster），去掉表头行
function rowsToText(rows) {
  const lines = (rows || []).map(r => (r || []).map(c => (c === null || c === undefined) ? '' : String(c)).join('\t'));
  const body = lines.filter((l, i) => {
    if (!l.trim()) return false;
    if (i === 0 && /(姓名|学号|总分|分数|成绩)/.test(l) && !/\d{2,}/.test(l.replace(/\D/g, ''))) return false;
    if (i === 0 && /^(学号|姓名|序号|班级)/.test(l.trim())) return false;
    return true;
  });
  return body.join('\n');
}

// onText(text, fileName) / onError(msg)
function pickExcelText(onText, onError) {
  const fail = m => { if (onError) onError(m); else wx.showModal({ title: '导入提示', content: m, showCancel: false }); };
  wx.chooseMessageFile({
    count: 1, type: 'file', extension: ['xlsx', 'xls', 'csv'],
    success(res) {
      const f = res.tempFiles && res.tempFiles[0];
      if (!f) return fail('没有选中文件');
      const name = (f.name || '').toLowerCase();
      if (name.endsWith('.xls') && !name.endsWith('.xlsx')) {
        return fail('老式 .xls 文件不支持直读。请在 Excel/WPS 里打开后“另存为” .xlsx 再导入，或复制内容粘贴导入。');
      }
      const fs = wx.getFileSystemManager();
      if (name.endsWith('.csv')) {
        fs.readFile({ filePath: f.path, encoding: 'utf8',
          success: r => onText(String(r.data || '').replace(/^﻿/, ''), f.name),
          fail: () => fail('CSV 文件读取失败，可改用复制粘贴导入') });
        return;
      }
      fs.readFile({ filePath: f.path,
        success(r) {
          try {
            const rows = parseXlsx(r.data);
            const text = rowsToText(rows);
            if (!text.trim()) return fail('这个 Excel 里没有读到内容，请检查第一个工作表，或改用复制粘贴导入');
            onText(text, f.name);
          } catch (e) {
            fail('Excel 读取失败：' + (e && e.message ? e.message : e) + '。可另存为 .xlsx 重试，或复制内容粘贴导入。');
          }
        },
        fail: () => fail('文件读取失败，请重试或改用复制粘贴导入') });
    },
    fail(err) {
      if (err && /cancel/i.test(err.errMsg || '')) return;
      fail('选文件失败，可改用复制粘贴导入');
    }
  });
}

module.exports = { pickExcelText, rowsToText };
