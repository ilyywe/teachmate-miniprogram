Page({data:{text:''},onLoad(q){
 this.setData({text:q.type==='student'?'学生端正在准备中，后续将开放背诵打卡、听写自测、错题本。':'其他科目正在准备中，先把英语教师端做好。'});},
 back(){wx.navigateBack();}});
