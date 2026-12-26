const D=require('../../utils/data.js');const A=require('../../utils/algo.js');const E=require('../../utils/exporter.js');
Page({data:{units:D.UNITS.map(u=>u.name+' '+u.title),unitIdx:1,content:''},
 pickUnit(e){this.setData({unitIdx:+e.detail.value});},
 generate(){const unit=D.UNITS[this.data.unitIdx];
  if(!unit.words.length){wx.showToast({title:'该单元内容待补充',icon:'none'});return;}
  this.setData({content:A.reviewOutline(unit)});},
 copy(){E.copyText(this.data.content);},
 exportDoc(){E.shareTextFile('复习提纲.doc',E.textToDocHtml('复习提纲',this.data.content)).catch(()=>E.copyText(this.data.content));}});
