const store=require('../../utils/store.js');const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const INS=require('../../utils/insights.js');
Page({data:{today:'',lessons:[],leaveText:'',nextText:'',leaveLeft:'',entries:[
 {t:'组题',s:'20单元智能组卷',c:'#0071e3',u:'/pages/exam/exam'},{t:'成绩报告',s:'导入自动分析',c:'#34c759',u:'/pages/scores/scores'},{t:'教案教研',s:'草稿照着抄',c:'#ff9500',u:'/pages/lesson/lesson'},
 {t:'复习提纲',s:'薄弱优先打卡',c:'#af52de',u:'/pages/review/review'},{t:'班级名单',s:'分组与预警',c:'#ff2d55',u:'/pages/classes/classes'},{t:'课表',s:'常规与临时',c:'#5ac8fa',u:'/pages/schedule/schedule'},
 {t:'临时假',s:'额度与扣款',c:'#ffcc00',u:'/pages/leave/leave'},{t:'调课代课',s:'欠课自动汇总',c:'#64d2ff',u:'/pages/swap/swap'},{t:'备份',s:'导出与恢复',c:'#8e8e93',u:'/pages/mine/mine'}]},
 onShow(){const s=store.load();const now=new Date();let wd=now.getDay()-1;if(wd<0)wd=6;
  const todayStr=now.toISOString().slice(0,10);
  const temp=s.tempSchedules.find(t=>t.start<=todayStr&&todayStr<=t.end);
  const grid=temp?temp.grid:s.schedule;
  const lessons=[];D.PERIODS.forEach((p,i)=>{const v=grid[i][wd];if(v)lessons.push(p[0]+' '+p[1]+'　'+v);});
  const month=todayStr.slice(0,7);const ls=A.leaveSummary(s.leaves,month,s.leaveConfig);
  const nc=INS.nextClass(s);const lw=INS.leaveWarning(s);
  this.setData({today:D.WEEKDAYS[wd]+(temp?'（临时课表：'+temp.name+'）':''),lessons,
   nextText:nc?(nc.minutesUntil!=null?nc.minutesUntil+'分钟后':'第'+nc.period+'节 '+nc.cell+'班'):'无',
   leaveLeft:lw.left,
   leaveText:[(nc||{}).message,lw.message,INS.swapSummary(s).open?INS.swapSummary(s).message:''].filter(Boolean).join('\n')});},
 go(e){const u=e.currentTarget.dataset.u;
  if(['/pages/home/home','/pages/exam/exam','/pages/scores/scores','/pages/schedule/schedule','/pages/mine/mine'].includes(u))wx.switchTab({url:u});
  else wx.navigateTo({url:u});}});
