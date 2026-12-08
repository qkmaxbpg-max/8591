'use strict';
let mobileTemplate=matchMedia('(max-width: 700px)').matches;
if(mobileTemplate){document.body.classList.add('mobile-template');document.getElementById('mobileNav').hidden=false;document.getElementById('mobileFilterToggle').hidden=false;}
const $=id=>document.getElementById(id);
const icons={orders:'M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.87M13 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',box:'m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7.5 5 16 9',external:'M14 3h7v7m0-7L10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5',menu:'M4 6h16M4 12h16M4 18h16',plus:'M12 5v14M5 12h14',search:'M21 21l-5-5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',calendar:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',filter:'M4 5h16M7 12h10m-7 7h4',left:'m14 6-6 6 6 6',right:'m9 6 6 6-6 6',close:'m6 6 12 12M18 6 6 18'};
const svg=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.orders}"/></svg>`;
icons.overview='M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7Z';
icons.chart='M4 3v17h17M8 15l4-5 4 2 5-7';icons.wallet='M3 6h17v15H3V6Zm0 0V3h14v3m0 6h5v5h-5v-5Z';icons.edit='m4 16 12-12 4 4L8 20H4v-4ZM14 6l4 4';icons.settings='M9 3h6l1 4 4 2v6l-4 2-1 4H9l-1-4-4-2V9l4-2 1-4Zm7 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z';
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=svg(el.dataset.icon));
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>`NT$${Number(n).toLocaleString('zh-TW',{maximumFractionDigits:2})}`;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const catalog=[];let rows=[];
let statusFilter='',page=1,editingId=null,baseline='',persistAvailable=true,onlyMissingCosts=false;
const pageSize=10;
const panel=$('orderPanel'),form=$('orderForm');
function persist(){throw new Error('請使用正式儲存流程');}
function metrics(r){const sale=Math.round(r.price*r.qty*100)/100,cost=r.cost===null?null:Math.round(r.cost*r.qty*100)/100,fee=Math.round(sale*(r.channel==='8591'?.03:r.channel==='蝦皮'?.15:0));return{sale,cost,fee,profit:cost===null?null:Math.round((sale-cost-fee)*100)/100};}
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').classList.remove('visible'),3500);}
function setupMonths(){const previous=$('month').value,hadOptions=$('month').options.length>0;const months=[...new Set([today().slice(0,7),...rows.map(r=>r.date.slice(0,7))])].sort().reverse();$('month').replaceChildren(...[...months.map(m=>new Option(`${m.slice(0,4)}年 ${Number(m.slice(5))}月`,m)),new Option('全部月份','')]);$('month').value=hadOptions&&previous===''?'':previous&&months.includes(previous)?previous:today().slice(0,7);}
function filtered(){const q=$('search').value.trim().toLocaleLowerCase();return rows.filter(r=>(!onlyMissingCosts||r.cost===null)&&(!statusFilter||r.status===statusFilter)&&(!$('month').value||r.date.startsWith($('month').value))&&(!$('channel').value||r.channel===$('channel').value)&&(!q||[r.customer,r.product,r.plan,r.number,r.notes].join(' ').toLocaleLowerCase().includes(q))).sort((a,b)=>b.date.localeCompare(a.date)||b.number.localeCompare(a.number));}
function render(){
  $('navCount').textContent=rows.length;
  $('statusTabs').innerHTML=['','處理中','未付款','已完成','已退款','已取消'].map((s,i)=>`<button class="status-tab" id="tab-${i}" role="tab" aria-controls="orderRows" aria-selected="${s===statusFilter}" tabindex="${s===statusFilter?0:-1}" data-status="${s}">${s||(mobileTemplate?'全部':'全部訂單')}<span class="tab-count">${rows.filter(r=>!s||r.status===s).length}</span></button>`).join('');
  const list=filtered(),pages=Math.max(1,Math.ceil(list.length/pageSize));page=Math.max(1,Math.min(page,pages));
  $('resultCount').innerHTML=`共 <strong>${list.length}</strong> 筆訂單${onlyMissingCosts?' · <span class="attention-note">成本待補</span>':''}`;
  const complete=list.filter(r=>r.status==='已完成'),total=complete.reduce((n,r)=>n+metrics(r).sale,0),pending=complete.filter(r=>r.cost===null).length;
  $('resultSummary').textContent=`完成 ${complete.length} 筆 · 成交 ${money(total)}${pending?` · ${pending} 筆成本待補`:''}`;
  $('orderRows').innerHTML=list.slice((page-1)*pageSize,page*pageSize).map(r=>{const m=metrics(r);return `<tr data-id="${escapeHTML(r.id)}" tabindex="0" aria-label="編輯 ${escapeHTML(r.number)} ${escapeHTML(r.customer)}"><td><strong>${escapeHTML(r.number)}</strong><span class="secondary">${escapeHTML(r.date.replaceAll('-','/'))}</span></td><td class="customer-cell"><strong>${escapeHTML(r.customer)}</strong><span class="channel-tag">${escapeHTML(r.channel==='個人'?r.account:r.channel)}</span></td><td class="product-cell"><strong>${escapeHTML(r.product)}</strong><span class="secondary">${escapeHTML(r.plan)}${r.qty>1?` × ${r.qty}`:''}</span></td><td class="number money">${money(m.sale)}</td><td class="number cost-col ${m.cost===null?'unknown':''}">${m.cost===null?'待補':money(m.cost)}</td><td class="number ${m.profit===null?'unknown':m.profit<0?'negative':'positive'}">${m.profit===null?'待確認':money(m.profit)}</td><td><span class="status ${{已完成:'complete',處理中:'processing',已取消:'cancelled',已退款:'refunded'}[r.status]||'processing'}">${escapeHTML(r.status)}</span></td><td><button class="icon-button row-open" data-open="${escapeHTML(r.id)}" aria-label="編輯 ${escapeHTML(r.number)}">${svg('right')}</button></td></tr>`;}).join('');
  $('emptyState').hidden=!!list.length;document.querySelector('.table-region').hidden=!list.length;
  $('clearFilters').hidden=!($('search').value||$('channel').value||statusFilter||onlyMissingCosts||$('month').value!==today().slice(0,7));
  $('pageLabel').textContent=`${page} / ${pages}`;$('prevPage').disabled=page===1;$('nextPage').disabled=page===pages;
  $('customerChoices').replaceChildren(...[...new Set(rows.map(r=>r.customer))].map(c=>new Option(c,c)));
}
function resetFilters(){statusFilter='';onlyMissingCosts=false;page=1;$('search').value='';$('month').value=today().slice(0,7);$('channel').value='';render();}
function populatePlans(product,selected){const p=catalog.find(c=>c.name===product);const choices=(p?.plans||[]).map(c=>c[0]);if(selected&&!choices.includes(selected))choices.push(selected);$('plan').replaceChildren(...choices.map(c=>new Option(c,c)));if(selected)$('plan').value=selected;}
function applyPlan(){const p=catalog.find(c=>c.name===$('product').value)?.plans.find(p=>p[0]===$('plan').value);if(p){$('price').value=p[1]??'';$('cost').value=p[2]??'';$('supplier').value=p[3];}previewProfit();}
function updateAccount(){const direct=$('paymentChannel').value==='個人';$('receiptAccount').disabled=!direct;$('accountHint').textContent=direct?'實際收到款項的帳戶':'平台款項，待撥款後登記';previewProfit();}
function previewProfit(){const price=$('price').value,cost=$('cost').value,qty=Number($('quantity').value)||1;if(!price){$('profitPreview').textContent='—';$('feePreview').textContent='填入成交金額後試算';return;}const m=metrics({price:Number(price),cost:cost===''?null:Number(cost),qty,channel:$('paymentChannel').value});$('profitPreview').textContent=m.profit===null?'成本待確認':money(m.profit);$('profitPreview').style.color=m.profit!==null&&m.profit<0?'var(--negative)':'var(--positive)';$('feePreview').textContent=`訂單金額 ${money(m.sale)} · 平台手續費 ${money(m.fee)}`;}
const formSnapshot=()=>JSON.stringify([...new FormData(form).entries()]);
function openOrder(id){
  const r=rows.find(r=>r.id===id);editingId=r?.id||null;form.reset();$('formError').hidden=true;$('extraFields').open=false;
  $('panelTitle').textContent=r?'編輯訂單':'新增訂單';$('panelMeta').textContent=r?r.number:'本機預覽 · 儲存後建立示範訂單';
  $('product').replaceChildren(...catalog.map(p=>new Option(p.name,p.name)));if(r&&!catalog.some(p=>p.name===r.product))$('product').add(new Option(r.product,r.product));
  $('product').value=r?.product||catalog[0].name;populatePlans($('product').value,r?.plan);
  $('customerName').value=r?.customer||'';$('orderDate').value=r?.date||today();$('orderDate').max=today();$('receiptDate').max=today();
  $('quantity').value=r?.qty||1;$('paymentChannel').value=r?.channel||'8591';$('receiptAccount').value=r?.account||'國泰';$('status').value=r?.status||'已完成';
  $('accountInfo').value=r?.accountInfo||'';$('notes').value=r?.notes||'';$('startDate').value=r?.startDate||r?.date||today();$('receiptDate').value=r?.receiptDate||r?.date||today();
  if(r){$('price').value=r.price;$('cost').value=r.cost??'';$('supplier').value=r.supplier;}else applyPlan();
  updateAccount();baseline=formSnapshot();panel.showModal();$('customerName').focus();
}
function requestClose(){if(formSnapshot()!==baseline){$('discardDialog').showModal();return;}panel.close();}
function validate(){
  const customer=$('customerName').value.trim(),price=Number($('price').value),cost=$('cost').value===''?null:Number($('cost').value),qty=Number($('quantity').value),date=$('orderDate').value;
  if(!customer)return['請填寫客戶暱稱。','customerName'];
  if(!$('price').value||!Number.isFinite(price)||price<=0||price>99999999||Math.abs(price*100-Math.round(price*100))>.00001)return['售價須大於 0，最多兩位小數。','price'];
  if(cost!==null&&(!Number.isFinite(cost)||cost<0||cost>99999999||Math.abs(cost*100-Math.round(cost*100))>.00001))return['成本請填 0 或正數，最多兩位小數；未知時可以留空。','cost'];
  if(!Number.isInteger(qty)||qty<1||qty>999)return['數量請填 1 到 999 的整數。','quantity'];
  if(price*qty>99999999||(cost??0)*qty>99999999)return['這筆總金額超出可用範圍，請確認數量與單價。','quantity'];
  if(!date||date>today())return['下單日期需填今天或之前的日期。','orderDate'];
  if($('receiptDate').value>today())return['收款日不可晚於今天。','receiptDate'];
  if($('startDate').value>today()&&$('status').value!=='處理中')return['尚未開通的未來訂閱，請保留為處理中。','status'];
  if($('paymentChannel').value==='個人'&&!$('receiptAccount').value)return['請選擇收款帳戶。','receiptAccount'];
  return null;
}
function save(event){event.preventDefault();throw new Error('請透過原版正式儲存流程');}
function route(){const view=['overview','orders',...workspaceRoutes].includes(location.hash.slice(1))?location.hash.slice(1):'overview';if(workspaceLastView!==view){workspaceQuery='';workspaceFilter='全部';workspaceLastView=view;}document.title=(view==='overview'?'營運總覽':view==='orders'?'訂單':workspaceNames[view])+'｜貓玩聚';$('overviewView').hidden=view!=='overview';$('ordersView').hidden=view!=='orders';$('referenceView').hidden=true;$('workspaceView').hidden=['overview','orders'].includes(view);document.querySelectorAll('[data-view]').forEach(a=>{a.classList.toggle('active',a.dataset.view===view);if(a.dataset.view===view)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});$('sidebar').classList.remove('open');$('menuToggle').setAttribute('aria-expanded','false');
  document.querySelectorAll('[data-mobile-view]').forEach(a=>{if(a.dataset.mobileView===view||(a.dataset.mobileView==='subscriptions'&&view==='groups')||(a.dataset.mobileView==='more'&&!['overview','orders','subscriptions','groups'].includes(view)))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  if(view==='overview'){renderOverview();return;}
  if(view==='orders'){render();return;}
  renderWorkspace(view);return;
}
$('newOrder').addEventListener('click',()=>openOrder());$('orderRows').addEventListener('click',e=>{const row=e.target.closest('tr[data-id]');if(row)openOrder(row.dataset.id);});$('orderRows').addEventListener('keydown',e=>{if(e.target.tagName==='TR'&&['Enter',' '].includes(e.key)){e.preventDefault();openOrder(e.target.dataset.id);}});

$('mobileFilterToggle').addEventListener('click',()=>{const open=document.body.classList.toggle('mobile-filters-open');$('mobileFilterToggle').setAttribute('aria-expanded',String(open));});
$('search').addEventListener('input',()=>{page=1;render();});for(const id of ['month','channel'])$(id).addEventListener('change',()=>{page=1;render();});
$('statusTabs').addEventListener('click',e=>{const tab=e.target.closest('[data-status]');if(tab){statusFilter=tab.dataset.status;page=1;render();document.querySelector(`[data-status="${statusFilter}"]`).focus();}});
$('statusTabs').addEventListener('keydown',e=>{const tabs=[...document.querySelectorAll('[data-status]')],i=tabs.indexOf(document.activeElement);if(i<0)return;let next;if(e.key==='ArrowRight')next=(i+1)%tabs.length;else if(e.key==='ArrowLeft')next=(i+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();tabs[next].click();});
for(const id of ['clearFilters','emptyReset'])$(id).addEventListener('click',resetFilters);
$('prevPage').addEventListener('click',()=>{page--;render();});$('nextPage').addEventListener('click',()=>{page++;render();});
$('closePanel').addEventListener('click',requestClose);$('cancelEdit').addEventListener('click',requestClose);panel.addEventListener('cancel',e=>{e.preventDefault();requestClose();});$('keepEditing').addEventListener('click',()=>$('discardDialog').close());$('discardChanges').addEventListener('click',()=>{$('discardDialog').close();panel.close();});
form.addEventListener('submit',save);$('product').addEventListener('change',()=>{populatePlans($('product').value);applyPlan();});$('plan').addEventListener('change',applyPlan);for(const id of ['price','cost','quantity'])$(id).addEventListener('input',previewProfit);$('paymentChannel').addEventListener('change',updateAccount);
$('orderDate').addEventListener('change',()=>{if(!editingId){$('startDate').value=$('orderDate').value;$('receiptDate').value=$('orderDate').value;}});
$('resetDemo').addEventListener('click',()=>$('confirmReset').showModal());$('cancelReset').addEventListener('click',()=>$('confirmReset').close());
$('menuToggle').addEventListener('click',()=>{const open=$('sidebar').classList.toggle('open');$('menuToggle').setAttribute('aria-expanded',String(open));});document.addEventListener('click',e=>{if(!e.target.closest('#sidebar,#menuToggle')){$('sidebar').classList.remove('open');$('menuToggle').setAttribute('aria-expanded','false');}});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!panel.open&&!$('confirmReset').open&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){e.preventDefault();location.hash='orders';$('search').focus();}});
$('returnOrders').addEventListener('click',()=>{location.hash='orders';});window.addEventListener('hashchange',()=>{route();window.scrollTo(0,0);});
initWorkspace();initOverview();setupMonths();route();

matchMedia('(max-width: 700px)').addEventListener?.('change',event=>{mobileTemplate=event.matches;document.body.classList.toggle('mobile-template',mobileTemplate);$('mobileNav').hidden=!mobileTemplate;$('mobileFilterToggle').hidden=!mobileTemplate;route();});
