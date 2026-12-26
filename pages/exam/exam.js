const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');
Page({data:{range:'Unit5-U6',rangeKey:'u56',rangeOptions:['Unit5-U6','Unit7-U8','Unit5-U8全部'],rangeIdx:0,maker:'',reviewer:'',seed:0,summary:'',sections:[]},
 onLoad(){this.compose();},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 pickRange(e){const idx=+e.detail.value;const keys=['u56','u78',''];const names=['Unit5-U6','Unit7-U8','Unit5-U8'];
  this.setData({rangeIdx:idx,rangeKey:keys[idx],range:names[idx]});this.exam=null;this.compose();},
 compose(){const seed=Date.now()%100000000;const exam=A.composeExam(seed,this.exam?A.examIds(this.exam):[],this.data.rangeKey||undefined);this.exam=exam;
  this.setData({seed,sections:exam.sections,summary:'已配卷：共'+exam.questionTotal+'题，满分'+exam.total+'分（完形10+阅读15+任务5+词语15+对话5）'});},
 replace(e){const key=e.currentTarget.dataset.k;const seed=Date.now()%100000000;
  this.exam=A.replaceSection(this.exam,key,seed,this.data.rangeKey||undefined);
  this.setData({seed,summary:'已换该题型（防重复），共'+this.exam.questionTotal+'题，满分'+this.exam.total+'分'});},
 exportDoc(e){const withAns=e.currentTarget.dataset.ans==='1';
  const html=A.examToHtml(this.exam,{range:this.data.range,maker:this.data.maker,reviewer:this.data.reviewer},withAns);
  E.shareTextFile('限时训练'+this.data.range+(withAns?'-含答案':'')+'.doc',html)
   .then(()=>wx.showToast({title:'请选择发送/保存'}))
   .catch(()=>{E.copyText(html);wx.showModal({title:'导出提示',content:'文件分享失败，内容已复制，可粘贴到Word。',showCancel:false});});
  const s=store.load();s.savedExams.unshift({id:store.uid(),range:this.data.range,seed:this.data.seed,createdAt:Date.now()});store.save(s);}});
