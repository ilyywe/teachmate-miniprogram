// 课表/班级智能（适配本应用本地数据结构）：下节课提醒、请假额度预警、调课欠课、进步曲线、退步预警
const D=require('./const.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
function todayGrid(state,date){
  const iso=localISO(date);
  const temp=(state.tempSchedules||[]).find(t=>t.start<=iso&&iso<=t.end);
  return temp?temp.grid:state.schedule;
}
function nextClass(state,now){
  now=now||new Date();
  for(let off=0;off<8;off++){ const d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+off);
    let wd=d.getDay()-1; if(wd<0)wd=6;
    const grid=todayGrid(state,d);
    for(let i=0;i<grid.length;i++){ const cell=grid[i][wd]; if(!cell)continue;
      const time=(D.PERIODS[i]||[])[1]||''; const start=time.split('-')[0];
      if(off===0&&start){ const [h,m]=start.split(':').map(Number);
        const at=new Date(d); at.setHours(h,m||0,0,0);
        if(at<now) continue;
        const mins=Math.round((at-now)/60000);
        return {date:localISO(d),period:D.PERIODS[i][0],cell,minutesUntil:mins,
          message:mins<=15?'马上上课：'+D.PERIODS[i][0]+' '+cell+'（'+mins+'分钟后）':'下一节：'+D.PERIODS[i][0]+' '+start+' '+cell};
      }
      return {date:localISO(d),period:D.PERIODS[i][0],cell,minutesUntil:null,
        message:'下一节：'+(off===0?'今天':off===1?'明天':D.WEEKDAYS[wd])+' '+D.PERIODS[i][0]+' '+start+' '+cell};
    } }
  return null;
}
function leaveWarning(state,month){
  const cfg=state.leaveConfig||{maxTimes:4,maxHoursEach:2,halfDayFee:50};
  const m=month||localISO().slice(0,7);
  const list=(state.leaves||[]).filter(l=>String(l.date).slice(0,7)===m);
  const temp=list.filter(l=>l.type==='temp'), half=list.filter(l=>l.type==='half');
  const over=temp.filter(l=>(l.hours||0)>cfg.maxHoursEach);
  const left=Math.max(0,cfg.maxTimes-temp.length);
  let level='ok',message='本月临时假已用'+temp.length+'/'+cfg.maxTimes+'次，还剩'+left+'次。';
  if(temp.length>=cfg.maxTimes){level='danger';message='本月临时假已用完（'+temp.length+'/'+cfg.maxTimes+'次），再请将超额扣钱。';}
  else if(left===1){level='warn';message='本月临时假只剩1次，请谨慎使用。';}
  if(over.length)message+=' 有'+over.length+'次超过'+cfg.maxHoursEach+'小时，可能扣钱。';
  if(half.length)message+=' 半天假'+half.length+'次，扣'+(half.length*cfg.halfDayFee)+'元。';
  return {level,message,used:temp.length,left,halfCount:half.length};
}
function swapSummary(state){
  const list=state.swaps||[]; const open=list.filter(s=>!s.settled);
  const by={}; open.forEach(s=>{by[s.colleague]=(by[s.colleague]||0)+1;});
  return {open:open.length,byColleague:by,
    message:open.length?('有'+open.length+'节调课/代课未结清：'+Object.keys(by).map(k=>k+' '+by[k]+'节').join('、')):'调课代课已全部结清。'};
}
function studentCurves(exams){
  const map={};
  (exams||[]).slice().reverse().forEach(ex=>{ (ex.rows||[]).forEach(r=>{
    if(typeof r.score!=='number')return;
    (map[r.name]=map[r.name]||[]).push({exam:ex.name,score:r.score,rate:Math.round(r.score/(ex.fullScore||75)*100)}); }); });
  return Object.keys(map).map(name=>{ const pts=map[name];
    const trend=pts.length>1?pts[pts.length-1].rate-pts[0].rate:0;
    let declines=0; for(let i=pts.length-1;i>0;i--){ if(pts[i].rate<pts[i-1].rate)declines++; else break; }
    return {name,points:pts,trend,declines}; }).sort((a,b)=>b.declines-a.declines||a.trend-b.trend);
}
function declineWarnings(exams){ return studentCurves(exams).filter(s=>s.declines>=2); }
module.exports={nextClass,leaveWarning,swapSummary,studentCurves,declineWarnings};
