// 导出：Word用HTML .doc文件分享；CSV/JSON同理。失败时复制到剪贴板兜底
function shareTextFile(filename, content){
  if (typeof wx === 'undefined' || !wx.getFileSystemManager){
    return Promise.reject(new Error('当前环境不支持文件分享'));
  }
  const fs = wx.getFileSystemManager();
  const path = wx.env.USER_DATA_PATH + '/' + filename;
  return new Promise((resolve,reject)=>{
    fs.writeFile({ filePath:path, data:content, encoding:'utf8',
      success(){ wx.shareFileMessage({ filePath:path, fileName:filename,
        success:()=>resolve(path), fail:()=>{ copyText(content); resolve(path); } }); },
      fail:reject });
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
module.exports = { shareTextFile, copyText, textToDocHtml, rowsToCsv };
