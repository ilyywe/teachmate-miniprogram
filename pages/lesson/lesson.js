const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');const SP=require('../../utils/smartPlan.js');const PP=require('../../utils/paperPdf.js');
Page({data:{units:D.UNITS.map(u=>u.name+' '+u.title),unitIdx:1,kind:'lesson',content:'',big:false,archives:[],plan:'',groups:''},
 onShow(){this.refresh();},
 refresh(){const s=store.load();this.setData({archives:s.lessons});},
 pickUnit(e){this.setData({unitIdx:+e.detail.value});},
 setKind(e){this.setData({kind:e.currentTarget.dataset.k});},
 generate(){const unit=D.UNITS[this.data.unitIdx];
  if(!unit.words.length){wx.showToast({title:'该单元内容待补充',icon:'none'});return;}
  this.setData({content:A.lessonDraft(unit,this.data.kind)});wx.showToast({title:'草稿已生成'});},
 input(e){this.setData({content:e.detail.value});},
 toggleBig(){this.setData({big:!this.data.big});},
 save(){if(!this.data.content){wx.showToast({title:'先生成草稿',icon:'none'});return;}const s=store.load();const unit=D.UNITS[this.data.unitIdx];
  s.lessons.unshift({id:store.uid(),title:unit.name+' '+(this.data.kind==='lesson'?'教案':'教研笔记'),
   kind:this.data.kind,content:this.data.content,createdAt:Date.now()});store.save(s);
  wx.showToast({title:'已存档'});this.refresh();},
 open(e){const item=this.data.archives[e.currentTarget.dataset.i];this.setData({content:item.content});},
 del(e){const s=store.load();s.lessons.splice(e.currentTarget.dataset.i,1);store.save(s);this.refresh();},
 weekPlan(){const plan=SP.buildWeekPlan({unit:3,lessonIndex:0,perWeek:5,schedule:[],now:new Date()});
  this.setData({plan:plan.map(x=>x.date+' '+x.dayText+' '+x.title+'｜'+x.focus).join('\n')});wx.showToast({title:'下周教案已排好'});},
 classifyArchives(){const s=store.load();const g=SP.groupLessons(s.lessons);
  this.setData({groups:g.length?g.map(x=>x.name+'：'+x.count+'篇').join('\n'):'暂无存档，先生成并存档教案/教研。'});wx.showToast({title:'已按知识点归类'});},
 exportDoc(){if(!this.data.content){wx.showToast({title:'先生成草稿',icon:'none'});return;}
  const unit=D.UNITS[this.data.unitIdx];
  const title=unit.name+' '+unit.title+' '+(this.data.kind==='lesson'?'教案':'教研笔记');
  try{const bytes=PP.buildTextPdf(title,this.data.content);
   E.shareBinaryFile(title+'.pdf',bytes).then(()=>wx.showToast({title:'请选择发送/保存'}))
    .catch(err=>wx.showModal({title:'导出提示',content:'文件分享失败：'+((err&&(err.errMsg||err.message))||'请重试'),showCancel:false}));
  }catch(err){wx.showModal({title:'导出失败',content:err.message,showCancel:false});}}});
