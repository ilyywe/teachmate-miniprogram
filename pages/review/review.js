const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const PP=require('../../utils/paperPdf.js');
Page({data:{units:D.UNITS.map(u=>u.name+' '+u.title),unitIdx:1,content:''},
 pickUnit(e){this.setData({unitIdx:+e.detail.value});},
 generate(){const unit=D.UNITS[this.data.unitIdx];
  if(!unit.words.length){wx.showToast({title:'该单元内容待补充',icon:'none'});return;}
  this.setData({content:A.reviewOutline(unit)});wx.showToast({title:'提纲已生成'});},
 exportDoc(){if(!this.data.content){wx.showToast({title:'先生成提纲',icon:'none'});return;}
  const unit=D.UNITS[this.data.unitIdx];const title=unit.name+' '+unit.title+' 复习提纲';
  try{const bytes=PP.buildTextPdf(title,this.data.content);
   E.shareBinaryFile(title+'.pdf',bytes).then(()=>wx.showToast({title:'请选择发送/保存'}))
    .catch(err=>{const m=(err&&(err.errMsg||err.message))||'';if(/cancel/i.test(m))return;wx.showModal({title:'导出提示',content:'文件分享失败：'+(m||'请重试'),showCancel:false});});
  }catch(err){wx.showModal({title:'导出失败',content:err.message,showCancel:false});}}});
