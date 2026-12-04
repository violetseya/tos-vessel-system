'use strict';

const $ = (selector, root) => (root || document).querySelector(selector);
const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
const state = {
  page: 'dashboard', vessels: [], bays: [], currentVesselId: '',
  currentBayId: '', currentDetail: null, options: {}, schema: null,
  covers: [], structureTab: 'bays', gridMode: 'bulk', slotSelection: new Set(),
  pointerActive: false, pointerSelect: true, ignoreSlotClick: false,
  masterTable: '', masterPage: 1, masterSearch: '', masterTotal: 0,
  masterPageSize: 50, toastTimer: null, searchTimer: null
};

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
  });
}
function fmt(value) {
  if (value == null || value === '') return '—';
  return String(value);
}
function fmtNumber(value) {
  return Number(value || 0).toLocaleString('zh-CN');
}
function label(field) {
  const map = {
    vessel_code:'船舶代码', vessel_name_zh:'中文船名', vessel_name_en:'英文船名',
    imo_no:'IMO 编号', call_sign:'呼号', flag_code:'船旗国', vessel_type:'船舶类型',
    line_operator_code:'船公司', owner_code:'船东', vessel_length:'总长（米）',
    vessel_width:'型宽（米）', moulded_depth:'型深（米）', max_draft:'最大吃水（米）',
    gross_tonnage:'总吨位', net_tonnage:'净吨位', deadweight_tonnage:'载重吨',
    max_capacity_teu:'最大载箱量（TEU）', reefer_capacity:'冷藏插座数', remark:'备注',
    created_at:'创建时间', updated_at:'修改时间', created_by:'创建人', updated_by:'修改人',
    bay_no:'贝位号', bay_dh:'区域', bay_type:'组贝类型', max_tier:'最大层号',
    min_tier:'最小层号', max_row:'最大列号', is_contain_00:'包含 00 列',
    hatch_cover_no:'舱盖板编号', row_no_set:'覆盖列号集合', row_no:'列号',
    tier_no:'层号', is_reefer:'冷藏箱位', reefer_socket_remark:'插座备注',
    reefer_voltage:'插座电压（V）', reefer_frequency:'电源频率（Hz）',
    reefer_max_power:'最大供电功率（kW）', is_hazardous_allowed:'允许危险品箱',
    is_oversize_allowed:'允许超限箱', is_open_top_allowed:'允许开顶箱',
    is_flat_rack_allowed:'允许框架箱', is_oog_restricted:'存在超限限制',
    area_code:'区域代码', area_name:'区域名称', is_default:'默认区域',
    berth_code:'泊位代码', berth_name:'泊位名称', start_pos:'起始位置',
    end_pos:'结束位置', code_alpha2:'ISO 二位代码', code_alpha3:'ISO 三位代码',
    code_numeric3:'ISO 数字代码', country_name_zh:'中文国名', country_name_en:'英文国名',
    operator_code:'船公司代码', operator_name_zh:'船公司中文名',
    operator_name_en:'船公司英文名', imo_company_no:'IMO 公司编号',
    port_code:'港口代码', port_name_zh:'港口中文名', port_name_en:'港口英文名',
    country:'国家代码', longitude:'经度', latitude:'纬度', code:'代码', name:'名称',
    size_type_code:'箱型尺寸代码', ctn_type:'箱型', ctn_size:'箱尺寸',
    is_high_ctn:'高箱', description_zh:'中文描述', description_en:'英文描述'
  };
  return map[field] || (state.schema && state.schema.tables
    .flatMap(t => t.columns).find(c => c.name === field)?.label) || field;
}
function tableLabel(table) {
  const map = {
    c_area:'作业区域', c_berth:'泊位', c_country_iso:'国家与地区',
    c_line_operator:'船公司', c_port:'港口', c_service_type:'服务类型',
    c_size_type_iso_code:'箱型尺寸代码', c_vessel_owner:'船东'
  };
  return map[table] || table;
}
async function api(path, method, data) {
  if (window.TOS_DEMO && window.TOS_DEMO.enabled) {
    return window.TOS_DEMO.api(path, method, data);
  }
  const headers = {'Accept':'application/json','X-TOS-Operator':operator()};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method: method || 'GET', headers,
    body: data === undefined ? undefined : JSON.stringify(data)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || ('HTTP ' + response.status));
  return body;
}
function operator() {
  return ($('#operator-name')?.value || localStorage.getItem('tos-operator') || 'system').trim() || 'system';
}
function toast(message, error) {
  const node = $('#toast');
  node.textContent = message;
  node.className = 'toast show' + (error ? ' error' : '');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => { node.className = 'toast'; }, 3100);
}
function setBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  if (busy) button.dataset.previous = button.textContent;
  else if (button.dataset.previous) {
    button.textContent = button.dataset.previous;
    delete button.dataset.previous;
  }
}
function schemaTable(name) {
  return state.schema && state.schema.tables.find(t => t.name === name);
}
function pageName(name) {
  return ({dashboard:'运行总览', vessels:'船舶资料', structure:'船舶结构'})[name] || name;
}
function navigate(name) {
  if (!$('#page-' + name)) return;
  state.page = name;
  $$('.page-section').forEach(section => section.classList.toggle('active', section.id === 'page-' + name));
  $$('.primary-nav .nav-item').forEach(button => button.classList.toggle('active', button.dataset.nav === name));
  $('#page-crumb').textContent = pageName(name);
  if (name === 'dashboard') refreshDashboard();
  if (name === 'vessels') refreshVessels($('#vessel-search').value);
  if (name === 'structure') enterStructure();
}
function requiredNames(table) {
  return schemaTable(table).columns
    .filter(c => c.notnull && c.default == null && c.pk === 0)
    .map(c => c.name);
}

async function refreshDashboard() {
  try {
    const results = await Promise.all([api('/api/summary'), api('/api/vessels')]);
    const counts = results[0];
    state.vessels = results[1];
    $('#metric-vessels').textContent = fmtNumber(counts.vessel);
    $('#metric-bays').textContent = fmtNumber(counts.vessel_bay);
    $('#metric-covers').textContent = fmtNumber(counts.vessel_hatch_cover);
    $('#metric-slots').textContent = fmtNumber(counts.vessel_slot);
    $('#metric-reefers').textContent = fmtNumber(counts.reefer_slots);
    $('#vessel-nav-count').textContent = fmtNumber(counts.vessel);
    $('#dashboard-vessel-total').textContent = fmtNumber(counts.vessel) + ' 条记录';
    renderVesselRows($('#dashboard-vessels'), state.vessels.slice(0, 6), true);
  } catch (error) { toast(error.message, true); }
}
async function refreshVessels(search) {
  try {
    state.vessels = await api('/api/vessels?q=' + encodeURIComponent(search || ''));
    state.options.vessels = state.vessels.map(v => ({
      id: v.vessel_id, code: v.vessel_code, name: v.vessel_name_zh, type: v.vessel_type
    }));
    $('#vessel-total').textContent = fmtNumber(state.vessels.length) + ' 条记录';
    $('#vessel-nav-count').textContent = fmtNumber(state.vessels.length);
    renderVesselRows($('#vessel-table'), state.vessels, false);
    syncVesselSelect();
  } catch (error) { toast(error.message, true); }
}
function renderVesselRows(target, rows, compact) {
  if (!rows.length) {
    target.innerHTML = '<tr><td class="empty-table" colspan="' + (compact ? 8 : 9) + '">没有符合条件的船舶记录</td></tr>';
    return;
  }
  target.innerHTML = rows.map(v => {
    const size = [v.vessel_length, v.vessel_width, v.max_draft].map(fmt).join(' / ');
    const type = v.vessel_type === 'FCS' ? '<span class="pill">全集装箱船</span>' : '<span class="pill gray">驳船</span>';
    const structure = fmtNumber(v.bay_count || 0) + ' 贝 · ' + fmtNumber(v.slot_count || 0) + ' 箱位';
    if (compact) return '<tr><td><div class="primary-cell"><strong>' + esc(v.vessel_code) + '</strong><small>' + esc(v.vessel_name_en) + '</small></div></td>' +
      '<td>' + esc(v.vessel_name_zh) + '</td><td>' + esc(v.operator_name_zh || v.line_operator_code) + '</td><td>' + type +
      '</td><td class="mono">' + esc(fmt(v.max_capacity_teu)) + '</td><td class="mono">' + esc(fmtNumber(v.bay_count || 0)) +
      '</td><td class="mono">' + esc(fmtNumber(v.slot_count || 0)) + '</td><td><button class="row-action" data-action="edit-vessel" data-id="' +
      esc(v.vessel_id) + '" title="编辑">•••</button></td></tr>';
    return '<tr><td><div class="primary-cell"><strong>' + esc(v.vessel_code) + '</strong><small>' + esc(v.vessel_name_zh) + '</small></div></td>' +
      '<td><div class="primary-cell"><strong>' + esc(v.imo_no) + '</strong><small>' + esc(v.call_sign) + '</small></div></td>' +
      '<td>' + esc(v.country_name_zh || v.flag_code) + '</td><td>' + esc(v.operator_name_zh || v.line_operator_code) +
      '</td><td>' + type + '</td><td class="mono">' + esc(size) + ' m</td><td class="mono">' + esc(fmt(v.max_capacity_teu)) +
      '</td><td><span class="muted-row">' + esc(structure) + '</span></td><td><button class="row-action" data-action="edit-vessel" data-id="' +
      esc(v.vessel_id) + '" title="编辑">•••</button></td></tr>';
  }).join('');
}

const vesselGroups = [
  {title:'IDENTITY · 标识', fields:['vessel_code','vessel_name_zh','vessel_name_en','imo_no','call_sign']},
  {title:'AFFILIATION · 归属', fields:['flag_code','vessel_type','line_operator_code','owner_code']},
  {title:'DIMENSION & TONNAGE · 尺度吨位', fields:['vessel_length','vessel_width','moulded_depth','max_draft','gross_tonnage','net_tonnage','deadweight_tonnage','max_capacity_teu','reefer_capacity']},
  {title:'REMARK · 备注', fields:['remark']}
];
function selectField(name, value, options, required, help) {
  const opts = ['<option value="">请选择</option>'].concat(options.map(o =>
    '<option value="' + esc(o.code) + '"' + (String(value) === String(o.code) ? ' selected' : '') + '>' +
    esc(o.code + (o.name ? ' · ' + o.name : '')) + '</option>'));
  return '<div class="form-field"><label>' + esc(label(name)) + (required ? '<span class="required-mark">*</span>' : '') +
    '</label><select name="' + esc(name) + '"' + (required ? ' required' : '') + '>' + opts.join('') +
    '</select>' + (help ? '<small class="field-help">' + esc(help) + '</small>' : '') + '</div>';
}
function vesselField(name, value, editing) {
  const required = requiredNames('vessel').includes(name);
  if (name === 'flag_code') return selectField(name, value, state.options.countries || [], required, 'ISO 3166-1 alpha-2');
  if (name === 'line_operator_code') return selectField(name, value, state.options.operators || [], required, '船公司经营主体');
  if (name === 'owner_code') return selectField(name, value, state.options.owners || [], required, '船舶产权主体');
  if (name === 'vessel_type') return selectField(name, value, [{code:'FCS',name:'全集装箱船'},{code:'BAR',name:'驳船'}], required, '');
  if (name === 'remark') return '<div class="form-field full"><label>' + esc(label(name)) +
    '</label><textarea name="remark" maxlength="4000">' + esc(value) + '</textarea></div>';
  const numeric = ['vessel_length','vessel_width','moulded_depth','max_draft','gross_tonnage','net_tonnage','deadweight_tonnage','max_capacity_teu','reefer_capacity'].includes(name);
  const int = ['max_capacity_teu','reefer_capacity'].includes(name);
  const maxlength = ({vessel_code:30,vessel_name_zh:128,vessel_name_en:128,imo_no:16,call_sign:16})[name] || 40;
  const hint = name === 'vessel_code' ? '全库唯一；使用大写英文字母和数字' :
    name === 'imo_no' ? '按船舶证书维护 IMO 编号' :
    name === 'vessel_name_en' ? '按登记证书填写；系统保存为大写' : '';
  return '<div class="form-field"><label>' + esc(label(name)) + (required ? '<span class="required-mark">*</span>' : '') +
    '</label><input name="' + esc(name) + '" value="' + esc(value) + '"' +
    (numeric ? ' type="number" step="' + (int ? '1' : '0.01') + '"' : ' type="text" maxlength="' + maxlength + '"') +
    (required ? ' required' : '') + (editing && name === 'vessel_code' ? '' : '') + '>' +
    (hint ? '<small class="field-help">' + esc(hint) + '</small>' : '') + '</div>';
}
function openVesselModal(record) {
  const editing = !!record;
  const title = editing ? '编辑船舶资料' : '新建船舶资料';
  let body = '';
  vesselGroups.forEach(group => {
    body += '<div class="form-section-title">' + esc(group.title) + '</div>';
    body += group.fields.map(name => vesselField(name, record ? record[name] : '', editing)).join('');
  });
  const audits = editing
    ? '<div class="form-field full field-help">档案编号：' + esc(record.vessel_id) + ' · 建立于 ' +
      esc(record.created_at || '—') + ' · 更新于 ' + esc(record.updated_at || '—') + '</div>' : '';
  showModal(title, '带 * 的为必填项，其他信息可按船舶档案填写。', body + audits,
    async function (form) {
      const payload = Object.fromEntries(new FormData(form).entries());
      await api('/api/vessels' + (editing ? '?id=' + encodeURIComponent(record.vessel_id) : ''), editing ? 'PUT' : 'POST', payload);
      closeModal();
      await refreshVessels($('#vessel-search').value);
      await refreshDashboard();
      toast(editing ? '船舶资料已更新' : '船舶资料已创建');
    }, editing ? '<button type="button" class="button button-danger" data-modal-delete="vessel" data-id="' + esc(record.vessel_id) + '">删除</button>' : '');
}

function showModal(title, subtitle, fieldsHtml, onSave, leftAction, wide) {
  const root = $('#modal-root');
  root.innerHTML = '<div class="modal-backdrop" data-modal-backdrop><div class="modal ' + (wide ? 'modal-wide' : '') +
    '" role="dialog" aria-modal="true"><div class="modal-head"><div><h2>' + esc(title) + '</h2><p>' + esc(subtitle || '') +
    '</p></div><button type="button" class="modal-close" data-modal-close aria-label="关闭">×</button></div>' +
    '<form class="modal-form" id="modal-form"><div class="form-grid">' + fieldsHtml + '</div></form>' +
    '<div class="modal-actions"><div>' + (leftAction || '') + '</div><div class="modal-actions-right">' +
    '<button type="button" class="button button-muted" data-modal-close>取消</button>' +
    '<button type="submit" form="modal-form" class="button button-primary">保存</button></div></div></div></div>';
  $('#modal-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    const button = $('.modal-actions .button-primary');
    setBusy(button, true);
    try { await onSave(event.currentTarget); }
    catch (error) { toast(error.message, true); }
    finally { setBusy(button, false); }
  });
  root.querySelector('.modal').addEventListener('click', function (event) {
    if (event.target.matches('[data-modal-close]')) closeModal();
    if (event.target.matches('[data-modal-delete]')) deleteRecord(event.target.dataset.modalDelete, event.target.dataset.id);
  });
  root.addEventListener('click', function (event) {
    if (event.target.matches('[data-modal-backdrop]')) closeModal();
  });
}
function closeModal() { $('#modal-root').innerHTML = ''; }
function formInput(name, value, options) {
  options = options || {};
  const required = !!options.required;
  const readonly = !!options.readonly;
  const wide = !!options.full;
  const help = options.help ? '<small class="field-help">' + esc(options.help) + '</small>' : '';
  if (options.boolean) {
    return '<div class="form-field"><div class="checkbox-field"><input type="checkbox" name="' + esc(name) +
      '" value="1" data-boolean' + (value ? ' checked' : '') + '><label>' + esc(label(name)) + '</label></div>' + help + '</div>';
  }
  if (options.options) {
    const opts = options.options.map(o => '<option value="' + esc(o.value) + '"' +
      (String(value) === String(o.value) ? ' selected' : '') + '>' + esc(o.label) + '</option>').join('');
    return '<div class="form-field' + (wide ? ' full' : '') + '"><label>' + esc(label(name)) +
      (required ? '<span class="required-mark">*</span>' : '') + '</label><select name="' + esc(name) +
      '"' + (required ? ' required' : '') + (readonly ? ' disabled' : '') + '>' + opts + '</select>' + help + '</div>';
  }
  const inputType = options.type || 'text';
  if (options.textarea) {
    return '<div class="form-field' + (wide ? ' full' : '') + '"><label>' + esc(label(name)) +
      (required ? '<span class="required-mark">*</span>' : '') + '</label><textarea name="' + esc(name) +
      '"' + (required ? ' required' : '') + (readonly ? ' readonly' : '') + '>' + esc(value) +
      '</textarea>' + help + '</div>';
  }
  return '<div class="form-field' + (wide ? ' full' : '') + '"><label>' + esc(label(name)) +
    (required ? '<span class="required-mark">*</span>' : '') + '</label><input name="' + esc(name) +
    '" type="' + esc(inputType) + '" value="' + esc(value) + '"' +
    (options.min != null ? ' min="' + esc(options.min) + '"' : '') +
    (options.max != null ? ' max="' + esc(options.max) + '"' : '') +
    (options.step ? ' step="' + esc(options.step) + '"' : '') +
    (options.maxlength ? ' maxlength="' + esc(options.maxlength) + '"' : '') +
    (required ? ' required' : '') + (readonly ? ' readonly' : '') + '>' + help + '</div>';
}
function boolOptions(name, value) {
  return formInput(name, Number(value) === 1, {boolean:true});
}
function makePayload(form) {
  const payload = Object.fromEntries(new FormData(form).entries());
  $$('[data-boolean]', form).forEach(input => { payload[input.name] = input.checked ? 1 : 0; });
  return payload;
}

async function enterStructure() {
  syncVesselSelect();
  const select = $('#structure-vessel');
  if (!select.value && state.options.vessels && state.options.vessels.length) {
    select.value = state.currentVesselId || state.options.vessels[0].id;
  }
  state.currentVesselId = select.value || '';
  if (!state.currentVesselId) {
    state.currentBayId = ''; state.currentDetail = null; state.bays = []; state.covers = [];
    state.slotSelection.clear();
    $('#bay-table').innerHTML = '<tr><td class="empty-table" colspan="8">请先建立船舶资料</td></tr>';
    $('#cover-table').innerHTML = '<tr><td class="empty-table" colspan="6">暂无舱盖板记录</td></tr>';
    $('#bay-total').textContent = '0 个'; $('#cover-total').textContent = '0 条';
    $('#structure-detail').innerHTML = '<div class="panel empty-state"><div class="empty-glyph">▦</div><h3>没有可用船舶</h3><p>先建立船舶资料，再维护贝位与舱盖板。</p></div>';
    $('#new-cover-button').disabled = true;
    return;
  }
  const vessel = state.options.vessels.find(v => v.id === state.currentVesselId);
  $('#structure-context').textContent = vessel ? vessel.code + ' · ' + vessel.name : '';
  await loadBays();
}
function switchStructureTab(name) {
  state.structureTab = name === 'covers' ? 'covers' : 'bays';
  $$('.structure-tab-button').forEach(button => {
    const active = button.dataset.structureTab === state.structureTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('#structure-bays').classList.toggle('active', state.structureTab === 'bays');
  $('#structure-covers').classList.toggle('active', state.structureTab === 'covers');
}
function syncVesselSelect() {
  const select = $('#structure-vessel');
  if (!select) return;
  const current = state.currentVesselId || select.value;
  select.innerHTML = (state.options.vessels || []).map(v =>
    '<option value="' + esc(v.id) + '">' + esc(v.code + ' · ' + v.name) + '</option>').join('');
  if (current && state.options.vessels.some(v => v.id === current)) select.value = current;
}
async function loadBays() {
  if (!state.currentVesselId) return;
  try {
    const vesselId = encodeURIComponent(state.currentVesselId);
    const result = await Promise.all([
      api('/api/bays?vessel_id=' + vesselId),
      api('/api/covers?vessel_id=' + vesselId)
    ]);
    state.bays = result[0]; state.covers = result[1];
    $('#bay-total').textContent = fmtNumber(state.bays.length) + ' 个';
    $('#cover-total').textContent = fmtNumber(state.covers.length) + ' 条';
    $('#new-cover-button').disabled = state.bays.length === 0;
    renderBayTable(); renderCoverTable();
    const selected = state.bays.find(b => b.vessel_bay_id === state.currentBayId);
    if (selected) await loadBay(selected.vessel_bay_id);
    else if (state.bays.length) await loadBay(state.bays[0].vessel_bay_id);
    else {
      state.currentBayId = '';
      state.currentDetail = null;
      $('#new-cover-button').disabled = true;
      $('#structure-detail').innerHTML = '<div class="panel empty-state"><div class="empty-glyph">▦</div><h3>该船舶暂无贝位</h3><p>按船舶资料建立甲板或舱内贝位。</p></div>';
    }
  } catch (error) { toast(error.message, true); }
}
function renderBayTable() {
  const target = $('#bay-table');
  if (!state.bays.length) { target.innerHTML = '<tr><td class="empty-table" colspan="8">暂无贝位</td></tr>'; return; }
  target.innerHTML = state.bays.map(b => {
    const key = String(b.bay_no).padStart(3, '0') + b.bay_dh;
    return '<tr' + (b.vessel_bay_id === state.currentBayId ? ' class="active-row"' : '') + '>' +
      '<td><button class="table-link" data-action="select-bay" data-id="' + esc(b.vessel_bay_id) + '">' + esc(key) + '</button></td>' +
      '<td>' + (b.bay_dh === 'D' ? '甲板' : '舱内') + '</td><td>' + esc(b.bay_type) + '</td>' +
      '<td>' + esc(b.min_tier) + '–' + esc(b.max_tier) + '</td>' +
      '<td>' + esc(b.max_row) + (Number(b.is_contain_00) ? ' / 00' : '') + '</td>' +
      '<td>' + esc(fmtNumber(b.slot_count)) + '</td><td>' + esc(fmtNumber(b.cover_count)) + '</td>' +
      '<td><button class="button button-small button-outline" data-action="select-bay" data-id="' + esc(b.vessel_bay_id) + '">查看船图</button></td></tr>';
  }).join('');
}
function renderCoverTable() {
  const target = $('#cover-table');
  if (!state.covers.length) { target.innerHTML = '<tr><td class="empty-table" colspan="6">此船舶还没有舱盖板记录</td></tr>'; return; }
  target.innerHTML = state.covers.map(cover => {
    const bay = String(cover.bay_no).padStart(3, '0') + cover.bay_dh;
    return '<tr><td>' + esc(cover.vessel_code) + ' · ' + esc(cover.vessel_name_zh) + '</td>' +
      '<td><button class="table-link" data-action="select-bay" data-id="' + esc(cover.bay_id) + '">' + esc(bay) + '</button></td>' +
      '<td>' + (cover.bay_dh === 'D' ? '甲板' : '舱内') + '</td>' +
      '<td>' + esc(cover.hatch_cover_no) + '</td><td><code>' + esc(cover.row_no_set) + '</code></td>' +
      '<td class="table-actions"><button class="text-button" data-action="edit-cover" data-id="' + esc(cover.hatch_cover_id) + '">编辑</button>' +
      '<button class="text-button danger-text" data-action="delete-cover" data-id="' + esc(cover.hatch_cover_id) + '">删除</button></td></tr>';
  }).join('');
}
async function loadBay(id) {
  state.currentBayId = id;
  state.slotSelection.clear();
  renderBayTable();
  try {
    state.currentDetail = await api('/api/bay?id=' + encodeURIComponent(id));
    renderBayDetail();
  } catch (error) { toast(error.message, true); }
}
function renderBayDetail() {
  const data = state.currentDetail;
  if (!data) return;
  const bay = data.bay;
  const region = bay.bay_dh === 'D' ? '甲板' : '舱内';
  const rows = Array.from(new Set(data.slots.map(s => s.row_no)));
  const reeferCount = data.slots.filter(s => Number(s.is_reefer) === 1).length;
  const counts = '<div class="summary-tags"><span class="summary-chip">箱位<b>' + fmtNumber(data.slots.length) +
    '</b></span><span class="summary-chip">覆盖列<b>' + fmtNumber(rows.length) +
    '</b></span><span class="summary-chip">冷藏插座<b>' + fmtNumber(reeferCount) +
    '</b></span><span class="summary-chip">舱盖板<b>' + fmtNumber(data.covers.length) + '</b></span></div>';
  const summary = '<div class="panel bay-summary"><div class="bay-summary-top"><div><div class="eyebrow">BAY PROFILE</div><h2>' +
    esc(String(bay.bay_no).padStart(3,'0') + bay.bay_dh) + ' <span class="pill ' + (bay.bay_dh === 'D' ? 'orange' : 'blue') +
    '">' + region + '</span></h2><p>' + esc(bay.vessel_code + ' · ' + bay.vessel_name_zh) +
    '</p></div><button class="button button-small" data-action="edit-bay" data-id="' + esc(bay.vessel_bay_id) +
    '">修改组贝类型</button></div>' + counts + '</div>';
  $('#structure-detail').innerHTML = summary + renderSlotGrid(data);
}
function updateSelectionToolbar() {
  const count = state.slotSelection.size;
  const labelNode = $('#selection-count');
  const editButton = $('#bulk-edit-slots');
  if (labelNode) labelNode.textContent = '已选 ' + fmtNumber(count) + ' 个';
  if (editButton) editButton.disabled = count === 0;
}
function setSlotSelected(id, selected, cell) {
  if (selected) state.slotSelection.add(id);
  else state.slotSelection.delete(id);
  if (cell) cell.classList.toggle('selected', selected);
  updateSelectionToolbar();
}
function renderSlotGrid(data) {
  const slots = data.slots;
  if (!slots.length) return '<div class="panel empty-state"><div class="empty-glyph">□</div><h3>当前贝位没有箱位</h3><p>请按船图维护箱位坐标。</p></div>';
  const byKey = new Map(slots.map(s => [s.row_no + ':' + s.tier_no, s]));
  const tierValues = Array.from(new Set(slots.map(s => s.tier_no))).sort((a,b) => Number(b)-Number(a));
  const rowValues = Array.from(new Set(slots.map(s => s.row_no)));
  const evens = rowValues.filter(r => r !== '00' && Number(r)%2===0).sort((a,b)=>Number(b)-Number(a));
  const odds = rowValues.filter(r => r !== '00' && Number(r)%2===1).sort((a,b)=>Number(a)-Number(b));
  const columns = evens.concat(rowValues.includes('00') ? ['00'] : [], odds);
  const head = '<thead><tr><th class="tier-head">层 \\ 列</th>' + columns.map(r =>
    '<th>' + esc(r) + '</th>').join('') + '</tr></thead>';
  const body = '<tbody>' + tierValues.map(tier => '<tr><th class="tier-head">' + esc(tier) + '</th>' +
    columns.map(row => {
      const slot = byKey.get(row + ':' + tier);
      if (!slot) return '<td><button class="slot-cell empty-pos" disabled></button></td>';
      const reefer = Number(slot.is_reefer) === 1;
      const restricted = Number(slot.is_oog_restricted) === 1;
      const title = slot.slot_code + ' · ' + label('tier_no') + ' ' + slot.tier_no +
        (reefer ? ' · 冷藏' : '') + (restricted ? ' · 超限限制' : '');
      const marker = (reefer ? 'R' : '') + (restricted ? '!' : '');
      return '<td><button class="slot-cell' + (reefer ? ' reefer' : '') + (restricted ? ' restricted' : '') +
        (state.slotSelection.has(slot.slot_id) ? ' selected' : '') + '" data-action="slot-cell" data-id="' +
        esc(slot.slot_id) + '" title="' + esc(title) + '">' + marker + '</button></td>';
    }).join('') + '</tr>').join('') + '</tbody>';
  const bulkDisplay = state.gridMode === 'bulk' ? '' : ' style="display:none"';
  return '<div class="panel grid-panel"><div class="panel-toolbar grid-caption"><div><strong>箱位船图</strong><span class="subtle">' +
    esc(data.bay.bay_dh === 'D' ? '甲板 D' : '舱内 H') + ' · ' + esc(data.bay.bay_type) + ' · ' +
    columns.length + ' 列 × ' + tierValues.length + ' 层</span></div>' +
    '<span class="grid-legend"><i></i>冷藏　! 超限限制</span></div>' +
    '<div class="grid-toolbar"><div class="grid-mode-toggle"><button class="grid-mode-button' + (state.gridMode === 'bulk' ? ' active' : '') +
    '" data-action="grid-mode" data-mode="bulk">批量设置</button><button class="grid-mode-button' + (state.gridMode === 'single' ? ' active' : '') +
    '" data-action="grid-mode" data-mode="single">单格维护</button><span class="grid-help">' +
    (state.gridMode === 'bulk' ? '点击或拖动选择多个箱位，再统一设置属性。' : '选择一个箱位，单独维护其属性。') + '</span></div>' +
    '<div class="bulk-tools"' + bulkDisplay + '><span id="selection-count">已选 ' + fmtNumber(state.slotSelection.size) + ' 个</span>' +
    '<button class="button button-small button-outline" data-action="select-all-slots">全选</button>' +
    '<button class="button button-small button-outline" data-action="clear-slot-selection">清空</button>' +
    '<button class="button button-small button-primary" data-action="bulk-edit-slots" id="bulk-edit-slots"' +
    (state.slotSelection.size ? '' : ' disabled') + '>批量设置属性</button></div></div>' +
    '<div class="grid-wrap"><table class="stowage-grid">' +
    head + body + '</table></div></div>';
}

function openBayModal(record) {
  if (record) {
    const typeOptions = ['single','front','back'].map(x => ({value:x,label:x})); 
    const fields = formInput('bay_type', record.bay_type, {options:typeOptions,required:true});
    showModal('编辑组贝类型', '贝位号和区域由当前箱位坐标确定。', fields, async function (form) {
      await api('/api/bays?id=' + encodeURIComponent(record.vessel_bay_id), 'PUT', Object.fromEntries(new FormData(form).entries()));
      closeModal(); await loadBays(); toast('贝位类型已更新');
    });
    return;
  }
  const vesselOptions = (state.options.vessels || []).map(v => ({value:v.id,label:v.code + ' · ' + v.name}));
  const fields =
    formInput('vessel_id', state.currentVesselId || '', {options:vesselOptions,required:true,full:true}) +
    formInput('bay_no', '', {type:'number',min:1,max:999,step:'2',required:true,help:'基础贝使用奇数编号；组合贝的偶数号不直接录入。'}) +
    formInput('bay_dh', 'H', {options:[{value:'H',label:'H · 舱内'},{value:'D',label:'D · 甲板'}],required:true}) +
    formInput('bay_type', 'single', {options:[{value:'single',label:'single · 单小箱贝'},{value:'front',label:'front · 前贝'},{value:'back',label:'back · 后贝'}],required:true}) +
    '<div class="form-section-title">箱位坐标范围</div>' +
    formInput('max_row', '', {type:'number',min:2,max:98,step:'2',required:true,help:'侧列最大 98；若含中心 00，画布最多 99 列。按实际 Bay 图填写。'}) +
    formInput('is_contain_00', false, {boolean:true,help:'是否包含船舶中心列 00。'}) +
    formInput('min_tier', '', {type:'number',min:0,max:99,step:'1',required:true,help:'按对应贝位区域的实际 Bay 图填写。'}) +
    formInput('max_tier', '', {type:'number',min:0,max:99,step:'1',required:true,help:'按范围和步长生成箱位层号。'}) +
    formInput('tier_step', '2', {type:'number',min:1,max:2,step:'1',required:true,help:'层号间隔为 1 或 2。'});
  showModal('建立贝位与箱位坐标', '按船舶 Bay 图设置列号与层号，系统生成可批量维护的箱位画布。', fields,
    async function (form) {
      const payload = makePayload(form);
      const result = await api('/api/bays', 'POST', payload);
      state.currentVesselId = payload.vessel_id;
      closeModal(); await loadBays();
      await loadBay(result.id);
      toast('贝位已建立，并生成 ' + fmtNumber(result.created_slots) + ' 个箱位');
    }, '', true);
}
function openCoverModal(record) {
  if (!state.bays.length) return toast('请先建立贝位', true);
  const values = record || {};
  const bayOptions = state.bays.map(b => ({
    value:b.vessel_bay_id,
    label:String(b.bay_no).padStart(3,'0') + b.bay_dh + ' · ' + (b.bay_dh === 'D' ? '甲板' : '舱内')
  }));
  const selectedBay = values.bay_id || state.currentBayId || state.bays[0].vessel_bay_id;
  const fields = (!record ? formInput('bay_id', selectedBay, {options:bayOptions,required:true,full:true}) : '') +
    formInput('hatch_cover_no', values.hatch_cover_no || '', {type:'number',step:'1',required:true}) +
    formInput('row_no_set', values.row_no_set || '', {required:true,full:true,help:'用英文逗号分隔两位列号，例如 02,04,06,08。'});
  const bay = state.bays.find(b => b.vessel_bay_id === selectedBay);
  showModal(record ? '编辑舱盖板' : '新增舱盖板', '维护舱盖板编号与覆盖列号。' +
    (bay ? ' 默认贝位：' + String(bay.bay_no).padStart(3,'0') + bay.bay_dh + '。' : ''), fields,
    async function (form) {
      const payload = makePayload(form);
      payload.bay_id = values.bay_id || payload.bay_id || selectedBay;
      await api('/api/covers' + (record ? '?id=' + encodeURIComponent(record.hatch_cover_id) : ''), record ? 'PUT' : 'POST', payload);
      closeModal(); await loadBays(); toast(record ? '舱盖板已更新' : '舱盖板已添加');
    }, record ? '<button type="button" class="button button-danger" data-modal-delete="cover" data-id="' + esc(record.hatch_cover_id) + '">删除</button>' : '');
}
function bulkBooleanInput(name, enabledLabel, disabledLabel) {
  return '<div class="form-field"><label>' + esc(label(name)) + '</label><select name="' + esc(name) + '">' +
    '<option value="">保持原值</option><option value="1">' + esc(enabledLabel) + '</option><option value="0">' +
    esc(disabledLabel) + '</option></select></div>';
}
function openBulkSlotModal() {
  const count = state.slotSelection.size;
  if (!count || !state.currentDetail) return toast('请先在船图上选择箱位', true);
  const fields = '<div class="form-section-title">装载属性</div>' +
    bulkBooleanInput('is_reefer','设为冷藏位','设为普通位') +
    bulkBooleanInput('is_hazardous_allowed','允许危险品箱','禁止危险品箱') +
    bulkBooleanInput('is_oversize_allowed','允许超限箱','禁止超限箱') +
    bulkBooleanInput('is_open_top_allowed','允许开顶箱','禁止开顶箱') +
    bulkBooleanInput('is_flat_rack_allowed','允许框架箱','禁止框架箱') +
    bulkBooleanInput('is_oog_restricted','设置超限限制','清除超限限制') +
    '<div class="form-section-title">冷藏参数</div>' +
    formInput('reefer_socket_remark','',{maxlength:32}) +
    formInput('reefer_voltage','',{type:'number',step:'1'}) +
    formInput('reefer_frequency','',{type:'number',step:'0.01'}) +
    formInput('reefer_max_power','',{type:'number',step:'0.01'}) +
    '<p class="bulk-note">留空的项目保持原值。关闭冷藏位会清空其冷藏参数。</p>';
  showModal('批量设置箱位属性', '已选择 ' + fmtNumber(count) + ' 个箱位。', fields, async function (form) {
    const raw = Object.fromEntries(new FormData(form).entries());
    const properties = {};
    const booleanFields = ['is_reefer','is_hazardous_allowed','is_oversize_allowed','is_open_top_allowed','is_flat_rack_allowed','is_oog_restricted'];
    booleanFields.forEach(name => { if (raw[name] !== '') properties[name] = Number(raw[name]); });
    ['reefer_socket_remark','reefer_voltage','reefer_frequency','reefer_max_power'].forEach(name => {
      if (raw[name] !== '') properties[name] = raw[name];
    });
    if (!Object.keys(properties).length) return toast('请选择要更新的属性', true);
    const result = await api('/api/slots/bulk', 'POST', {
      bay_id:state.currentBayId, slot_ids:Array.from(state.slotSelection), properties
    });
    closeModal(); state.slotSelection.clear(); await loadBay(state.currentBayId);
    toast('已更新 ' + fmtNumber(result.updated) + ' 个箱位');
  }, '', true);
}
function openSlotModal(record) {
  const bay = state.currentDetail && state.currentDetail.bay;
  if (!bay) return;
  let fields = '';
  if (record) {
    fields += '<div class="form-section-title">坐标 · 系统生成</div>' +
      formInput('slot_code', record.slot_code, {readonly:true,help:'贝位号 + D/H + 列号 + 层号'}) +
      formInput('coordinate', record.row_no + ' / ' + record.tier_no, {readonly:true});
  } else {
    fields += '<div class="form-section-title">箱位坐标</div>' +
      formInput('row_no', '', {type:'number',min:0,max:99,step:'1',required:true,help:'两位列号；00 表示中心列。'}) +
      formInput('tier_no', '', {type:'number',min:0,max:99,step:'1',required:true,help:'按贝位的最小层号与最大层号填写。'});
  }
  fields += '<div class="form-section-title">装载与插座属性</div>' +
    boolOptions('is_reefer', record ? record.is_reefer : 0) +
    boolOptions('is_hazardous_allowed', record ? record.is_hazardous_allowed : 1) +
    boolOptions('is_oversize_allowed', record ? record.is_oversize_allowed : 0) +
    boolOptions('is_open_top_allowed', record ? record.is_open_top_allowed : 0) +
    boolOptions('is_flat_rack_allowed', record ? record.is_flat_rack_allowed : 0) +
    boolOptions('is_oog_restricted', record ? record.is_oog_restricted : 0) +
    formInput('reefer_socket_remark', record ? record.reefer_socket_remark : '', {help:'冷藏箱位可维护；未启用冷藏时保存为空。'}) +
    formInput('reefer_voltage', record ? record.reefer_voltage : '', {type:'number',step:'1'}) +
    formInput('reefer_frequency', record ? record.reefer_frequency : '', {type:'number',step:'0.01'}) +
    formInput('reefer_max_power', record ? record.reefer_max_power : '', {type:'number',step:'0.01'});
  showModal(record ? '维护箱位属性' : '添加单个箱位', '贝位 ' + String(bay.bay_no).padStart(3,'0') + bay.bay_dh, fields,
    async function (form) {
      const payload = makePayload(form);
      if (record) await api('/api/slots?id=' + encodeURIComponent(record.slot_id), 'PUT', payload);
      else { payload.bay_id = bay.vessel_bay_id; await api('/api/slots', 'POST', payload); }
      closeModal(); await loadBay(bay.vessel_bay_id); toast(record ? '箱位属性已更新' : '箱位已添加');
    }, record ? '<button type="button" class="button button-danger" data-modal-delete="slot" data-id="' + esc(record.slot_id) + '">删除此箱位</button>' : '', true);
}

function renderMasterCategories() {
  const tables = (state.schema?.tables || []).filter(t => t.name.startsWith('c_'));
  $('#master-categories').innerHTML = tables.map(t =>
    '<button class="category-button' + (state.masterTable === t.name ? ' active' : '') +
    '" data-action="select-master" data-table="' + esc(t.name) + '"><span>' + esc(t.label) +
    '</span><small>' + fmtNumber(t.row_count) + '</small></button>').join('');
  if (state.masterTable) loadMaster(state.masterTable, state.masterPage, state.masterSearch);
}
async function loadMaster(table, page, search) {
  state.masterTable = table; state.masterPage = page || 1; state.masterSearch = search || '';
  $$('.category-button').forEach(button => button.classList.toggle('active', button.dataset.table === table));
  const panel = $('#master-table-panel');
  panel.innerHTML = '<div class="empty-table">正在读取 ' + esc(tableLabel(table)) + '…</div>';
  try {
    const path = '/api/records?table=' + encodeURIComponent(table) + '&page=' + state.masterPage +
      '&page_size=' + state.masterPageSize + '&q=' + encodeURIComponent(state.masterSearch);
    const result = await api(path);
    state.masterTotal = result.total;
    renderMasterTable(result);
  } catch (error) { panel.innerHTML = '<div class="empty-table">' + esc(error.message) + '</div>'; }
}
function masterColumns(result) {
  return result.columns.filter(c => !['created_at','created_by','updated_at','updated_by'].includes(c.name));
}
function renderMasterTable(result) {
  const columns = masterColumns(result);
  const shown = columns.slice(0, 6);
  const canEdit = !['_field_dictionary'].includes(result.table);
  let html = '<div class="panel-toolbar"><div><strong>' + esc(tableLabel(result.table)) +
    '</strong><span class="subtle">' + fmtNumber(result.total) + ' 条记录</span></div><div class="master-toolbar-actions">' +
    '<label class="search-box"><span>⌕</span><input id="master-search" placeholder="搜索代码或名称" value="' +
    esc(state.masterSearch) + '"></label>' +
    (canEdit ? '<button class="button button-small" data-action="new-master">＋ 新建</button>' : '') +
    '</div></div><div class="table-scroll"><table><thead><tr>' +
    shown.map(c => '<th>' + esc(label(c.name)) + '</th>').join('') + (canEdit ? '<th></th>' : '') +
    '</tr></thead><tbody>';
  if (!result.rows.length) html += '<tr><td class="empty-table" colspan="' + (shown.length + (canEdit ? 1 : 0)) + '">没有匹配记录</td></tr>';
  result.rows.forEach(row => {
    html += '<tr>' + shown.map(c => '<td>' + renderCell(c.name,row[c.name]) + '</td>').join('') +
      (canEdit ? '<td><button class="row-action" data-action="edit-master" data-pk="' +
        esc(row[result.primary_key[0]]) + '">•••</button></td>' : '') + '</tr>';
  });
  const pages = Math.max(1, Math.ceil(result.total / result.page_size));
  html += '</tbody></table></div><div class="master-pagination"><span>第 ' + result.page + ' / ' + pages +
    ' 页 · 共 ' + fmtNumber(result.total) + ' 条</span><span class="page-buttons"><button data-action="master-page" data-page="' +
    Math.max(1,result.page-1) + '"' + (result.page <= 1 ? ' disabled' : '') + '>上一页</button><button data-action="master-page" data-page="' +
    Math.min(pages,result.page+1) + '"' + (result.page >= pages ? ' disabled' : '') + '>下一页</button></span></div>';
  $('#master-table-panel').innerHTML = html;
  const search = $('#master-search');
  if (search) search.addEventListener('input', function () {
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => loadMaster(state.masterTable,1,search.value), 250);
  });
}
function renderCell(field, value) {
  if (value == null || value === '') return '<span class="muted-row">—</span>';
  if (['is_default','is_high_ctn'].includes(field)) return Number(value) ? '<span class="pill">是</span>' : '<span class="pill gray">否</span>';
  return esc(value);
}
function openMasterModal(row) {
  const table = state.masterTable;
  const meta = schemaTable(table);
  if (!meta) return;
  const editing = !!row;
  const pk = meta.primary_key.length === 1 ? meta.primary_key[0] : '';
  const fields = meta.columns.filter(c => !['created_at','created_by','updated_at','updated_by'].includes(c.name));
  let html = '';
  fields.forEach(c => {
    const value = row ? row[c.name] : '';
    const isPk = c.name === pk;
    const type = (c.original_type || c.type || '').toLowerCase();
    const boolean = type.includes('boolean') || ['is_default','is_high_ctn'].includes(c.name);
    const numeric = ['INTEGER','REAL','NUMERIC'].includes(String(c.type).toUpperCase()) || /numeric|double|real|integer/.test(type);
    html += formInput(c.name,value,{
      required: c.notnull && c.default == null,
      readonly: editing && isPk,
      boolean: boolean,
      type: numeric ? 'number' : 'text',
      step: /numeric|real|double/.test(type) ? '0.01' : (numeric ? '1' : ''),
      full: c.name === 'remark' || c.name.startsWith('description_'),
      textarea: c.name === 'remark' || c.name.startsWith('description_'),
      help: c.description ? c.description.split('\n').slice(0,1).join('') : ''
    });
  });
  showModal((editing ? '编辑' : '新增') + tableLabel(table), '维护对应的基础资料代码记录。', html,
    async function (form) {
      const values = makePayload(form);
      if (editing) await api('/api/master','PUT',{table:table,pk_value:row[pk],values:values});
      else await api('/api/master','POST',{table:table,values:values});
      closeModal(); await loadMaster(table,state.masterPage,state.masterSearch); toast(editing ? '记录已更新' : '记录已新增');
    }, editing ? '<button type="button" class="button button-danger" data-modal-delete="master" data-id="' +
      esc(row[pk]) + '">删除</button>' : '', true);
}

function renderEr() {
  if (!state.schema) return;
  drawErDiagram(state.schema);
  const unlinked = state.schema.tables.filter(t => t.name.startsWith('c_') &&
    !state.schema.tables.some(child => child.foreign_keys.some(fk => fk.to_table === t.name)));
  $('#unlinked-tables').innerHTML = '<strong>基础代码</strong><p>' +
    unlinked.map(t => esc(t.name) + ' · ' + esc(t.label) + '（' + fmtNumber(t.row_count) + '）').join('　 / 　') +
    '<br>船旗、船公司、船东、港口及泊位等资料可在基础代码页面维护。</p>';
}
function drawErDiagram(schema) {
  const positions = {
    c_country_iso:{x:12,y:20,w:210,h:112},
    c_line_operator:{x:355,y:20,w:210,h:112},
    c_vessel_owner:{x:698,y:20,w:210,h:112},
    vessel:{x:355,y:215,w:210,h:140},
    vessel_bay:{x:355,y:415,w:210,h:120},
    vessel_hatch_cover:{x:12,y:585,w:210,h:112},
    vessel_slot:{x:698,y:585,w:210,h:126}
  };
  const core = new Set(Object.keys(positions));
  let svg = '<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="none" stroke="#64a99b" stroke-width="1.2"/></marker></defs>';
  const nodes = new Map(schema.tables.map(t => [t.name,t]));
  const edges = [];
  schema.tables.forEach(child => child.foreign_keys.forEach(fk => {
    if (core.has(child.name) && core.has(fk.to_table)) edges.push({child:child.name,parent:fk.to_table,field:fk.from});
  }));
  edges.forEach(edge => {
    const a = positions[edge.parent], b = positions[edge.child];
    let x1 = a.x+a.w/2, y1 = a.y+a.h, x2 = b.x+b.w/2, y2 = b.y;
    if (edge.parent === 'vessel_bay' && edge.child === 'vessel_hatch_cover') { x1=a.x; y1=a.y+a.h/2; x2=b.x+b.w; y2=b.y+b.h/2; }
    if (edge.parent === 'vessel_bay' && edge.child === 'vessel_slot') { x1=a.x+a.w; y1=a.y+a.h/2; x2=b.x; y2=b.y+b.h/2; }
    const mx = (x1+x2)/2, my = (y1+y2)/2;
    svg += '<path class="er-edge" marker-end="url(#arrow)" d="M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + my + ', ' + mx + ' ' + my + ', ' + x2 + ' ' + y2 + '"/>';
    svg += '<text class="er-edge-label" x="' + mx + '" y="' + (my-5) + '" text-anchor="middle">1 : N</text>';
  });
  Object.keys(positions).forEach(name => {
    const t = nodes.get(name); if (!t) return;
    const p = positions[name]; const headH = 30;
    const fields = t.columns.filter(c => c.pk || t.foreign_keys.some(fk => fk.from === c.name));
    const other = t.columns.filter(c => !fields.includes(c)).slice(0,3);
    let content = '';
    fields.concat(other).slice(0,5).forEach(c => {
      const pk = c.pk ? 'PK' : (t.foreign_keys.some(fk => fk.from === c.name) ? 'FK' : '·');
      content += '<text class="' + (c.pk ? 'node-pk' : 'node-field') + '" x="' + (p.x+12) + '" y="' +
        (p.y+headH+19+((fields.concat(other).indexOf(c))*15)) + '">' + pk + '  ' + esc(c.name) + '</text>';
    });
    svg += '<g class="er-node"><rect x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + p.h + '"/>' +
      '<rect class="node-head" x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + headH + '"/>' +
      '<text class="node-title" x="' + (p.x+12) + '" y="' + (p.y+13) + '">' + esc(t.label) + '</text>' +
      '<text class="node-field" x="' + (p.x+p.w-10) + '" y="' + (p.y+13) + '" text-anchor="end">' +
      esc(name) + ' · ' + t.columns.length + '</text>' + content + '</g>';
  });
  $('#er-diagram').innerHTML = svg;
}

async function deleteRecord(kind, id) {
  if (!confirm('确定删除这条记录吗？该操作会遵循数据库现有外键约束。')) return;
  try {
    if (kind === 'vessel') await api('/api/vessels?id=' + encodeURIComponent(id),'DELETE');
    else if (kind === 'cover') await api('/api/covers?id=' + encodeURIComponent(id),'DELETE');
    else if (kind === 'slot') await api('/api/slots?id=' + encodeURIComponent(id),'DELETE');
    else if (kind === 'master') await api('/api/master','DELETE',{table:state.masterTable,pk_value:id});
    closeModal();
    if (kind === 'vessel') { await refreshVessels($('#vessel-search').value); await refreshDashboard(); }
    else if (kind === 'cover') await loadBays();
    else if (kind === 'slot') await loadBay(state.currentBayId);
    else if (kind === 'master') await loadMaster(state.masterTable,state.masterPage,state.masterSearch);
    toast('记录已删除');
  } catch (error) { toast(error.message, true); }
}

document.addEventListener('click', async function (event) {
  const nav = event.target.closest('[data-nav]');
  if (nav) { event.preventDefault(); navigate(nav.dataset.nav); return; }
  const structureTab = event.target.closest('[data-structure-tab]');
  if (structureTab) { switchStructureTab(structureTab.dataset.structureTab); return; }
  const action = event.target.closest('[data-action]');
  if (!action) return;
  const kind = action.dataset.action;
  if (kind === 'reset-demo') {
    if (window.TOS_DEMO?.enabled && confirm('恢复课堂演示的初始数据？当前浏览器中的演示修改将被清除。')) window.TOS_DEMO.reset();
  } else if (kind === 'new-vessel') openVesselModal(null);
  else if (kind === 'edit-vessel') {
    const record = state.vessels.find(v => v.vessel_id === action.dataset.id) ||
      (await api('/api/vessels')).find(v => v.vessel_id === action.dataset.id);
    if (record) openVesselModal(record);
  } else if (kind === 'new-bay') openBayModal(null);
  else if (kind === 'edit-bay') {
    const record = state.bays.find(b => b.vessel_bay_id === action.dataset.id);
    if (record) openBayModal(record);
  } else if (kind === 'select-bay') { switchStructureTab('bays'); await loadBay(action.dataset.id); }
  else if (kind === 'new-cover') openCoverModal(null);
  else if (kind === 'edit-cover') {
    const record = state.covers.find(c => c.hatch_cover_id === action.dataset.id) ||
      state.currentDetail?.covers.find(c => c.hatch_cover_id === action.dataset.id);
    if (record) openCoverModal(record);
  } else if (kind === 'delete-cover') await deleteRecord('cover', action.dataset.id);
  else if (kind === 'new-slot') openSlotModal(null);
  else if (kind === 'edit-slot') {
    const record = state.currentDetail?.slots.find(s => s.slot_id === action.dataset.id);
    if (record) openSlotModal(record);
  } else if (kind === 'slot-cell') {
    if (state.ignoreSlotClick) { state.ignoreSlotClick = false; return; }
    const record = state.currentDetail?.slots.find(s => s.slot_id === action.dataset.id);
    if (state.gridMode === 'single' && record) openSlotModal(record);
    else setSlotSelected(action.dataset.id, !state.slotSelection.has(action.dataset.id), action);
  } else if (kind === 'grid-mode') {
    state.gridMode = action.dataset.mode === 'single' ? 'single' : 'bulk';
    state.slotSelection.clear();
    if (state.currentDetail) renderBayDetail();
  } else if (kind === 'select-all-slots') {
    (state.currentDetail?.slots || []).forEach(slot => state.slotSelection.add(slot.slot_id));
    $$('.slot-cell[data-id]').forEach(cell => cell.classList.add('selected'));
    updateSelectionToolbar();
  } else if (kind === 'clear-slot-selection') {
    state.slotSelection.clear();
    $$('.slot-cell[data-id]').forEach(cell => cell.classList.remove('selected'));
    updateSelectionToolbar();
  } else if (kind === 'bulk-edit-slots') {
    openBulkSlotModal();
  } else if (kind === 'select-master') await loadMaster(action.dataset.table,1,'');
  else if (kind === 'new-master') openMasterModal(null);
  else if (kind === 'edit-master') {
    const result = await api('/api/records?table=' + encodeURIComponent(state.masterTable) +
      '&page=1&page_size=200&q=' + encodeURIComponent(action.dataset.pk));
    const pk = result.primary_key[0];
    const row = result.rows.find(r => String(r[pk]) === action.dataset.pk);
    if (row) openMasterModal(row);
  } else if (kind === 'master-page') await loadMaster(state.masterTable,Number(action.dataset.page),state.masterSearch);
});
document.addEventListener('pointerdown', function (event) {
  const cell = event.target.closest('.slot-cell[data-id]');
  if (!cell || state.gridMode !== 'bulk') return;
  state.pointerActive = true;
  state.pointerSelect = !state.slotSelection.has(cell.dataset.id);
  state.ignoreSlotClick = true;
  if (event.pointerType === 'mouse') event.preventDefault();
  setSlotSelected(cell.dataset.id, state.pointerSelect, cell);
});
document.addEventListener('pointerover', function (event) {
  if (!state.pointerActive || state.gridMode !== 'bulk') return;
  const cell = event.target.closest('.slot-cell[data-id]');
  if (cell) setSlotSelected(cell.dataset.id, state.pointerSelect, cell);
});
window.addEventListener('pointerup', function () {
  state.pointerActive = false;
  setTimeout(() => { state.ignoreSlotClick = false; }, 0);
});
window.addEventListener('pointercancel', function () { state.pointerActive = false; });
$('#structure-vessel').addEventListener('change', async function () {
  state.currentVesselId = this.value; state.currentBayId = ''; state.slotSelection.clear(); await loadBays();
});
$('#vessel-search').addEventListener('input', function () {
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(() => refreshVessels(this.value), 220);
});
$('#operator-name').addEventListener('input', function () {
  localStorage.setItem('tos-operator', this.value);
});
$('#operator-name').value = localStorage.getItem('tos-operator') || 'system';
const entryOperator = $('#entry-operator');
const entryForm = $('#entry-form');
if (entryOperator && entryForm) {
  entryOperator.value = localStorage.getItem('tos-operator') || 'system';
  entryForm.addEventListener('submit', function (event) {
    event.preventDefault();
    const name = entryOperator.value.trim() || 'system';
    localStorage.setItem('tos-operator', name);
    $('#operator-name').value = name;
    $('#entry-screen').hidden = true;
    $('#app-shell').hidden = false;
  });
}
$('#system-date').textContent = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'short',day:'numeric'}).format(new Date());
document.addEventListener('keydown', function (event) {
  if (event.key === 'Escape') closeModal();
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault(); navigate('vessels'); $('#vessel-search').focus();
  }
});

(async function init() {
  try {
    const result = await Promise.all([api('/api/schema'),api('/api/options')]);
    state.schema = result[0]; state.options = result[1];
    await refreshDashboard();
  } catch (error) {
    toast(error.message, true);
  }
})();

