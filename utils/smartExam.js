// 全智能组题引擎：初二上下册20单元题库，难度配平/薄弱加重/避开近期/知识点覆盖
const BANK = require('./bank.js');
const UNIT_KEYS = Object.keys(BANK);
const SECTIONS = [
  { key:'cloze', title:'一、完形填空', desc:'共10题，每小题1分，计10分', count:10, each:1 },
  { key:'reading', title:'二、阅读理解', desc:'共15题，每小题2分，计30分', count:15, each:2 },
  { key:'task', title:'三、任务型阅读', desc:'共5题，每小题2分，计10分', count:5, each:2 },
  { key:'word', title:'四、词语运用', desc:'共15题，每小题1分，计15分', count:15, each:1 },
  { key:'dialogue', title:'五、补全对话', desc:'共5题，每小题2分，计10分', count:5, each:2 }
];
function rnd(seed){ let s=(seed||Date.now())%2147483647; if(s<=0)s+=2147483646;
  return function(){ s=s*16807%2147483647; return (s-1)/2147483646; }; }
function allQs(blocks){ const out=[]; blocks.forEach(b=>b.qs.forEach(q=>out.push(q))); return out; }
function blockId(unitKey,sec,idx){ return unitKey+':'+sec+':'+idx; }

function composeSmart(opts){
  opts=opts||{};
  const keys=(opts.unitKeys&&opts.unitKeys.length?opts.unitKeys:UNIT_KEYS).filter(k=>BANK[k]);
  if(!keys.length) throw new Error('请至少选择一个单元');
  const target=opts.difficulty||[70,20,10];
  const weak=(opts.weak||[]).map(x=>String(x).trim()).filter(Boolean);
  const recent=new Set(opts.avoidRecent?(opts.recentIds||[]):[]);
  const r=rnd(opts.seed);
  const pick=arr=>arr[Math.floor(r()*arr.length)];
  // 候选块：每单元每题型一块（阅读每篇一块，需凑4篇15题）
  function candidates(sec){
    const out=[];
    keys.forEach(k=>{ const s=BANK[k].sections;
      if(sec==='reading') s.reading.forEach((p,i)=>out.push({id:blockId(k,sec,i),unit:k,label:BANK[k].label,title:p.title,text:p.text,qs:p.qs}));
      else { const b=s[sec]; out.push({id:blockId(k,sec,0),unit:k,label:BANK[k].label,title:b.title||'',text:b.text||'',qs:b.qs}); }
    }); return out;
  }
  const cand={}; SECTIONS.forEach(s=>cand[s.key]=candidates(s.key));
  function trial(){
    const chosen={};
    ['cloze','task','word','dialogue'].forEach(sec=>{ chosen[sec]=[pick(cand[sec])]; });
    // 阅读：随机抽4篇且题量合计15（3+4+4+4）
    for(let t=0;t<200;t++){ const pool=cand.reading.slice(); const sel=[];
      while(sel.length<4&&pool.length) sel.push(pool.splice(Math.floor(r()*pool.length),1)[0]);
      if(sel.reduce((n,b)=>n+b.qs.length,0)===15){ chosen.reading=sel; break; } }
    if(!chosen.reading) chosen.reading=cand.reading.slice(0,4);
    return chosen;
  }
  function score(chosen){
    const blocks=SECTIONS.flatMap(s=>chosen[s.key]); const qs=allQs(blocks);
    const dc=[0,0,0]; qs.forEach(q=>dc[q.d-1]++);
    const dev=dc.reduce((sum,c,i)=>sum+Math.abs(c/qs.length*100-target[i]),0);
    let weakHit=0; qs.forEach(q=>{ if(weak.some(w=>q.k.join(' ').includes(w))) weakHit++; });
    const recentHit=blocks.filter(b=>recent.has(b.id)).length;
    const know=new Set(); qs.forEach(q=>q.k.forEach(k=>know.add(k)));
    return { value: dev - weakHit*1.5 + recentHit*25 - know.size*0.15, dc, weakHit, recentHit, know };
  }
  let best=null,bestScore=null;
  const trials=keys.length===1?1:300;
  for(let i=0;i<trials;i++){ const c=trial(),s=score(c);
    if(!bestScore||s.value<bestScore.value){ best=c; bestScore=s; } }
  const blocks=SECTIONS.flatMap(s=>best[s.key]); const qs=allQs(blocks);
  const total=SECTIONS.reduce((sum,s)=>sum+s.count*s.each,0);
  const report={
    questionTotal:qs.length, total,
    difficulty:bestScore.dc.map((c,i)=>({label:['易','中','难'][i],count:c,pct:Math.round(c/qs.length*100)})),
    targetDifficulty:target,
    knowledge:[...bestScore.know].sort(),
    weakHit:bestScore.weakHit, weakTags:weak,
    recentRepeat:bestScore.recentHit,
    units:[...new Set(blocks.map(b=>b.label))]
  };
  return { seed:opts.seed||0, unitKeys:keys, sections:SECTIONS.map(s=>({key:s.key,title:s.title,desc:s.desc,count:s.count,each:s.each,blocks:best[s.key]})),
    ids:blocks.map(b=>b.id), total, questionTotal:qs.length, report };
}
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/\n/g,'<br/>'); }
function paperToHtml(paper,meta,withAns){
  meta=meta||{}; let no=0;
  let h='<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>'
    +'@page{size:A4;margin:2cm 1.8cm}body{font-family:SimSun,serif;font-size:12pt;line-height:1.6}'
    +'h1{text-align:center;font-size:16pt;margin:0 0 6pt}h2{font-size:12pt;margin:14pt 0 6pt}'
    +'.c{text-align:center}.opt{margin:2pt 0 8pt 2em}table{border-collapse:collapse;margin:4pt 0 8pt 2em}'
    +'td{padding:2pt 18pt 2pt 0;font-size:12pt;vertical-align:top}p{margin:4pt 0;text-align:justify}'
    +'</style></head><body>';
  h+='<h1>初二英语限时训练</h1><p class="c">命制人：'+esc(meta.maker||'____')+'　考查范围：'+esc(meta.range||paper.report.units.join('、'))+'　使用时间：40mins　审核人：'+esc(meta.reviewer||'____')+'</p>';
  const LET='ABCDEFG';
  paper.sections.forEach(sec=>{
    h+='<h2>'+sec.title.replace(/^[一二三四五]、/,'')+'（'+sec.desc+'）</h2>';
    sec.blocks.forEach((b,bi)=>{
      if(sec.key==='reading') h+='<p><b>'+LET[bi]+'</b></p>';
      else if(b.title) h+='<p><b>'+esc(b.title)+'</b></p>';
      if(b.text) h+='<p>'+esc(b.text).replace(/__(\d+)__/g,'<u>　$1　</u>')+'</p>';
      b.qs.forEach(q=>{ no++;
        const stem=(q.s||'').trim();
        const isBlank=/^第\d+空$/.test(stem);
        if(q.o&&q.o.length){
          if(sec.key==='cloze'){
            h+='<table><tr><td>（　）'+no+'．</td>'+q.o.map((o,i)=>'<td>'+LET[i]+'．'+esc(o)+'</td>').join('')+'</tr></table>';
          }else{
            h+='<p>（　）'+no+'．'+esc(stem)+'</p>';
            h+='<p class="opt">'+q.o.map((o,i)=>LET[i]+'．'+esc(o)).join('　　　　')+'</p>';
          }
        }else if(!isBlank){
          h+='<p>'+no+'．'+esc(stem)+'</p>';
        }
      });
    });
  });
  if(withAns){ no=0; h+='<h1>参考答案与解析</h1>';
    paper.sections.forEach(sec=>{ h+='<h2>'+sec.title+'</h2><p>';
      const parts=[];
      sec.blocks.forEach(b=>b.qs.forEach(q=>{ no++; parts.push(no+'．'+esc(q.a)+(q.p?'（'+esc(q.p)+'）':'')); }));
      h+=parts.join('　　')+'</p>'; }); }
  return h+'</body></html>';
}
module.exports={ BANK, UNIT_KEYS, SECTIONS, composeSmart, paperToHtml };
