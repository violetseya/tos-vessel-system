'use strict';

(function () {
  const DEMO_KEY = 'harboros-classroom-demo-v1';
  const query = new URLSearchParams(window.location.search);
  const isPages = window.location.hostname.endsWith('.github.io');
  const enabled = isPages || query.get('demo') === '1';
  let db;
  let serial = 0;

  function id(prefix) {
    serial += 1;
    return prefix + '-' + Date.now().toString(36) + '-' + serial.toString(36);
  }
  function stamp() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function numberOrNull(value) { return value == null || value === '' ? null : Number(value); }

  function seed() {
    const now = stamp();
    const vessels = [
      {
        vessel_id:'demo-vessel-01', vessel_code:'DEMO001', vessel_name_zh:'海星教学轮',
        vessel_name_en:'STAR CLASSROOM', imo_no:'IMO9076543', call_sign:'DEMO1',
        flag_code:'CN', vessel_type:'FCS', line_operator_code:'CLASS', owner_code:'CLASS',
        vessel_length:294.1, vessel_width:32.2, moulded_depth:21.8, max_draft:12.4,
        gross_tonnage:62300, net_tonnage:34200, deadweight_tonnage:71000,
        max_capacity_teu:5600, reefer_capacity:420, source_type:'CLASS_DEMO',
        source_reference:'synthetic-demo', remark:'课堂演示用合成资料',
        created_at:now, created_by:'demo', updated_at:now, updated_by:'demo'
      },
      {
        vessel_id:'demo-vessel-02', vessel_code:'DEMO002', vessel_name_zh:'远洋示范号',
        vessel_name_en:'OCEAN EXAMPLE', imo_no:'IMO9187654', call_sign:'DEMO2',
        flag_code:'SG', vessel_type:'FCS', line_operator_code:'CLASS', owner_code:'CLASS',
        vessel_length:210.5, vessel_width:30.0, moulded_depth:18.2, max_draft:10.8,
        gross_tonnage:40100, net_tonnage:22100, deadweight_tonnage:46200,
        max_capacity_teu:3200, reefer_capacity:260, source_type:'CLASS_DEMO',
        source_reference:'synthetic-demo', remark:'课堂演示用合成资料',
        created_at:now, created_by:'demo', updated_at:now, updated_by:'demo'
      }
    ];
    const bays = [];
    const covers = [];
    const slots = [];
    const bayConfigs = [
      {id:'demo-bay-01h', vessel_id:vessels[0].vessel_id, bay_no:1, bay_dh:'H', bay_type:'single', max_row:6, min_tier:2, max_tier:8, is_contain_00:1, tier_step:2},
      {id:'demo-bay-02d', vessel_id:vessels[0].vessel_id, bay_no:2, bay_dh:'D', bay_type:'front', max_row:8, min_tier:82, max_tier:88, is_contain_00:1, tier_step:2},
      {id:'demo-bay-04d', vessel_id:vessels[0].vessel_id, bay_no:4, bay_dh:'D', bay_type:'back', max_row:6, min_tier:82, max_tier:88, is_contain_00:1, tier_step:2},
      {id:'demo-bay-01d', vessel_id:vessels[1].vessel_id, bay_no:1, bay_dh:'D', bay_type:'single', max_row:6, min_tier:82, max_tier:86, is_contain_00:0, tier_step:2}
    ];

    bayConfigs.forEach(config => {
      const bay = {
        vessel_bay_id:config.id, vessel_id:config.vessel_id, bay_no:config.bay_no,
        bay_dh:config.bay_dh, bay_type:config.bay_type, max_tier:config.max_tier,
        min_tier:config.min_tier, is_contain_00:config.is_contain_00, max_row:config.max_row
      };
      bays.push(bay);
      const evens = [];
      const odds = [];
      for (let row = 1; row <= config.max_row; row += 1) {
        (row % 2 === 0 ? evens : odds).push(String(row).padStart(2, '0'));
      }
      const rows = evens.reverse().concat(config.is_contain_00 ? ['00'] : [], odds);
      for (let tier = config.min_tier; tier <= config.max_tier; tier += config.tier_step) {
        rows.forEach(row => {
          const reefer = ['02','04'].includes(row) && tier === config.min_tier && config.bay_dh === 'H';
          const restricted = row === '06' && tier === config.max_tier && config.bay_no === 2;
          slots.push({
            slot_id:id('slot'), bay_id:bay.vessel_bay_id,
            slot_code:String(config.bay_no).padStart(3,'0') + config.bay_dh + row + String(tier).padStart(2,'0'),
            row_no:row, tier_no:String(tier), is_reefer:reefer ? 1 : 0,
            reefer_socket_remark:reefer ? '课堂示例插座' : null,
            reefer_voltage:reefer ? 440 : null, reefer_frequency:reefer ? 60 : null,
            reefer_max_power:reefer ? 6.5 : null,
            is_hazardous_allowed:1, is_oversize_allowed:row === '00' ? 0 : 1,
            is_open_top_allowed:1, is_flat_rack_allowed:row !== '00' ? 1 : 0,
            is_oog_restricted:restricted ? 1 : 0
          });
        });
      }
      if (config.bay_dh === 'D') {
        covers.push(
          {hatch_cover_id:id('cover'), bay_id:bay.vessel_bay_id, hatch_cover_no:1, row_no_set:'02,04,06'},
          {hatch_cover_id:id('cover'), bay_id:bay.vessel_bay_id, hatch_cover_no:2, row_no_set:'01,03,05'}
        );
      }
    });
    return {vessels,bays,covers,slots};
  }

  function readDb() {
    if (!enabled) return seed();
    try {
      const saved = localStorage.getItem(DEMO_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.vessels) && Array.isArray(parsed.bays) &&
            Array.isArray(parsed.covers) && Array.isArray(parsed.slots)) {
          const bayById = new Map(parsed.bays.map(bay => [bay.vessel_bay_id,bay]));
          let changed = false;
          parsed.slots.forEach(slot => {
            const bay = bayById.get(slot.bay_id);
            if (!bay) return;
            const code = String(bay.bay_no).padStart(3,'0') + bay.bay_dh +
              String(slot.row_no).padStart(2,'0') + String(slot.tier_no).padStart(2,'0');
            if (slot.slot_code !== code) { slot.slot_code = code; changed = true; }
          });
          if (changed) saveDb(parsed);
          return parsed;
        }
      }
    } catch (error) { /* Use a clean demo copy when browser storage is unavailable. */ }
    const fresh = seed();
    saveDb(fresh);
    return fresh;
  }
  function saveDb(value) {
    if (!enabled) return;
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(value)); } catch (error) { /* Demo still works in memory. */ }
  }

  const vesselFields = [
    ['vessel_id','TEXT',1,1],['vessel_code','TEXT',1,0],['vessel_name_zh','TEXT',1,0],
    ['vessel_name_en','TEXT',1,0],['imo_no','TEXT',0,0],['call_sign','TEXT',0,0],
    ['flag_code','TEXT',1,0],['vessel_type','TEXT',1,0],['line_operator_code','TEXT',1,0],
    ['owner_code','TEXT',1,0],['vessel_length','REAL',0,0],['vessel_width','REAL',0,0],
    ['moulded_depth','REAL',0,0],['max_draft','REAL',0,0],['gross_tonnage','REAL',0,0],
    ['net_tonnage','REAL',0,0],['deadweight_tonnage','REAL',0,0],['max_capacity_teu','INTEGER',0,0],
    ['reefer_capacity','INTEGER',0,0],['source_type','TEXT',1,0],['source_reference','TEXT',0,0],
    ['remark','TEXT',0,0],['created_at','TEXT',1,0],['created_by','TEXT',1,0],
    ['updated_at','TEXT',1,0],['updated_by','TEXT',1,0]
  ];
  const tableFields = {
    vessel:vesselFields,
    vessel_bay:[['vessel_bay_id','TEXT',1,1],['vessel_id','TEXT',1,0],['bay_no','INTEGER',1,0],['bay_dh','TEXT',1,0],['bay_type','TEXT',1,0],['max_tier','INTEGER',1,0],['min_tier','INTEGER',1,0],['is_contain_00','INTEGER',1,0],['max_row','INTEGER',1,0]],
    vessel_hatch_cover:[['hatch_cover_id','TEXT',1,1],['bay_id','TEXT',1,0],['hatch_cover_no','INTEGER',1,0],['row_no_set','TEXT',1,0]],
    vessel_slot:[['slot_id','TEXT',1,1],['bay_id','TEXT',1,0],['slot_code','TEXT',1,0],['row_no','TEXT',1,0],['tier_no','TEXT',1,0],['is_reefer','INTEGER',1,0],['reefer_socket_remark','TEXT',0,0],['reefer_voltage','REAL',0,0],['reefer_frequency','REAL',0,0],['reefer_max_power','REAL',0,0],['is_hazardous_allowed','INTEGER',1,0],['is_oversize_allowed','INTEGER',1,0],['is_open_top_allowed','INTEGER',1,0],['is_flat_rack_allowed','INTEGER',1,0],['is_oog_restricted','INTEGER',1,0]]
  };
  const labels = {
    vessel:'船舶资料', vessel_bay:'船舶贝位', vessel_hatch_cover:'船舶舱盖板', vessel_slot:'船舶箱位'
  };
  function schema() {
    return {tables:Object.keys(tableFields).map(name => {
      const columns = tableFields[name].map(([field,type,notnull,pk]) => ({
        name:field,type,notnull:!!notnull,default:null,pk,label:field
      }));
      return {name,label:labels[name],columns,primary_key:columns.filter(c=>c.pk).map(c=>c.name),foreign_keys:[],unique_constraints:[],row_count:rowsFor(name).length};
    })};
  }
  function rowsFor(table) {
    return ({vessel:db.vessels,vessel_bay:db.bays,vessel_hatch_cover:db.covers,vessel_slot:db.slots})[table] || [];
  }
  const countries = [{code:'CN',name:'中国',name_en:'China'},{code:'SG',name:'新加坡',name_en:'Singapore'}];
  const operators = [{code:'CLASS',name:'课堂示例船公司'}];
  const owners = [{code:'CLASS',name:'课堂示例船东'}];
  function vesselInfo(vessel) {
    return Object.assign({}, vessel, {
      country_name_zh:(countries.find(x=>x.code===vessel.flag_code)||{}).name,
      operator_name_zh:(operators.find(x=>x.code===vessel.line_operator_code)||{}).name,
      owner_name_zh:(owners.find(x=>x.code===vessel.owner_code)||{}).name,
      bay_count:db.bays.filter(b=>b.vessel_id===vessel.vessel_id).length,
      slot_count:db.slots.filter(s=>db.bays.some(b=>b.vessel_bay_id===s.bay_id&&b.vessel_id===vessel.vessel_id)).length
    });
  }
  function bayInfo(bay) {
    const vessel = db.vessels.find(v=>v.vessel_id===bay.vessel_id) || {};
    return Object.assign({},bay,{
      vessel_code:vessel.vessel_code || '',vessel_name_zh:vessel.vessel_name_zh || '',
      slot_count:db.slots.filter(s=>s.bay_id===bay.vessel_bay_id).length,
      cover_count:db.covers.filter(c=>c.bay_id===bay.vessel_bay_id).length
    });
  }
  function coverInfo(cover) {
    const bay = db.bays.find(b=>b.vessel_bay_id===cover.bay_id) || {};
    const vessel = db.vessels.find(v=>v.vessel_id===bay.vessel_id) || {};
    return Object.assign({},cover,{bay_no:bay.bay_no,bay_dh:bay.bay_dh,vessel_code:vessel.vessel_code,vessel_name_zh:vessel.vessel_name_zh});
  }
  function sortedVessels(search) {
    const q = String(search||'').toLowerCase();
    return db.vessels.filter(v=>!q||[v.vessel_code,v.vessel_name_zh,v.vessel_name_en,v.imo_no].some(x=>String(x||'').toLowerCase().includes(q)))
      .sort((a,b)=>a.vessel_code.localeCompare(b.vessel_code)).map(vesselInfo);
  }
  function summary() {
    return {
      vessel:db.vessels.length,vessel_bay:db.bays.length,vessel_hatch_cover:db.covers.length,
      vessel_slot:db.slots.length,reefer_slots:db.slots.filter(s=>Number(s.is_reefer)===1).length,
      oog_restricted_slots:db.slots.filter(s=>Number(s.is_oog_restricted)===1).length
    };
  }
  function slotDefaults(bay,row,tier,values) {
    const normalizedRow=String(row).padStart(2,'0');
    const normalizedTier=String(tier);
    return Object.assign({
      slot_id:id('slot'),bay_id:bay.vessel_bay_id,
      slot_code:String(bay.bay_no).padStart(3,'0')+bay.bay_dh+normalizedRow+normalizedTier.padStart(2,'0'),
      row_no:normalizedRow,tier_no:normalizedTier,is_reefer:0,reefer_socket_remark:null,
      reefer_voltage:null,reefer_frequency:null,reefer_max_power:null,
      is_hazardous_allowed:1,is_oversize_allowed:0,is_open_top_allowed:0,
      is_flat_rack_allowed:0,is_oog_restricted:0
    },values||{});
  }
  function normalizeSlot(slot) {
    ['is_reefer','is_hazardous_allowed','is_oversize_allowed','is_open_top_allowed','is_flat_rack_allowed','is_oog_restricted'].forEach(k=>{
      if (slot[k] != null) slot[k]=Number(slot[k])?1:0;
    });
    ['reefer_voltage','reefer_frequency','reefer_max_power'].forEach(k=>{ if(slot[k]==='')slot[k]=null; else if(slot[k]!=null)slot[k]=Number(slot[k]); });
    if (!Number(slot.is_reefer)) {
      slot.reefer_socket_remark=null;slot.reefer_voltage=null;slot.reefer_frequency=null;slot.reefer_max_power=null;
    }
    return slot;
  }
  function fieldsFor(table) {
    return (tableFields[table]||[]).map(([name])=>name);
  }
  function records(table, search, page, pageSize) {
    const fields=fieldsFor(table);
    const q=String(search||'').toLowerCase();
    const matches=rowsFor(table).filter(row=>!q||fields.some(field=>String(row[field]||'').toLowerCase().includes(q)));
    const size=Math.min(200,Math.max(10,Number(pageSize)||50));
    const current=Math.max(1,Number(page)||1);
    const pk=fields.find(field=>field.endsWith('_id'))||fields[0];
    return {table,label:labels[table]||table,columns:fields.map(name=>({name,type:'TEXT',notnull:true,default:null,pk:name===pk?1:0,label:name})),primary_key:[pk],rows:clone(matches.slice((current-1)*size,current*size)),total:matches.length,page:current,page_size:size};
  }
  function numericVessel(values) {
    const result=Object.assign({},values);
    ['vessel_length','vessel_width','moulded_depth','max_draft','gross_tonnage','net_tonnage','deadweight_tonnage','max_capacity_teu','reefer_capacity'].forEach(k=>{
      if (result[k] != null && result[k] !== '') result[k]=Number(result[k]);
      else if (result[k] === '') result[k]=null;
    });
    return result;
  }

  function api(path, method, payload) {
    const url=new URL(path,window.location.href);
    const route=url.pathname;
    const verb=(method||'GET').toUpperCase();
    const body=payload||{};
    let result;
    if (route==='/api/schema' && verb==='GET') result=schema();
    else if (route==='/api/options' && verb==='GET') result={countries,operators,owners,vessels:db.vessels.map(v=>({id:v.vessel_id,code:v.vessel_code,name:v.vessel_name_zh,type:v.vessel_type}))};
    else if (route==='/api/summary' && verb==='GET') result=summary();
    else if (route==='/api/vessels' && verb==='GET') result=sortedVessels(url.searchParams.get('q'));
    else if (route==='/api/vessels' && verb==='POST') {
      const values=numericVessel(body);
      if (db.vessels.some(v=>v.vessel_code===values.vessel_code)) throw new Error('船舶代码已存在');
      const now=stamp();const vessel=Object.assign({vessel_id:id('vessel'),vessel_type:'FCS',source_type:'CLASS_DEMO',source_reference:'synthetic-demo',created_at:now,created_by:'demo',updated_at:now,updated_by:'demo'},values);
      db.vessels.push(vessel);result={id:vessel.vessel_id};
    }
    else if (route==='/api/vessels' && verb==='PUT') {
      const vessel=db.vessels.find(v=>v.vessel_id===url.searchParams.get('id'));if(!vessel)throw new Error('船舶记录不存在');
      Object.assign(vessel,numericVessel(body),{updated_at:stamp(),updated_by:'demo'});result={ok:true};
    }
    else if (route==='/api/vessels' && verb==='DELETE') {
      const vesselId=url.searchParams.get('id');const bayIds=db.bays.filter(b=>b.vessel_id===vesselId).map(b=>b.vessel_bay_id);
      db.vessels=db.vessels.filter(v=>v.vessel_id!==vesselId);db.bays=db.bays.filter(b=>b.vessel_id!==vesselId);
      db.slots=db.slots.filter(s=>!bayIds.includes(s.bay_id));db.covers=db.covers.filter(c=>!bayIds.includes(c.bay_id));result={ok:true};
    }
    else if (route==='/api/bays' && verb==='GET') {
      const vesselId=url.searchParams.get('vessel_id');result=db.bays.filter(b=>!vesselId||b.vessel_id===vesselId).map(bayInfo);
    }
    else if (route==='/api/bays' && verb==='POST') {
      const config={vessel_id:body.vessel_id,bay_no:Number(body.bay_no),bay_dh:body.bay_dh,bay_type:body.bay_type,
        max_row:Number(body.max_row),min_tier:Number(body.min_tier),max_tier:Number(body.max_tier),
        is_contain_00:Number(body.is_contain_00)||0,tier_step:Number(body.tier_step)||2};
      if (!db.vessels.some(v=>v.vessel_id===config.vessel_id)) throw new Error('请选择有效的船舶');
      if (!Number.isInteger(config.bay_no)||config.bay_no<1||config.bay_no>999||config.bay_no%2===0) throw new Error('贝位号必须是 1–999 范围内的正奇数');
      if (!['D','H'].includes(config.bay_dh)) throw new Error('贝位区域只能是 D 或 H');
      if (!['single','front','back'].includes(config.bay_type)) throw new Error('组贝类型只能是 single、front 或 back');
      if (!Number.isInteger(config.max_row)||config.max_row<2||config.max_row>98||config.max_row%2!==0) throw new Error('最大列号必须是 02–98 范围内的正偶数');
      if (!Number.isInteger(config.min_tier)||!Number.isInteger(config.max_tier)||config.min_tier<0||config.max_tier>99||config.min_tier>config.max_tier) throw new Error('层号范围需满足 00 ≤ 最小层号 ≤ 最大层号 ≤ 99');
      if (![1,2].includes(config.tier_step)) throw new Error('层号步长只能为 1 或 2');
      if ((config.max_tier-config.min_tier)%config.tier_step!==0) throw new Error('层号范围必须能按所选步长整除');
      if (![0,1].includes(config.is_contain_00)) throw new Error('中心列选项无效');
      if(db.bays.some(b=>b.vessel_id===config.vessel_id&&b.bay_no===config.bay_no&&b.bay_dh===config.bay_dh))throw new Error('该贝位已存在');
      const bay=Object.assign({vessel_bay_id:id('bay')},config);db.bays.push(bay);
      const evens=[];const odds=[];for(let r=1;r<=config.max_row;r++)(r%2===0?evens:odds).push(String(r).padStart(2,'0'));
      const rows=evens.reverse().concat(config.is_contain_00?['00']:[],odds);let created=0;
      for(let tier=config.min_tier;tier<=config.max_tier;tier+=config.tier_step){rows.forEach(row=>{db.slots.push(slotDefaults(bay,row,tier));created++;});}
      result={id:bay.vessel_bay_id,created_slots:created};
    }
    else if(route==='/api/bays'&&verb==='PUT'){
      const bay=db.bays.find(b=>b.vessel_bay_id===url.searchParams.get('id'));if(!bay)throw new Error('贝位记录不存在');
      if(body.bay_type)bay.bay_type=body.bay_type;result={ok:true};
    }
    else if(route==='/api/covers'&&verb==='GET'){
      const vesselId=url.searchParams.get('vessel_id');const bayIds=db.bays.filter(b=>!vesselId||b.vessel_id===vesselId).map(b=>b.vessel_bay_id);
      result=db.covers.filter(c=>bayIds.includes(c.bay_id)).map(coverInfo);
    }
    else if(route==='/api/covers'&&verb==='POST'){
      const cover=Object.assign({hatch_cover_id:id('cover')},body,{hatch_cover_no:Number(body.hatch_cover_no)});
      if(db.covers.some(c=>c.bay_id===cover.bay_id&&c.hatch_cover_no===cover.hatch_cover_no))throw new Error('同一贝位内的舱盖板编号不能重复');
      db.covers.push(cover);result={id:cover.hatch_cover_id};
    }
    else if(route==='/api/covers'&&verb==='PUT'){
      const cover=db.covers.find(c=>c.hatch_cover_id===url.searchParams.get('id'));if(!cover)throw new Error('舱盖板记录不存在');
      Object.assign(cover,body);if(body.hatch_cover_no!=null)cover.hatch_cover_no=Number(body.hatch_cover_no);result={ok:true};
    }
    else if(route==='/api/covers'&&verb==='DELETE'){
      db.covers=db.covers.filter(c=>c.hatch_cover_id!==url.searchParams.get('id'));result={ok:true};
    }
    else if(route==='/api/bay'&&verb==='GET'){
      const bay=db.bays.find(b=>b.vessel_bay_id===url.searchParams.get('id'));if(!bay)throw new Error('贝位记录不存在');
      const vessel=db.vessels.find(v=>v.vessel_id===bay.vessel_id)||{};
      const slots=db.slots.filter(s=>s.bay_id===bay.vessel_bay_id).sort((a,b)=>Number(a.tier_no)-Number(b.tier_no)||Number(a.row_no)-Number(b.row_no));
      result={bay:Object.assign({},bay,{vessel_code:vessel.vessel_code,vessel_name_zh:vessel.vessel_name_zh,vessel_type:vessel.vessel_type}),slots:clone(slots),covers:clone(db.covers.filter(c=>c.bay_id===bay.vessel_bay_id))};
    }
    else if(route==='/api/slots/bulk'&&verb==='POST'){
      const selected=new Set(body.slot_ids||[]);const slots=db.slots.filter(s=>s.bay_id===body.bay_id&&selected.has(s.slot_id));
      slots.forEach(slot=>{Object.keys(body.properties||{}).forEach(k=>{if(k in slot)slot[k]=body.properties[k];});normalizeSlot(slot);});
      result={updated:slots.length};
    }
    else if(route==='/api/slots'&&verb==='PUT'){
      const slot=db.slots.find(s=>s.slot_id===url.searchParams.get('id'));if(!slot)throw new Error('箱位记录不存在');
      Object.assign(slot,body);normalizeSlot(slot);result={ok:true};
    }
    else if(route==='/api/slots'&&verb==='POST'){
      const bay=db.bays.find(b=>b.vessel_bay_id===body.bay_id);if(!bay)throw new Error('贝位记录不存在');
      const row=Number(body.row_no),tier=Number(body.tier_no);
      if(!Number.isInteger(row)||row<0||row>99)throw new Error('列号必须是 00–99 的两位数字');
      if(row===0&&!Number(bay.is_contain_00))throw new Error('该贝位不包含 00 中心列');
      if(row!==0&&row>Number(bay.max_row))throw new Error('列号超出贝位最大列号');
      if(!Number.isInteger(tier)||tier<Number(bay.min_tier)||tier>Number(bay.max_tier))throw new Error('层号超出该贝位范围');
      if(db.slots.some(s=>s.bay_id===body.bay_id&&String(s.row_no)===String(body.row_no).padStart(2,'0')&&String(s.tier_no)===String(body.tier_no)))throw new Error('该坐标已存在箱位');
      const slot=normalizeSlot(slotDefaults(bay,body.row_no,body.tier_no,body));db.slots.push(slot);result={id:slot.slot_id};
    }
    else if(route==='/api/slots'&&verb==='DELETE'){
      db.slots=db.slots.filter(s=>s.slot_id!==url.searchParams.get('id'));result={ok:true};
    }
    else if(route==='/api/records'&&verb==='GET'){
      result=records(url.searchParams.get('table'),url.searchParams.get('q'),url.searchParams.get('page'),url.searchParams.get('page_size'));
    }
    else throw new Error('此演示页面不包含该操作');
    if (verb!=='GET') saveDb(db);
    return clone(result);
  }

  db=readDb();
  window.TOS_DEMO={enabled,api,reset:function(){localStorage.removeItem(DEMO_KEY);window.location.reload();}};
  if(enabled){
    const section=document.querySelector('.sidebar-bottom .side-label');
    const status=document.querySelector('.connection-state b');
    const detail=document.querySelector('.connection-state small');
    if(section)section.textContent='演示数据';
    const connection=document.querySelector('.connection-state');
    if(connection)connection.title='演示模式 · 修改仅保存在当前浏览器';
    if(status)status.textContent='演示模式';
    if(detail)detail.textContent='更改保存在当前浏览器';
    const bottom=document.querySelector('.sidebar-bottom');
    if(bottom){
      const button=document.createElement('button');button.type='button';button.className='button button-small button-outline';
      button.dataset.action='reset-demo';button.textContent='重置演示数据';button.title='重置演示数据';bottom.insertBefore(button,bottom.querySelector('.sidebar-foot'));
    }
  }
})();

