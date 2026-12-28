const A=require('../../utils/algo.js');const store=require('../../utils/store.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{date:'',period:'',colleague:'',type:'coverForOther',list:[],summary:[]},
 onShow(){this.refresh();},
 refresh(){const s=store.load();this.setData({list:s.swaps,summary:A.swapSummary(s.swaps),
  date:this.data.date||localISO()});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 setType(e){this.setData({type:e.currentTarget.dataset.k});},
 add(){if(!this.data.colleague){wx.showToast({title:'填同事姓名',icon:'none'});return;}
  const s=store.load();s.swaps.unshift({id:store.uid(),date:this.data.date,period:this.data.period,
   colleague:this.data.colleague,type:this.data.type,settled:false});store.save(s);
  wx.showToast({title:'课表已同步更新'});this.refresh();},
 settle(e){const s=store.load();s.swaps[e.currentTarget.dataset.i].settled=true;store.save(s);this.refresh();},
 del(e){const i=e.currentTarget.dataset.i;wx.showModal({title:'删除这条记录？',content:'课表标记会一并去掉。',success:r=>{if(!r.confirm)return;const s=store.load();s.swaps.splice(i,1);store.save(s);this.refresh();}});}});
