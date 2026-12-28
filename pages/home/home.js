const store=require('../../utils/store.js');const D=require('../../utils/const.js');const INS=require('../../utils/insights.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{today:'',lessons:[],leaveText:'',nextText:'',leaveLeft:'',tempName:'',todos:[],todoInput:'',tomorrow:'',entries:[
 {t:'组题',s:'20单元智能组卷',c:'#0071e3',u:'/pages/exam/exam'},{t:'成绩报告',s:'导入自动分析',c:'#34c759',u:'/pages/scores/scores'},{t:'教案教研',s:'草稿照着抄',c:'#ff9500',u:'/pages/lesson/lesson'},
 {t:'复习提纲',s:'薄弱优先打卡',c:'#af52de',u:'/pages/review/review'},{t:'班级名单',s:'分组与预警',c:'#ff2d55',u:'/pages/classes/classes'},{t:'课表',s:'常规与临时',c:'#5ac8fa',u:'/pages/schedule/schedule'},
 {t:'临时假',s:'额度与扣款',c:'#ffcc00',u:'/pages/leave/leave'},{t:'调课代课',s:'欠课自动汇总',c:'#64d2ff',u:'/pages/swap/swap'},{t:'备份',s:'导出与恢复',c:'#8e8e93',u:'/pages/mine/mine'}]},
 onShow(){this.refresh();clearInterval(this._t);this._t=setInterval(()=>this.refresh(),60000);},
 onHide(){clearInterval(this._t);},
 refresh(){try{this._refresh();}catch(e){console.error(e);wx.showToast({title:'数据异常，已用默认显示',icon:'none'});}},
 _refresh(){const s=store.load();const now=new Date();let wd=now.getDay()-1;if(wd<0)wd=6;
  const todayStr=localISO(now);
  const temp=s.tempSchedules.find(t=>t.start<=todayStr&&todayStr<=t.end);
  const grid=temp?temp.grid:s.schedule;
  const lessons=[];D.PERIODS.forEach((p,i)=>{const v=grid&&grid[i]?grid[i][wd]:'';if(v){const end=(p[1].split('-')[1]||p[1]).split(':');const now=new Date();const done=now.getHours()*60+now.getMinutes()>=(+end[0])*60+(+end[1]||0);lessons.push({done,period:isNaN(+p[0])?p[0]:'第'+p[0]+'节',time:p[1],cls:v==='23'||v==='24'?v+'班':v,cc:v==='23'?'c23':v==='24'?'c24':v==='23/24'?'cboth':'cother'});}});
  if(s.duty&&s.duty.weekday===wd)lessons.push({done:now.getHours()*60+now.getMinutes()>=20*60+30,period:'坐班',time:'晚上-20:30',cls:'坐班',cc:'cother'});
    const nc=INS.nextClass(s);const lw=INS.leaveWarning(s);
  this.setData({today:D.WEEKDAYS[wd]+(temp?'·临时':''),greet:now.getHours()<9?'早上好，冯老师':now.getHours()<12?'上午好，冯老师':now.getHours()<14?'中午好，记得午休':now.getHours()<18?'下午好，冯老师':'晚上好，早点休息',lessons,
   nextText:nc?(nc.minutesUntil!=null?(nc.minutesUntil>=60?Math.floor(nc.minutesUntil/60)+'小时'+(nc.minutesUntil%60?nc.minutesUntil%60+'分':'')+'后':nc.minutesUntil+'分钟后'):'明天'+nc.period):'无',
   leaveLeft:lw.left,tempName:temp?temp.name:'',
   tomorrow:(()=>{const d=new Date(now);d.setDate(d.getDate()+1);const w=(d.getDay()+6)%7;const g2=s.tempSchedules.find(t=>t.start<=localISO(d)&&localISO(d)<=t.end);const gg=g2?g2.grid:s.schedule;const list=[];D.PERIODS.forEach((pp,i)=>{const v=gg&&gg[i]?gg[i][w]:'';if(v)list.push((isNaN(+pp[0])?pp[0]:'第'+pp[0]+'节')+' '+(v==='23'||v==='24'?v+'班':v));});return list.length?D.WEEKDAYS[w]+' '+list.length+'节：'+list.join('、'):'明天没课';})(),
   todos:(s.todos||[]).slice().sort((a,b)=>(a.done-b.done)||(b.createdAt-a.createdAt)),
   leaveText:[s.duty&&s.duty.weekday===wd?'今晚坐班，到20:30下班':(s.duty&&s.duty.weekday!=null?'每月坐班：每'+D.WEEKDAYS[s.duty.weekday]+'晚上到20:30':''),(nc||{}).message,lw.message,INS.swapSummary(s).open?INS.swapSummary(s).message:''].filter(Boolean).join('\n')});},
 todoInput(e){this.setData({todoInput:e.detail.value});},
 addTodo(){const text=(this.data.todoInput||'').trim();if(!text){wx.showToast({title:'请先填写待办内容',icon:'none'});return;}
  const s=store.load();s.todos=s.todos||[];s.todos.unshift({id:store.uid(),text,done:false,createdAt:Date.now()});store.save(s);
  this.setData({todoInput:''});this.refresh();wx.showToast({title:'已添加待办',icon:'success'});},
 toggleTodo(e){const id=e.currentTarget.dataset.id;const s=store.load();const t=(s.todos||[]).find(x=>x.id===id);if(!t)return;
  t.done=!t.done;store.save(s);this.refresh();wx.showToast({title:t.done?'已完成':'已恢复',icon:'success'});},
 delTodo(e){const id=e.currentTarget.dataset.id;const s=store.load();s.todos=(s.todos||[]).filter(x=>x.id!==id);store.save(s);this.refresh();wx.showToast({title:'已删除',icon:'success'});},
 eggTap(){this._egg=(this._egg||0)+1;clearTimeout(this._eggT);this._eggT=setTimeout(()=>this._egg=0,1500);if(this._egg>=5){this._egg=0;wx.showModal({title:'被你发现啦',content:'冯老师，今天也要好好吃饭。工作再忙，也有人惦记你。❤️',showCancel:false,confirmText:'知道啦'});}},
 goTodo(){wx.switchTab({url:'/pages/todo/todo'});},
 go(e){const u=e.currentTarget.dataset.u;
  if(['/pages/home/home','/pages/exam/exam','/pages/todo/todo','/pages/schedule/schedule','/pages/mine/mine'].includes(u))wx.switchTab({url:u});
  else wx.navigateTo({url:u});}});
