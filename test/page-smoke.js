// 页面冒烟：stub Page/wx，加载每个页面并跑 onLoad/onShow，抓未定义函数类错误
const fs=require('fs'),path=require('path');
global.wx={getStorageSync:()=>'',setStorageSync:()=>{},removeStorageSync:()=>{},
 getStorageInfoSync:()=>({keys:[],currentSize:0,limitSize:10240}),
 showToast:()=>{},showModal:o=>o.success&&o.success({confirm:true}),
 setNavigationBarTitle:()=>{},switchTab:()=>{},navigateTo:()=>{},navigateBack:()=>{},
 env:{USER_DATA_PATH:'/tmp'},getFileSystemManager:()=>({writeFileSync:()=>{}}),
 shareFileMessage:o=>o.success&&o.success(),setClipboardData:()=>{},
 showActionSheet:o=>o.success&&o.success({tapIndex:0})};
global.getCurrentPages=()=>[{route:'pages/home/home'}];
let fail=0;
for(const dir of fs.readdirSync('pages')){
 const f=path.join('pages',dir,dir+'.js');if(!fs.existsSync(f))continue;
 let page=null;global.Page=o=>{page=o;};
 try{delete require.cache[require.resolve(path.resolve(f))];require(path.resolve(f));}
 catch(e){console.log('LOAD FAIL',f,e.message);fail++;continue;}
 if(!page)continue;
 const ctx=Object.assign({},page,{data:JSON.parse(JSON.stringify(page.data||{})),
  setData(o){Object.assign(this.data,o);}});
 try{if(ctx.onLoad)ctx.onLoad({});if(ctx.onShow)ctx.onShow();}
 catch(e){console.log('RUN FAIL',f,e.message);fail++;}
}
console.log(fail?('page-smoke FAIL '+fail):'page-smoke OK');
process.exit(fail?1:0);
