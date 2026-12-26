const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');const FI=require('../../utils/fileImport.js');const SA=require('../../utils/scoreAnalytics.js');const INS=require('../../utils/insights.js');
Page({data:{className:'23班',examName:'限时训练',fullScore:75,paste:'',itemFulls:'',stats:null,items:[],report:'',history:[],smart:'',parentText:''},
 onShow(){const s=store.load();this.setData({history:s.exams.map(x=>x.className+' '+x.name)});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 importExcel(){FI.pickExcelText((text,name)=>{this.setData({paste:text});
   wx.showToast({title:'已导入'+name,icon:'none'});this.analyze();});},
 demo(){this.setData({paste:'张三 68\n李四 45\n王五 72\n赵六 38\n钱七 55\n孙八 61\n周九 49\n吴十 70'});},
 analyze(){const rows=A.parseScores(this.data.paste);
  if(!rows.length){wx.showToast({title:'没有识别到成绩',icon:'none'});return;}
  const full=parseFloat(this.data.fullScore)||75;
  const stats=A.analyzeScores(rows,full);
  const itemFulls=this.data.itemFulls.split(/[,，\s]+/).filter(Boolean).map(Number);
  const items=A.analyzeItems(rows,itemFulls);
  const s=store.load();const prev=s.exams.find(x=>x.className===this.data.className);
  const progress=prev?A.progressCompare(prev.rows,rows):null;
  const report=A.reportText({className:this.data.className,examName:this.data.examName},stats,items,progress);
  this.rows=rows;this.setData({stats,items,report});},
 saveExam(){if(!this.rows){wx.showToast({title:'先分析',icon:'none'});return;}
  const s=store.load();s.exams.unshift({id:store.uid(),name:this.data.examName,className:this.data.className,
   fullScore:parseFloat(this.data.fullScore)||75,rows:this.rows,createdAt:Date.now()});store.save(s);
  wx.showToast({title:'已保存，下次自动对比进步退步'});this.onShow();},
 exportReport(){E.shareTextFile(this.data.className+'成绩分析报告.doc',E.textToDocHtml('成绩分析报告',this.data.report))
   .catch(()=>E.copyText(this.data.report));},
 smartAnalyze(){const s=store.load();const exams=s.exams.filter(x=>x.className===this.data.className).slice().reverse()
   .map(x=>({name:x.name,className:x.className,fullScore:x.fullScore,scores:(x.rows||[]).map(r=>({name:r.name,score:r.score}))}));
  if(!exams.length){wx.showToast({title:'先保存至少一次成绩',icon:'none'});return;}
  const r=SA.analyzeScores(exams,{className:this.data.className});
  const lines=['已保存考试 '+exams.length+' 次'];
  if(r.decliningWarnings.length)lines.push('连续退步预警：'+r.decliningWarnings.map(x=>x.name).join('、'));
  if(r.improvingStudents.length)lines.push('进步明显：'+r.improvingStudents.slice(0,5).map(x=>x.name).join('、'));
  if(r.criticalSprintList.length)lines.push('临界冲刺名单：'+r.criticalSprintList.map(x=>x.name+'（差'+x.gap+'分）').join('、'));
  if(r.weakKnowledge.length)lines.push('薄弱知识点：'+r.weakKnowledge.slice(0,5).map(x=>x.knowledge).join('、')+'（可填到组题页加重）');
  const warn=INS.declineWarnings(s.exams.filter(x=>x.className===this.data.className));
  if(warn.length)lines.push('得分率连续下降：'+warn.map(x=>x.name).join('、'));
  this.setData({smart:lines.join('\n')});},
 parentMsg(){if(!this.rows){wx.showToast({title:'先分析成绩',icon:'none'});return;}
  const s=store.load();const prev=s.exams.find(x=>x.className===this.data.className);
  const first=this.rows[0];const prevRow=prev?(prev.rows||[]).find(r=>r.name===first.name):null;
  this.setData({parentText:SA.parentMessage({name:first.name,latestScore:first.score,
   previousScore:prevRow?prevRow.score:undefined,fullScore:parseFloat(this.data.fullScore)||75})});},
 exportCsv(){if(!this.rows)return;const csv=E.rowsToCsv([['姓名','分数']].concat(this.rows.map(r=>[r.name,r.score])));
  E.shareTextFile(this.data.className+'成绩.csv',csv).catch(()=>E.copyText(csv));}});
