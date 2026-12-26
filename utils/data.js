// 内置数据：题库为自编示例题（Unit5-8主题：职业理想/未来计划），老师可导入自己的题扩充
const UNITS = [
  { id: 'u5', name: 'Unit 5', title: '职业与梦想', words: [
    ['dream','n./v.','梦想；做梦','have a dream / dream of doing'],['future','n.','未来','in the future'],
    ['doctor','n.','医生','be a doctor'],['teacher','n.','教师',''],['scientist','n.','科学家',''],
    ['reporter','n.','记者',''],['grow up','phr.','长大','when I grow up'],['be going to','phr.','打算','be going to do sth.'],
    ['practice','n./v.','练习','practice doing'],['patient','adj.','有耐心的','be patient with'],
    ['hope','v.','希望','hope to do'],['plan','n./v.','计划','make a plan / plan to do']],
    grammar: ['be going to + 动词原形：表示打算、计划', 'want / hope / plan to do sth.', 'when I grow up 引导时间状语从句'],
    phrases: ['in the future 将来', 'grow up 长大', 'be sure about 确定', 'make sure 确保', 'keep on doing 坚持做'] },
  { id: 'u6', name: 'Unit 6', title: '决心与计划', words: [
    ['resolution','n.','决心','make a resolution'],['promise','n./v.','承诺','make/keep/break a promise; promise to do'],
    ['achieve','v.','实现','achieve one\'s dream'],['improve','v.','提高','improve oneself'],
    ['physical','adj.','身体的','physical health'],['take up','phr.','开始从事','take up a hobby'],
    ['advise','v.','建议','advise sb. to do'],['encourage','v.','鼓励','encourage sb. to do'],
    ['confident','adj.','自信的','be confident about'],['introduce','v.','介绍','introduce sb./sth. to'],
    ['mean','v.','意思是','mean doing / mean to do'],['fail','v.','失败','fail to do']],
    grammar: ['promise / advise / encourage sb. to do sth.', 'too...to... 太……而不能', 'enough to do 足够……去做', 'although 引导让步状语从句'],
    phrases: ['at the start of 在……开始', 'take up 开始从事', 'hardly ever 几乎从不', 'be able to 能够', 'agree with 同意'] },
  { id: 'u7', name: 'Unit 7', title: '未来生活', words: [
    ['future','n.','未来','in the future'],['robot','n.','机器人',''],['pollution','n.','污染','air pollution'],
    ['environment','n.','环境','protect the environment'],['planet','n.','行星',''],['earth','n.','地球',''],
    ['plant','v./n.','种植；植物','plant trees'],['peace','n.','和平',''],['sea','n.','海洋',''],
    ['sky','n.','天空',''],['probably','adv.','大概',''],['during','prep.','在……期间','during the holiday']],
    grammar: ['will + 动词原形：表示将来', 'there will be 将会有', 'more / less / fewer 的用法'],
    phrases: ['in the future 将来', 'play a part in 参与', 'over and over again 反复', 'hundreds of 数以百计的'] },
  { id: 'u8', name: 'Unit 8', title: '（待补充）', words: [], grammar: [], phrases: [] }
];

// 完形：每套10空
const CLOZE = [
 { id:'c1', unit:'u5', text:'Li Ming is a student in Grade Eight. He loves science very much and he __1__ to be a scientist when he grows up. Every day after school, he reads books about space and __2__ notes carefully. His teacher says he is __3__ and always asks good questions. Last month, Li Ming joined the school science club. There he learned how to do __4__ with his classmates. Sometimes the work is hard, but he never __5__ up. He believes that hard work will help him __6__ his dream. To get ready for the future, he is going to __7__ more English, because many science books are in English. He also plans to __8__ a famous university one day. His parents are __9__ of him and support him all the time. Li Ming says, "A dream is not just something you think about. It is something you work __10__ every day."',
   options:[['hopes','hates','forgets','refuses'],['takes','loses','hides','sells'],['lazy','curious','quiet','careless'],['homework','experiments','sports','shopping'],['gives','puts','gets','wakes'],['break','achieve','forget','miss'],['study','watch','draw','cook'],['visit','leave','build','close'],['afraid','proud','tired','angry'],['against','for','without','behind']],
   answers:[0,0,1,1,0,1,0,0,1,1], points:['hope to do','take notes','形容词辨析','名词辨析','give up','achieve dream','动词辨析','动词辨析','be proud of','介词辨析'] },
 { id:'c2', unit:'u6', text:'At the start of the new year, Wang Fang made a __1__ to improve her English. She promised __2__ English for thirty minutes every morning. At first, it was not easy for her to get up early, but she kept her __3__. She also took __4__ a new hobby—keeping a diary in English. Her teacher encouraged her __5__ writing and told her not to be afraid of mistakes. After three months, Wang Fang found she could read English stories __6__ than before. She became more __7__ about speaking English in class. "A resolution is easy to make but hard to __8__," she said. "You must work hard every day and never __9__." Now she is going to help her classmates make their own plans and __10__ them one by one.',
   options:[['resolution','mistake','noise','meal'],['read','to read','reading','reads'],['promise','secret','diary','job'],['up','off','out','away'],['keep','to keep','kept','keeps'],['easy','easier','easiest','easily'],['confident','worried','bored','tired'],['keep','break','forget','hide'],['give up','get up','put up','look up'],['achieve','lose','refuse','avoid']],
   answers:[0,1,0,0,1,1,0,0,0,0], points:['make a resolution','promise to do','keep promise','take up','encourage sb to do','比较级','be confident about','keep resolution','give up','achieve'] }
];

// 阅读：A-D四篇，每篇2套；题数3/4/4/4=15
function R(id,unit,text,qs){return{id,unit,text,questions:qs.map(q=>({q:q[0],options:q[1],answer:q[2],point:q[3]||'细节理解'}))};}
const READING = {
 A:[
  R('ra1','u5','Many students have dream jobs. Some want to be doctors because they want to help sick people. Some want to be teachers because they love children. Others want to be scientists and study space. A survey in a middle school shows that 40% of the students want to be teachers, 25% want to be doctors, 20% want to be scientists, and 15% have other dreams. Teachers say a dream job is good, but students must work hard for it from now on.',[
   ['What do the students who want to be doctors want to do?',['Make money','Help sick people','Travel around','Teach children'],1],
   ['How many students want to be teachers according to the survey?',['25%','20%','40%','15%'],2],
   ['What is the best title?',['Dream Jobs of Students','How to Be a Doctor','A School Survey','Working Hard'],0,'主旨大意']]),
  R('ra2','u6','New Year is a time for resolutions. People often promise to exercise more, eat better or study harder. But many people break their promises after a few weeks. Why? Because their goals are too big. Experts advise people to make small plans. For example, instead of reading a whole book in a week, read ten pages every day. Small steps can lead to big changes.',[
   ['When do people often make resolutions?',['At Christmas','At New Year','On birthdays','In summer'],1],
   ['Why do many people break their promises?',['They are lazy','Their goals are too big','They forget','No one helps them'],1,'推理判断'],
   ['What do experts advise?',['Make big goals','Give up early','Make small plans','Read more books'],2]])],
 B:[
  R('rb1','u5','Mr. Green is a reporter. He works for a TV station and meets many people every day. Last week he visited a village school and talked with the students there. A girl named Xiaoyu told him she wanted to be a teacher in her village. "There are not enough teachers here," she said. "I want to come back and teach the children after I finish college." Mr. Green was moved by her words and wrote a story about her. Many people read the story and sent books to the school.',[
   ['What is Mr. Green?',['A teacher','A reporter','A doctor','A student'],1],
   ['Why does Xiaoyu want to be a teacher in her village?',['It is easy','There are not enough teachers','Her parents ask her','She likes the village'],1],
   ['What happened after Mr. Green wrote the story?',['Xiaoyu left school','People sent books to the school','The school closed','Mr. Green changed his job'],1],
   ['How did Mr. Green feel about Xiaoyu\'s words?',['Angry','Bored','Moved','Surprised and unhappy'],2,'推理判断']]),
  R('rb2','u6','Tom used to play computer games for hours every day. His eyes hurt and his grades went down. At the start of this term, he made a resolution to change. He promised his parents to play games only on weekends. He also took up running and joined the school running club. Two months later, Tom felt healthier and his grades improved. "Keeping a promise to yourself is not easy," Tom said, "but it is worth it."',[
   ['What was Tom\'s problem before?',['He ate too much','He played games too much','He slept late','He fought with friends'],1],
   ['What did Tom promise his parents?',['Never play games','Play games only on weekends','Run every day','Study all night'],1],
   ['What new hobby did Tom take up?',['Swimming','Running','Drawing','Singing'],1],
   ['What does "it is worth it" mean here?',['It costs money','It is useful and good','It is easy','It takes time'],1,'词义猜测']])],
 C:[
  R('rc1','u5','Cooking is becoming popular among teenagers. Some schools now have cooking classes. In these classes, students learn to make simple meals like noodles, rice and soup. Teachers say cooking teaches students to be patient and careful. It also helps them understand where food comes from. "When I cook for my family, I feel proud," said a 14-year-old student. "And the food tastes better because I made it myself!" Parents also welcome these classes because children learn a useful life skill.',[
   ['What do students learn in cooking classes?',['To sell food','To make simple meals','To open restaurants','To grow vegetables'],1],
   ['According to teachers, cooking teaches students to be ___.',['fast and strong','patient and careful','rich and famous','quiet'],1],
   ['How does the 14-year-old feel when cooking for family?',['Tired','Proud','Worried','Bored'],1],
   ['Why do parents welcome cooking classes?',['Children learn a life skill','Food is free','Children stay at school longer','Teachers cook for them'],0]]),
  R('rc2','u6','How can you keep your resolutions? First, write them down and put them where you can see them every day. Second, tell your friends about your plans. They can encourage you when you want to give up. Third, check your progress every week. If you fail one day, do not stop. Just start again the next day. Remember, a resolution is a promise you make to yourself. Keeping it will make you more confident.',[
   ['Where should you put your resolutions?',['In a drawer','Where you can see them','Under your bed','In your bag'],1],
   ['Why tell friends about your plans?',['They can laugh at you','They can encourage you','They can do it for you','They can keep secrets'],1],
   ['What should you do if you fail one day?',['Give up','Start again the next day','Make a new resolution','Tell no one'],1],
   ['Keeping a resolution can make you ___.',['more confident','more tired','less healthy','less friendly'],0]])],
 D:[
  R('rd1','u5','In the future, some jobs may change a lot. Robots will do more work in factories and even in hospitals. But some jobs will always need people. Teachers, for example, do more than teach knowledge. They care about students and encourage them. Doctors also need to talk with patients and understand their feelings. So if you want a job in the future, learn to work with people and keep learning new things. Machines are fast, but they cannot care like humans.',[
   ['Where will robots do more work?',['Only in schools','In factories and hospitals','Only at home','Nowhere'],1],
   ['Why will teachers always be needed?',['They are fast','They care about and encourage students','Robots are expensive','Students like them'],1,'推理判断'],
   ['What should you learn for a future job?',['Only computer skills','To work with people and keep learning','To run fast','Nothing'],1],
   ['What can machines not do like humans?',['Work fast','Care about people','Count numbers','Remember things'],1]]),
  R('rd2','u6','Li Hua wanted to improve his physical health, so he made a plan. He would run for twenty minutes every morning and eat less junk food. The first week was hard. He wanted to stay in bed when the alarm rang. But he remembered his promise and got up. After a month, running became a habit. He felt stronger and could focus better in class. His teacher noticed the change and praised him. Li Hua said the secret was simple: start small and never give up.',[
   ['What was Li Hua\'s plan?',['Run every morning and eat less junk food','Sleep more','Play basketball daily','Eat more meat'],0],
   ['What was hard in the first week?',['Running fast','Getting up early','Eating vegetables','Doing homework'],1],
   ['What change did Li Hua find after a month?',['He felt stronger and focused better','He became thinner only','He ran faster than teachers','Nothing changed'],0],
   ['What is Li Hua\'s secret?',['Start big','Start small and never give up','Ask others for help','Buy new shoes'],1,'主旨大意']])]
};

// 任务型阅读：每套5题
const TASK = [
 { id:'t1', unit:'u5', text:'Everyone has a dream. Some people dream of being rich, and some dream of traveling around the world. But a dream without action is just a wish. To make a dream come true, you need a clear plan. First, know what you really want. Second, break your big goal into small steps. Third, work on it every day, even when it is hard. Many successful people say they failed many times before they succeeded. They did not give up. That is the secret.',
   questions:[['What is a dream without action?','Just a wish.'],['How many steps are mentioned to make a dream come true?','Three.'],['What should you do with your big goal?','Break it into small steps.'],['Did successful people succeed at first?','No, they failed many times.'],['What is the secret of successful people?','They did not give up.']],
   points:['细节理解','细节理解','细节理解','细节理解','主旨大意'] },
 { id:'t2', unit:'u6', text:'Making resolutions is a tradition in many countries. People promise to do better in the new year. The most common resolutions are about health, study and money. However, only a few people keep their resolutions for the whole year. The main reason is that they make too many resolutions at one time. Experts suggest making only one or two resolutions and checking them every month. In this way, people are more likely to succeed.',
   questions:[['What do people promise in the new year?','To do better.'],['What are the most common resolutions about?','Health, study and money.'],['Why do many people fail to keep resolutions?','They make too many at one time.'],['How many resolutions do experts suggest making?','One or two.'],['How often should people check their resolutions?','Every month.']],
   points:['细节理解','细节理解','细节理解','细节理解','细节理解'] }
];

// 词语运用：每套15空，短文+提示词，答案
const WORDUSE = [
 { id:'w1', unit:'u5', text:'My sister wants to be a 31. ____ (report) when she grows up. She is 32. ____ (interest) in talking with different people. She practices 33. ____ (write) every day and reads news 34. ____ (careful). Last week, she interviewed our head teacher by 35. ____ (she). It was her first interview and she felt a little 36. ____ (nervous) at first. But the head teacher was very kind and answered all her 37. ____ (question). After that, she wrote an article and it was 38. ____ (publish) in the school newspaper. Her classmates were 39. ____ (surprise) at her good work. She said she would keep 40. ____ (work) hard. In the future, she hopes 41. ____ (study) at a famous university. She believes that if she tries her 42. ____ (good), her dream will come 43. ____ (true). She also plans 44. ____ (learn) photography. "A good reporter needs many 45. ____ (skill)," she often says.',
   answers:['reporter','interested','writing','carefully','herself','nervous','questions','published','surprised','working','to study','best','true','to learn','skills'],
   points:['名词','形容词','practice doing','副词','反身代词','形容词','名词复数','被动语态','形容词','keep doing','hope to do','最高级','形容词','plan to do','名词复数'] },
 { id:'w2', unit:'u6', text:'At the start of the year, I made a resolution 31. ____ (improve) my health. I promised 32. ____ (exercise) every day. I took up 33. ____ (run) in the morning. At first, I could only run for ten 34. ____ (minute). It was really 35. ____ (hard) for me. But my friend encouraged me 36. ____ (not give) up. He often ran with me and gave me some useful 37. ____ (advice). Two months 38. ____ (late), I could run for half an hour without 39. ____ (stop). I felt much 40. ____ (strong) than before. My parents were happy to see the 41. ____ (change). Now I am more confident about 42. ____ (keep) my resolutions. I believe small steps can make a big 43. ____ (different). Next year, I plan to learn a new 44. ____ (hobby) and keep 45. ____ (read) English every day.',
   answers:['to improve','to exercise','running','minutes','hard','not to give','advice','later','stopping','stronger','change','keeping','difference','hobby','reading'],
   points:['不定式','promise to do','take up doing','名词复数','形容词','encourage sb not to do','不可数名词','比较级','without doing','比较级','名词','about doing','名词','名词','keep doing'] }
];

// 补全对话：每套5空
const DIALOGUE = [
 { id:'d1', unit:'u5', lines:[['A','Hi, Tom. What do you want to be when you grow up?'],['B','46. ____'],['A','A doctor? Why?'],['B','47. ____'],['A','That sounds great. How are you going to do that?'],['B','48. ____'],['A','I want to be a teacher. I love children.'],['B','49. ____'],['A','I am going to study education at university.'],['B','50. ____']],
   answers:['I want to be a doctor.','Because I want to help sick people.','I am going to study medicine hard.','How are you going to become a teacher?','I hope your dream comes true.'],
   points:['职业','原因','计划','提问','祝愿'] },
 { id:'d2', unit:'u6', lines:[['A','Did you make any resolutions this year?'],['B','46. ____'],['A','What are they?'],['B','47. ____'],['A','That is a good plan. How will you keep it?'],['B','48. ____'],['A','I also want to improve my English.'],['B','49. ____'],['A','Good idea. Let us read together every morning.'],['B','50. ____']],
   answers:['Yes, I did.','I am going to exercise more and read more books.','I will check my progress every week.','Why not join the English club with me?','OK. Let us start tomorrow.'],
   points:['回答','计划','方法','建议','同意'] }
];


// 第三套自编题（Unit5-7主题），使换题/防重复有足够题量
CLOZE.push({ id:'c3', unit:'u7', text:'What will our life be like in twenty years? Some people think robots will do most of the work. They will help people cook, clean houses and even __1__ children. Cities will be bigger, but there will be __2__ pollution because cars will use clean energy. People will have more free time, so they will travel __3__ often. However, some people worry that people will talk to each other __4__ and spend too much time on phones. I think the future will be better if we __5__ our planet. We should plant more trees and use __6__ water. Students will study in new ways. They may learn at home with computers, but they will still need teachers to __7__ them. No one knows exactly what will happen, but we can __8__ hard today to make a better tomorrow. If everyone does a small thing, the world will become a __9__ place. Let us start now and never __10__ trying.', 
  options:[['teach','hate','leave','hide'],['more','less','many','few'],['more','never','hardly','less'],['more','less','often','always'],['protect','forget','hurt','leave'],['more','less','much','many'],['encourage','stop','refuse','avoid'],['work','sleep','wait','worry'],['worse','better','smaller','dirtier'],['stop','start','keep','enjoy']],
  answers:[0,1,0,1,0,1,0,0,1,0], points:['动词辨析','less用法','频率','less用法','protect','less用法','encourage','动词辨析','比较级','stop doing'] });
READING.A.push(R('ra3','u7','In the future, homes may be very different. Walls may change colour when you touch them. Kitchens may cook meals by themselves. People may not need keys because doors will open when they see your face. These homes will save energy and make life easier. But they will also cost a lot of money at first.',[
  ['What may walls do in future homes?',['Sing songs','Change colour','Move away','Cook meals'],1],
  ['Why may people not need keys?',['Doors will disappear','Homes will be open','Doors will know your face','Keys will be free'],2],
  ['What is the problem with these homes at first?',['They cost a lot','They are small','They are noisy','They use much energy'],0]]));
READING.B.push(R('rb3','u5','Anna wants to be an engineer. She loves maths and making things. Last year, she made a small robot with her classmates. The robot could carry books and water plants. It won first prize in a school competition. Anna says she will study hard and go to a good university. She hopes to make robots that help old people live better.',[
  ['What does Anna want to be?',['A teacher','An engineer','A doctor','A farmer'],1],
  ['What could her robot do?',['Cook meals','Carry books and water plants','Sing and dance','Drive a car'],1],
  ['What did the robot win?',['A trip','First prize','Money','Nothing'],1],
  ['Who does Anna hope her robots will help?',['Children','Old people','Teachers','Drivers'],1]]));
READING.C.push(R('rc3','u6','Keeping a diary is a good habit. You can write about your day, your feelings and your plans. It helps you remember important things and think clearly. Some students write in English to improve their writing. You do not need to write a lot. Five sentences a day is enough. After a year, you will be surprised at how much you have changed.',[
  ['What can you write in a diary?',['Only homework','Your day, feelings and plans','Only secrets','News'],1],
  ['Why do some students write diaries in English?',['To be famous','To improve writing','To please teachers','To save time'],1],
  ['How much does the writer suggest writing a day?',['Ten pages','Five sentences','One hour','Nothing'],1],
  ['After a year of keeping a diary, you may feel ___.',['bored','surprised at your change','tired','angry'],1]]));
READING.D.push(R('rd3','u7','The sea is in danger. People throw plastic into rivers, and it finally goes into the sea. Fish eat the plastic and die. Scientists say there may be more plastic than fish in the sea one day if we do nothing. We can help by using fewer plastic bags and bottles. Every small action counts.',[
  ['Why is the sea in danger?',['Fish are too many','Plastic goes into the sea','The water is cold','Ships are big'],1],
  ['What happens when fish eat plastic?',['They grow fast','They die','They swim away','They become big'],1],
  ['What may happen one day if we do nothing?',['More fish than plastic','More plastic than fish','No sea','Cleaner water'],1],
  ['What can we do to help?',['Use more plastic','Use fewer plastic bags and bottles','Throw plastic into rivers','Do nothing'],1]]));
TASK.push({ id:'t3', unit:'u7', text:'Trees are important to us. They clean the air and give us shade in summer. Birds and other animals live in trees. Trees also stop the soil from washing away when it rains heavily. In many cities, people plant trees along streets to make the city greener and quieter. Planting a tree is easy, but looking after it takes time. We should protect trees and plant more of them.', 
  questions:[['What do trees give us in summer?','Shade.'],['Where do birds live?','In trees.'],['What do trees stop when it rains heavily?','The soil from washing away.'],['Why do people plant trees along streets?','To make the city greener and quieter.'],['Is looking after a tree easy?','No, it takes time.']],
  points:['细节理解','细节理解','细节理解','细节理解','细节理解'] });
WORDUSE.push({ id:'w3', unit:'u7', text:'In the future, there will be more robots in our 31. ____ (life). They will help people do housework and even teach 32. ____ (child). Cities will become 33. ____ (big) and cleaner. People will use 34. ____ (little) paper because they will read on computers. However, we must protect the 35. ____ (environment) first. If we keep 36. ____ (pollute) the air and water, the earth will become a 37. ____ (bad) place to live. Everyone should play a part in 38. ____ (save) our planet. Planting trees is a good way. Trees can make the air 39. ____ (clean). I believe our future will be 40. ____ (bright) if we work together. My dream is to be a 41. ____ (science) and study the earth. I am going to study 42. ____ (hard) than before. I hope 43. ____ (visit) space one day. It sounds 44. ____ (exciting). I will never give up 45. ____ (try).', 
  answers:['lives','children','bigger','less','environment','polluting','worse','saving','cleaner','brighter','scientist','harder','to visit','exciting','trying'],
  points:['名词复数','名词复数','比较级','less','名词','keep doing','比较级','in doing','比较级','比较级','名词','比较级','hope to do','形容词','give up doing'] });
DIALOGUE.push({ id:'d3', unit:'u7', lines:[['A','What will the future be like?'],['B','46. ____'],['A','Will people live on other planets?'],['B','47. ____'],['A','That sounds exciting. What about robots?'],['B','48. ____'],['A','I hope the environment will be better.'],['B','49. ____'],['A','Let us plant trees this weekend.'],['B','50. ____']], 
  answers:['I think life will be easier and cities will be cleaner.','Yes, some people may live on Mars.','Robots will help people do many things.','Me too. We should protect the earth.','Good idea.'], 
  points:['预测','回答','预测','愿望','同意'] });

// 课表预置（按用户截图，23/24班；可编辑核对）
// periods: [名称, 时间]
const PERIODS = [
 ['早读','7:00-7:40'],['早候课','7:45'],['1','7:50-8:30'],['2','8:40-9:20'],['课间','9:20-9:40'],
 ['3','9:40-10:20'],['4','10:30-11:10'],['唱班歌','13:55'],['5','14:00-14:40'],['6','14:50-15:30'],
 ['课间','15:30-16:00'],['7','16:00-16:40'],['8','16:50-17:30'],['晚1','18:30-19:20'],['晚2','19:30-20:10'],['晚3','20:20-21:00'],['班会','']
];
// grid[periodIndex][weekday 0=周一..6=周日]
const SCHEDULE_GRID = [
 ['','23/24','','23/24','','23/24',''],
 ['','','','','','',''],
 ['','23','','','','24',''],
 ['','24','','','','23',''],
 ['','','','','','',''],
 ['','','24','','','',''],
 ['','','','','','',''],
 ['','','','','','',''],
 ['23','','23','','24','','23'],
 ['24','','24','','23','','23'],
 ['','','','','','',''],
 ['','','','','','','24'],
 ['','','','','','','24'],
 ['','背','','','背','',''],
 ['','24','','','24','','23'],
 ['','23','','','23','','24'],
 ['','班会','','班会','','','班会']
];
const WEEKDAYS = ['周一','周二','周三','周四','周五','周六','周日'];

// Unit7-8自编题库（小张01 v2交付，适配本工程结构）
CLOZE.push({id:'c78',unit:'u78',text:"In the future, will robots cook for us? Some people think robots will do all the housework, so humans will have more free time. Others __1__ because robots cannot taste food. My grandmother says cooking is not only work; it is also love. Every Sunday, she makes a banana milk shake for me. First, she peels two bananas and __2__ them into small pieces. Then she puts them into the blender and __3__ some milk and honey. After that, she __4__ the blender and waits for one minute. Finally, she __5__ the shake into a glass. It tastes sweet and fresh. I asked her, \"Will a robot make it better in the future?\" She laughed and said, \"A robot may be __6__, but it will not know how much honey you like.\" I think she is right. Technology will change our lives, but some things will __7__ the same. In 100 years, people may live in tall buildings and travel by flying cars. There will probably be __8__ pollution if we use clean energy. But families will still sit together, share food and tell stories. That is why I want to learn cooking now. When I grow up, I will __9__ delicious food for my family, with or without a robot. The future is exciting, and I am ready to __10__ it.",options:[["agree","disagree","laugh","sleep"],["cuts","washes","buys","draws"],["adds","loses","hides","sells"],["turns off","turns on","takes off","puts on"],["pours","drinks","throws","writes"],["faster","colder","older","quieter"],["stay","fall","break","stop"],["more","less","many","much"],["make","forget","refuse","borrow"],["meet","miss","avoid","waste"]],answers:[1,0,0,1,0,0,0,1,0,0],points:["后文说机器人不能尝味道，","cut into pie","add milk 加牛奶","turn on 打开搅拌","pour into 倒入","机器人可能更快。","stay the sam","清洁能源使污染更少，le","make food 做食","ready to mee"]});
READING.A.push({"id":"r78-u7-02","unit":"u7","text":"Cities in the future may look very different. Buildings could have gardens on their roofs to clean the air and keep rooms cool. Cars may drive themselves, so fewer accidents will happen. However, more people will live in cities, and space will become more expensive. Some scientists warn that technology alone cannot solve every problem. If people waste water and energy, even smart cities will face trouble. The future city needs both new inventions and good habits.","questions":[{"q":"Why may buildings have roof gardens?","options":["To clean air and cool rooms","To park cars","To sell vegetables","To make buildings taller"],"answer":0,"point":"推理判断"},{"q":"What problem may future cities face?","options":["No cars","Expensive space","No gardens","Too much water"],"answer":1,"point":"推理判断"},{"q":"What do scientists warn?","options":["Technology solves everything","Technology alone is not enough","Cities will disappear","Cars are dangerous"],"answer":1,"point":"推理判断"}]});
READING.B.push({"id":"r78-u7-01","unit":"u7","text":"A robot named Kiki works in a small library. Kiki can carry books, find seats for readers and answer simple questions. It works from 9 a.m. to 5 p.m. and needs charging at night. Some readers like Kiki because it is patient and never gets tired. Others miss talking with human librarians, who can recommend books with warm stories. The library manager says Kiki is a helper, not a replacement. \"People still need people,\" she says.","questions":[{"q":"Where does Kiki work?","options":["In a hospital","In a library","In a restaurant","In a school"],"answer":1,"point":"细节理解"},{"q":"When does Kiki need charging?","options":["In the morning","At noon","At night","At 9 a.m."],"answer":2,"point":"细节理解"},{"q":"Why do some readers like Kiki?","options":["It tells stories","It is patient","It cooks","It is funny"],"answer":1,"point":"细节理解"},{"q":"What does the manager think?","options":["Kiki will replace people","Kiki is only a helper","Kiki is useless","People need no books"],"answer":1,"point":"细节理解"}]});
READING.C.push({"id":"r78-u8-01","unit":"u8","text":"Making a fruit salad is easy. First, wash an apple, a banana and some strawberries. Next, cut them into small pieces and put them in a big bowl. Then add two spoons of honey and a little yogurt. Mix everything together. Finally, put the salad in the fridge for ten minutes. It tastes better when it is cold. Remember not to add too much honey, or it will be too sweet.","questions":[{"q":"What should you do first?","options":["Add honey","Wash the fruit","Mix everything","Put it in the fridge"],"answer":1,"point":"细节理解"},{"q":"How much honey is needed?","options":["One spoon","Two spoons","Three spoons","A cup"],"answer":1,"point":"细节理解"},{"q":"How long should the salad stay in the fridge?","options":["Five minutes","Ten minutes","Half an hour","One hour"],"answer":1,"point":"细节理解"},{"q":"Why should we not add too much honey?","options":["It will be too sweet","It will be cold","It will be hard","It will be sour"],"answer":0,"point":"细节理解"}]});
READING.D.push({"id":"r78-u8-02","unit":"u8","text":"Breakfast is important, but many students skip it because they get up late. Doctors say students who eat breakfast can think better in morning classes. A good breakfast does not need to be big. An egg, a glass of milk and a piece of bread are enough. If you have no time to cook, prepare food the night before. Getting up ten minutes earlier also helps. Remember, a healthy day starts with breakfast.","questions":[{"q":"Why do many students skip breakfast?","options":["They get up late","They hate eggs","School is far","Doctors say so"],"answer":0,"point":"细节理解"},{"q":"What can breakfast help students do?","options":["Sleep better","Think better","Run faster","Save money"],"answer":1,"point":"细节理解"},{"q":"Which is a good breakfast in the passage?","options":["Only coffee","An egg, milk and bread","A big cake","Nothing"],"answer":1,"point":"细节理解"},{"q":"What advice does the writer give?","options":["Get up later","Prepare food the night before","Skip morning classes","Eat at noon"],"answer":1,"point":"细节理解"}]});
TASK.push({id:'t78',unit:'u8',text:"Tomato Egg Soup. You need: 2 tomatoes, 2 eggs, 500 ml water, a little salt and oil. Steps: 1. Cut the tomatoes into pieces. 2. Heat oil and cook the tomatoes for two minutes. 3. Add water and boil it. 4. Beat the eggs and pour them in slowly. 5. Add salt and serve hot. Cooking time: about 10 minutes.",questions:[["How many tomatoes do you need?","2 / Two"],["How much water is needed?","500 ml"],["How long do you cook the tomatoes?","Two minutes"],["What do you do before pouring the eggs in?","Beat the eggs"],["How long does the soup take to make?","About 10 minutes"]],points:["信息提取","信息提取","信息提取","信息提取","信息提取"]});
WORDUSE.push({id:'w78',unit:'u78',text:"31. There ____ (be) more robots in the future. 32. People will live ____ (long) than before. 33. Please add some ____ (salt) to the soup. 34. How ____ (many) milk do we need? 35. Cut the apple into ____ (piece). 36. The robot can work without ____ (get) tired. 37. It is ____ (possible) for robots to think like humans now. 38. Finally, ____ (pour) the milk into the glass. 39. Cities will become more ____ (crowd). 40. We need two ____ (spoon) of honey. 41. Scientists are trying to make robots ____ (smart). 42. Do not forget ____ (turn) off the blender. 43. There will be less ____ (pollute) in the future. 44. The shake tastes ____ (good). 45. She ____ (make) a sandwich for lunch yesterday.",answers:["will be","longer","salt","much","pieces","getting","impossible","pour","crowded","spoons","smarter","to turn","pollution","good","made"],points:["将来时 there will","比较级 longer。","不可数名词 salt。","milk 不可数用 much","切成块用复数。","without doing。","结合语境不可能。","祈使句动词原形。","拥挤的 crowded。","两勺用复数。","使机器人更聪明。","forget to do 忘","名词 pollution。","taste 后接形容词。","过去时 made。"]});
DIALOGUE.push({id:'d78',unit:'u8',lines:[["A","I am hungry. Let’s make a sandwich."],["B","46. ____ What do we need?"],["A","47. ____"],["B","Do we have any cheese?"],["A","48. ____"],["B","How do we make it?"],["A","49. ____"],["B","It smells good. Can I try it?"],["A","50. ____"]],answers:["Good idea.","Bread, eggs and tomatoes.","Yes, in the fridge.","Put the egg and tomato between the bread.","Of course. Here you are."],points:["情景交际","情景交际","情景交际","情景交际","情景交际"]});
UNITS[3].title='食物制作';UNITS[3].words=[['sandwich','n.','三明治','make a sandwich'],['butter','n.','黄油',''],['honey','n.','蜂蜜',''],['add','v.','添加','add sth. to'],['finally','adv.','最后',''],['mix','v.','混合','mix up'],['peel','v.','剥皮','peel an apple'],['pour','v.','倒','pour into'],['salt','n.','盐',''],['sugar','n.','糖',''],['cheese','n.','奶酪',''],['popcorn','n.','爆米花','']];UNITS[3].grammar=['how much / how many 的区别','祈使句：动词原形开头','first / then / next / finally 顺序词'];UNITS[3].phrases=['cut up 切碎','pour into 倒入','add...to... 把……加入','turn on 打开','a piece of 一片'];

module.exports = { UNITS, CLOZE, READING, TASK, WORDUSE, DIALOGUE, PERIODS, SCHEDULE_GRID, WEEKDAYS };
