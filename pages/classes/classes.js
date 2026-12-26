const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');const FI=require('../../utils/fileImport.js');
Page({data:{classes:[],idx:0,paste:'',newClass:''},
 onShow(){this.refresh();},
 refresh(){const s=store.load();this.setData({classes:s.classes});},
 pick(e){this.setData({idx:+e.detail.value});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 importExcel(){FI.pickExcelText((text,name)=>{this.setData({paste:text});
   wx.showToast({title:'已导入'+name,icon:'none'});this.importRoster();});},
 importRoster(){const rows=A.parseRoster(this.data.paste);
  if(!rows.length){wx.showToast({title:'没有识别到名单',icon:'none'});return;}
  const s=store.load();s.classes[this.data.idx].students=rows;store.save(s);
  wx.showToast({title:'已导入'+rows.length+'人'});this.refresh();},
 addClass(){if(!this.data.newClass)return;const s=store.load();
  s.classes.push({id:store.uid(),name:this.data.newClass,students:[]});store.save(s);this.refresh();},
 delStudent(e){const s=store.load();s.classes[this.data.idx].students.splice(e.currentTarget.dataset.i,1);store.save(s);this.refresh();},
 exportCsv(){const c=this.data.classes[this.data.idx];
  const csv=E.rowsToCsv([['学号','姓名']].concat(c.students.map(x=>[x.no,x.name])));
  E.shareTextFile(c.name+'名单.csv',csv).catch(()=>E.copyText(csv));}});
