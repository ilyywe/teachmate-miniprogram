// 本地存储层：全部数据只存手机本地，不上云
const D = require('./data.js');
const KEY = 'teacherWorkbenchV1';
let mem = null; // node测试环境兜底

function defaultState(){
  return {
    classes: [ { id:'c23', name:'23班', students:[] }, { id:'c24', name:'24班', students:[] } ],
    exams: [],        // {id,name,className,fullScore,rows,createdAt}
    lessons: [],      // {id,title,kind,content,createdAt}
    schedule: JSON.parse(JSON.stringify(D.SCHEDULE_GRID)),
    tempSchedules: [],// {id,name,start,end,grid}
    leaves: [],       // {id,date,type:'temp'|'half',hours,reason}
    leaveConfig: { maxTimes:4, maxHoursEach:2, halfDayFee:50, tempOverFee:0 },
    swaps: [],        // {id,date,period,colleague,type,settled,note}
    savedExams: [],   // 组题存档 {id,range,ids,createdAt}
    criticalSnapshots: [], // 临界生快照（统筹定：新集合，跨次跟进过线）
    weakPoints: [],   // 成绩分析薄弱知识点，自动预填组题/提纲（可改）
    weakUpdatedAt: 0
  };
}
function load(){
  try {
    if (typeof wx !== 'undefined' && wx.getStorageSync){
      const s = wx.getStorageSync(KEY);
      if (s) return Object.assign(defaultState(), s);
    } else if (mem) return mem;
  } catch(e){}
  return defaultState();
}
function save(state){
  mem = state;
  try { if (typeof wx !== 'undefined' && wx.setStorageSync) wx.setStorageSync(KEY, state); } catch(e){}
}
function checksum(str){ let h=5381; for(let i=0;i<str.length;i++) h=((h<<5)+h+str.charCodeAt(i))>>>0; return h.toString(16); }
function exportBackup(state){ const data=JSON.stringify(state);
  return JSON.stringify({ app:'english-teacher-helper', version:1, exportedAt:new Date().toISOString(), checksum:checksum(data), data:JSON.parse(data) }); }
function importBackup(text){ const obj=JSON.parse(text);
  if (obj && obj.data && obj.checksum){ if (checksum(JSON.stringify(obj.data))!==obj.checksum) throw new Error('备份校验失败，文件可能损坏');
    return Object.assign(defaultState(), obj.data); }
  if (obj && obj.classes) return Object.assign(defaultState(), obj); // 兼容旧版无校验和备份
  throw new Error('备份内容不正确'); }
function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
module.exports = { load, save, defaultState, uid, KEY, checksum, exportBackup, importBackup };
