// 核心算法：组题、成绩统计、逐题分析、请假额度、文本解析、报告/教案/提纲生成
const D = require('./data.js');

function rnd(seed){ let s = seed || Date.now(); return function(){ s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
function pick(arr, r){ return arr[Math.floor(r() * arr.length)]; }
function pickAvoid(arr, r, exclude){ const pool = arr.filter(x=>!(exclude||[]).includes(x.id)); return pick(pool.length?pool:arr, r); }
function examIds(e){ return [e.cloze.id].concat(e.reading.map(p=>p.passage.id),[e.task.id,e.word.id,e.dialogue.id]); }

// 按考查范围筛题池：u56=Unit5-6，u78=Unit7-8，不传=全部
function poolByRange(arr, rangeKey){
  if (!rangeKey) return arr;
  const units = rangeKey==='u78' ? ['u7','u8','u78'] : ['u5','u6'];
  const pool = arr.filter(x=>units.includes(x.unit));
  return pool.length ? pool : arr;
}
// 限时训练配卷：完形10x1 阅读15x2 任务5x2 词语15x1 对话5x2 = 75
function composeExam(seed, excludeIds, rangeKey){
  const r = rnd(seed);
  const cloze = pickAvoid(poolByRange(D.CLOZE,rangeKey), r, excludeIds);
  const reading = ['A','B','C','D'].map(k => ({ part: k, passage: pickAvoid(poolByRange(D.READING[k],rangeKey), r, excludeIds) }));
  const task = pickAvoid(poolByRange(D.TASK,rangeKey), r, excludeIds);
  const word = pickAvoid(poolByRange(D.WORDUSE,rangeKey), r, excludeIds);
  const dialogue = pickAvoid(poolByRange(D.DIALOGUE,rangeKey), r, excludeIds);
  const sections = [
    { title:'一、完形填空', desc:'共10题，每小题1分，计10分', count:10, each:1 },
    { title:'二、阅读理解', desc:'共15题，每小题2分，计30分', count:15, each:2 },
    { title:'三、任务型阅读', desc:'共5题，每小题2分，计10分', count:5, each:2 },
    { title:'四、词语运用', desc:'共15题，每小题1分，计15分', count:15, each:1 },
    { title:'五、补全对话', desc:'共5题，每小题2分，计10分', count:5, each:2 }
  ];
  const total = sections.reduce((s,x)=>s+x.count*x.each,0);
  const readingCount = reading.reduce((s,x)=>s+x.passage.questions.length,0);
  return { seed: seed||0, cloze, reading, task, word, dialogue, sections, total, readingCount,
    questionTotal: 10 + readingCount + 5 + 15 + 5 };
}

// 换单个题型（防与当前卷重复）：key=cloze/readingA..D/task/word/dialogue
function replaceSection(exam, key, seed, rangeKey){
  const r = rnd(seed); const used = examIds(exam);
  const e = Object.assign({}, exam, { reading: exam.reading.map(p=>Object.assign({},p)) });
  if (key==='cloze') e.cloze = pickAvoid(poolByRange(D.CLOZE,rangeKey), r, used);
  else if (key==='task') e.task = pickAvoid(poolByRange(D.TASK,rangeKey), r, used);
  else if (key==='word') e.word = pickAvoid(poolByRange(D.WORDUSE,rangeKey), r, used);
  else if (key==='dialogue') e.dialogue = pickAvoid(poolByRange(D.DIALOGUE,rangeKey), r, used);
  else if (key.indexOf('reading')===0){ const part=key.slice(7);
    e.reading = e.reading.map(p=> p.part===part ? {part, passage:pickAvoid(poolByRange(D.READING[part],rangeKey), r, used)} : p); }
  return e;
}
const LETTERS = ['A','B','C','D'];
function examToHtml(exam, meta, withAnswers){
  meta = meta || {};
  let n = 0; const ans = [];
  let h = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>body{font-family:SimSun,serif;font-size:12pt;line-height:1.6}h1{text-align:center;font-size:16pt}h2{font-size:13pt}.meta{text-align:center}table{border-collapse:collapse}td{padding:2px 14px 2px 0}</style></head><body>';
  h += '<h1>初二英语限时训练</h1>';
  h += '<p class="meta"><b>考查范围：' + (meta.range||'Unit5-U6') + '　使用时间：40mins　命制人：' + (meta.maker||'') + '　审核人：' + (meta.reviewer||'') + '</b></p>';
  // 完形
  h += '<h2>一、完形填空(共10题，每小题1分，计10分)</h2><p>' + exam.cloze.text.replace(/__(\d+)__/g,'<u>　$1　</u>') + '</p><table>';
  exam.cloze.options.forEach((opts,i)=>{ n++; ans.push(n+'.'+LETTERS[exam.cloze.answers[i]]);
    h += '<tr><td>（　）'+n+'．</td>' + opts.map((o,j)=>'<td>'+LETTERS[j]+'．'+o+'</td>').join('') + '</tr>'; });
  h += '</table>';
  // 阅读
  h += '<h2>二、阅读理解(共15题，每小题2分，计30分)</h2>';
  exam.reading.forEach(part=>{
    h += '<p><b>'+part.part+'</b></p><p>'+part.passage.text+'</p>';
    part.passage.questions.forEach(q=>{ n++; ans.push(n+'.'+LETTERS[q.answer]);
      h += '<p>（　）'+n+'．'+q.q+'<br/>' + q.options.map((o,j)=>LETTERS[j]+'．'+o).join('　　') + '</p>'; });
  });
  // 任务型
  h += '<h2>三、任务型阅读(共5题，每小题2分，计10分)</h2><p>'+exam.task.text+'</p>';
  exam.task.questions.forEach(q=>{ n++; ans.push(n+'. '+q[1]); h += '<p>'+n+'.'+q[0]+'</p><p>________________________________________</p>'; });
  // 词语运用
  h += '<h2>四、词语运用(共15题，每小题1分，计15分)</h2><p>'+exam.word.text+'</p>';
  exam.word.answers.forEach((a,i)=>{ ans.push((31+i)+'. '+a); }); n += 15;
  // 对话（题号按模板从46起，词语运用31-45）
  h += '<h2>五、补全对话(共5题，每小题2分，计10分)</h2>';
  exam.dialogue.lines.forEach(l=>{ h += '<p>'+l[0]+': '+l[1]+'</p>'; });
  exam.dialogue.answers.forEach((a,i)=>{ ans.push((46+i)+'. '+a); });
  if (withAnswers) h += '<hr/><h2>参考答案</h2><p>' + ans.join('　') + '</p>';
  h += '</body></html>';
  return h;
}

// 解析粘贴/CSV：每行 姓名,分数 或 姓名 分数 或 学号 姓名 分数（Excel复制为制表符）
function parseScores(text){
  const rows = [];
  String(text||'').split(/\r?\n/).forEach(line=>{
    const t = line.trim(); if(!t) return;
    const parts = t.split(/[\t,，;；\s]+/).filter(Boolean);
    if (parts.length < 2) return;
    if (parts.includes('缺考')){ rows.push({ name: parts.filter(p=>p!=='缺考' && !/^[\d.]+$/.test(p)).join(' ')||('学生'+(rows.length+1)), score:null, absent:true, items:[] }); return; }
    const nums = parts.map(p=>parseFloat(p));
    // 最后一个数字为总分，其余数字为逐题分（若有）
    let lastNumIdx = -1;
    parts.forEach((p,i)=>{ if(!isNaN(parseFloat(p)) && /^[\d.]+$/.test(p)) lastNumIdx = i; });
    if (lastNumIdx < 0) return;
    const nameParts = parts.slice(0,lastNumIdx).filter(p=>!/^[\d.]+$/.test(p));
    const name = nameParts.join(' ') || ('学生'+(rows.length+1));
    const score = parseFloat(parts[lastNumIdx]);
    const itemScores = parts.slice(lastNumIdx+1).map(p=>parseFloat(p)).filter(x=>!isNaN(x));
    // 若格式为 姓名 总分 逐题... 则上面已处理；若 姓名 逐题... 总分在最后也兼容
    rows.push({ name, score, items: itemScores });
  });
  return rows;
}
function parseRoster(text){
  const rows = [];
  String(text||'').split(/\r?\n/).forEach(line=>{
    const t = line.trim(); if(!t) return;
    const parts = t.split(/[\t,，;；\s]+/).filter(Boolean);
    if (parts.length === 1) rows.push({ no:'', name:parts[0] });
    else if (/^[\d]+$/.test(parts[0])){ const rest=parts.slice(1); while(rest.length>1 && /^[\d.]+$/.test(rest[rest.length-1])) rest.pop(); rows.push({ no:parts[0], name:rest.join(' ') }); }
    else rows.push({ no:'', name:parts.join(' ') });
  });
  return rows;
}

function analyzeScores(rows, fullScore){
  fullScore = fullScore || 75;
  const passLine = fullScore * 0.6, excellentLine = fullScore * 0.85;
  const absent = rows.filter(r=>r.absent || r.score===null || r.score===undefined).length;
  const scores = rows.map(r=>r.score).filter(s=>typeof s==='number' && !isNaN(s));
  const n = scores.length;
  if (!n) return { n:0 };
  const sum = scores.reduce((a,b)=>a+b,0);
  const avg = sum / n;
  const sorted = scores.slice().sort((a,b)=>a-b);
  const median = n % 2 ? sorted[(n-1)/2] : (sorted[n/2-1]+sorted[n/2])/2;
  const pass = scores.filter(s=>s>=passLine).length;
  const excellent = scores.filter(s=>s>=excellentLine).length;
  const bands = [0,0,0,0,0]; // <60% 60-70 70-80 80-90 90+
  scores.forEach(s=>{ const p = s/fullScore; bands[p<0.6?0:p<0.7?1:p<0.8?2:p<0.9?3:4]++; });
  const criticalPass = rows.filter(r=>r.score>=passLine-5 && r.score<passLine).sort((a,b)=>b.score-a.score);
  const criticalExcellent = rows.filter(r=>r.score>=excellentLine-5 && r.score<excellentLine).sort((a,b)=>b.score-a.score);
  const top = rows.slice().sort((a,b)=>b.score-a.score).slice(0,5);
  const bottom = rows.slice().sort((a,b)=>a.score-b.score).slice(0,5);
  return { n, absent, sum, avg:+avg.toFixed(2), median, max:sorted[n-1], min:sorted[0],
    passRateExact:+(pass/n*100).toFixed(2), excellentRateExact:+(excellent/n*100).toFixed(2),
    passCount:pass, passRate:+(pass/n*100).toFixed(1),
    excellentCount:excellent, excellentRate:+(excellent/n*100).toFixed(1),
    bands, passLine, excellentLine, criticalPass, criticalExcellent, top, bottom, fullScore };
}

// 逐题分析：itemFulls=[每题满分], rows[].items=[每题得分]
function analyzeItems(rows, itemFulls, points){
  const withItems = rows.filter(r=>r.items && r.items.length);
  if (!withItems.length || !itemFulls.length) return [];
  return itemFulls.map((full,i)=>{
    const vals = withItems.map(r=>r.items[i]).filter(v=>typeof v==='number' && !isNaN(v));
    const avg = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : 0;
    return { index:i+1, full, avg:+avg.toFixed(2), rate: full ? +(avg/full*100).toFixed(1) : 0, rateExact: full ? +(avg/full*100).toFixed(2) : 0,
      point:(points && points[i]) || '', count:vals.length };
  }).sort((a,b)=>a.rate-b.rate);
}

function progressCompare(prevRows, currRows){
  const prev = {}; prevRows.forEach(r=>prev[r.name]=r.score);
  const up=[], down=[];
  currRows.forEach(r=>{ if (prev[r.name] !== undefined){ const d = +(r.score-prev[r.name]).toFixed(1);
    if (d>0) up.push({name:r.name, from:prev[r.name], to:r.score, diff:d});
    if (d<0) down.push({name:r.name, from:prev[r.name], to:r.score, diff:d}); }});
  up.sort((a,b)=>b.diff-a.diff); down.sort((a,b)=>a.diff-b.diff);
  return { up:up.slice(0,10), down:down.slice(0,10) };
}

function reportText(meta, stats, items, progress){
  meta = meta || {};
  const bandNames = ['60分以下(按比例)','60%-70%','70%-80%','80%-90%','90%以上'];
  let t = (meta.className||'') + '英语' + (meta.examName||'考试') + '成绩分析报告\n\n';
  t += '一、整体情况\n本次考试满分' + stats.fullScore + '分，参加考试' + stats.n + '人。班级平均分' + stats.avg + '分，中位数' + stats.median + '分，最高分' + stats.max + '分，最低分' + stats.min + '分。及格人数' + stats.passCount + '人，及格率' + stats.passRate + '%；优秀人数' + stats.excellentCount + '人，优秀率' + stats.excellentRate + '%。\n';
  t += '分数段分布：' + stats.bands.map((b,i)=>bandNames[i]+' '+b+'人').join('，') + '。\n\n';
  if (items && items.length){
    t += '二、逐题分析\n得分率最低的题目为：' + items.slice(0,5).map(x=>'第'+x.index+'题（得分率'+x.rate+'%'+(x.point?'，考查'+x.point:'')+'）').join('、') + '，反映出学生在相关知识点上掌握不牢，需在讲评中重点突破并进行变式训练。\n\n';
  }
  if (progress && (progress.up.length || progress.down.length)){
    t += '三、进步与退步\n进步明显的学生：' + (progress.up.map(x=>x.name+'（+'+x.diff+'）').join('、')||'无') + '。\n退步明显的学生：' + (progress.down.map(x=>x.name+'（'+x.diff+'）').join('、')||'无') + '，需及时谈话了解原因。\n\n';
  }
  t += '四、临界生关注\n及格线附近学生：' + (stats.criticalPass.map(x=>x.name+'（'+x.score+'）').join('、')||'无') + '；优秀线附近学生：' + (stats.criticalExcellent.map(x=>x.name+'（'+x.score+'）').join('、')||'无') + '。对临界生实行一对一帮扶，作业面批面改。\n\n';
  t += '五、改进措施\n1. 针对薄弱知识点进行专题复习和限时训练；\n2. 加强词汇和句型默写检查，夯实基础；\n3. 阅读理解限时训练，提高答题速度和准确率；\n4. 关注临界生和后进生，分层布置作业；\n5. 及时与家长沟通，形成家校合力。\n';
  return t;
}

// 请假额度：每月临时假最多4次、每次最多2小时；半天扣halfDayFee(默认50)；临时假超额扣tempOverFee(未设置=0只提醒)
function leaveSummary(records, month, config){
  config = Object.assign({ maxTimes:4, maxHoursEach:2, halfDayFee:50, tempOverFee:0 }, config||{});
  const list = records.filter(r=>r.date && r.date.slice(0,7)===month);
  const temp = list.filter(r=>r.type==='temp');
  const half = list.filter(r=>r.type==='half');
  let overTimes = Math.max(0, temp.length - config.maxTimes);
  let overHoursCount = temp.filter(r=>(r.hours||0) > config.maxHoursEach).length;
  const deduction = half.length * config.halfDayFee + (overTimes + overHoursCount) * (config.tempOverFee||0);
  return { month, tempCount:temp.length, remainTimes:Math.max(0,config.maxTimes-temp.length),
    tempHours:+temp.reduce((s,r)=>s+(r.hours||0),0).toFixed(1),
    halfCount:half.length, overTimes, overHoursCount,
    over: overTimes>0 || overHoursCount>0, deduction, config };
}
function checkLeave(records, newRec, config){
  const month = (newRec.date||'').slice(0,7);
  const before = leaveSummary(records, month, config);
  const after = leaveSummary(records.concat([newRec]), month, config);
  const warnings = [];
  if (newRec.type==='temp'){
    if (before.tempCount >= after.config.maxTimes) warnings.push('本月临时假已达'+after.config.maxTimes+'次上限，再请将超额扣钱');
    if ((newRec.hours||0) > after.config.maxHoursEach) warnings.push('单次超过'+after.config.maxHoursEach+'小时，将超额扣钱');
  }
  if (newRec.type==='half') warnings.push('请假半天扣'+after.config.halfDayFee+'元');
  return { warnings, before, after };
}

function lessonDraft(unit, kind){
  if (!unit) return '';
  const words = unit.words || [], grammar = unit.grammar || [], phrases = unit.phrases || [];
  const wordList = words.map((w,i)=>(i+1)+'. '+w[0]+' '+w[1]+' '+w[2]+(w[3]?'（'+w[3]+'）':'')).join('\n');
  if (kind === 'research'){
    let t = unit.name + ' ' + unit.title + ' 教研笔记\n\n';
    t += '【单元定位】\n本单元围绕“'+unit.title+'”展开，核心任务是让学生在真实语境中运用本单元词汇与句型进行表达，并为后续单元的综合运用打基础。教研时重点关注：词汇是否落到句子里、语法是否在交际中练透、弱生是否跟得上节奏。\n\n';
    t += '【重点词汇与短语】\n' + wordList + '\n\n常用短语：\n' + phrases.map((x,i)=>(i+1)+'. '+x).join('\n') + '\n\n';
    t += '【重点句型/语法】\n' + grammar.map((g,i)=>(i+1)+'. '+g).join('\n') + '\n';
    t += '讲解要点：先给出例句让学生观察规律，再归纳结构，最后用替换练习和自由造句巩固；避免一上来堆规则。\n\n';
    t += '【考点分析】\n1. 完形与阅读：本单元词汇常在语境中复现，注意词义辨析与固定搭配。\n2. 词语运用：重点考查 ' + words.slice(0,5).map(w=>w[0]).join('、') + ' 等词的词形变化与拼写。\n3. 补全对话：围绕“'+unit.title+'”的话题衔接，注意问答逻辑与礼貌表达。\n\n';
    t += '【易错提醒】\n1. 易混词形：提醒学生注意词性与拼写细节，默写时逐个过关。\n2. 句型误用：' + (grammar[0]||'重点句型') + ' 容易与已学结构混淆，课堂上做对比练习。\n3. 搭配遗漏：短语要整体记忆，如 ' + (phrases[0]||'') + '，不要逐词翻译。\n（结合本班作业情况再补充具体错例）\n\n';
    t += '【教学建议】\n1. 词汇：音—形—义—句四步走，每词至少一个例句。\n2. 活动：两人对话、小组展示各一次，保证开口率。\n3. 分层：基础生保词汇句型过关，优等生做拓展表达。\n\n';
    t += '【教研反思】\n本节课学生掌握较好的地方：\n需要改进的地方：\n下节课跟进措施：\n';
    return t;
  }
  let t = unit.name + ' ' + unit.title + ' 教案\n\n';
  t += '【教学目标】\n';
  t += '1. 知识目标：掌握本单元重点词汇 ' + words.map(w=>w[0]).join(', ') + '，理解并运用重点短语 ' + phrases.join('；') + '。\n';
  t += '2. 能力目标：能运用 ' + grammar.join('、') + ' 进行口头与书面表达，能围绕“'+unit.title+'”完成对话与小段落表达。\n';
  t += '3. 情感目标：通过小组合作与展示，培养学生敢于开口、乐于合作的学习态度。\n\n';
  t += '【教学重难点】\n重点：' + (grammar[0]||'') + ' 的理解与运用；重点词汇的音、形、义及搭配。\n';
  t += '难点：' + (grammar[1]||grammar[0]||'') + ' 在真实语境中的准确使用，以及易混词汇的辨析。\n\n';
  t += '【教具准备】\n课本、课件、单词卡片、练习单。\n\n';
  t += '【教学过程】\n';
  t += '一、导入（5分钟）\n教师活动：出示与“'+unit.title+'”相关的图片/问题，引导学生自由发言，自然引出本课话题。\n学生活动：观察、思考，用已学句型尝试表达。\n设计意图：激活旧知，降低新课陌生感。\n\n';
  t += '二、词汇新授（12分钟）\n教师活动：逐个呈现重点词汇，带读正音，讲解词义与搭配，并给出例句：\n' + wordList + '\n';
  t += '学生活动：跟读、齐读、开火车读；用重点词口头造句。\n设计意图：音形义结合，词汇落到句子里记。\n\n';
  t += '三、句型/语法呈现（13分钟）\n教师活动：呈现含 ' + (grammar[0]||'重点句型') + ' 的例句，引导学生观察、归纳结构；再讲解 ' + grammar.slice(1).join('、') + ' 的用法与注意事项。\n';
  t += '学生活动：观察例句、总结规律、完成替换与改写练习。\n设计意图：先感知后归纳，避免死记规则。\n\n';
  t += '四、操练与展示（10分钟）\n教师活动：组织两人对话与小组活动，巡视指导，纠正典型错误。\n学生活动：围绕“'+unit.title+'”编对话并展示，运用本课词汇、短语与句型。\n设计意图：在交际中巩固，提高开口率。\n\n';
  t += '五、小结与作业（5分钟）\n教师活动：带领学生回顾本课词汇、短语与句型，点评展示情况，布置分层作业。\n学生活动：跟读回顾，记录作业。\n\n';
  t += '【板书设计】\n' + unit.name + ' ' + unit.title + '\n重点词汇：' + words.slice(0,8).map(w=>w[0]+' '+w[2]).join('；') + '\n重点短语：' + phrases.join('；') + '\n重点句型：' + grammar.join('；') + '\n\n';
  t += '【作业布置】\n1. 抄写并背诵本课词汇与短语，家长签字。\n2. 用重点句型各造两个句子，写在作业本上。\n3. 完成练习册本单元对应习题，错题订正。\n4.（选做）围绕“'+unit.title+'”写5句话小短文。\n\n';
  t += '【教学反思】\n学生掌握情况：\n存在的问题：\n改进措施：\n';
  return t;
}

function reviewOutline(unit){
  if (!unit) return '';
  const words = unit.words || [], grammar = unit.grammar || [], phrases = unit.phrases || [];
  let t = unit.name + ' ' + unit.title + ' 复习提纲\n\n';
  t += '【单元主题】\n本单元围绕“'+unit.title+'”展开。复习目标：词汇短语过关、语法句型会用、能围绕话题开口表达。\n\n';
  t += '一、重点词汇（遮住中文自测，错的打★）\n';
  words.forEach((w,i)=>{ t += '□ '+(i+1)+'. '+w[0]+' '+w[1]+' '+w[2]+(w[3]?'（'+w[3]+'）':'')+'\n'; });
  t += '\n二、重点短语（整体记忆，不要逐词翻译）\n';
  phrases.forEach((x,i)=>{ t += '□ '+(i+1)+'. '+x+'\n'; });
  t += '\n三、语法要点\n';
  grammar.forEach((g,i)=>{ t += (i+1)+'. '+g+'\n   自测：用这个结构造两个句子，写在下面。\n   ①\n   ②\n'; });
  t += '\n四、话题表达\n围绕“'+unit.title+'”，用本单元词汇、短语和句型说/写5句话：\n1.\n2.\n3.\n4.\n5.\n';
  t += '\n五、易错提醒\n1. 词汇拼写与词性：' + words.slice(0,5).map(w=>w[0]).join('、') + ' 等重点词逐个默写过关。\n';
  t += '2. 句型结构：' + (grammar[0]||'重点句型') + ' 注意语序与搭配，别和已学结构混淆。\n';
  t += '3. 短语搭配：如 ' + (phrases[0]||'') + '，考试常在完形和词语运用中考查。\n';
  t += '\n六、复习计划（建议3天）\n第1天：背词汇短语，遮中文自测，错词抄3遍。\n第2天：过语法要点，完成造句自测，错题重做。\n第3天：限时做一套本单元练习，对照答案订正，话题表达背一遍。\n';
  t += '\n七、过关自测清单\n□ 词汇能默写  □ 短语能造句  □ 语法能讲清  □ 话题能说5句  □ 错题已订正\n';
  return t;
}

function swapSummary(records){
  const map = {};
  records.forEach(r=>{
    if (r.settled) return;
    const k = r.colleague || '未填写';
    map[k] = map[k] || { colleague:k, oweMe:0, iOwe:0 };
    if (r.type==='coverForMe') map[k].iOwe++;       // 别人替我代课，我欠对方
    else if (r.type==='coverForOther') map[k].oweMe++; // 我替别人代课，对方欠我
  });
  return Object.values(map);
}

module.exports = { composeExam, replaceSection, examIds, examToHtml, parseScores, parseRoster, analyzeScores, analyzeItems,
  progressCompare, reportText, leaveSummary, checkLeave, lessonDraft, reviewOutline, swapSummary, rnd };
