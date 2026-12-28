const store=require('../../utils/store.js');
Page({data:{todos:[],shown:[],tab:'todo',todoInput:'',left:0,doneCount:0,page:1,pages:1},
 onShow(){this.refresh();},
 refresh(){const s=store.load();
  const today=new Date();const ts=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');const kept=(s.todos||[]).filter(t=>!t.done||!t.doneAt||new Date(t.doneAt).toDateString()===today.toDateString());if(kept.length!==(s.todos||[]).length){s.todos=kept;store.save(s);}const todos=kept.slice().sort((a,b)=>(a.done-b.done)||(b.createdAt-a.createdAt));
  const left=todos.filter(t=>!t.done).length;
  this.setData({todos,left,doneCount:todos.length-left,pages:Math.max(1,Math.ceil(todos.length/10)),page:Math.min(this.data.page,Math.max(1,Math.ceil(todos.length/10))),shown:todos.slice((Math.min(this.data.page,Math.max(1,Math.ceil(todos.length/10)))-1)*10,Math.min(this.data.page,Math.max(1,Math.ceil(todos.length/10)))*10)});},
 todoInput(e){this.setData({todoInput:e.detail.value});},
 addTodo(){const text=(this.data.todoInput||'').trim();
  if(!text){wx.showToast({title:'请先填写待办内容',icon:'none'});return;}
  const s=store.load();s.todos=s.todos||[];
  s.todos.unshift({id:store.uid(),text,done:false,createdAt:Date.now()});
  store.save(s);this.setData({todoInput:''});this.refresh();
  wx.showToast({title:'已添加待办',icon:'success'});},
 toggleTodo(e){const id=e.currentTarget.dataset.id;const s=store.load();
  const t=(s.todos||[]).find(x=>x.id===id);if(!t)return;
  t.done=!t.done;t.doneAt=t.done?Date.now():null;store.save(s);this.refresh();const left2=(s.todos||[]).filter(x=>!x.done).length;if(t.done&&left2===0)wx.showModal({title:'全部完成啦 🎉',content:'冯老师今天太棒了，早点休息。',showCancel:false});else wx.showToast({title:t.done?'已完成':'已恢复待办',icon:'success'});},
 delTodo(e){const id=e.currentTarget.dataset.id;wx.showModal({title:'删除这条待办？',content:'删除后找不回来。',success:r=>{if(!r.confirm)return;const s=store.load();
  s.todos=(s.todos||[]).filter(x=>x.id!==id);store.save(s);this.refresh();wx.showToast({title:'已删除',icon:'success'});}});},
 prevPage(){if(this.data.page>1){this.setData({page:this.data.page-1});this.refresh();}},
 nextPage(){if(this.data.page<this.data.pages){this.setData({page:this.data.page+1});this.refresh();}},
 pickTab(e){this.setData({tab:e.currentTarget.dataset.tab});this.refresh();},
 clearDone(){const s=store.load();s.todos=(s.todos||[]).filter(x=>!x.done);
  store.save(s);this.refresh();wx.showToast({title:'已清空完成',icon:'success'});}
});
