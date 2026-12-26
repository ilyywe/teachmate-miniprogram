// 全智能版整合测试：20单元组卷、智能模块
const assert=require('assert');
const SE=require('../utils/smartExam.js');
const SA=require('../utils/scoreAnalytics.js');
const INS=require('../utils/insights.js');
const BG=require('../utils/balancedGrouping.js');
const SP=require('../utils/smartPlan.js');
const store=require('../utils/store.js');
let n=0; const ok=(name,fn)=>{fn();n++;console.log('PASS',name);};

ok('题库覆盖20单元',()=>{assert.strictEqual(SE.UNIT_KEYS.length,20);});
SE.UNIT_KEYS.forEach(k=>{
  ok('单单元组卷 '+SE.BANK[k].label,()=>{
    const p=SE.composeSmart({unitKeys:[k],seed:42});
    assert.strictEqual(p.questionTotal,50); assert.strictEqual(p.total,75);
    assert.deepStrictEqual(p.sections.map(s=>s.blocks.reduce((m,b)=>m+b.qs.length,0)),[10,15,5,15,5]);
    const html=SE.paperToHtml(p,{range:SE.BANK[k].label},false);
    assert.ok(!html.includes('参考答案'));
    const ans=SE.paperToHtml(p,{},true); assert.ok(ans.includes('参考答案'));
  });
});
ok('多单元混组+难度报告',()=>{
  const p=SE.composeSmart({unitKeys:SE.UNIT_KEYS,difficulty:[70,20,10],seed:7});
  assert.strictEqual(p.total,75); assert.strictEqual(p.questionTotal,50);
  assert.strictEqual(p.report.difficulty.reduce((s,d)=>s+d.count,0),50);
  assert.ok(p.report.knowledge.length>10);
});
ok('薄弱加重命中',()=>{
  const p=SE.composeSmart({unitKeys:SE.UNIT_KEYS,weak:['比较级'],seed:7});
  assert.ok(p.report.weakHit>0);
});
ok('避开近期题块',()=>{
  const a=SE.composeSmart({unitKeys:SE.UNIT_KEYS,seed:11});
  const b=SE.composeSmart({unitKeys:SE.UNIT_KEYS,seed:12,avoidRecent:true,recentIds:a.ids});
  assert.ok(b.report.recentRepeat<a.ids.length);
});
ok('未选单元报错文案',()=>{assert.throws(()=>SE.composeSmart({unitKeys:['nope']}),/至少选择一个单元/);});
ok('成绩智能分析',()=>{
  const exams=[60,55,50].map((s,i)=>({name:'e'+i,fullScore:75,scores:[{name:'甲',score:s},{name:'乙',score:40+i*9}]}));
  const r=SA.analyzeScores(exams,{}); assert.strictEqual(r.decliningWarnings[0].name,'甲');
  assert.ok(SA.parentMessage({name:'甲',latestScore:50,fullScore:75}).includes('甲'));
});
ok('课表班级智能',()=>{
  const s=store.defaultState();
  s.leaves=[{date:new Date().toISOString().slice(0,7)+'-02',type:'temp',hours:1}];
  assert.ok(INS.leaveWarning(s).message.includes('还剩3次'));
  assert.ok(INS.swapSummary(s).message.includes('结清'));
  const exams=[{name:'a',fullScore:75,rows:[{name:'甲',score:60}]},{name:'b',fullScore:75,rows:[{name:'甲',score:55}]},{name:'c',fullScore:75,rows:[{name:'甲',score:50}]}];
  assert.strictEqual(INS.declineWarnings(exams.slice().reverse())[0].name,'甲');
});
ok('均衡分组',()=>{
  const st=Array.from({length:24},(_,i)=>({id:'s'+i,name:'学生'+i,score:40+i*2}));
  const r=BG.balancedGroups(st,{groupCount:4});
  assert.strictEqual(r.groups.length,4); assert.ok(r.metrics.averageRange<=5);
  assert.strictEqual(BG.pairSeats(st,{}).pairs.length,12);
});
ok('教案智能计划与归类',()=>{
  assert.strictEqual(SP.buildWeekPlan({unit:3,lessonIndex:0,perWeek:5,schedule:[],now:new Date()}).length,5);
  assert.ok(SP.groupLessons([{title:'比较级教研',content:'比较级'}])[0].name==='比较级');
});
console.log('\n整合测试 '+n+'/'+n+' PASS');
