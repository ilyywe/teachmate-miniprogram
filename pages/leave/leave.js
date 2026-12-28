const A=require('../../utils/algo.js');const store=require('../../utils/store.js');const G=require('../../utils/logicGuards.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{summary:null,date:'',type:'temp',hours:2,reason:'',list:[],halfDayFee:50,tempOverFee:0},
 onShow(){this.refresh();},
 refresh(){const s=store.load();const month=localISO().slice(0,7);
  this.setData({summary:A.leaveSummary(s.leaves,month,s.leaveConfig),list:s.leaves,
   halfDayFee:s.leaveConfig.halfDayFee,tempOverFee:s.leaveConfig.tempOverFee,
   date:this.data.date||localISO()});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 setType(e){const t=e.currentTarget.dataset.k;this.setData({type:t,hours:t==='half'?4:2});},
 saveConfig(){const s=store.load();s.leaveConfig.halfDayFee=parseFloat(this.data.halfDayFee)||50;
  s.leaveConfig.tempOverFee=parseFloat(this.data.tempOverFee)||0;store.save(s);
  wx.showToast({title:'扣费标准已保存'});this.refresh();},
 add(){const rec={id:store.uid(),date:this.data.date,type:this.data.type,
   hours:parseFloat(this.data.hours)||0,reason:this.data.reason};
  const s=store.load();const bad=G.validateLeaveRecord(rec);if(bad.length){wx.showToast({title:bad[0],icon:'none'});return;}
  const check=A.checkLeave(s.leaves,rec,s.leaveConfig);
  const doAdd=()=>{s.leaves.unshift(rec);store.save(s);wx.showToast({title:'已记录'});this.refresh();};
  if(check.warnings.length)wx.showModal({title:'请假提醒',content:check.warnings.join('；')+'。确定记录吗？',
   success:r=>{if(r.confirm)doAdd();}});
  else doAdd();},
 del(e){const i=e.currentTarget.dataset.i;wx.showModal({title:'删除这条记录？',content:'删除后找不回来。',success:r=>{if(!r.confirm)return;const s=store.load();s.leaves.splice(i,1);store.save(s);this.refresh();}});}});
