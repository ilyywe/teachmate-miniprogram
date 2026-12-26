const SE=require('../../utils/smartExam.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');
const DIFFS=[{name:'基础（易50 中40 难10）',v:[50,40,10]},{name:'均衡（易70 中20 难10）',v:[70,20,10]},{name:'拔高（易40 中40 难20）',v:[40,40,20]}];
Page({data:{units:SE.UNIT_KEYS.map(k=>({key:k,label:SE.BANK[k].label,sel:false})),
  diffNames:DIFFS.map(d=>d.name),diffIdx:1,weak:'',avoidRecent:true,maker:'',reviewer:'',
  summary:'',report:null,sections:[]},
 onLoad(){const u=this.data.units;u[4].sel=true;u[5].sel=true;this.setData({units:u});this.compose();},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 toggleUnit(e){const i=e.currentTarget.dataset.i;const u=this.data.units;u[i].sel=!u[i].sel;this.setData({units:u});},
 pickDiff(e){this.setData({diffIdx:+e.detail.value});},
 toggleAvoid(e){this.setData({avoidRecent:e.detail.value});},
 compose(){const keys=this.data.units.filter(u=>u.sel).map(u=>u.key);
  if(!keys.length){wx.showToast({title:'请至少选一个单元',icon:'none'});return;}
  const s=store.load();const recentIds=[];
  (s.savedExams||[]).slice(0,3).forEach(x=>(x.ids||[]).forEach(id=>recentIds.push(id)));
  try{this.paper=SE.composeSmart({unitKeys:keys,difficulty:DIFFS[this.data.diffIdx].v,
    weak:this.data.weak.split(/[,，、\s]+/).filter(Boolean),
    avoidRecent:this.data.avoidRecent,recentIds,seed:Date.now()%100000000});
  }catch(err){wx.showModal({title:'组题失败',content:err.message,showCancel:false});return;}
  const r=this.paper.report;
  this.setData({sections:this.paper.sections,report:r,
   summary:'已配卷：'+r.questionTotal+'题，满分'+r.total+'分。难度 易'+r.difficulty[0].pct+'% 中'+r.difficulty[1].pct+'% 难'+r.difficulty[2].pct+'%'+
    (r.weakTags.length?'，薄弱点命中'+r.weakHit+'题':'')+'，与近期重复'+r.recentRepeat+'个题块。'});},
 exportDoc(e){if(!this.paper){wx.showToast({title:'先组题',icon:'none'});return;}
  const withAns=e.currentTarget.dataset.ans==='1';
  const range=this.paper.report.units.join('、');
  const html=SE.paperToHtml(this.paper,{range,maker:this.data.maker,reviewer:this.data.reviewer},withAns);
  E.shareTextFile('限时训练-'+range+(withAns?'-含答案':'')+'.doc',html)
   .then(()=>wx.showToast({title:'请选择发送/保存'}))
   .catch(()=>{E.copyText(html);wx.showModal({title:'导出提示',content:'文件分享失败，内容已复制，可粘贴到Word。',showCancel:false});});
  const s=store.load();s.savedExams.unshift({id:store.uid(),range,ids:this.paper.ids,createdAt:Date.now()});
  s.savedExams=s.savedExams.slice(0,20);store.save(s);}});
