const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');const PP=require('../../utils/paperPdf.js');
Page({data:{units:D.UNITS.map(u=>u.name+' '+u.title),unitIdx:1,kind:'lesson',content:'',big:false,archives:[]},
 onShow(){this.refresh();},
 refresh(){const s=store.load();this.setData({archives:s.lessons});},
 pickUnit(e){this.setData({unitIdx:+e.detail.value});},
 setKind(e){this.setData({kind:e.currentTarget.dataset.k});},
 generate(){const unit=D.UNITS[this.data.unitIdx];
  if(!unit.words.length){wx.showToast({title:'该单元内容待补充',icon:'none'});return;}
  this.setData({content:A.lessonDraft(unit,this.data.kind)});wx.showToast({title:'草稿已生成'});},
 toggleBig(){this.setData({big:!this.data.big});},
 save(){if(!this.data.content){wx.showToast({title:'先生成草稿',icon:'none'});return;}const s=store.load();const unit=D.UNITS[this.data.unitIdx];
  s.lessons.unshift({id:store.uid(),title:unit.name+' '+(this.data.kind==='lesson'?'教案':'教研笔记'),
   kind:this.data.kind,content:this.data.content,createdAt:Date.now()});store.save(s);
  wx.showToast({title:'已存档'});this.refresh();},
 open(e){const item=this.data.archives[e.currentTarget.dataset.i];this.setData({content:item.content});},
 del(e){const i=e.currentTarget.dataset.i;wx.showModal({title:'删除这篇存档？',content:'删除后找不回来。',success:r=>{if(!r.confirm)return;const s=store.load();s.lessons.splice(i,1);store.save(s);this.refresh();}});},
 exportDoc(){if(!this.data.content){wx.showToast({title:'先生成草稿',icon:'none'});return;}
  const unit=D.UNITS[this.data.unitIdx];
  const title=unit.name+' '+unit.title+' '+(this.data.kind==='lesson'?'教案':'教研笔记');
  try{const bytes=PP.buildTextPdf(title,this.data.content);
   E.shareBinaryFile(title+'.pdf',bytes).then(()=>wx.showToast({title:'请选择发送/保存'}))
    .catch(err=>{const m=(err&&(err.errMsg||err.message))||'';if(/cancel/i.test(m))return;wx.showModal({title:'导出提示',content:'文件分享失败：'+(m||'请重试'),showCancel:false});});
  }catch(err){wx.showModal({title:'导出失败',content:err.message,showCancel:false});}}});
