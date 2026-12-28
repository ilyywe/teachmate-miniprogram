// 本地存储层（任务#35退回重做版）：全部数据只存手机本地，不上云。
// 对外接口与现行 app-v2/utils/store.js 完全一致，11个页面零改动：
//   load() / save(state) / defaultState() / uid() / KEY / checksum(str)
//   exportBackup(state) / importBackup(text)
// state 形状不变（classes/exams/lessons/schedule/tempSchedules/leaves/
//   leaveConfig/swaps/savedExams/criticalSnapshots/weakPoints/weakUpdatedAt），
// 未知额外字段原样保留，不丢。
// 内部实现（页面无感）：
//   1) 分片：按字段分片，单字段 JSON 超过 CHUNK_CHARS 再切块，
//      每块一个 key，避开微信单 key 1MB 上限；
//   2) 版本+迁移：meta 带 version=2；老 key teacherWorkbenchV1 整包
//      首次 load 时自动迁移，迁移校验通过后才删老 key，失败保留老数据；
//   3) 原子提交/回滚：新数据先写新一代(gen)分片，最后写 meta 指针才生效；
//      任一分片写失败（超限/异常）=> 清理新分片、旧 meta 不动、
//      load 仍读到旧数据，并抛错+toast，绝不静默丢数据；
//   4) 损坏恢复：每字段存 checksum；当前代损坏时自动回退上一代(meta.bak)；
//   5) 容量预警：save 返回 {bytes,warning}，超阈值 toast 提醒导出备份；
//   6) 归档清理（保留口径）：仅裁剪可再生集合——savedExams 保留最近50、
//      criticalSnapshots 保留最近30、weakPoints 保留50；
//      classes/exams/lessons/leaves/swaps 等老师原始记录永不自动删除。
// 备份信封与现行版一致 {app,version:1,checksum,data}：老备份可恢复，
// 新备份旧版小程序可直接读（双向兼容）。
let D = null;
try { D = require('./const.js'); } catch (e) { D = null; } // 独立自测时无 data.js 也能跑

const KEY = 'teacherWorkbenchV1';            // 老整包 key（迁移来源，签名不变）
const META_KEY = 'teacherWorkbenchV2.meta';
const META_BAK_KEY = 'teacherWorkbenchV2.meta.bak';
const SHARD_PREFIX = 'teacherWorkbenchV2.';
const STORE_VERSION = 2;
const CHUNK_CHARS = 200 * 1024;              // 单分片字符上限（远低于单key 1MB）
const WARN_BYTES = 8 * 1024 * 1024;          // 微信本地存储总量约10MB，8MB预警
const ARCHIVE_CAPS = { savedExams: 50, criticalSnapshots: 30, weakPoints: 50 };
const FIELDS = ['classes', 'exams', 'lessons', 'schedule', 'tempSchedules',
  'leaves', 'leaveConfig', 'swaps', 'savedExams', 'criticalSnapshots',
  'weakPoints', 'weakUpdatedAt', 'todos', 'duty'];
const ARRAY_FIELDS = ['classes', 'exams', 'lessons', 'tempSchedules', 'leaves',
  'swaps', 'savedExams', 'criticalSnapshots', 'weakPoints', 'todos'];

let mem = null;          // 无 wx 环境（node）兜底：模拟 storage 的 Map
let memMap = null;
let lastError = null;    // 最近一次写入/迁移错误（不静默：toast+抛错+此处可查）
let lastArchive = null;  // 最近一次归档裁剪明细 {field:裁掉条数}
let genCounter = 0;

function hasWx() { return typeof wx !== 'undefined' && wx && wx.getStorageSync && wx.setStorageSync; }
function storageGet(k) {
  if (hasWx()) return wx.getStorageSync(k);
  if (!memMap) memMap = new Map();
  return memMap.has(k) ? memMap.get(k) : '';
}
function storageSet(k, v) {
  if (hasWx()) { wx.setStorageSync(k, v); return; }
  if (!memMap) memMap = new Map();
  memMap.set(k, v);
}
function storageRemove(k) {
  try {
    if (hasWx() && wx.removeStorageSync) wx.removeStorageSync(k);
    else if (memMap) memMap.delete(k);
  } catch (e) { /* 清理失败不影响数据正确性 */ }
}
function storageKeys() {
  try {
    if (hasWx() && wx.getStorageInfoSync) return wx.getStorageInfoSync().keys || [];
  } catch (e) { /* ignore */ }
  return memMap ? Array.from(memMap.keys()) : [];
}
function toast(title) {
  try { if (typeof wx !== 'undefined' && wx && wx.showToast) wx.showToast({ title, icon: 'none', duration: 3000 }); } catch (e) { /* ignore */ }
}
function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
function byteLen(str) { // UTF-8 字节数（不依赖 TextEncoder，小程序可用）
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } else n += 3;
  }
  return n;
}
function checksum(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0; return h.toString(16); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function defaultState() {
  return {
    classes: [{ id: 'c23', name: '23班', students: [] }, { id: 'c24', name: '24班', students: [] }],
    exams: [],            // {id,name,className,fullScore,rows,createdAt}
    lessons: [],          // {id,title,kind,content,createdAt}
    schedule: D && D.SCHEDULE_GRID ? clone(D.SCHEDULE_GRID) : [],
    tempSchedules: [],    // {id,name,start,end,grid}
    leaves: [],           // {id,date,type:'temp'|'half',hours,reason}
    leaveConfig: { maxTimes: 4, maxHoursEach: 2, halfDayFee: 50, tempOverFee: 0 },
    swaps: [],            // {id,date,period,colleague,type,settled,note}
    savedExams: [],       // 组题存档 {id,range,seed,createdAt}
    criticalSnapshots: [],// 临界生快照
    weakPoints: [],       // 薄弱点预填
    weakUpdatedAt: 0,
    todos: [],            // 首页待办 {id,text,done,createdAt}
    duty: null            // 每月坐班 {month:'2026-12',date:'2026-12-15'} 到20:30
  };
}
// 形状归一：缺字段补默认、类型不对回默认、未知字段原样保留
function normalize(state) {
  const base = defaultState();
  if (!state || typeof state !== 'object' || Array.isArray(state)) return base;
  const out = Object.assign({}, base, clone(state));
  ARRAY_FIELDS.forEach(f => { if (!Array.isArray(out[f])) out[f] = base[f]; });
  if (!Array.isArray(out.schedule)) out.schedule = base.schedule;
  // 课表行数与节次对齐（去掉班会等旧行），旧格子背→背诵
  if (D && D.PERIODS) {
    const fixGrid=g=>{if(!Array.isArray(g))return g;
      let gg=g;
      if(g.length===17)gg=g.filter((_,i)=>![1,4,7,10,16].includes(i));
      else if(g.length===16)gg=g.filter((_,i)=>![1,4,7,10].includes(i));
      else if(g.length===15)gg=g.filter((_,i)=>![1,4,9].includes(i));
      else if(g.length===13)gg=g.filter((_,i)=>i!==1&&i!==10);
      else if(g.length===12)gg=g.filter((_,i)=>i!==9);
      if(gg.length===12&&D.PERIODS.length===11)gg=gg.filter((_,i)=>i!==9);
      const rows=gg.slice(0,D.PERIODS.length).map(r=>Array.isArray(r)?r.map(c=>c==='背'?'背诵':c==='班会'?'':c):r);
      while(rows.length<D.PERIODS.length)rows.push(['','','','','','','']);
      return rows;};
    out.schedule=fixGrid(out.schedule);
    // 常规课表全空（异常覆盖）时自动恢复预置课表，避免看着像被删
    if(out.schedule.every(r=>!Array.isArray(r)||r.every(c=>!c)))out.schedule=clone(base.schedule);
    // 临时课表到期自动删除（结束日期早于今天）
    const _now=new Date(),_p=n=>String(n).padStart(2,'0');
    const _today=_now.getFullYear()+'-'+_p(_now.getMonth()+1)+'-'+_p(_now.getDate());
    if(Array.isArray(out.tempSchedules))out.tempSchedules=out.tempSchedules.filter(t=>t&&t.end>=_today);
    out.tempSchedules=(out.tempSchedules||[]).map(t=>Object.assign({},t,{grid:fixGrid(t.grid)}));
  }
  out.leaveConfig = Object.assign({}, base.leaveConfig,
    (state.leaveConfig && typeof state.leaveConfig === 'object') ? state.leaveConfig : {});
  if (out.weakUpdatedAt === undefined) out.weakUpdatedAt = 0;
  return out;
}
function applyArchive(state) {
  const trimmed = {};
  Object.keys(ARCHIVE_CAPS).forEach(f => {
    if (Array.isArray(state[f]) && state[f].length > ARCHIVE_CAPS[f]) {
      trimmed[f] = state[f].length - ARCHIVE_CAPS[f];
      state[f] = state[f].slice(0, ARCHIVE_CAPS[f]); // 约定新记录在前(unshift)，保留最近
    }
  });
  lastArchive = Object.keys(trimmed).length ? trimmed : null;
  return trimmed;
}

function readMeta(key) {
  const m = storageGet(key);
  if (m && typeof m === 'object' && m.version === STORE_VERSION && m.gen && m.fields) return m;
  return null;
}
function assemble(meta) {
  const state = {};
  const names = Object.keys(meta.fields);
  for (const name of names) {
    const info = meta.fields[name];
    let text = '';
    for (let i = 0; i < info.chunks; i++) {
      const part = storageGet(SHARD_PREFIX + meta.gen + '.' + name + '.' + i);
      if (typeof part !== 'string') throw new Error('存储分片缺失: ' + name + '.' + i);
      text += part;
    }
    if (checksum(text) !== info.checksum) throw new Error('存储分片校验失败: ' + name);
    state[name] = JSON.parse(text);
  }
  return normalize(state);
}
function cleanupOldGens(keepGens) {
  storageKeys().forEach(k => {
    if (k.indexOf(SHARD_PREFIX) !== 0 || k === META_KEY || k === META_BAK_KEY) return;
    const gen = k.slice(SHARD_PREFIX.length).split('.')[0];
    if (keepGens.indexOf(gen) < 0) storageRemove(k);
  });
}

function load() {
  if (mem) return clone(mem);
  const meta = readMeta(META_KEY);
  if (meta) {
    try { const s = assemble(meta); mem = s; return clone(s); }
    catch (e) {
      const bak = readMeta(META_BAK_KEY);
      if (bak && bak.gen !== meta.gen) {
        try {
          const s = assemble(bak);
          lastError = e; toast('本地数据损坏，已恢复到上一版本');
          mem = s; return clone(s);
        } catch (e2) { /* 继续抛错 */ }
      }
      lastError = e; toast('本地数据损坏，请用备份恢复');
      throw e; // 不静默返回空数据冒充正常
    }
  }
  // 无 v2 meta：看老整包 key，做一次性迁移
  let legacy = null;
  try { legacy = storageGet(KEY); } catch (e) { legacy = null; }
  if (legacy && typeof legacy === 'object') {
    const state = normalize(legacy);
    try {
      save(state);                       // 写分片+meta（内部归档/校验）
      const check = assemble(readMeta(META_KEY)); // 回读校验通过才删老 key
      if (JSON.stringify(check.classes) === JSON.stringify(state.classes)) storageRemove(KEY);
      mem = state; return clone(state);
    } catch (e) {
      lastError = e; toast('数据迁移未完成，已保留原数据');
      mem = state; return clone(state);  // 老 key 未删，数据不丢，下次再迁
    }
  }
  if (!hasWx() && mem) return clone(mem);
  return defaultState();
}

function save(state) {
  const normalized = normalize(state); mem = normalized;
  applyArchive(normalized);
  const gen = Date.now().toString(36) + (++genCounter).toString(36) +
    Math.random().toString(36).slice(2, 6);
  const fields = {};
  let totalBytes = 0;
  const written = [];
  try {
    Object.keys(normalized).forEach(name => {
      const text = JSON.stringify(normalized[name] === undefined ? null : normalized[name]);
      const chunks = Math.max(1, Math.ceil(text.length / CHUNK_CHARS));
      for (let i = 0; i < chunks; i++) {
        const k = SHARD_PREFIX + gen + '.' + name + '.' + i;
        storageSet(k, text.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS));
        written.push(k);
      }
      fields[name] = { chunks, checksum: checksum(text), bytes: byteLen(text) };
      totalBytes += fields[name].bytes;
    });
    const prevMeta = readMeta(META_KEY);
    if (prevMeta) storageSet(META_BAK_KEY, prevMeta); // 上一代留作损坏回退
    // meta 最后写 = 原子提交点；此前失败旧数据完好
    storageSet(META_KEY, { version: STORE_VERSION, gen, updatedAt: Date.now(), fields, bytes: totalBytes });
    cleanupOldGens(prevMeta ? [gen, prevMeta.gen] : [gen]);
  } catch (e) {
    written.forEach(storageRemove);      // 回滚：清新分片，旧 meta 未动
    lastError = e;
    toast('保存失败：存储空间不足或写入异常，原数据未改动');
    const err = new Error('保存失败（原数据未改动）: ' + (e && e.message ? e.message : e));
    err.code = 'STORE_SAVE_FAILED'; err.cause = e;
    throw err;                           // 不静默：页面/调用方能感知
  }
  mem = normalized;
  // 同步回调用方对象上的归档结果，避免页面内存与落盘不一致
  if (state && typeof state === 'object') {
    Object.keys(ARCHIVE_CAPS).forEach(f => { state[f] = normalized[f]; });
  }
  const warning = totalBytes >= WARN_BYTES
    ? '本地数据已达 ' + (totalBytes / 1048576).toFixed(1) + 'MB，接近上限，请尽快导出备份并清理历史记录'
    : null;
  if (warning) toast(warning);
  return { ok: true, bytes: totalBytes, warning, archived: lastArchive };
}

// 容量/状态查询（新增只读接口，页面可选用，不影响现有调用）
function storageInfo() {
  const meta = readMeta(META_KEY);
  let wxInfo = null;
  try { if (hasWx() && wx.getStorageInfoSync) wxInfo = wx.getStorageInfoSync(); } catch (e) { /* ignore */ }
  return {
    version: meta ? meta.version : 1,
    bytes: meta ? meta.bytes : 0,
    warnBytes: WARN_BYTES,
    warning: meta && meta.bytes >= WARN_BYTES ? '接近存储上限，请导出备份' : null,
    wxCurrentSizeKB: wxInfo ? wxInfo.currentSize : null,
    wxLimitSizeKB: wxInfo ? wxInfo.limitSize : null,
    lastError: lastError ? String(lastError.message || lastError) : null,
    lastArchive
  };
}

// 备份信封与现行版完全一致 {app,version:1,exportedAt,checksum,data}
function exportBackup(state) {
  const data = JSON.stringify(normalize(state || load()));
  return JSON.stringify({ app: 'english-teacher-helper', version: 1, exportedAt: new Date().toISOString(), checksum: checksum(data), data: JSON.parse(data) });
}
function importBackup(text) {
  const obj = JSON.parse(text);
  if (obj && obj.data && obj.checksum) {
    if (checksum(JSON.stringify(obj.data)) !== obj.checksum) throw new Error('备份校验失败，文件可能损坏');
    return normalize(obj.data); // version 1 及未来版本同信封均可读
  }
  if (obj && obj.classes) return normalize(obj); // 兼容旧版无校验和备份
  throw new Error('备份内容不正确');
}

module.exports = {
  // 现行签名（页面零改动）
  load, save, defaultState, uid, KEY, checksum, exportBackup, importBackup,
  // 新增只读/常量（可选使用）
  storageInfo, STORE_VERSION, ARCHIVE_CAPS
};
