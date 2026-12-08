/* No database client, write implementation, fixtures or business localStorage here. */
'use strict';
function showLiveError(message){liveReady=false;rows=[];workspaceState.groups=[];document.body.classList.add('live-blocked');if($('workspaceDialog').open)$('workspaceDialog').close();for(const id of ['orderRows','workspaceView','workspaceFields','overviewMetrics','overviewRecent','overviewExpiry'])$(id).replaceChildren();$('liveStatus').hidden=false;$('liveMessage').textContent=message;}
function applyLiveSnapshot(snapshot){
 if(!snapshot||!snapshot.stamp||!Array.isArray(snapshot.orders)||!Array.isArray(snapshot.customers)||!Array.isArray(snapshot.products)||!Array.isArray(snapshot.serviceAccounts))throw new Error('正式資料不完整，已停止顯示');
 if(liveStamp&&liveStamp!==snapshot.stamp&&$('workspaceDialog').open)$('workspaceDialog').close();
 const customersById=new Map(snapshot.customers.map(c=>[c.id,c]));
 rows=snapshot.orders.map(o=>({id:o.id,number:o.order_no||'未編號',customer:customersById.get(o.customer_id)?.name||'未指定客戶',product:o.platform||'',plan:[o.version,o.duration].filter(Boolean).join(' · '),price:o.unit_price,cost:o.unit_cost??null,qty:o.qty||1,channel:o.channel||'',status:o.status,date:o.order_date||'',startDate:o.start_date||o.order_date||'',expiryDate:o.expiry_date||null,accountInfo:o.account_info||'',notes:o.notes||'',account:'個人',groupId:o.service_account_id||null,renewalParent:o.renewal_parent_id||null,liveMetrics:o.liveMetrics}));
 workspaceState.groups=snapshot.serviceAccounts;liveStamp=snapshot.stamp;liveReady=true;
 $('liveStatus').hidden=true;document.body.classList.remove('live-blocked');document.querySelector('.local-label').textContent='正式帳本';document.title='貓玩聚｜新版';setupMonths();route();
}
function syncLive(){try{if(parent===window||!parent.MwjModernHost)throw new Error('請從正式帳本的「新版介面」入口開啟');applyLiveSnapshot(parent.MwjModernHost.snapshot());}catch(e){showLiveError(e.message);}}
openOrder=function(id){liveAction(id?'view-order':'new-order',id||'');};
previewExpiry=function(r){return r.expiryDate||null;};
metrics=function(r){if(!r.liveMetrics)throw new Error('缺少正式訂單計算結果');return r.liveMetrics;};
persist=function(){throw new Error('新版不使用離線帳本，請透過正式儲存流程');};
document.addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation();showLiveError('此表單未接入正式儲存，請重新讀取後操作');},true);
$('liveRetry').addEventListener('click',async()=>{try{$('liveRetry').disabled=true;await parent.MwjModernHost.refresh();syncLive();}catch(e){showLiveError(e.message);}finally{$('liveRetry').disabled=false;}});
$('liveOriginal').addEventListener('click',()=>{try{const snapshot=parent.MwjModernHost.snapshot();parent.MwjModernHost.action('original','',snapshot.stamp);}catch{parent.location.href=new URL('../index.html',location.href).href;}});
$('originalView').addEventListener('click',()=>liveAction('original'));
$('refreshLive').addEventListener('click',async()=>{try{$('refreshLive').disabled=true;await parent.MwjModernHost.refresh();syncLive();}catch(e){showLiveError(e.message);}finally{$('refreshLive').disabled=false;}});
window.addEventListener('mwj-runtime-change',syncLive);
window.addEventListener('focus',syncLive);
syncLive();

$('workspaceFields').addEventListener('click',e=>{const b=e.target.closest('[data-live-action]');if(b)liveAction(b.dataset.liveAction,b.dataset.id||'');});
for(const id of ['closeWorkspaceDialog','cancelWorkspaceDialog'])$(id).addEventListener('click',()=>$('workspaceDialog').close());
$('workspaceForm').querySelector('button[type="submit"]').hidden=true;
