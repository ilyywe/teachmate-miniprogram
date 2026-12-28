const A=require('../../utils/algo.js');const store=require('../../utils/store.js');const D=require('../../utils/data.js');
function localISO(d){d=d||new Date();const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
Page({data:{date:'',period:'',periods:['早读','第1节','第2节','第3节','第4节','第5节','第6节','第7节','第8节','晚2','晚3'],periodIdx:1,classes:['自动识别','23班','24班','23/24班'],classIdx:0,colleague:'',type:'coverForOther',list:[],summary:[]},
 onShow(){this.refresh();},
 refresh(){const s=store.load();this.setData({list:s.swaps,summary:A.swapSummary(s.swaps),
  date:this.data.date||localISO()});},
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});},
 pickPeriod(e){this.setData({periodIdx:+e.detail.value});},
 pickClass(e){this.setData({classIdx:+e.detail.value});},
 setType(e){this.setData({type:e.currentTarget.dataset.k});},
 add(){if(!this.data.colleague){wx.showToast({title:'填同事姓名',icon:'none'});return;}
  const s=store.load();
  // 只写两个数字自动识别：3 23 = 第3节23班；只写节次则按课表自动认班级
  const raw=this.data.periods[this.data.periodIdx]+' '+(this.data.classIdx?this.data.classes[this.data.classIdx]:'');const nums=(raw.match(/\d+/g)||[]).map(Number);
  let label='',cls='';
  if(raw.indexOf('早读')>=0){label='早读';cls=nums.find(n=>n===23||n===24)||'';}
  else if(raw.indexOf('晚2')>=0){label='晚2';cls=nums.find(n=>n===23||n===24)||'';}
  else if(raw.indexOf('晚3')>=0){label='晚3';cls=nums.find(n=>n===23||n===24)||'';}
  else{const per=nums.find(n=>n>=1&&n<=8);cls=nums.find(n=>n===23||n===24)||'';
   if(!per){wx.showToast({title:'写节次数字，如 3 23',icon:'none'});return;}label=String(per);}
  if(!cls){const d=new Date(this.data.date+'T00:00:00');let j=d.getDay()-1;if(j<0)j=6;
   const temp=(s.tempSchedules||[]).find(t=>t.start<=this.data.date&&this.data.date<=t.end);
   const grid=temp?temp.grid:s.schedule;const i=D.PERIODS.findIndex(p=>p[0]===label);
   if(i>=0&&grid[i]&&grid[i][j])cls=grid[i][j];}
  if(raw.indexOf('23/24')>=0)cls='23/24';
  const period=(label==='早读'||label.indexOf('晚')===0?label:'第'+label+'节')+(cls?' '+cls+'班':'');
  s.swaps.unshift({id:store.uid(),date:this.data.date,period,
   colleague:this.data.colleague,type:this.data.type,settled:false});store.save(s);
  wx.showToast({title:'课表已同步更新'});this.refresh();},
 settle(e){const s=store.load();s.swaps[e.currentTarget.dataset.i].settled=true;store.save(s);this.refresh();},
 del(e){const i=e.currentTarget.dataset.i;wx.showModal({title:'删除这条记录？',content:'课表标记会一并去掉。',success:r=>{if(!r.confirm)return;const s=store.load();s.swaps.splice(i,1);store.save(s);this.refresh();}});}});
