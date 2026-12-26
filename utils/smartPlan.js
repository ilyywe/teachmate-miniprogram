// 教案/提纲智能引擎：纯函数，可单测。
const {UNITS}=require('./unitMeta.js');
const DAY='一二三四五六日';
function fmt(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function weekday(d){const w=d.getDay();return w===0?7:w;}
function tomorrowInfo(schedule,tempSchedule,now){
 const t=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
 const ds=fmt(t),wd=weekday(t);
 return {date:ds,dayText:'星期'+DAY[wd-1],
  lessons:(schedule||[]).filter(x=>x.weekday===wd).sort((a,b)=>a.time.localeCompare(b.time)),
  temp:(tempSchedule||[]).filter(x=>x.date===ds)};
}
function nextWeekDates(now){
 const base=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 const offset=8-weekday(base); // 下周一
 return [0,1,2,3,4,5,6].map(i=>{const d=new Date(base);d.setDate(base.getDate()+offset+i);
  return {date:fmt(d),weekday:i+1,dayText:'星期'+DAY[i]};});
}
// 按单元进度排下周教案：从当前课时序号起，顺延到后续单元；日期优先落在有课表的日子
function buildWeekPlan(opts){
 const {unit,lessonIndex,perWeek,schedule,now}=opts;
 const days=nextWeekDates(now);
 const teachingDays=days.filter(d=>(schedule||[]).some(s=>s.weekday===d.weekday));
 const slots=(teachingDays.length?teachingDays:days.slice(0,5));
 const seq=[];
 let ui=UNITS.findIndex(u=>u.unit===unit);if(ui<0)ui=0;
 let li=lessonIndex||0;
 while(seq.length<perWeek&&ui<UNITS.length){
  const u=UNITS[ui];
  while(li<u.lessons.length&&seq.length<perWeek){
   seq.push({unit:u.unit,label:u.label,unitTitle:u.title,...u.lessons[li]});li++;
  }
  ui++;li=0;
 }
 return seq.map((s,i)=>{
  const day=slots[Math.min(slots.length-1,Math.floor(i*slots.length/Math.max(1,seq.length)))];
  const classes=(schedule||[]).filter(x=>x.weekday===day.weekday);
  return {...s,date:day.date,dayText:day.dayText,
   classText:classes.length?classes.map(c=>c.time+' '+c.className).join('；'):'（课表未排，日期待定）',
   title:s.label+' '+s.section+' 教案',
   content:['日期：'+day.date+' '+day.dayText+'  '+ (classes.length?classes.map(c=>c.time+' '+c.className).join('；'):''),
    '课题：Unit '+s.unit+' '+s.unitTitle+' — '+s.section,
    '教学重点：'+s.focus,'','教学目标：','1. 知识目标：掌握本课重点词汇与句型',
    '2. 能力目标：能在情境中运用本课语言','3. 情感目标：积极参与课堂活动','',
    '教学过程：','Step 1 Warm-up 复习导入','Step 2 Presentation 新授：'+s.focus,
    'Step 3 Practice 操练与小组活动','Step 4 Production 输出任务','Step 5 Summary & Homework','',
    '作业：'+s.homework,'','板书设计：','','教学反思：'].join('\n')};
 });
}
// 教研笔记按知识点归类：优先用手填标签，否则按关键词自动识别
const KEYWORDS=['比较级','最高级','过去进行时','一般过去时','现在完成时','unless','as soon as','so...that',
 'when/while','阅读理解','完形填空','听力','写作','词汇','语法','听写','错题','临界生','作业','课堂管理'];
function classify(lesson){
 if(lesson.tags&&lesson.tags.length)return lesson.tags;
 const text=(lesson.title||'')+' '+(lesson.content||'');
 const hits=KEYWORDS.filter(k=>text.toLowerCase().includes(k.toLowerCase()));
 return hits.length?hits:['未分类'];
}
function groupLessons(lessons){
 const map={};
 (lessons||[]).forEach(l=>classify(l).forEach(t=>{(map[t]=map[t]||[]).push(l);}));
 return Object.keys(map).sort((a,b)=>map[b].length-map[a].length)
  .map(name=>({name,count:map[name].length,lessons:map[name]}));
}
// 复习提纲：按考试范围（单元）汇总题库知识点，薄弱优先
function buildOutline(bank,units,weakTags){
 const pool=bank.filter(q=>units.includes(q.unit));
 const freq={};
 pool.forEach(q=>q.knowledge.forEach(k=>freq[k]=(freq[k]||0)+1));
 const isWeak=k=>(weakTags||[]).some(t=>k.includes(t)||t.includes(k));
 const knowledge=Object.keys(freq).map(k=>({name:k,count:freq[k],weak:isWeak(k)}))
  .sort((a,b)=>(b.weak-a.weak)||(b.count-a.count));
 const metas=UNITS.filter(u=>units.includes(u.unit));
 const lines=['考试范围：'+metas.map(u=>u.label+' '+u.title).join('；'),'',
  '一、薄弱知识点优先复习'];
 const weak=knowledge.filter(k=>k.weak);
 if(weak.length)weak.forEach((k,i)=>lines.push((i+1)+'. ★ '+k.name+'（题库出现'+k.count+'次）'));
 else lines.push('（未填写薄弱点，按出现频率排序）');
 lines.push('','二、知识点全表（按重要度）');
 knowledge.slice(0,30).forEach((k,i)=>lines.push((i+1)+'. '+(k.weak?'★ ':'')+k.name+'（'+k.count+'次）'));
 if(knowledge.length>30)lines.push('……其余'+(knowledge.length-30)+'个知识点见组卷报告');
 metas.forEach(u=>{lines.push('','三、'+u.label+' 重点','课题：'+u.title,
  '核心知识点：'+u.knowledge.join('、'));});
 lines.push('','四、易错提醒','1. 先做薄弱知识点专项，再整套限时训练',
  '2. 错题回看解析，标记仍不会的知识点');
 return {content:lines.join('\n'),knowledge,weakCount:weak.length};
}
function recitationItems(units){
 const items=[];
 UNITS.filter(u=>units.includes(u.unit)).forEach(u=>{
  u.recite.forEach((r,i)=>items.push({id:'recite-u'+u.unit+'-'+i,unit:u.unit,label:u.label,text:r,done:false}));
  items.push({id:'recite-u'+u.unit+'-words',unit:u.unit,label:u.label,text:'本单元单词默写过关',done:false});
  items.push({id:'recite-u'+u.unit+'-text',unit:u.unit,label:u.label,text:'课文熟读并能复述大意',done:false});
 });
 return items;
}
module.exports={tomorrowInfo,nextWeekDates,buildWeekPlan,classify,groupLessons,buildOutline,recitationItems};
