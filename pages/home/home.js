const store=require('../../utils/store.js');const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const INS=require('../../utils/insights.js');
Page({data:{today:'',lessons:[],leaveText:'',entries:[
 {t:'组题',u:'/pages/exam/exam'},{t:'成绩报告',u:'/pages/scores/scores'},{t:'教案教研',u:'/pages/lesson/lesson'},
 {t:'复习提纲',u:'/pages/review/review'},{t:'班级名单',u:'/pages/classes/classes'},{t:'课表',u:'/pages/schedule/schedule'},
 {t:'临时假',u:'/pages/leave/leave'},{t:'调课代课',u:'/pages/swap/swap'},{t:'备份',u:'/pages/mine/mine'}]},
 onShow(){const s=store.load();const now=new Date();let wd=now.getDay()-1;if(wd<0)wd=6;
  const todayStr=now.toISOString().slice(0,10);
  const temp=s.tempSchedules.find(t=>t.start<=todayStr&&todayStr<=t.end);
  const grid=temp?temp.grid:s.schedule;
  const lessons=[];D.PERIODS.forEach((p,i)=>{const v=grid[i][wd];if(v)lessons.push(p[0]+' '+p[1]+'　'+v);});
  const month=todayStr.slice(0,7);const ls=A.leaveSummary(s.leaves,month,s.leaveConfig);
  this.setData({today:D.WEEKDAYS[wd]+(temp?'（临时课表：'+temp.name+'）':''),lessons,
   leaveText:[(INS.nextClass(s)||{}).message,INS.leaveWarning(s).message].filter(Boolean).join('\n')});},
 go(e){const u=e.currentTarget.dataset.u;
  if(['/pages/home/home','/pages/exam/exam','/pages/scores/scores','/pages/schedule/schedule','/pages/mine/mine'].includes(u))wx.switchTab({url:u});
  else wx.navigateTo({url:u});}});
