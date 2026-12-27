const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');
const store=require('../../utils/store.js');const FI=require('../../utils/fileImport.js');
const SA=require('../../utils/scoreAnalytics.js');const INS=require('../../utils/insights.js');
const SR=require('../../utils/scoreReport.js');const DF=require('../../utils/dataFixes.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{className:'23班',examName:'限时训练',fullScore:'',paste:'',itemFulls:'',
  stats:null,items:[],bands:[],alignText:'',report:'',history:[],smart:'',parentText:''},
 onShow(){const s=store.load();this.setData({history:s.exams.map(x=>x.className+' '+x.name)});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 pickClass(e){this.setData({className:e.currentTarget.dataset.v});wx.showToast({title:'已选'+e.currentTarget.dataset.v,icon:'none'});},
 importExcel(){FI.pickExcelText((text,name)=>{this.setData({paste:text});
   wx.showToast({title:'已导入'+name,icon:'none'});this.analyze();});},
 demo(){wx.showToast({title:'已填入示例，点分析'});
  this.setData({paste:'张三 68\n李四 45\n王五 72\n赵六 38\n钱七 55\n孙八 61\n周九 49\n吴十 70'});},
 analyze(){const rawRows=A.parseScores(this.data.paste);
  if(!rawRows.length){wx.showToast({title:'没有识别到成绩',icon:'none'});return;}
  const full=parseFloat(this.data.fullScore)||100;
  // 异常行拦截（任务#3）：超满分/负分/非数字不静默吞，提示老师核对
  const clean=DF.sanitizeScoreRows(rawRows,{fullScore:full});
  const rows=clean.valid.length?clean.valid:rawRows;
  const itemFulls=this.data.itemFulls.split(/[,，\s]+/).filter(Boolean).map(Number);
  const items=A.analyzeItems(rows,itemFulls);
  const s=store.load();
  const prev=s.exams.find(x=>x.className===this.data.className);
  const prevStats=prev?A.analyzeScores(prev.rows||[],prev.fullScore||full):null;
  const cls=s.classes.find(c=>c.name===this.data.className);
  const roster=cls?(cls.students||[]):[];
  const lastSnap=(s.criticalSnapshots||[]).filter(x=>x.className===this.data.className).pop();
  const r=SR.analyzeScores({
   students:rows,roster,fullScore:full,
   className:this.data.className,examName:this.data.examName,
   date:localISO(),
   previous:prevStats&&prevStats.n?{avg:prevStats.avg,passRate:prevStats.passRate,
     excellentRate:prevStats.excellentRate,students:prev.rows}:undefined,
   questionStats:items.map(x=>({no:x.index,knowledge:x.point||('第'+x.index+'题'),
     fullScore:x.full,avgScore:x.avg})),
   prevCriticalSnapshot:lastSnap||undefined});
  const sum=r.summary;
  const stats={n:sum.present.length,absent:sum.absentStudents.length,avg:sum.avg,
   median:sum.median,max:sum.max,min:sum.min,passCount:sum.passCount,
   passRate:sum.passRate,excellentCount:sum.excellentCount,
   excellentRate:sum.excellentRate,
   criticalPass:r.critical.passCritical,criticalExcellent:r.critical.excellentCritical};
  const maxBand=Math.max.apply(null,r.bands.map(b=>b.count).concat([1]));
  const bands=r.bands.map(b=>Object.assign({},b,{pct:Math.round(b.count/maxBand*100)}));
  const notes=[];
  if(clean.invalid.length)notes.push('有'+clean.invalid.length+'行成绩异常（超满分/负分等），已剔除，请核对原表。');
  const al=r.alignment;
  if(al.duplicateInScores.length)notes.push('成绩重名：'+al.duplicateInScores.join('、'));
  if(al.notInRoster.length&&roster.length)notes.push('名单外学生：'+al.notInRoster.join('、')+'（转学生或姓名写错？）');
  if(al.noScoreNames.length)notes.push('名单里有、成绩里没有：'+al.noScoreNames.join('、'));
  if(al.absentNames.length)notes.push('缺考：'+al.absentNames.join('、'));
  this.rows=rows;this.reportResult=r;this.reportOriginal=r.reportText;
  this.setData({stats,items,bands,alignText:notes.join('\n'),report:r.reportText});
  wx.showToast({title:'分析完成'});},
 saveExam(){if(!this.rows){wx.showToast({title:'先分析',icon:'none'});return;}
  const s=store.load();
  s.exams.unshift({id:store.uid(),name:this.data.examName,className:this.data.className,
   fullScore:parseFloat(this.data.fullScore)||100,rows:this.rows,createdAt:Date.now()});
  // 临界生快照存新集合 criticalSnapshots，下次自动对比过线
  if(this.reportResult&&this.reportResult.criticalSnapshot){
   s.criticalSnapshots=(s.criticalSnapshots||[]).concat(
    [Object.assign({id:store.uid()},this.reportResult.criticalSnapshot)]).slice(-20);
   const weak=(this.reportResult.weakFeed.forPaper.knowledgePoints||[])
    .map(x=>x.knowledge||x.name||x).filter(Boolean).slice(0,5);
   if(weak.length){s.weakPoints=weak;s.weakUpdatedAt=Date.now();}
  }
  store.save(s);
  wx.showToast({title:'已保存，下次自动对比'});this.onShow();},
 exportReport(){if(!this.data.report){wx.showToast({title:'先分析生成报告',icon:'none'});return;}
  wx.showToast({title:'正在导出…',icon:'none'});
  // 未改动的报告用六节版式导出；老师改过则按改后文字导出
  const html=(this.reportResult&&this.data.report===this.reportOriginal)
   ?this.reportResult.reportHtml
   :E.textToDocHtml('成绩分析报告',this.data.report);
  E.shareTextFile(this.data.className+'成绩分析报告.doc',html)
   .catch(()=>E.copyText(this.data.report));},
 smartAnalyze(){const s=store.load();
  const exams=s.exams.filter(x=>x.className===this.data.className).slice().reverse()
   .map(x=>({name:x.name,className:x.className,fullScore:x.fullScore,
     scores:(x.rows||[]).map(r=>({name:r.name,score:r.score}))}));
  if(!exams.length){wx.showToast({title:'先保存至少一次成绩',icon:'none'});return;}
  const r=SA.analyzeScores(exams,{className:this.data.className});
  const lines=['已保存考试 '+exams.length+' 次'];
  if(r.decliningWarnings.length)lines.push('连续退步预警：'+r.decliningWarnings.map(x=>x.name).join('、'));
  if(r.improvingStudents.length)lines.push('进步明显：'+r.improvingStudents.slice(0,5).map(x=>x.name).join('、'));
  if(r.criticalSprintList.length)lines.push('临界冲刺名单：'+r.criticalSprintList.map(x=>x.name+'（差'+x.gap+'分）').join('、'));
  if(r.weakKnowledge.length)lines.push('薄弱知识点：'+r.weakKnowledge.slice(0,5).map(x=>x.knowledge).join('、')+'（已自动带入组题页）');
  const warn=INS.declineWarnings(s.exams.filter(x=>x.className===this.data.className));
  if(warn.length)lines.push('得分率连续下降：'+warn.map(x=>x.name).join('、'));
  this.setData({smart:lines.join('\n')});wx.showToast({title:'智能分析完成'});},
 parentMsg(){if(!this.rows){wx.showToast({title:'先分析成绩',icon:'none'});return;}
  if(this.reportResult&&this.reportResult.parentMessages.length){
   this.setData({parentText:this.reportResult.parentMessages
    .map(m=>(m.name?m.name+'：':'')+(m.message||m.text||m)).join('\n\n')});
  }else{
   const s=store.load();const prev=s.exams.find(x=>x.className===this.data.className);
   const first=this.rows[0];
   const prevRow=prev?(prev.rows||[]).find(r=>r.name===first.name):null;
   this.setData({parentText:SA.parentMessage({name:first.name,latestScore:first.score,
    previousScore:prevRow?prevRow.score:undefined,
    fullScore:parseFloat(this.data.fullScore)||100})});
  }
  wx.showToast({title:'话术已生成'});},
 exportCsv(){if(!this.rows){wx.showToast({title:'先分析成绩',icon:'none'});return;}
  const csv=E.rowsToCsv([['姓名','分数']].concat(this.rows.map(r=>[r.name,r.score])));
  E.shareTextFile(this.data.className+'成绩.csv',csv).catch(()=>E.copyText(csv));}});
