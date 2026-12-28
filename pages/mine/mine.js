const store=require('../../utils/store.js');
const DF=require('../../utils/dataFixes.js');
Page({data:{storageText:'',stats:{classes:0,exams:0,lessons:0,papers:0,leaves:0,swaps:0,todos:0}},
 onShow(){const s=store.load();const u=DF.estimateStorageUsage(s);
  const kb=Math.round(u.totalBytes/1024);
  const now=new Date();const month=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  this.setData({stats:{classes:(s.classes||[]).length,exams:(s.exams||[]).length,lessons:(s.lessons||[]).length,papers:(s.savedExams||[]).length,leaves:(s.leaves||[]).filter(x=>String(x.date||'').slice(0,7)===month).length,swaps:(s.swaps||[]).filter(x=>!x.settled).length,todos:(s.todos||[]).filter(t=>!t.done).length},storageText:'本机数据约 '+kb+' KB'+
   (u.warnings&&u.warnings.length?'，'+u.warnings.join('；'):'')});},
 privacy(){wx.navigateTo({url:'/pages/privacy/privacy'});},
 egg(){wx.showModal({title:'给冯老师',content:'这个小工具，是老公一点点为你做的。愿你少熬夜改卷，多一点时间休息。辛苦了，冯老师。❤️',showCancel:false,confirmText:'收下啦'});},
 feedback(){wx.setClipboardData({data:'770957815@qq.com',success:()=>wx.showToast({title:'邮箱已复制'})});},
 goPage(e){wx.navigateTo({url:e.currentTarget.dataset.u});},
 goBackup(){wx.navigateTo({url:'/pages/backup/backup'});}});
