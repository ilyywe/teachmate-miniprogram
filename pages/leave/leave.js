const A=require('../../utils/algo.js');const store=require('../../utils/store.js');
Page({data:{summary:null,date:'',type:'temp',hours:2,reason:'',list:[],halfDayFee:50,tempOverFee:0},
 onShow(){this.refresh();},
 refresh(){const s=store.load();const month=new Date().toISOString().slice(0,7);
  this.setData({summary:A.leaveSummary(s.leaves,month,s.leaveConfig),list:s.leaves,
   halfDayFee:s.leaveConfig.halfDayFee,tempOverFee:s.leaveConfig.tempOverFee,
   date:this.data.date||new Date().toISOString().slice(0,10)});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 setType(e){this.setData({type:e.currentTarget.dataset.k});},
 saveConfig(){const s=store.load();s.leaveConfig.halfDayFee=parseFloat(this.data.halfDayFee)||50;
  s.leaveConfig.tempOverFee=parseFloat(this.data.tempOverFee)||0;store.save(s);
  wx.showToast({title:'扣费标准已保存'});this.refresh();},
 add(){const rec={id:store.uid(),date:this.data.date,type:this.data.type,
   hours:parseFloat(this.data.hours)||0,reason:this.data.reason};
  const s=store.load();const check=A.checkLeave(s.leaves,rec,s.leaveConfig);
  const doAdd=()=>{s.leaves.unshift(rec);store.save(s);wx.showToast({title:'已记录'});this.refresh();};
  if(check.warnings.length)wx.showModal({title:'请假提醒',content:check.warnings.join('；')+'。确定记录吗？',
   success:r=>{if(r.confirm)doAdd();}});
  else doAdd();},
 del(e){const s=store.load();s.leaves.splice(e.currentTarget.dataset.i,1);store.save(s);this.refresh();}});
