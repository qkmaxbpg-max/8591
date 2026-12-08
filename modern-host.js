/* The new view shares the existing authenticated runtime and its write paths. */
(function(){
 'use strict';
 var wanted=new URLSearchParams(location.search).get('ui')==='modern',frame=null,epoch=0,lastScope='',loadedScope=null,syncQueued=false;
 function scope(){return String(userId||'')+'/'+String(storeId||'');}
 function ready(){return !!userId&&!isDemo&&loadedScope===scope()&&$('app').style.display!=='none'&&$('app').dataset.loading==='false'&&$('dataLoadError').hidden;}
 function notify(){if(!frame)return;try{frame.contentWindow.dispatchEvent(new Event('mwj-runtime-change'));}catch(e){}}
 function sync(){syncQueued=false;if(!wanted)return;var active=ready();document.body.classList.toggle('modern-active',active);if(!active){epoch++;notify();return;}if(lastScope!==scope()){lastScope=scope();epoch++;}if(!frame){frame=document.createElement('iframe');frame.id='modernFrame';frame.title='貓玩聚新版營運工作台';frame.src='modern-ui/index.html?v=7af8ffe07815'+location.hash;document.body.appendChild(frame);}notify();}
 function queue(){if(!syncQueued){syncQueued=true;queueMicrotask(sync);}}
 function check(stamp){if(!ready()||stamp!==scope()+'/'+epoch)throw new Error('資料或登入狀態已改變，請重新讀取後操作');}
 function findOrder(id){var o=orders.find(function(r){return r.id===id;});if(!o)throw new Error('找不到這筆訂單，請重新讀取');return o;}
 function openOriginal(tab){wanted=false;document.body.classList.remove('modern-active');var url=new URL(location.href);url.searchParams.delete('ui');history.replaceState(null,'',url);if(tab==='settings')openSettings();else if(tab==='notes')openQuickNotes();else{var finance=['financeOverview','financeAccounts','financeDaily','suppliers','procurement','cashLedger','platformMonths','afterSales'].includes(tab);setWorkspace(finance?'finance':'operations');switchTab(tab);}renderAll();ensureEntry();}
 function ensureEntry(){if($('modernEntry'))return;var a=document.createElement('a');a.id='modernEntry';a.className='btn sm ghost';a.textContent='新版介面';a.href='?ui=modern';document.querySelector('#topBar .top-right').prepend(a);}
 window.MwjModernHost=Object.freeze({
  theme:function(mode){if(!['light','dark'].includes(mode))return;document.documentElement.setAttribute('data-theme',mode==='light'?'light':'');try{localStorage.setItem('proxy-theme',mode==='light'?'light':'');}catch(e){}},
  snapshot:function(){if(!ready())throw new Error('正式資料尚未完整載入，請稍候或返回原版重新整理');var stamp=scope()+'/'+epoch;
   var data={stamp:stamp,storeName:(stores.find(function(s){return s.id===storeId;})||{}).name||'貓玩聚',orders:orders.map(function(o){var p=orderProfit(o);return Object.assign({},o,{liveMetrics:{sale:p.rev,cost:p.cost,fee:p.fee,commission:p.comm,profit:p.profit}});}),products:products,customers:customers,serviceAccounts:serviceAccounts.map(function(a){return Object.assign({},a,{liveSeats:getSeatStatus(a.id)});})};
   check(stamp);return JSON.parse(JSON.stringify(data));
  },
  refresh:async function(){if(!userId)throw new Error('請先登入');await loadAll();if(!ready())throw new Error('正式資料讀取失敗，請返回原版重試');},
  action:function(action,id,stamp){check(stamp);if(action==='new-order'){openOrderModal(null);return;}if(action==='edit-order'){openOrderModal(findOrder(id));return;}if(action==='renew-order'){renewOrder(findOrder(id).id);return;}if(action==='edit-group'){var a=getSvcAccount(id);if(!a)throw new Error('找不到共用帳號');openSvcAccountModal(a);return;}if(action==='new-group'){openSvcAccountModal(null);return;}if(action==='original'){openOriginal('orders');return;}var tabs={products:'products',customers:'customers',agents:'agents',ads:'ads',accounts:'financeAccounts',finance:'financeOverview',daily:'financeDaily',suppliers:'suppliers',procurement:'procurement',cash:'cashLedger',platforms:'platformMonths',aftersales:'afterSales',settings:'settings',notes:'notes',seats:'subs'};if(Object.prototype.hasOwnProperty.call(tabs,action)){openOriginal(tabs[action]);return;}throw new Error('這個操作尚未接入，請返回原版操作');}
 });
 var originalLoad=loadAll;loadAll=async function(){var stamp=scope();loadedScope=null;epoch++;notify();queue();try{return await originalLoad.apply(this,arguments);}finally{if(stamp===scope()&&$('app').dataset.loading==='false'&&$('dataLoadError').hidden)loadedScope=stamp;queue();}};
 var originalRender=renderAll;renderAll=function(){var value=originalRender.apply(this,arguments);epoch++;queue();return value;};
 var originalLogout=doLogout;doLogout=function(){loadedScope=null;epoch++;notify();document.body.classList.remove('modern-active');return originalLogout.apply(this,arguments);};
 new MutationObserver(queue).observe($('app'),{attributes:true,attributeFilter:['style','data-loading']});
 new MutationObserver(queue).observe($('dataLoadError'),{attributes:true,attributeFilter:['hidden']});
 if($('app').dataset.loading==='false'&&userId)loadedScope=scope();
 ensureEntry();queue();
})();
