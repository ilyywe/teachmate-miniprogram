const store=require('../../utils/store.js');const D=require('../../utils/const.js');const INS=require('../../utils/insights.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{today:'',greet:'',lessons:[],lessonCount:0,leaveText:'',nextText:'',leaveLeft:'',tempName:'',todos:[]},
 onShow(){this.refresh();clearInterval(this._t);this._t=setInterval(()=>this.refresh(),60000);},
 onHide(){clearInterval(this._t);},
 refresh(){try{this._refresh();}catch(e){console.error(e);wx.showToast({title:'数据异常，已用默认显示',icon:'none'});}},
 _refresh(){const s=store.load();const now=new Date();let wd=now.getDay()-1;if(wd<0)wd=6;
  const todayStr=localISO(now);
  const temp=s.tempSchedules.find(t=>t.start<=todayStr&&todayStr<=t.end);
  const grid=temp?temp.grid:s.schedule;
  const lessons=[];D.PERIODS.forEach((p,i)=>{const v=grid&&grid[i]?grid[i][wd]:'';if(v){const end=(p[1].split('-')[1]||p[1]).split(':');const done=now.getHours()*60+now.getMinutes()>=(+end[0])*60+(+end[1]||0);lessons.push({done,period:isNaN(+p[0])?p[0]:'第'+p[0]+'节',time:p[1],cls:v==='23'||v==='24'?v+'班':v,cc:v==='23'?'c23':v==='24'?'c24':v==='23/24'?'cboth':'cother'});}});
  const lessonCount=lessons.length;
  if(s.duty&&s.duty.weekday===wd)lessons.push({done:now.getHours()*60+now.getMinutes()>=20*60+30,period:'坐班',time:'晚上-20:30',cls:'坐班',cc:'cother'});
  const nc=INS.nextClass(s);const lw=INS.leaveWarning(s);
  const todos=(s.todos||[]).filter(t=>!t.done).sort((a,b)=>b.createdAt-a.createdAt).slice(0,3);
  this.setData({today:D.WEEKDAYS[wd]+(temp?'·临时':''),greet:now.getHours()<9?'早上好，冯老师':now.getHours()<12?'上午好，冯老师':now.getHours()<14?'中午好，记得午休':now.getHours()<18?'下午好，冯老师':'晚上好，早点休息',lessons,lessonCount,
   nextText:nc?(nc.minutesUntil!=null?(nc.minutesUntil>=60?Math.floor(nc.minutesUntil/60)+'小时'+(nc.minutesUntil%60?nc.minutesUntil%60+'分':'')+'后':nc.minutesUntil+'分钟后'):'明天'+nc.period):'无',
   leaveLeft:lw.left,tempName:temp?temp.name:'',todos,
   leaveText:[s.duty&&s.duty.weekday===wd?'今晚坐班，到20:30下班':(s.duty&&s.duty.weekday!=null?'每月坐班：每'+D.WEEKDAYS[s.duty.weekday]+'晚上到20:30':''),INS.swapSummary(s).open?INS.swapSummary(s).message:''].filter(Boolean).join('\n')});},
 eggTap(){this._egg=(this._egg||0)+1;clearTimeout(this._eggT);this._eggT=setTimeout(()=>this._egg=0,1500);if(this._egg>=5){this._egg=0;wx.showModal({title:'被你发现啦',content:'冯老师，今天也要好好吃饭。工作再忙，也有人惦记你。❤️',showCancel:false,confirmText:'知道啦'});}},
 goTodo(){wx.switchTab({url:'/pages/todo/todo'});}});
