// 核心算法自测：node test/run.js
const assert = require('assert');
const A = require('../utils/algo.js');
const D = require('../utils/data.js');
const store = require('../utils/store.js');
let passed = 0;
function ok(name, fn){ fn(); passed++; console.log('PASS', name); }

ok('组题满分75且题量50', ()=>{
  for (const seed of [1,42,999,20261225]){
    const e = A.composeExam(seed);
    assert.strictEqual(e.total, 75);
    assert.strictEqual(e.readingCount, 15);
    assert.strictEqual(e.questionTotal, 50);
    assert.strictEqual(e.cloze.options.length, 10);
    assert.strictEqual(e.word.answers.length, 15);
  }
});
ok('试卷HTML含卷头五题型与答案', ()=>{
  const html = A.examToHtml(A.composeExam(7), {range:'Unit5-U6'}, true);
  ['初二英语限时训练','完形填空','阅读理解','任务型阅读','词语运用','补全对话','参考答案','40mins']
    .forEach(s=>assert(html.includes(s), s));
  const noAns = A.examToHtml(A.composeExam(7), {}, false);
  assert(!noAns.includes('参考答案'));
});
ok('成绩解析（空格/制表符/逗号）', ()=>{
  const rows = A.parseScores('张三 68\n李四\t45\n王五,72\n无分数行');
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].score, 68);
});
ok('成绩统计手工复算', ()=>{
  const rows = A.parseScores('a 75\nb 60\nc 45\nd 30');
  const s = A.analyzeScores(rows, 75);
  assert.strictEqual(s.n, 4);
  assert.strictEqual(s.avg, 52.5);
  assert.strictEqual(s.max, 75); assert.strictEqual(s.min, 30);
  assert.strictEqual(s.passCount, 3);       // 及格线45
  assert.strictEqual(s.excellentCount, 1);  // 优秀线63.75
  assert.strictEqual(s.bands.reduce((x,y)=>x+y,0), 4);
});
ok('临界生名单', ()=>{
  const rows = A.parseScores('a 42\nb 44\nc 60\nd 20');
  const s = A.analyzeScores(rows, 75);
  assert.strictEqual(s.criticalPass.length, 2); // 40-45之间
  assert.strictEqual(s.criticalExcellent.length, 1); // 60在58.75-63.75
});
ok('逐题分析得分率排序', ()=>{
  const rows = [{name:'a',score:3,items:[1,2]},{name:'b',score:1,items:[0,1]}];
  const items = A.analyzeItems(rows, [1,2]);
  assert.strictEqual(items[0].index, 1); // 第1题得分率50%最低
  assert.strictEqual(items[0].rate, 50);
  assert.strictEqual(items[1].rate, 75);
});
ok('进步退步对比', ()=>{
  const p = A.progressCompare([{name:'a',score:50},{name:'b',score:60}],
                              [{name:'a',score:65},{name:'b',score:55}]);
  assert.strictEqual(p.up[0].diff, 15);
  assert.strictEqual(p.down[0].diff, -5);
});
ok('报告文字含关键数据', ()=>{
  const rows = A.parseScores('a 70\nb 40');
  const t = A.reportText({className:'23班',examName:'月考'}, A.analyzeScores(rows,75), [], null);
  assert(t.includes('23班') && t.includes('平均分55') && t.includes('改进措施'));
});
ok('请假额度：4次内不超、第5次超', ()=>{
  const recs = [1,2,3,4].map(d=>({date:'2026-12-0'+d,type:'temp',hours:2}));
  let s = A.leaveSummary(recs, '2026-12', {});
  assert.strictEqual(s.remainTimes, 0); assert.strictEqual(s.over, false);
  const check = A.checkLeave(recs, {date:'2026-12-20',type:'temp',hours:1}, {});
  assert(check.warnings.length >= 1);
  s = A.leaveSummary(recs.concat([{date:'2026-12-20',type:'temp',hours:1}]), '2026-12', {});
  assert.strictEqual(s.over, true); assert.strictEqual(s.overTimes, 1);
});
ok('请假：单次超2小时提醒、半天扣50', ()=>{
  const check = A.checkLeave([], {date:'2026-12-20',type:'temp',hours:3}, {});
  assert(check.warnings.some(w=>w.includes('2小时')));
  const s = A.leaveSummary([{date:'2026-12-20',type:'half',hours:4}], '2026-12', {});
  assert.strictEqual(s.deduction, 50);
  const s2 = A.leaveSummary([{date:'2026-12-20',type:'half',hours:4}], '2026-12', {halfDayFee:80});
  assert.strictEqual(s2.deduction, 80);
});
ok('名单解析学号姓名', ()=>{
  const rows = A.parseRoster('1 张三\n2\t李四\n王五');
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows[0].no, '1'); assert.strictEqual(rows[2].name, '王五');
});
ok('教案/教研/提纲生成', ()=>{
  const u6 = D.UNITS.find(u=>u.name==='初二上 Unit 6');
  assert(A.lessonDraft(u6,'lesson').includes('教学目标'));
  assert(A.lessonDraft(u6,'research').includes('promise'));
  assert(A.reviewOutline(u6).includes('复习提纲'));
});
ok('调课欠课汇总', ()=>{
  const s = A.swapSummary([
    {colleague:'李老师',type:'coverForOther',settled:false},
    {colleague:'李老师',type:'coverForMe',settled:false},
    {colleague:'李老师',type:'coverForOther',settled:true}]);
  assert.strictEqual(s[0].oweMe, 1); assert.strictEqual(s[0].iOwe, 1);
});
ok('预置数据：23/24班与课表维度', ()=>{
  const st = store.defaultState();
  assert.deepStrictEqual(st.classes.map(c=>c.name), ['23班','24班']);
  assert.strictEqual(st.schedule.length, D.PERIODS.length);
  st.schedule.forEach(row=>assert.strictEqual(row.length, 7));
  const flat = st.schedule.flat();
  assert(flat.includes('23') && flat.includes('24'));
});
ok('备份JSON可往返', ()=>{
  const st = store.defaultState();
  const back = JSON.parse(JSON.stringify(st));
  assert.strictEqual(back.classes.length, 2);
});

ok('小张3夹具：满分120七人+1缺考', ()=>{
  const rows=A.parseScores('a 112\nb 105\nc 98\nd 90\ne 84\nf 72\ng 68\nh 缺考');
  const s=A.analyzeScores(rows,120);
  assert.strictEqual(s.n,7); assert.strictEqual(s.absent,1);
  assert.strictEqual(s.sum,629); assert.strictEqual(s.avg,89.86);
  assert.strictEqual(s.median,90); assert.strictEqual(s.max,112); assert.strictEqual(s.min,68);
  assert.strictEqual(s.passLine,72); assert.strictEqual(s.passCount,6);
  assert.strictEqual(s.passRateExact,85.71);
  assert.strictEqual(s.excellentLine,102); assert.strictEqual(s.excellentCount,2);
  assert.strictEqual(s.excellentRateExact,28.57);
  assert(s.criticalPass.some(x=>x.score===68));
  assert(s.criticalExcellent.some(x=>x.score===98));
  assert(!s.criticalPass.some(x=>x.score===72));
});
ok('小张3夹具：逐题得分率', ()=>{
  const q1=[5,5,4,4,3,2,1],q2=[5,4,4,3,3,2,0],q3=[4,4,3,3,2,1,1];
  const rows=q1.map((v,i)=>({name:'s'+i,score:v+q2[i]+q3[i],items:[v,q2[i],q3[i]]}));
  const items=A.analyzeItems(rows,[5,5,5]);
  const byIdx={}; items.forEach(x=>byIdx[x.index]=x);
  assert.strictEqual(byIdx[1].avg,3.43); assert.strictEqual(byIdx[1].rateExact,68.57);
  assert.strictEqual(byIdx[2].avg,3); assert.strictEqual(byIdx[2].rateExact,60);
  assert.strictEqual(byIdx[3].avg,2.57); assert.strictEqual(byIdx[3].rateExact,51.43);
});
ok('组题seed可复现+防重复+换单题型', ()=>{
  const e1=A.composeExam(12345), e2=A.composeExam(12345);
  assert.deepStrictEqual(A.examIds(e1),A.examIds(e2));
  const e3=A.composeExam(999,A.examIds(e1));
  assert.strictEqual(A.examIds(e3).filter(id=>A.examIds(e1).includes(id)).length,0);
  const e4=A.replaceSection(e1,'cloze',777);
  assert.notStrictEqual(e4.cloze.id,e1.cloze.id);
  assert.strictEqual(e4.total,75); assert.strictEqual(e4.questionTotal,50);
  assert(D.CLOZE.length>=3 && D.TASK.length>=3 && D.WORDUSE.length>=3 && D.DIALOGUE.length>=3);
  ['A','B','C','D'].forEach(k=>assert(D.READING[k].length>=3));
});
ok('备份校验和：往返与篡改拦截', ()=>{
  const st=store.defaultState(); st.leaves.push({id:'x',date:'2026-12-01',type:'temp',hours:1});
  const text=store.exportBackup(st);
  const back=store.importBackup(text);
  assert.strictEqual(back.leaves.length,1); assert.strictEqual(back.classes.length,2);
  assert.throws(()=>store.importBackup(text.replace('23班','99班')));
  const legacy=store.importBackup(JSON.stringify(st)); // 旧版无校验和兼容
  assert.strictEqual(legacy.classes.length,2);
});

ok('xlsx直读真实文件（openpyxl生成）', ()=>{
  const fs=require('fs'); const path=require('path');
  const {parseXlsx}=require('../utils/xlsx.js');
  const FI=require('../utils/fileImport.js');
  const buf=fs.readFileSync(path.join(__dirname,'fixtures','scores-test.xlsx'));
  const ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
  const rows=parseXlsx(ab);
  assert.strictEqual(rows[0][1],'姓名');
  const text=FI.rowsToText(rows);
  const scores=A.parseScores(text);
  assert.strictEqual(scores.length,4);
  assert.strictEqual(scores[0].name,'张三'); assert.strictEqual(scores[0].score,68);
  assert.strictEqual(scores[2].score,72);
  assert.strictEqual(scores[3].absent,true);
  const roster=A.parseRoster(text);
  assert.strictEqual(roster[0].no,'1'); assert.strictEqual(roster[0].name,'张三');
});
ok('Unit7-8组题与换题', ()=>{
  for(let seed=1;seed<=20;seed++){
    const e=A.composeExam(seed,[],'u78');
    assert.strictEqual(e.total,75); assert.strictEqual(e.readingCount,15); assert.strictEqual(e.questionTotal,50);
    const e56=A.composeExam(seed,[],'u56');
    assert.strictEqual(e56.total,75); assert.strictEqual(e56.readingCount,15);
  }
  const e=A.composeExam(5,[],'u78');
  const e2=A.replaceSection(e,'cloze',99,'u78');
  assert.notStrictEqual(e2.cloze.id,e.cloze.id);
  assert(D.CLOZE.some(x=>x.id==='c78') && D.WORDUSE.some(x=>x.id==='w78'));
  assert.strictEqual(D.UNITS.find(u=>u.name==='初二上 Unit 8').title,'食物制作');assert.strictEqual(D.UNITS.length,20);
});

console.log('\n全部通过：' + passed + ' 项');
