const SE=require('../../utils/smartExam.js');const E=require('../../utils/exporter.js');
const store=require('../../utils/store.js');const G=require('../../utils/logicGuards.js');const PD=require('../../utils/paperDocx.js');const PP=require('../../utils/paperPdf.js');
const DIFFS=[{name:'基础',desc:'易50 中40 难10',v:[50,40,10]},
 {name:'均衡',desc:'易70 中20 难10',v:[70,20,10]},
 {name:'拔高',desc:'易40 中40 难20',v:[40,40,20]}];
const LET='ABCDEFG';
function unitGroups(units){
  const groups=[{name:'初二上',term:'g8a',items:[]},{name:'初二下',term:'g8b',items:[]}];
  units.forEach((u,i)=>{const g=u.key.indexOf('g8b')===0?groups[1]:groups[0];
    g.items.push({key:u.key,label:u.label.replace(/^初二[上下]\s*/,''),sel:u.sel,i});});
  return groups;
}
function previewText(text,startNo,qCount){
  let t=PD.normalizeBlankText(text,qCount);
  let i=0;
  return t.replace(/__\d+__/g,()=>'〔'+(startNo+(i++))+'〕');
}
function buildPreview(paper){
  let no=1;
  return paper.sections.map((sec,si)=>{
    const blocks=sec.blocks.map((b,bi)=>{
      const startNo=no;
      const qs=b.qs.map(q=>{
        const cur=no++;
        const stem=(q.s||'').trim();
        return {no:cur,
          stem:/^(第\s*\d+\s*空|__\d+__|\(\d+\)|Blank\s*\d+)$/.test(stem)?'':stem,
          options:(q.o||[]).map((o,i)=>LET[i]+'. '+o)};
      });
      return {label:sec.key==='reading'?LET[bi]+'篇':'',
        text:b.text?previewText(b.text,startNo,b.qs.length):'',qs};
    });
    const COLORS={cloze:'#0071e3',reading:'#34c759',task:'#ff9500',word:'#af52de',dialogue:'#ff2d55'};
    return {key:sec.key,title:sec.title,desc:sec.desc,open:false,blocks,
      num:sec.title.slice(0,1),name:sec.title.slice(2),color:COLORS[sec.key]||'#0071e3',
      score:(sec.count*sec.each)+'分'};
  });
}
Page({data:{units:SE.UNIT_KEYS.map(k=>({key:k,label:SE.BANK[k].label,sel:false})),
  unitGroups:[],selText:'',selKnowledge:[],diffs:DIFFS,diffIdx:1,weak:'',avoidRecent:true,maker:'',reviewer:'',
  foldParams:false,summary:'',report:null,previewSections:[],totalScore:75},
 onLoad(){const u=this.data.units;
  const s=store.load();
  this.refreshUnits(u);this.setData({weak:(s.weakPoints||[]).join(',')});},
 onShow(){const s=store.load();
  if(!this.data.weak&&(s.weakPoints||[]).length)
   this.setData({weak:s.weakPoints.join(',')});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 refreshUnits(u){const sel=u.filter(x=>x.sel);const cnt={};
  sel.forEach(x=>{const secs=SE.BANK[x.key].sections;Object.keys(secs).forEach(k=>{const v=secs[k];(Array.isArray(v)?v:[v]).forEach(b=>b.qs.forEach(q=>(q.k||[]).forEach(t=>{if(t!=='细节理解'&&t!=='推理判断'&&t!=='主旨大意')cnt[t]=(cnt[t]||0)+1;})));});});
  const selKnowledge=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]).slice(0,12);
  this.setData({units:u,unitGroups:unitGroups(u),selKnowledge,selText:sel.length?('已选 '+sel.length+' 个单元：'+sel.map(x=>x.label).join('、')):'还没选单元'});},
 toggleUnit(e){const i=e.currentTarget.dataset.i;const u=this.data.units;
  u[i].sel=!u[i].sel;this.refreshUnits(u);},
 selectGroup(e){const term=e.currentTarget.dataset.term;
  const on=String(e.currentTarget.dataset.on)==='1';const u=this.data.units;
  const next=u.map(x=>x.key.indexOf(term)===0?Object.assign({},x,{sel:on}):x);
  if(!next.some(x=>x.sel)){wx.showToast({title:'至少选一个单元',icon:'none'});return;}
  this.refreshUnits(next);},
 pickDiff(e){this.setData({diffIdx:+e.detail.value});},
 pickDiffSeg(e){this.setData({diffIdx:+e.currentTarget.dataset.i});},
 toggleAvoid(e){this.setData({avoidRecent:e.detail.value});},
 toggleFold(){this.setData({foldParams:!this.data.foldParams});},
 editScore(e){const si=e.currentTarget.dataset.i;const sec=this.paper&&this.paper.sections[si];if(!sec)return;
  wx.showModal({title:sec.title,content:'',editable:true,placeholderText:'每小题分值，如 1 或 2',
   success:r=>{if(!r.confirm)return;const v=parseFloat(r.content);
    if(!v||v<=0){wx.showToast({title:'分值不正确',icon:'none'});return;}
    sec.each=v;sec.desc='共'+sec.count+'题，每小题'+v+'分，计'+(sec.count*v)+'分';
    const list=this.data.previewSections;list[si].score=(sec.count*v)+'分';list[si].desc=sec.desc;
    const total=this.paper.sections.reduce((a,x)=>a+x.count*x.each,0);
    this.setData({previewSections:list,totalScore:total,summary:this.data.summary.replace(/满分\d+分/,'满分'+total+'分'),report:Object.assign({},this.data.report,{total})});
    wx.showToast({title:'已改，总分'+total+'分',icon:'success'});}});},
 togglePreviewSec(e){const i=e.currentTarget.dataset.i;
  const list=this.data.previewSections;list[i].open=!list[i].open;
  this.setData({previewSections:list});},
 compose(e){const keys=this.data.units.filter(u=>u.sel).map(u=>u.key);
  if(!keys.length){wx.showToast({title:'请至少选一个单元',icon:'none'});return;}
  const s=store.load();const recentIds=[];
  (s.savedExams||[]).forEach(x=>(x.ids||[]).forEach(id=>recentIds.push(id)));
  try{this.paper=SE.composeSmart({unitKeys:keys,difficulty:DIFFS[this.data.diffIdx].v,
    weak:this.data.weak.split(/[,，、\s]+/).filter(Boolean),
    avoidRecent:this.data.avoidRecent,recentIds,seed:Date.now()%100000000});
  }catch(err){wx.showModal({title:'组题失败',content:err.message,showCancel:false});return;}
  const bad=G.validatePaper(this.paper,SE.SECTIONS);if(bad.length){wx.showModal({title:'组题校验未通过',content:bad.join('\n'),showCancel:false});return;}
  const r=this.paper.report;
  const diffBars=r.difficulty.map((d,i)=>Object.assign({},d,
   {barClass:['bar-green','','bar-orange'][i]}));
  this.setData({previewSections:buildPreview(this.paper),
   report:Object.assign({},r,{difficulty:diffBars}),
   summary:'已配卷：'+r.questionTotal+'题，满分'+r.total+'分'+
    (r.weakTags.length?'，薄弱点命中'+r.weakHit+'题':'')+
    '，与近期重复'+r.recentRepeat+'个题块。'});
  const s2=store.load();s2.savedExams=s2.savedExams||[];
  s2.savedExams.unshift({id:store.uid(),range:PD.scopeText(keys),ids:this.paper.ids,createdAt:Date.now()});
  s2.savedExams=s2.savedExams.slice(0,50);store.save(s2);
  wx.showToast({title:(e&&e.currentTarget.dataset.re)?'已重新组题':'已组好一套'});},
 exportDoc(e){if(!this.paper){wx.showToast({title:'先组题',icon:'none'});return;}
  const withAns=e.currentTarget.dataset.ans==='1';
  const range=PD.scopeText(this.paper.unitKeys);
  wx.showActionSheet({itemList:['导出 Word','导出 PDF'],success:(res)=>{
    const isPdf=res.tapIndex===1;let bytes;
    try{bytes=isPdf?PP.buildPaperPdf(this.paper,{withAnswers:withAns,range,maker:this.data.maker,reviewer:this.data.maker})
      :PD.buildDocxBytes(this.paper,{maker:this.data.maker,reviewer:this.data.maker,scope:range},withAns);
    }catch(err){wx.showModal({title:'导出失败',content:err.message,showCancel:false});return;}
    wx.showToast({title:'正在导出…',icon:'none'});
    E.shareBinaryFile('限时训练-'+range+(withAns?'-含答案':'')+(isPdf?'.pdf':'.docx'),bytes)
     .then(()=>wx.showToast({title:'请选择发送/保存'}))
     .catch(err=>{const m=(err&&(err.errMsg||err.message))||'';if(/cancel/i.test(m))return;wx.showModal({title:'导出提示',content:'文件分享失败，请重试，或换个方式发送到电脑。',showCancel:false});});
  }});}});
