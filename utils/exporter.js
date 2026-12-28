// 导出：试卷真 .docx（二进制）/ 报告 .doc / CSV / JSON 文件分享；文本失败时复制兜底
function safeName(n){return String(n).replace(/[\s\\/:*?"<>|]+/g,'');}
function shareBinaryFile(filename, bytes){ filename=safeName(filename);
  if (typeof wx === 'undefined' || !wx.getFileSystemManager){
    return Promise.reject(new Error('当前环境不支持文件分享'));
  }
  const fs = wx.getFileSystemManager();
  const path = wx.env.USER_DATA_PATH + '/' + filename;
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  // 必须同步写文件后立刻分享：异步回调里调 shareFileMessage 会报
  // can only be invoked by user TAP gesture
  return new Promise((resolve,reject)=>{
    try{ fs.writeFileSync(path, data); }catch(e){ reject(e); return; }
    wx.shareFileMessage({ filePath:path, fileName:filename,
      success:()=>resolve(path), fail:reject });
  });
}
function shareTextFile(filename, content){ filename=safeName(filename);
  if (typeof wx === 'undefined' || !wx.getFileSystemManager){
    return Promise.reject(new Error('当前环境不支持文件分享'));
  }
  const fs = wx.getFileSystemManager();
  const path = wx.env.USER_DATA_PATH + '/' + filename;
  return new Promise((resolve,reject)=>{
    try{ fs.writeFileSync(path, content, 'utf8'); }catch(e){ reject(e); return; }
    wx.shareFileMessage({ filePath:path, fileName:filename,
      success:()=>resolve(path), fail:()=>{ copyText(content); resolve(path); } });
  });
}
function copyText(text){
  if (typeof wx !== 'undefined' && wx.setClipboardData)
    wx.setClipboardData({ data:String(text), success(){ wx.showToast({title:'已复制，可粘贴使用'}); } });
}
function textToDocHtml(title, text){
  const esc = s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  return '<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>body{font-family:SimSun,serif;font-size:12pt;line-height:1.7}h1{text-align:center;font-size:16pt}</style></head><body><h1>'+esc(title)+'</h1>' +
    esc(text).split('\n').map(l=>'<p>'+(l||'　')+'</p>').join('') + '</body></html>';
}
function rowsToCsv(rows){
  return '﻿' + rows.map(r=>r.map(c=>'"'+String(c==null?'':c).replace(/"/g,'""')+'"').join(',')).join('\r\n');
}
module.exports = { shareTextFile, shareBinaryFile, copyText, textToDocHtml, rowsToCsv };
