// 最终优化版整合测试：真docx导出 / 六节成绩报告 / 数据修复 / 薄弱点闭环
const assert=require('assert');
const SE=require('../utils/smartExam.js');
const PD=require('../utils/paperDocx.js');
const SR=require('../utils/scoreReport.js');
const DF=require('../utils/dataFixes.js');
const store=require('../utils/store.js');
let pass=0;
function ok(cond,name){assert(cond,name);pass++;console.log('PASS',name);}
function docXml(bytes){
  // docx 是 store 方式 zip，document.xml 原文可直接检索
  return Buffer.from(bytes).toString('utf8');
}
// 1. 20 单元逐个组卷 + 真 docx 学生/教师版
for(const k of SE.UNIT_KEYS){
  const p=SE.composeSmart({unitKeys:[k],seed:11});
  const stu=PD.buildDocxBytes(p,{maker:'张老师',reviewer:'李老师'},false);
  const tea=PD.buildDocxBytes(p,{maker:'张老师',reviewer:'李老师'},true);
  assert(stu[0]===0x50&&stu[1]===0x4B,k+' docx zip 头');
  const sx=docXml(stu),tx=docXml(tea);
  assert(!sx.includes('参考答案'),k+' 学生版无答案');
  assert(tx.includes('参考答案'),k+' 教师版有答案');
  assert(sx.includes('word/media/emblem.png'),k+' 校徽嵌入');
  assert(sx.includes('20636')&&sx.includes('landscape'),k+' B4横版');
  assert(sx.includes('一、完形填空(共10题，每小题1分，计10分)'),k+' 题型标题模板格式');
}
ok(true,'20单元真docx学生无答案/教师有答案/校徽/B4横版');
// 2. 考查范围文案
ok(PD.scopeText(['g8a-u5','g8a-u6'])==='初二上 Unit5-U6','考查范围 Unit5-U6');
ok(PD.scopeText(['g8b-u1'])==='初二下 Unit1','考查范围单单元');
// 3. 空号归一
ok(PD.normalizeBlankText('a (1) ______ b (2) ___',2)==='a __1__ b __2__','空号归一 (n)___');
ok(PD.normalizeBlankText('46. ____ x 47. ____',2,{numbered:true,startNo:46})
  .startsWith('46. '),'补全对话长空编号');
// 4. 成绩报告验收夹具
const r=SR.analyzeScores({
  students:[112,105,98,90,84,72,68].map((s,i)=>({name:'学生'+i,score:s}))
    .concat([{name:'缺考者',score:null}]),
  fullScore:120,className:'23班',examName:'月考',
  questionStats:[{no:1,knowledge:'比较级',fullScore:10,avgScore:4}]});
ok(r.summary.avg===89.86&&r.summary.passRate===85.71&&r.summary.excellentRate===28.57,
  '六节报告验收三数 89.86/85.71/28.57');
ok(r.bands.reduce((n,b)=>n+b.count,0)===7,'分数段合计=实考人数');
ok(r.parentMessages.length===8,'家长话术全班分层 8 人');
ok(r.weakFeed.forPaper.knowledgePoints.includes('比较级'),'薄弱点喂组题');
ok(!!r.criticalSnapshot,'临界生快照生成');
// 5. 数据修复：备份安全 / 异常行 / 名单对齐 / 冲突 / 容量
const s=store.defaultState();
s.exams.push({id:'e1',name:'月考'});s.criticalSnapshots.push({id:'c1',className:'23班'});
const bak=store.exportBackup(s);
ok(DF.safeParseBackup(bak).ok,'现行备份安全校验通过');
ok(!DF.safeParseBackup(bak.replace('月考','改考')).ok,'篡改备份被拦截');
const clean=DF.sanitizeScoreRows(
  [{name:'甲',score:80},{name:'乙',score:999},{name:'丙',score:-1}],{fullScore:120});
ok(clean.valid.length===1&&clean.invalid.length===2,'异常成绩行剔除');
const al=DF.alignScoresToRoster(
  [{no:'1',name:'甲'},{no:'2',name:'乙'}],
  [{name:'甲',score:80},{name:'丙',score:70}],{});
ok(JSON.stringify(al).includes('丙'),'名单对齐报名单外学生');
ok(DF.estimateStorageUsage(s).totalBytes>0,'存储容量估算');
// 6. store 新集合默认值 + 备份往返
const back=store.importBackup(bak);
ok(Array.isArray(back.criticalSnapshots)&&Array.isArray(back.weakPoints),
  'criticalSnapshots/weakPoints 备份往返');
console.log('\n整合测试 v3 '+pass+'/'+pass+' PASS');
