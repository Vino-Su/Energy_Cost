(function(){
  'use strict';
  var records = [
    {id:'M20261019001',plan:'日例保 · 出车前检查',plate:'粤B·A2381',vehicle:'纯电洗扫车',network:'CW-SZ-02381',type:'日例保',cycle:'每日',deadline:'2026-10-19 07:30',status:'pending',statusText:'待开始',executor:'—',progress:'0 / 6',systems:[
      {name:'底盘系统',items:[{id:'m1',part:'制动系统',name:'制动液位与制动踏板',standard:'液位处于 MIN 与 MAX 之间，踩踏无异常'}]},
      {name:'电气系统',items:[{id:'m2',part:'高压系统',name:'高压电池及线束',standard:'无破损、无松脱、无异常报警'}]},
      {name:'清扫系统',items:[{id:'m3',part:'边刷系统',name:'边刷固定与磨损',standard:'固定可靠，刷毛无明显缺失'}]},
      {name:'水路系统',items:[{id:'m4',part:'水箱',name:'水箱液位',standard:'满足本班次作业用水需求'}]},
      {name:'照明系统',items:[{id:'m5',part:'灯光',name:'前后灯光与警示灯',standard:'灯光均可正常点亮'}]},
      {name:'整车',items:[{id:'m6',part:'车身外观',name:'车身与玻璃',standard:'无影响安全作业的破损、遮挡'}]}
    ]},
    {id:'M20261018007',plan:'短维保 · 周期检查',plate:'粤B·C5720',vehicle:'纯电洒水车',network:'CW-SZ-05720',type:'短维保',cycle:'每周',deadline:'2026-10-18 24:00',status:'overdue',statusText:'已逾期',executor:'—',progress:'0 / 8',systems:[
      {name:'水路系统',items:[{id:'m7',part:'水泵',name:'水泵及接口',standard:'无漏水、异响，接口连接牢固'},{id:'m8',part:'喷嘴',name:'喷嘴出水',standard:'喷洒均匀，无堵塞'}]},
      {name:'底盘系统',items:[{id:'m9',part:'轮胎',name:'轮胎胎压与磨损',standard:'胎压正常，胎面无异常磨损'}]}
    ]},
    {id:'M20261016003',plan:'中维保 · 季度检查',plate:'粤B·D9012',vehicle:'新能源压缩车',network:'CW-GZ-09012',type:'中维保',cycle:'每季度',deadline:'2026-10-16 24:00',status:'running',statusText:'进行中',executor:'王莉',progress:'4 / 9',systems:[
      {name:'底盘系统',items:[{id:'m10',part:'转向系统',name:'转向机构',standard:'转向灵活，无异响'},{id:'m11',part:'制动系统',name:'制动管路',standard:'无渗漏，制动效果正常'}]},
      {name:'电气系统',items:[{id:'m12',part:'低压电池',name:'蓄电池状态',standard:'端子清洁、连接牢固'}]}
    ]},
    {id:'M20260930004',plan:'日例保 · 普通检查',plate:'粤B·E1168',vehicle:'小型清扫车',network:'CW-SZ-01168',type:'日例保',cycle:'每日',deadline:'2026-09-30 24:00',status:'completed',statusText:'已完成',executor:'陈志远',progress:'6 / 6',systems:[]},
    {id:'M20260912002',plan:'长维保 · 半年检查',plate:'粤B·F8820',vehicle:'纯电洗扫车',network:'CW-SZ-08820',type:'长维保',cycle:'每半年',deadline:'2026-09-12 24:00',status:'late-completed',statusText:'逾期完成',executor:'赵敏',progress:'10 / 10',systems:[]},
    {id:'M20260908009',plan:'日例保 · 出车前检查',plate:'粤B·G6230',vehicle:'纯电洗扫车',network:'CW-SZ-06230',type:'日例保',cycle:'每日',deadline:'2026-09-08 07:30',status:'invalid',statusText:'已失效',executor:'—',progress:'—',systems:[]}
  ];
  // 仅提供原型样例。任务、权限与周期调度在正式接入时由车辆管理系统提供。
  var today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
  function day(offset){var d=new Date(today+'T12:00:00+08:00');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)}
  var basic=JSON.parse(JSON.stringify(records[0].systems));
  var weekly=JSON.parse(JSON.stringify(records[1].systems));
  var quarterly=JSON.parse(JSON.stringify(records[2].systems));
  records[0].plan='洗扫车日常维护计划';records[0].preTrip=true;
  records[1].plan='洒水车日常维护计划';
  records[2].plan='洗扫车日常维护计划';records[2].plate=records[0].plate;records[2].network=records[0].network;records[2].vehicle=records[0].vehicle;
  records[2].status='running';records[2].ownerId='demo-safety';records[2].executor='王莉（应急运维员）';records[2].startedAt=day(0)+' 08:00';records[2].scanned=true;
  records[3].plan='小型清扫车日常维护计划';records[3].systems=JSON.parse(JSON.stringify(basic));records[3].conclusion='usable';records[3].status='late-completed';records[3].completedAt=day(0)+' 09:10';records[3].ownerId='demo-manager';
  records[4].plan='洗扫车日常维护计划';records[4].systems=JSON.parse(JSON.stringify(weekly));records[4].conclusion='unusable';records[4].completedAt=day(0)+' 08:40';records[4].ownerId='demo-safety';
  records[5].plan='洗扫车日常维护计划';records[5].systems=JSON.parse(JSON.stringify(basic));records[5].preTrip=true;
  records.push({id:'M-DEMO-007',plan:'清扫车两日维护计划',plate:'粤B·H3516',vehicle:'小型清扫车',network:'CW-SZ-03516',type:'短维保',cycle:'每两日',status:'pending',executor:'—',systems:JSON.parse(JSON.stringify(weekly))});
  records.push({id:'M-DEMO-008',plan:'洗扫车年度维护计划',plate:'粤B·J8026',vehicle:'纯电洗扫车',network:'CW-SZ-08026',type:'长维保',cycle:'每年',status:'pending',executor:'—',systems:JSON.parse(JSON.stringify(quarterly))});
  const x1DaySystems=[{"name":"三轮线控底盘","items":[{"id":"x1-1","part":"轮胎-橡胶实心-400-方形-中空轮辋 V2.0","name":"胎面是否磨损\n是否缠绕异物","standard":"沟槽不低于1mm\n无异物缠绕","sourceNo":1,"partNumber":"G21310101A","partVersion":"B","disposition":"更换/清理"},{"id":"x1-2","part":"轮胎-橡胶实心-400-方形-六边形轮辋 V1.0","name":"胎面是否磨损\n是否缠绕异物","standard":"沟槽不低于1mm\n无异物缠绕","sourceNo":2,"partNumber":"G11310102A","partVersion":"B","disposition":"更换/清理"},{"id":"x1-3","part":"旋转模组-48-1500-1250-C-A-V2.0","name":"驱动电机转动是否正常","standard":"可正常前进后退、无异响","sourceNo":3,"partNumber":"G23379770A","partVersion":"A","disposition":"调整"},{"id":"x1-4","part":"旋转模组-48-1500-1250-C-A-V2.A","name":"驱动电机转动是否正常","standard":"可正常前进后退、无异响","sourceNo":4,"partNumber":"G23379771A","partVersion":"A","disposition":"调整"},{"id":"x1-5","part":"右制动钳总成","name":"制动卡钳是否正常","standard":"卡钳无脱落，破损，卡钳内无异物","sourceNo":5,"partNumber":"G01350100B","partVersion":"B","disposition":"更换/清理"},{"id":"x1-6","part":"制动盘","name":"制动盘是否异常磨损","standard":"制动摩擦片厚度标准：＞2mm","sourceNo":6,"partNumber":"G21350110B","partVersion":"B","disposition":"更换"},{"id":"x1-7","part":"X1-SW-V3.1-制动器结构装置V1.0","name":"制动管路是否正常","standard":"刹车油管无老化、破损漏油","sourceNo":7,"partNumber":"G21350000A","partVersion":"C","disposition":"调整"},{"id":"x1-8","part":"制动器-电子液压-48-8000 V2.0","name":"EHB是否正常工作","standard":"刹车灵敏，制动距离短正常","sourceNo":8,"partNumber":"G21357501B","partVersion":"C","disposition":"调整"},{"id":"x1-9","part":"智能旋转模组-12-360-600-C-B V1.0","name":"转向是否工作正常\n车辆行驶无跑偏","standard":"转向电机工作正常，无异响\n100m内跑偏2m以内","sourceNo":9,"partNumber":"G21340100A","partVersion":"D","disposition":"调整"}]},{"name":"边刷系统","items":[{"id":"x1-10","part":"边刷-D450-0.8-GN V1.0","name":"边刷是否缠绕异物\n边刷刷毛是否变形","standard":"无异物缠绕\n刷毛无扭曲、翘边","sourceNo":10,"partNumber":"G321415017","partVersion":"A","disposition":"清理"},{"id":"x1-11","part":"智能旋转模组-48-100-873-C-B-V2.0","name":"转动是否正常","standard":"转速900r/min±20","sourceNo":11,"partNumber":"G23101100E","partVersion":"C","disposition":"调整"},{"id":"x1-12","part":"智能旋转模组-48-100-873-C-B-V2.0","name":"转动是否正常","standard":"转速900r/min±20","sourceNo":12,"partNumber":"G231011001","partVersion":"A","disposition":"调整"},{"id":"x1-13","part":"智能旋转模组-48-80-1000-C-B-V2.0","name":"转动是否正常","standard":"扫盘正常提升回收、无卡滞","sourceNo":13,"partNumber":"G22140150F","partVersion":"A","disposition":"调整"},{"id":"x1-14","part":"X1-SW-V3.1-边刷系统 V1-接地自调整结构 V1.0","name":"扫盘下压、自浮是否正常","standard":"扫盘转动过程中无明显跳动","sourceNo":14,"partNumber":"G221400000","partVersion":"B","disposition":"调整"},{"id":"x1-15","part":"扫盘防护总成","name":"防碰撞功能是否正常","standard":"按压防碰撞机构，车辆无法前进","sourceNo":15,"partNumber":"G22141200A","partVersion":"C","disposition":"调整"}]},{"name":"滚刷系统","items":[{"id":"x1-16","part":"滚刷-V-D350 V1.0","name":"滚刷是否缠绕异物\n滚刷接地是否正常","standard":"无异物缠绕\n滚刷接地宽度70-90mm","sourceNo":16,"partNumber":"G22330600A","partVersion":"C","disposition":"清理"},{"id":"x1-17","part":"滚刷侧边胶皮","name":"侧边胶皮是否破损、扭曲\n侧边胶皮接地距离是否正常","standard":"无破损、扭曲\n离地距离0-2mm（平整地面，水箱加满）","sourceNo":17,"partNumber":"G22330003A","partVersion":"B","disposition":"更换/调整"},{"id":"x1-18","part":"电机-48-950-PMSM-H-v1.0","name":"滚刷电机转动是否正常","standard":"转速500r/min±20，无异响","sourceNo":18,"partNumber":"G23820001F","partVersion":"A","disposition":"更换/调整"},{"id":"x1-19","part":"鄂板胶皮","name":"鄂板胶皮离地间隙是否正常","standard":"离地距离10-20mm（平整地面，水箱加满）","sourceNo":19,"partNumber":"G22330401A","partVersion":"B","disposition":"更换/调整"},{"id":"x1-20","actionType":"更换","part":"滚刷后侧胶皮","name":"后侧胶皮离地间隙是否正常","standard":"离地距离0-2mm（平整地面，水箱加满）","sourceNo":20,"partNumber":"G22330062A","partVersion":"B","disposition":"更换/调整"},{"id":"x1-21","part":"智能直线模组-12-500-80-200-B v1.0","name":"滚刷推杆升降功能是否正常","standard":"正常升降，无卡滞","sourceNo":21,"partNumber":"G22330550A","partVersion":"A","disposition":"调整"},{"id":"x1-22","part":"智能直线模组-12-500-120-305-A v1.0","name":"后门开闭推杆升降功能是否正常","standard":"正常升降，后门闭合无松动","sourceNo":22,"partNumber":"G23990004A","partVersion":"A","disposition":"调整"},{"id":"x1-23","part":"智能直线模组-12-500-120-305-A v1.A","name":"后门开闭推杆升降功能是否正常","standard":"正常升降，后门闭合无松动","sourceNo":23,"partNumber":"G23990005A","partVersion":"A","disposition":"调整"},{"id":"x1-24","part":"智能直线模组-12-250-60-241.7-A v1.0","name":"鄂板提升推杆功能是否正常","standard":"鄂板开闭正常","sourceNo":24,"partNumber":"G23990006A","partVersion":"A","disposition":"调整"},{"id":"x1-25","part":"D型空心发泡密封条","name":"后门密封条状态是否正常","standard":"密封条无破损、脱落","sourceNo":25,"partNumber":"G22160231A","partVersion":"B","disposition":"更换/调整"},{"id":"x1-26","part":"X1-SW-V3.1-滚扫系统 V1-垃圾箱结构 V1.0","name":"后门密封面是否洁净\n垃圾箱内相对洁净","standard":"清理垃圾箱及后门面板，确保密封条接触面整洁\n垃圾箱内部无淤泥堆积","sourceNo":26,"partNumber":"G221600000","partVersion":"C","disposition":"清洗"},{"id":"x1-27","part":"电机-12-40-BDC-# v1.A","name":"电机转动是否正常","standard":"电机转动正常，无卡滞","sourceNo":27,"partNumber":"G23379761A","partVersion":"C","disposition":"调整"},{"id":"x1-28","part":"电机-12-40-BDC-# v1.0","name":"电机转动是否正常","standard":"电机转动正常，无卡滞","sourceNo":28,"partNumber":"G23379760A","partVersion":"C","disposition":"调整"},{"id":"x1-29","part":"过滤箱顶板胶条","name":"密封条状态是否正常","standard":"密封条无破损、脱落","sourceNo":29,"partNumber":"G22360107A","partVersion":"B","disposition":"更换/调整"},{"id":"x1-30","part":"滤筒-褶式-D230/L300/2.65 V1.0","name":"滤筒状态是否正常","standard":"滤筒无破损、结块","sourceNo":30,"partNumber":"G22360126A","partVersion":"B","disposition":"更换"}]},{"name":"水路系统","items":[{"id":"x1-31","part":"外丝尼龙单喷","name":"喷嘴喷水形状是否正常\n喷水路径是否被阻挡","standard":"喷水形状为扇形\n无阻挡，可完整喷到地面","sourceNo":31,"partNumber":"G22220751A","partVersion":"B","disposition":"清理"},{"id":"x1-32","part":"X1-SW-V3.1-水路系统 V1-降尘水路 V1.0","name":"管路密封正常","standard":"水路无漏水情况","sourceNo":32,"partNumber":"G22220700A","partVersion":"B","disposition":"调整"},{"id":"x1-33","part":"自清洁水壶总成","name":"自清洁水箱玻璃水量是否正常","standard":"满箱（以加注口处看到玻璃水为参考）","sourceNo":33,"partNumber":"G22220910A","partVersion":"B","disposition":"加注"}]},{"name":"电气系统","items":[{"id":"x1-34","part":"X1-SW-V3.1-电气系统 V1.0","name":"整车上电是否正常","standard":"车辆正常上电，屏幕画面正常，无双闪","sourceNo":34,"partNumber":"G239200000","partVersion":"B","disposition":"调整"},{"id":"x1-35","part":"动力电池充放电线束","name":"充电口是否洁净","standard":"充电喇叭口内充电插孔位置无积灰","sourceNo":35,"partNumber":"G23401288B","partVersion":"B","disposition":"清理"}]},{"name":"白车身系统","items":[{"id":"x1-36","part":"智能旋转模组-12-30-4-R v1.A","name":"开盖执行器转动是否正常","standard":"加水充电口盖板正常开闭","sourceNo":36,"partNumber":"G23990051A","partVersion":"B","disposition":"调整"},{"id":"x1-37","part":"智能旋转模组-12-30-4-R v1.0","name":"开盖执行器转动是否正常","standard":"控制开关盖板正常开闭","sourceNo":37,"partNumber":"G23990053A","partVersion":"B","disposition":"调整"},{"id":"x1-38","part":"前盖锁总成","name":"前盖锁功能是否正常","standard":"可正常上锁","sourceNo":38,"partNumber":"G23379743A","partVersion":"B","disposition":"调整"},{"id":"x1-39","part":"滚刷左门锁总成","name":"滚刷左门锁功能是否正常","standard":"可正常上锁","sourceNo":39,"partNumber":"G23379733A","partVersion":"B","disposition":"调整"},{"id":"x1-40","part":"电池舱门锁总成","name":"电池舱门锁功能是否正常","standard":"可正常上锁","sourceNo":40,"partNumber":"G23379742A","partVersion":"B","disposition":"调整"},{"id":"x1-41","part":"后盖锁总成","name":"后盖锁功能是否正常","standard":"可正常上锁","sourceNo":41,"partNumber":"G23379738A","partVersion":"B","disposition":"调整"},{"id":"x1-42","part":"X1-SW-V3.1-白车身系统 V1-外覆盖件 V1.0","name":"覆盖件外观是否正常","standard":" 凹坑与变形直径≤50mm，无破损","sourceNo":42,"partNumber":"G223200000","partVersion":"A","disposition":"更换"}]},{"name":"照明系统","items":[{"id":"x1-43","part":"X1-SW-V3.1-照明系统-V1.0","name":"前日间行车灯，前组合大灯，补光灯和后贯穿式尾灯等功能正常，且灯内无水雾","standard":"工作正常，灯内无水雾","sourceNo":43,"partNumber":"G239300000","partVersion":"B","disposition":"调整"}]},{"name":"自动驾驶系统","items":[{"id":"x1-44","part":"X1-SW-V3.1-自动驾驶系统 V1-液冷装置-1.8-35 V1.0","name":"冷却管路状态是否正常","standard":"无油液泄漏","sourceNo":44,"partNumber":"G24170000A","partVersion":"A","disposition":"调整"},{"id":"x1-45","part":"相机- 环视 V1.0","name":"表面是否洁净","standard":"表面无灰尘、水分、手印等","sourceNo":45,"partNumber":"9E4120206F","partVersion":"B","disposition":"清洗"},{"id":"x1-46","part":"冷排风扇","name":"冷排风扇是否工作正常、表面无异物","standard":"散热风扇正常运转，散热格栅表面无灰尘、毛絮堆积","sourceNo":46,"partNumber":"9E4170201Q","partVersion":"B","disposition":"清理"},{"id":"x1-47","part":"相机-周视 v1.0","name":"表面是否洁净","standard":"表面无灰尘、水分、手印等","sourceNo":47,"partNumber":"9E4120201B","partVersion":"B","disposition":"清洗"},{"id":"x1-48","part":"96线补盲雷达","name":"表面是否洁净","standard":"表面无灰尘、水分、手印等","sourceNo":48,"partNumber":"9F4120103A","partVersion":"A","disposition":"清洗"},{"id":"x1-49","part":"相机- 红绿灯 v1.0","name":"表面是否洁净","standard":"表面无灰尘、水分、手印等","sourceNo":49,"partNumber":"9E4120203D","partVersion":"A","disposition":"清洗"}]},{"name":"整车","items":[{"id":"x1-50","part":"X1-SW-V3.1","name":"外观面、前后仓体是否洁净","standard":"外观面、前后仓体无灰尘堆积","sourceNo":50,"partNumber":"G200000000","partVersion":"A","disposition":"清理"}]}];
  records.push({id:'M-X1SW-DAY-001',plan:'X1-SW 全周期维护计划',sourcePlan:'X1-SW 全周期维护计划（plan-day）',plate:'沪AAB124',vehicle:'独角兽',network:'11532',type:'日例保',cycle:'每日',deadline:'',status:'pending',executor:'—',preTrip:true,systems:x1DaySystems});
  // 参照 X1-SW 全周期维护计划补齐其余周期任务，均为待开始。
  [
    {key:'2DAY',type:'短维保',cycle:'每两日',planKey:'plan-2day'},
    {key:'WEEK',type:'短维保',cycle:'每周',planKey:'plan-week'},
    {key:'2WEEK',type:'短维保',cycle:'每两周',planKey:'plan-2week'},
    {key:'3WEEK',type:'短维保',cycle:'每三周',planKey:'plan-3week'},
    {key:'2MONTH',type:'中维保',cycle:'每两月',planKey:'plan-2month'},
    {key:'QUARTER',type:'中维保',cycle:'每季度',planKey:'plan-quarter'},
    {key:'HALFYEAR',type:'长维保',cycle:'每半年',planKey:'plan-half-year'},
    {key:'YEAR',type:'长维保',cycle:'每年',planKey:'plan-year'}
  ].forEach(function(t){records.push({id:'M-X1SW-'+t.key+'-001',plan:'X1-SW 全周期维护计划',sourcePlan:'X1-SW 全周期维护计划（'+t.planKey+'）',plate:'沪AAB124',vehicle:'独角兽',network:'11532',type:t.type,cycle:t.cycle,status:'pending',executor:'—',preTrip:true,systems:x1DaySystems});});
  var offsetById={
    'M20261019001':0,'M20261018007':-1,'M20261016003':1,'M20260930004':-1,'M20260912002':-4,'M20260908009':-1,
    'M-DEMO-007':0,'M-DEMO-008':0,'M-X1SW-DAY-001':0,'M-X1SW-2DAY-001':1,'M-X1SW-WEEK-001':0,
    'M-X1SW-2WEEK-001':0,'M-X1SW-3WEEK-001':1,'M-X1SW-2MONTH-001':2,'M-X1SW-QUARTER-001':3,
    'M-X1SW-HALFYEAR-001':4,'M-X1SW-YEAR-001':5
  };
  records.forEach(function(r,index){
    var offset=Object.prototype.hasOwnProperty.call(offsetById,r.id)?offsetById[r.id]:0;
    r.projectId='sz-ns';r.deadline=day(offset)+' 24:00';
    r.deadlineAt=day(offset+1)+'T00:00:00+08:00';r.generatedAt=day(Math.min(offset,0))+' 00:00';
    r.answers={};r.attachments={};r.repairs={};
    r.systems.forEach(function(s){s.items.forEach(function(x,n){if(r.status==='completed'||r.status==='late-completed'||(r.status==='running'&&n===0))r.answers[x.id]={result:'normal'}})});
    if(index===2){r.scannedAt=r.startedAt}
    if(index===4){r.executor='王莉（应急运维员）';r.startedAt=day(-3)+' 09:00'}
    if(index===3){r.startedAt=day(-1)+' 16:00'}
  });
  // 进行中的检查异常：尚未补充现场材料，可继续检查或从异常模块跟进。
  records[2].answers.m11={result:'abnormal',remark:'制动管路接口存在渗漏痕迹，待检查处理。',reportedBy:'王莉（应急运维员）',reportedAt:day(0)+' 08:12'};
  records[2].answers.m12={result:'abnormal',remark:'蓄电池端子有氧化物，需清理后核对连接情况。',reportedBy:'王莉（应急运维员）',reportedAt:day(0)+' 08:18'};
  // 今日维护演示：车辆离线、定位不可确认的今日任务。
  records.push({id:'M-DEMO-TODAY-009',plan:'纯电洗扫车日常维护计划',plate:'粤B·G6230',vehicle:'纯电洗扫车',network:'CW-SZ-06230',type:'日例保',cycle:'每日',deadline:day(0)+' 24:00',deadlineAt:day(1)+'T00:00:00+08:00',status:'running',ownerId:'demo-manager',executor:'陈志远（项目经理）',startedAt:day(0)+' 09:00',scanned:true,scannedAt:day(0)+' 09:00',progress:'1 / 2',projectId:'sz-ns',generatedAt:day(0)+' 00:00',answers:{},attachments:{},repairs:{},systems:JSON.parse(JSON.stringify(weekly))});
  // 计划性更换物料主数据：仅动作类型=更换，换电（序号56）排除。
  var MATERIAL_CATALOG = {
    25:{sourceNo:25,system:'滚刷系统',sourceItem:'后侧胶皮离地间隙是否正常',partNumber:'G22330062A',name:'滚刷后侧胶皮',version:'B',cycle:'日',taskType:'日例保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    60:{sourceNo:60,system:'滚刷系统',sourceItem:'侧边胶皮破损与接地距离检查',partNumber:'G22330003A',name:'滚刷侧边胶皮',version:'B',cycle:'周',taskType:'短维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    72:{sourceNo:72,system:'滚刷系统',sourceItem:'滚刷缠绕与接地检查',partNumber:'G22330600A',name:'滚刷-V-D350 V1.0',version:'C',cycle:'两周',taskType:'短维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    73:{sourceNo:73,system:'边刷系统',sourceItem:'边刷缠绕与刷毛变形检查',partNumber:'G321415017',name:'边刷-D450-0.8-GN V1.0',version:'A',cycle:'三周',taskType:'短维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    76:{sourceNo:76,system:'滚刷系统',sourceItem:'鄂板胶皮离地间隙检查',partNumber:'G22330401A',name:'鄂板胶皮',version:'B',cycle:'两月',taskType:'中维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    83:{sourceNo:83,system:'滚刷系统',sourceItem:'滤筒状态检查',partNumber:'G22360126A',name:'滤筒-褶式-D230/L300/2.65 V1.0',version:'B',cycle:'季',taskType:'中维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    101:{sourceNo:101,system:'边刷系统',sourceItem:'法兰轴套状态检查',partNumber:'TLFL070208A',name:'工程塑料法兰轴套',version:'/',cycle:'半年',taskType:'长维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    102:{sourceNo:102,system:'边刷系统',sourceItem:'上轴套状态检查',partNumber:'G22141513A',name:'上轴套',version:'B',cycle:'半年',taskType:'长维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    103:{sourceNo:103,system:'边刷系统',sourceItem:'下轴套状态检查',partNumber:'G22141514A',name:'下轴套',version:'B',cycle:'半年',taskType:'长维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    105:{sourceNo:105,system:'滚刷系统',sourceItem:'塑料轴承状态检查',partNumber:'G22160003A',name:'塑料轴承',version:'B',cycle:'半年',taskType:'长维保',qty:1,unit:'件',qtyConfigured:true,unitConfigured:true},
    107:{sourceNo:107,system:'三轮线控底盘',sourceItem:'制动液液位与状态检查',partNumber:'FQ8620001',name:'制动液',version:'A',category:'consumable',cycle:'年',taskType:'长维保',qty:1,unit:'瓶',qtyConfigured:true,unitConfigured:false}
  };
  var MATERIAL_BY_TASK={
    'M-X1SW-DAY-001':[25],'M-X1SW-WEEK-001':[60],'M-X1SW-2WEEK-001':[72],'M-X1SW-3WEEK-001':[73],
    'M-X1SW-2MONTH-001':[76],'M-X1SW-QUARTER-001':[83],'M-X1SW-HALFYEAR-001':[101,102,103,105],'M-X1SW-YEAR-001':[107]
  };
  records.forEach(function(r){
    var sourceNos=MATERIAL_BY_TASK[r.id]||[];
    r.materials=sourceNos.map(function(no){var m=MATERIAL_CATALOG[no];return Object.assign({},m,{actionType:'更换'});});
  });
  window.MAINTENANCE_MATERIAL_CATALOG=MATERIAL_CATALOG;
  // 原型示例：检查项所需工具，正式由维护计划配置随任务下发。
  var TOOL_MAP = {
    m1: ['手电筒', '制动液检测笔'], m2: ['绝缘手套', '万用表'], m3: ['扳手', '卷尺'], m4: ['手电筒'], m5: ['手电筒'],
    m7: ['扳手', '手电筒'], m8: ['通针', '扳手'], m9: ['胎压计', '胎纹深度尺'], m10: ['扳手', '卷尺'], m11: ['手电筒', '扳手'], m12: ['万用表', '扳手'],
    'x1-1': ['卷尺', '胎纹深度尺'], 'x1-9': ['卷尺'], 'x1-10': ['卷尺', '扳手'], 'x1-16': ['卷尺', '吹风机'], 'x1-17': ['卷尺'], 'x1-19': ['卷尺'], 'x1-20': ['卷尺'],
    'x1-31': ['通针', '扳手'], 'x1-34': ['万用表'], 'x1-35': ['吹风机'], 'x1-44': ['手电筒'], 'x1-45': ['吹风机', '抹布'], 'x1-46': ['吹风机'],
    'x1-47': ['吹风机', '抹布'], 'x1-48': ['吹风机', '抹布'], 'x1-49': ['吹风机', '抹布'], 'x1-50': ['吹风机', '抹布']
  };
  records.forEach(function (r) {
    (r.systems || []).forEach(function (s) {
      (s.items || []).forEach(function (x) {
        if (!x.tools && TOOL_MAP[x.id]) x.tools = TOOL_MAP[x.id].slice();
        // 明确配置的原型耗材样例；历史工具名称不能自动推断为领料需求。
        if (['x1-45', 'x1-47', 'x1-48', 'x1-49', 'x1-50'].indexOf(x.id) > -1) {
          x.tools = (x.tools || []).filter(function (name) { return name !== '抹布'; });
          x.consumables = [{ partNumber: 'DEMO-CONS-001', name: '抹布', version: '/', qty: 1, unit: '块' }];
        }
      });
    });
  });
  // 领料功能专用模拟数据：使用独立任务编号，刷新后可见且不覆盖已保存的任务进度。
  // DEMO 编码仅用于原型演示，不对应正式件号。
  var DEMO_SUPPLIES = {
    filterB: {category:'replacement',partNumber:'DEMO-PART-001',name:'液压回油滤芯',version:'B',unit:'件',system:'液压系统',sourceItem:'周期更换回油滤芯',actionType:'更换',tools:['滤芯扳手']},
    filterC: {category:'replacement',partNumber:'DEMO-PART-001',name:'液压回油滤芯',version:'C',unit:'件',system:'液压系统',sourceItem:'周期更换回油滤芯',actionType:'更换',tools:['滤芯扳手']},
    seal: {category:'replacement',partNumber:'DEMO-PART-002',name:'水泵密封圈',version:'A',unit:'件',system:'水路系统',sourceItem:'周期更换水泵密封圈',actionType:'更换',tools:['扳手','扭矩扳手']},
    nozzle: {category:'replacement',partNumber:'DEMO-PART-003',name:'高压喷水嘴',version:'A',unit:'件',system:'水路系统',sourceItem:'周期更换高压喷水嘴',actionType:'更换',tools:['扳手','通针']},
    brake: {category:'replacement',partNumber:'DEMO-PART-004',name:'前轮制动摩擦片',version:'B',unit:'套',system:'底盘系统',sourceItem:'周期更换制动摩擦片',actionType:'更换',tools:['扭矩扳手','制动钳回位工具']},
    lamp: {category:'replacement',partNumber:'DEMO-PART-005',name:'后示廓灯总成',version:'A',unit:'件',system:'照明系统',sourceItem:'周期更换后示廓灯总成',actionType:'更换',tools:['螺丝刀','万用表']},
    hose: {category:'replacement',partNumber:'DEMO-PART-006',name:'水泵连接软管',version:'A',unit:'根',system:'水路系统',sourceItem:'周期更换水泵连接软管',actionType:'更换',tools:['卡箍钳','扳手']},
    screen: {category:'replacement',partNumber:'DEMO-PART-007',name:'进水口滤网',version:'A',unit:'件',system:'水路系统',sourceItem:'周期更换进水口滤网',actionType:'更换',tools:['扳手']},
    cloth: {category:'consumable',partNumber:'DEMO-CONS-001',name:'抹布',version:'/',unit:'块',system:'整车',sourceItem:'车身表面清洁',actionType:'清洗',tools:['长柄清洁刷']},
    cleaner: {category:'consumable',partNumber:'DEMO-CONS-002',name:'中性清洗剂',version:'A',unit:'瓶',system:'整车',sourceItem:'车身及仓体清洗',actionType:'清洗',tools:['长柄清洁刷']},
    grease: {category:'consumable',partNumber:'DEMO-CONS-003',name:'润滑脂',version:'A',unit:'千克',system:'底盘系统',sourceItem:'转向机构润滑加注',actionType:'加注',tools:['黄油枪']},
    fluid: {category:'consumable',partNumber:'DEMO-CONS-004',name:'制动液',version:'A',unit:'瓶',system:'底盘系统',sourceItem:'制动系统制动液加注',actionType:'加注',tools:['制动液检测笔','加注漏斗']},
    ties: {category:'consumable',partNumber:'DEMO-CONS-005',name:'尼龙扎带',version:'/',unit:'根',system:'电气系统',sourceItem:'线束整理与固定',actionType:'调整',tools:['斜口钳']},
    gloves: {category:'consumable',partNumber:'DEMO-CONS-006',name:'一次性防护手套',version:'/',unit:'副',system:'整车',sourceItem:'清洁作业防护准备',actionType:'清理',tools:[]}
  };
  var DEMO_MATERIAL_TASKS = [
    {id:'M-DEMO-MATERIAL-001',network:'CW-SZ-02381',plate:'粤B·A2381',vehicle:'纯电洗扫车',plan:'洗扫车清洁与润滑维护',type:'短维保',cycle:'每周',status:'pending',supplies:[['filterB',1],['seal',2],['cleaner',2],['grease',0.2],['cloth',3],['gloves',2]]},
    {id:'M-DEMO-MATERIAL-002',network:'CW-SZ-02381',plate:'粤B·A2381',vehicle:'纯电洗扫车',plan:'洗扫车水路与线束维护',type:'短维保',cycle:'每两周',status:'running',supplies:[['seal',1],['nozzle',4],['grease',0.1],['cloth',2],['ties',10]]},
    {id:'M-DEMO-MATERIAL-003',network:'CW-SZ-08026',plate:'粤B·J8026',vehicle:'纯电洗扫车',plan:'洗扫车周期零部件更换',type:'中维保',cycle:'每季度',status:'pending',supplies:[['filterB',1],['filterC',1],['brake',1],['lamp',2]]},
    {id:'M-DEMO-MATERIAL-004',network:'CW-SZ-06230',plate:'粤B·G6230',vehicle:'纯电洗扫车',plan:'洗扫车清洁与加注维护',type:'短维保',cycle:'每周',status:'pending',supplies:[['cleaner',1],['grease',0.5],['fluid',1],['cloth',4],['gloves',2]]},
    {id:'M-DEMO-MATERIAL-005',network:'CW-SZ-05720',plate:'粤B·C5720',vehicle:'纯电洒水车',plan:'洒水车水路周期维护',type:'短维保',cycle:'每两周',status:'overdue',offset:-1,supplies:[['seal',2],['nozzle',6],['hose',1],['screen',1],['cleaner',1],['cloth',2]]},
    {id:'M-DEMO-MATERIAL-006',network:'CW-SZ-03516',plate:'粤B·H3516',vehicle:'小型清扫车',plan:'清扫车电气与清洁维护',type:'短维保',cycle:'每周',status:'pending',supplies:[['lamp',1],['screen',1],['ties',8],['cleaner',1],['gloves',1]]}
  ];
  DEMO_MATERIAL_TASKS.forEach(function (spec) {
    var offset = spec.offset || 0, systems = [], systemMap = {}, materials = [];
    spec.supplies.forEach(function (entry, index) {
      var sample = DEMO_SUPPLIES[entry[0]], sourceNo = 201 + index;
      var snapshot = Object.assign({}, sample, {qty:entry[1],qtyConfigured:true,unitConfigured:true,sourceNo:sourceNo});
      var item = {id:spec.id+'-item-'+(index+1),part:sample.name,name:sample.sourceItem,sourceNo:sourceNo,actionType:sample.actionType,tools:sample.tools.slice(),standard:sample.category==='consumable'?'按维护规程完成作业，无残留、渗漏或松脱':'更换后安装牢固，功能正常，无异常渗漏'};
      if (sample.category === 'consumable') item.consumables = [snapshot];
      else {
        item.partNumber = sample.partNumber;
        item.partVersion = sample.version;
        materials.push(snapshot);
      }
      if (!systemMap[sample.system]) {
        systemMap[sample.system] = {name:sample.system,items:[]};
        systems.push(systemMap[sample.system]);
      }
      systemMap[sample.system].items.push(item);
    });
    var running = spec.status === 'running';
    records.push({id:spec.id,plan:spec.plan,network:spec.network,plate:spec.plate,vehicle:spec.vehicle,type:spec.type,cycle:spec.cycle,projectId:'sz-ns',status:spec.status,deadline:day(offset)+' 24:00',deadlineAt:day(offset+1)+'T00:00:00+08:00',generatedAt:day(Math.min(offset,0))+' 00:00',ownerId:running?'demo-manager':'',executor:running?'陈志远（项目经理）':'—',startedAt:running?day(0)+' 09:20':'',scanned:running,scannedAt:running?day(0)+' 09:20':'',progress:'0 / '+spec.supplies.length,answers:{},attachments:{},repairs:{},systems:systems,materials:materials});
  });
  window.MAINTENANCE_TOOL_MAP = TOOL_MAP;
  window.MAINTENANCE_DATA = records;
  window.MAINTENANCE_BY_ID = records.reduce(function(acc,item){acc[item.id]=item;return acc;},{});
})();
