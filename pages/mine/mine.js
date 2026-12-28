const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');
const DF=require('../../utils/dataFixes.js');
Page({data:{importText:'',storageText:'',stats:{classes:0,exams:0,lessons:0,papers:0,leaves:0,swaps:0,todos:0}},
 onShow(){const s=store.load();const u=DF.estimateStorageUsage(s);
  const kb=Math.round(u.totalBytes/1024);
  this.setData({stats:{classes:(s.classes||[]).length,exams:(s.exams||[]).length,lessons:(s.lessons||[]).length,papers:(s.savedExams||[]).length,leaves:(s.leaves||[]).length,swaps:(s.swaps||[]).length,todos:(s.todos||[]).filter(t=>!t.done).length},storageText:'本机数据约 '+kb+' KB'+
   (u.warnings&&u.warnings.length?'，'+u.warnings.join('；'):'')});},
 input(e){this.setData({importText:e.detail.value});},
 backup(){const s=store.load();const json=store.exportBackup(s);
  E.shareTextFile('教师工作台备份.json',json).catch(()=>E.copyText(json));},
 restoreFile(){wx.chooseMessageFile({count:1,type:'file',extension:['json','txt'],
   success:res=>{const f=res.tempFiles&&res.tempFiles[0];if(!f)return;
    wx.getFileSystemManager().readFile({filePath:f.path,encoding:'utf8',
     success:r=>{this.setData({importText:String(r.data||'')});this.restore();},
     fail:()=>wx.showToast({title:'文件读取失败',icon:'none'})});},
   fail:err=>{if(err&&/cancel/i.test(err.errMsg||''))return;
    wx.showToast({title:'选文件失败',icon:'none'});}});},
 restore(){
  // 安全校验（任务#3）：损坏/篡改的备份拒绝导入，绝不覆盖现有数据；
  // 老备份无校验和放行但明确提醒
  const parsed=DF.safeParseBackup(this.data.importText,{allowMissingChecksum:true});
  if(!parsed.ok){
   // 兼容最早期无 app 标记的备份：交给 store 再判一次，仍失败才报错
   try{const obj=store.importBackup(this.data.importText);
    this.confirmRestore(obj,'这是旧版备份，请确认数据无误。');
   }catch(e){wx.showModal({title:'备份无法恢复',
     content:parsed.error||'备份内容不正确，未覆盖当前数据。',showCancel:false});}
   return;
  }
  let obj;
  try{obj=store.importBackup(this.data.importText);}
  catch(e){wx.showModal({title:'备份无法恢复',content:'备份校验失败，未覆盖当前数据。',showCancel:false});return;}
  this.confirmRestore(obj,(parsed.warnings||[]).join('；'));
 },
 confirmRestore(obj,note){
  wx.showModal({title:'恢复备份',
   content:'将覆盖当前全部数据，确定吗？'+(note?'\n'+note:''),
   success:r=>{if(r.confirm){store.save(obj);wx.showToast({title:'已恢复'});this.onShow();}}});
 },
 clearAll(){wx.showModal({title:'清空数据',content:'将删除本机全部数据（班级、成绩、课表等），确定吗？',success:r=>{
   if(r.confirm){store.save(store.defaultState());wx.showToast({title:'已清空'});this.onShow();}}});},
 privacy(){wx.navigateTo({url:'/pages/privacy/privacy'});},
  egg(){wx.showModal({title:'给冯老师',content:'这个小工具，是老公一点点为你做的。愿你少熬夜改卷，多一点时间休息。辛苦了，冯老师。❤️',showCancel:false,confirmText:'收下啦'});},
 feedback(){wx.setClipboardData({data:'770957815@qq.com',success:()=>wx.showToast({title:'邮箱已复制'})});},
 goPage(e){wx.navigateTo({url:e.currentTarget.dataset.u});},
 goScores(){wx.navigateTo({url:'/pages/scores/scores'});},
 goBackup(){wx.navigateTo({url:'/pages/backup/backup'});}});
