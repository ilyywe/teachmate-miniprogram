const store=require('../../utils/store.js');
Page({data:{todos:[],shown:[],tab:'todo',todoInput:'',left:0,doneCount:0},
 onShow(){this.refresh();},
 refresh(){const s=store.load();
  const todos=(s.todos||[]).slice().sort((a,b)=>(a.done-b.done)||(b.createdAt-a.createdAt));
  const left=todos.filter(t=>!t.done).length;
  this.setData({todos,left,doneCount:todos.length-left,shown:todos.filter(t=>this.data.tab==='done'?t.done:!t.done)});},
 todoInput(e){this.setData({todoInput:e.detail.value});},
 addTodo(){const text=(this.data.todoInput||'').trim();
  if(!text){wx.showToast({title:'请先填写待办内容',icon:'none'});return;}
  const s=store.load();s.todos=s.todos||[];
  s.todos.unshift({id:store.uid(),text,done:false,createdAt:Date.now()});
  store.save(s);this.setData({todoInput:''});this.refresh();
  wx.showToast({title:'已添加待办',icon:'success'});},
 toggleTodo(e){const id=e.currentTarget.dataset.id;const s=store.load();
  const t=(s.todos||[]).find(x=>x.id===id);if(!t)return;
  t.done=!t.done;t.doneAt=t.done?Date.now():null;store.save(s);this.refresh();wx.showToast({title:t.done?'已完成，已归档':'已恢复待办',icon:'success'});},
 delTodo(e){const id=e.currentTarget.dataset.id;const s=store.load();
  s.todos=(s.todos||[]).filter(x=>x.id!==id);store.save(s);this.refresh();
  wx.showToast({title:'已删除',icon:'success'});},
 pickTab(e){this.setData({tab:e.currentTarget.dataset.tab});this.refresh();},
 clearDone(){const s=store.load();s.todos=(s.todos||[]).filter(x=>!x.done);
  store.save(s);this.refresh();wx.showToast({title:'已清空完成',icon:'success'});}
});
