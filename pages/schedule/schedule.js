const D=require('../../utils/data.js');const store=require('../../utils/store.js');const INS=require('../../utils/insights.js');const DF=require('../../utils/dataFixes.js');
// 冲突检测（任务#3）：请假撞课、临时课表过期/区间颠倒
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
function conflictWarnings(s){
 const schedules=[];
 (s.schedule||[]).forEach((row,i)=>{const label=D.PERIODS[i]&&D.PERIODS[i][0];
  if(!/^\d+$/.test(label||''))return;
  row.forEach((cell,j)=>{if(cell)schedules.push({id:'g'+i+'-'+j,weekday:j+1,period:+label,classId:cell});});});
 const temps=(s.tempSchedules||[]).map(t=>({id:t.id,period:1,effectiveFrom:t.start,effectiveTo:t.end}));
 const r=DF.detectScheduleConflicts({schedules,tempSchedules:temps,leaves:s.leaves||[],swaps:[]},{});
 const seen={};
 return r.conflicts.filter(c=>['leave-overlaps-lesson','temp-expired','invalid-range'].includes(c.type))
  .filter(c=>{const k=c.type+c.date;if(seen[k])return false;seen[k]=1;return true;})
  .map(c=>'⚠ '+c.message);
}
const CYCLE=['','23','24','23/24','背诵','早读'];
Page({data:{periods:D.PERIODS,weekdays:D.WEEKDAYS,grid:[],todayIdx:0,tempName:'月考临时课表',tempStart:'',tempEnd:'',temps:[],activeTemp:'',insight:'',dutyText:'',dutyDate:'',locked:true,marks:{},editTempId:null,tempNames:['月考临时课表','期中临时课表','期末临时课表','调休临时课表','放假前临时课表','其他临时课表']},
 onShow(){this.refresh();wx.setNavigationBarTitle({title:'课表'});},
 refresh(){const s=store.load();let wd=new Date().getDay()-1;if(wd<0)wd=6;
  const today=localISO();
  const active=s.tempSchedules.find(t=>t.start<=today&&today<=t.end);
  const temp=this.data.editTempId===null?active:s.tempSchedules.find(t=>t.id===this.data.editTempId);
  const marks={};const now=new Date();const mon=new Date(now);mon.setDate(now.getDate()-wd);mon.setHours(0,0,0,0);
  const sun=new Date(mon);sun.setDate(mon.getDate()+6);
  (s.swaps||[]).forEach(x=>{if(x.settled||!x.date)return;const d=new Date(x.date+'T00:00:00');
   if(d<mon||d>sun)return;let j=d.getDay()-1;if(j<0)j=6;
   const txt=String(x.period||'');let label='';
   if(txt.indexOf('早读')>=0)label='早读';else if(txt.indexOf('晚2')>=0)label='晚2';
   else if(txt.indexOf('晚3')>=0)label='晚3';else{const m=txt.match(/\d+/);if(m)label=m[0];}
   const i=D.PERIODS.findIndex(p=>p[0]===label);if(i<0)return;
   marks[i+'-'+j]=x.type==='coverForMe'?{t:'被代',cls:'mark-me'}:{t:'代课',cls:'mark-other'};});
  this.setData({grid:temp?temp.grid:s.schedule,todayIdx:wd,temps:s.tempSchedules,marks,
   activeTemp:active?active.name:'',
   dutyText:s.duty&&s.duty.weekday!=null?('每月坐班：每'+D.WEEKDAYS[s.duty.weekday]+'晚上到20:30下班'):'还没选坐班',
   insight:[(INS.nextClass(s)||{}).message,INS.leaveWarning(s).message,INS.swapSummary(s).message]
    .concat(conflictWarnings(s)).filter(Boolean).join('\n')});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 toggleLock(){const locked=!this.data.locked;this.setData({locked});wx.setNavigationBarTitle({title:'课表'});clearTimeout(this._lockTimer);if(!locked)this._lockTimer=setTimeout(()=>{this.setData({locked:true});wx.setNavigationBarTitle({title:'课表'});const pages=getCurrentPages();if(pages.length&&pages[pages.length-1].route==='pages/schedule/schedule')wx.showToast({title:'已自动锁定',icon:'none'});},10*60*1000);wx.showToast({title:locked?'已锁定':'已解锁，10分钟后自动锁定'});},
 tapCell(e){if(this.data.locked){wx.showToast({title:'已锁定，长按小锁解锁',icon:'none'});return;}const i=e.currentTarget.dataset.i,j=e.currentTarget.dataset.j;
  const s=store.load();const today=localISO();
  const temp=this.data.editTempId===null?s.tempSchedules.find(t=>t.start<=today&&today<=t.end):s.tempSchedules.find(t=>t.id===this.data.editTempId);
  const grid=temp?temp.grid:s.schedule;
  const cur=grid[i][j];const next=CYCLE[(CYCLE.indexOf(cur)+1)%CYCLE.length];
  grid[i][j]=next;store.save(s);this.refresh();},
 pickTempName(e){this.setData({tempName:this.data.tempNames[+e.detail.value]});},
 addTemp(){if(!this.data.tempStart||!this.data.tempEnd){wx.showToast({title:'选起止日期',icon:'none'});return;}
  if(this.data.tempEnd<this.data.tempStart){wx.showToast({title:'结束日期不能早于开始',icon:'none'});return;}
  const s=store.load();
  if(s.tempSchedules.some(t=>this.data.tempStart<=t.end&&t.start<=this.data.tempEnd)){
   wx.showToast({title:'与已有临时课表日期重叠',icon:'none'});return;}
  const id=store.uid();
  s.tempSchedules.unshift({id,name:this.data.tempName||'临时课表',
   start:this.data.tempStart,end:this.data.tempEnd,grid:D.PERIODS.map(()=>['','','','','','',''])});
  store.save(s);this.setData({editTempId:id,locked:false});
  wx.showToast({title:'已创建，直接点格子填'});this.refresh();},
 pickTemp(e){const id=e.currentTarget.dataset.id;
  this.setData({editTempId:this.data.editTempId===id?'':id});this.refresh();},
 pickDuty(e){const wd=+e.detail.value;const s=store.load();
  const eveIdx=D.PERIODS.map((p,i)=>/^晚/.test(p[0])?i:-1).filter(i=>i>=0);
  const hasEve=eveIdx.some(i=>s.schedule[i]&&s.schedule[i][wd]);
  if(hasEve){wx.showModal({title:'这天有晚自习',content:'坐班要选没晚自习的晚上，换一天吧。',showCancel:false});return;}
  s.duty={weekday:wd};store.save(s);
  wx.showToast({title:'坐班已定 每'+D.WEEKDAYS[wd]});this.refresh();},
 delTemp(e){const i=e.currentTarget.dataset.i;wx.showModal({title:'删除这个临时课表？',content:'删除后找不回来。',success:r=>{if(!r.confirm)return;const s=store.load();const gone=s.tempSchedules.splice(i,1)[0];store.save(s);if(gone&&gone.id===this.data.editTempId)this.setData({editTempId:null});this.refresh();}});}});
