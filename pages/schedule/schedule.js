const D=require('../../utils/data.js');const store=require('../../utils/store.js');const INS=require('../../utils/insights.js');
const CYCLE=['','23','24','23/24','背','班会'];
Page({data:{periods:D.PERIODS,weekdays:D.WEEKDAYS,grid:[],todayIdx:0,tempName:'',tempStart:'',tempEnd:'',temps:[],activeTemp:'',insight:''},
 onShow(){this.refresh();},
 refresh(){const s=store.load();let wd=new Date().getDay()-1;if(wd<0)wd=6;
  const today=new Date().toISOString().slice(0,10);
  const temp=s.tempSchedules.find(t=>t.start<=today&&today<=t.end);
  this.setData({grid:temp?temp.grid:s.schedule,todayIdx:wd,temps:s.tempSchedules,
   activeTemp:temp?temp.name:'',
   insight:[(INS.nextClass(s)||{}).message,INS.leaveWarning(s).message,INS.swapSummary(s).message].filter(Boolean).join('\n')});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 tapCell(e){const i=e.currentTarget.dataset.i,j=e.currentTarget.dataset.j;
  const s=store.load();const today=new Date().toISOString().slice(0,10);
  const temp=s.tempSchedules.find(t=>t.start<=today&&today<=t.end);
  const grid=temp?temp.grid:s.schedule;
  const cur=grid[i][j];const next=CYCLE[(CYCLE.indexOf(cur)+1)%CYCLE.length];
  grid[i][j]=next;store.save(s);this.refresh();},
 addTemp(){if(!this.data.tempStart||!this.data.tempEnd){wx.showToast({title:'选起止日期',icon:'none'});return;}
  const s=store.load();s.tempSchedules.unshift({id:store.uid(),name:this.data.tempName||'临时课表',
   start:this.data.tempStart,end:this.data.tempEnd,grid:JSON.parse(JSON.stringify(s.schedule))});
  store.save(s);wx.showToast({title:'已创建，生效期内点格子修改'});this.refresh();},
 delTemp(e){const s=store.load();s.tempSchedules.splice(e.currentTarget.dataset.i,1);store.save(s);this.refresh();}});
