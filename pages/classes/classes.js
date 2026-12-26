const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');const FI=require('../../utils/fileImport.js');const BG=require('../../utils/balancedGrouping.js');const INS=require('../../utils/insights.js');
Page({data:{classes:[],idx:0,paste:'',newClass:'',groupText:''},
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
 makeGroups(){const s=store.load();const cls=s.classes[this.data.idx];
  const latest=s.exams.find(x=>x.className===cls.name);
  const scoreOf={};if(latest)(latest.rows||[]).forEach(r=>scoreOf[r.name]=r.score);
  const students=cls.students.map((x,i)=>({id:x.no||('s'+i),name:x.name||x.no,score:scoreOf[x.name]}));
  if(students.length<4){wx.showToast({title:'名单太少，先导入名单',icon:'none'});return;}
  try{const r=BG.balancedGroups(students,{groupCount:Math.max(2,Math.round(students.length/6))});
   const pairs=BG.pairSeats(students,{});
   const warn=INS.declineWarnings(s.exams.filter(x=>x.className===cls.name));
   this.setData({groupText:'均衡分组（各组平均分差 '+r.metrics.averageRange+'）\n'+
    r.groups.map((g,i)=>'第'+(i+1)+'组（平均'+g.average+'）：'+g.members.map(m=>m.name).join('、')).join('\n')+
    '\n\n同桌搭配：'+pairs.pairs.map(p=>p.members.map(m=>m.name).join('+')).join('；')+
    (warn.length?'\n\n连续退步预警：'+warn.map(x=>x.name).join('、'):'')});
  }catch(err){wx.showModal({title:'分组失败',content:err.message,showCancel:false});}},
 exportCsv(){const c=this.data.classes[this.data.idx];
  const csv=E.rowsToCsv([['学号','姓名']].concat(c.students.map(x=>[x.no,x.name])));
  E.shareTextFile(c.name+'名单.csv',csv).catch(()=>E.copyText(csv));}});
