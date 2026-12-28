const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const SE=require('../../utils/smartExam.js');const store=require('../../utils/store.js');const PP=require('../../utils/paperPdf.js');
Page({data:{units:D.UNITS.map(u=>u.name+' '+u.title),unitIdx:1,content:'',weak:''},
 onShow(){const s=store.load();if(!this.data.weak&&(s.weakPoints||[]).length)this.setData({weak:s.weakPoints.join(',')});},
 pickUnit(e){this.setData({unitIdx:+e.detail.value});},
 generate(){const unit=D.UNITS[this.data.unitIdx];
  if(!unit.words.length){wx.showToast({title:'该单元内容待补充',icon:'none'});return;}
  this.setData({content:A.reviewOutline(unit)});wx.showToast({title:'提纲已生成'});},
 input(e){this.setData({weak:e.detail.value});},
 smartOutline(){const weak=this.data.weak.split(/[,，、\s]+/).filter(Boolean);
  const freq={};Object.keys(SE.BANK).forEach(k=>{const s=SE.BANK[k].sections;
   [s.cloze,s.task,s.word,s.dialogue].concat(s.reading).forEach(b=>b.qs.forEach(q=>q.k.forEach(t=>{freq[t]=(freq[t]||0)+1;})));});
  const list=Object.keys(freq).map(t=>({t,n:freq[t],w:weak.some(x=>t.includes(x))}))
   .sort((a,b)=>(b.w-a.w)||(b.n-a.n)).slice(0,40);
  this.setData({content:'全册知识点复习提纲（薄弱优先）\n'+list.map((x,i)=>(i+1)+'. '+(x.w?'★ ':'')+x.t+'（题库出现'+x.n+'次）').join('\n')+
   '\n\n背诵打卡：□单词默写 □课文熟读 □错题重做 □薄弱知识点专项'});},
 exportDoc(){if(!this.data.content){wx.showToast({title:'先生成提纲',icon:'none'});return;}
  const unit=D.UNITS[this.data.unitIdx];const title=unit.name+' '+unit.title+' 复习提纲';
  try{const bytes=PP.buildTextPdf(title,this.data.content);
   E.shareBinaryFile(title+'.pdf',bytes).then(()=>wx.showToast({title:'请选择发送/保存'}))
    .catch(err=>wx.showModal({title:'导出提示',content:'文件分享失败：'+((err&&(err.errMsg||err.message))||'请重试'),showCancel:false}));
  }catch(err){wx.showModal({title:'导出失败',content:err.message,showCancel:false});}}});
