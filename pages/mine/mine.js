const E=require('../../utils/exporter.js');const store=require('../../utils/store.js');
Page({data:{importText:''},
 input(e){this.setData({importText:e.detail.value});},
 backup(){const s=store.load();const json=store.exportBackup(s);
  E.shareTextFile('教师工作台备份.json',json).catch(()=>E.copyText(json));},
 restore(){try{const obj=store.importBackup(this.data.importText);
   wx.showModal({title:'恢复备份',content:'将覆盖当前全部数据，确定吗？',success:r=>{
    if(r.confirm){store.save(obj);wx.showToast({title:'已恢复'});}}});
  }catch(e){wx.showToast({title:'备份内容不正确',icon:'none'});}},
 clearAll(){wx.showModal({title:'清空数据',content:'将删除本机全部数据（班级、成绩、课表等），确定吗？',success:r=>{
   if(r.confirm){store.save(store.defaultState());wx.showToast({title:'已清空'});}}});},
 placeholder(e){wx.navigateTo({url:'/pages/placeholder/placeholder?type='+e.currentTarget.dataset.t});}});
