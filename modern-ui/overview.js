'use strict';
let overviewPeriod='month',overviewChartMetric='sales';
function overviewData(){
  const day=today(),periodRows=rows.filter(r=>overviewPeriod==='today'?r.date===day:r.date.startsWith(day.slice(0,7))),completed=periodRows.filter(r=>r.status==='已完成');
  const known=completed.filter(r=>r.cost!==null),missing=completed.length-known.length;
  return{day,periodRows,completed,known,missing,sales:completed.reduce((n,r)=>n+metrics(r).sale,0),profit:known.reduce((n,r)=>n+metrics(r).profit,0)};
}
function overviewToOrders(kind){
  resetFilters();$('month').value='';if(kind==='processing')statusFilter='處理中';if(kind==='cost')onlyMissingCosts=true;
  if(kind==='refund')statusFilter='已退款';render();location.hash='orders';
}
function renderOverview(){
  const d=overviewData(),prefix=overviewPeriod==='today'?'今日':'本月';
  $('overviewDate').textContent=`${d.day.replaceAll('-','/')} · ${overviewPeriod==='today'?'當日':'本月'}已完成訂單`;
  $('overviewMonth').setAttribute('aria-pressed',String(overviewPeriod==='month'));$('overviewToday').setAttribute('aria-pressed',String(overviewPeriod==='today'));
  $('overviewMetrics').innerHTML=[
    [prefix+'營業額',money(d.sales),`${d.completed.length} 筆已完成訂單`,''],
    ['估算利潤',money(d.profit),d.missing?`${d.missing} 筆成本待補，暫未計入`:'已扣成本、平台手續費與出單人抽成',d.profit<0?'negative':'positive'],
    ['完成單數',`${d.completed.length} 筆`,`${d.periodRows.filter(r=>r.status==='處理中').length} 筆處理中`,''],
  ].map(([label,value,hint,color])=>`<div class="overview-metric"><h2>${label}</h2><strong class="${color}">${value}</strong><p>${hint}</p></div>`).join('');
  const groups=['8591','蝦皮','個人'].map(name=>{const list=d.completed.filter(r=>r.channel===name);return{name,count:list.length,total:list.reduce((n,r)=>n+metrics(r).sale,0)};});
  const max=Math.max(...groups.map(g=>g.total),1);
  $('overviewChannels').innerHTML=groups.map(g=>`<div class="channel-row"><span>${g.name}</span><svg class="channel-track" viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="5" fill="var(--sidebar)"/><rect width="${Math.round(g.total/max*100)}" height="5" fill="var(--accent)"/></svg><div><strong>${money(g.total)}</strong><small>${g.count} 筆</small></div></div>`).join('');
  const products=[...new Set(d.completed.map(r=>r.product))].map(name=>{const list=d.completed.filter(r=>r.product===name);return{name,count:list.length,amount:list.reduce((n,r)=>n+metrics(r).sale,0)};}).sort((a,b)=>b.amount-a.amount).slice(0,4);
  $('overviewProducts').innerHTML=products.length?products.map(p=>`<div class="product-performance"><div>${escapeHTML(p.name)}<span>${p.count} 筆訂單</span></div><strong>${money(p.amount)}</strong></div>`).join(''):'<p class="block-note">這個期間還沒有已完成訂單。</p>';
  const recent=d.periodRows.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.number.localeCompare(a.number)).slice(0,4);
  $('overviewRecent').innerHTML=recent.length?recent.map(r=>`<button class="recent-order-row" data-overview-order="${escapeHTML(r.id)}"><span>${escapeHTML(r.customer)}<small>${escapeHTML(r.date.slice(5).replace('-','/'))} · ${escapeHTML(r.channel)}</small></span><span>${escapeHTML(r.product)}<small>${escapeHTML(r.plan)}</small></span><span class="recent-money">${money(metrics(r).sale)}</span><span class="status ${{已完成:'complete',處理中:'processing',已退款:'refunded',已取消:'cancelled'}[r.status]||'processing'}">${escapeHTML(r.status)}</span></button>`).join(''):'<p class="block-note">還沒有訂單，可用「新增訂單」記下第一筆。</p>';
  const expiry=rows.filter(r=>r.status==='已完成').map(r=>({row:r,day:previewExpiry(r)})).filter(p=>p.day&&p.day>=d.day&&(Date.parse(p.day+'T00:00:00Z')-Date.parse(d.day+'T00:00:00Z'))/86400000<=7).sort((a,b)=>a.day.localeCompare(b.day));
  $('overviewExpiry').innerHTML=expiry.length?expiry.slice(0,6).map(p=>`<button class="expiry-order" data-overview-order="${escapeHTML(p.row.id)}"><span>${escapeHTML(p.row.customer)}<small>${escapeHTML(p.row.product)} · ${escapeHTML(p.row.plan)}</small></span><strong>${p.day.slice(5).replace('-','/')} 到期</strong></button>`).join(''):'<p class="expiry-empty">近 7 天沒有即將到期的訂閱。<br>依訂單開通日與方案期間試算。</p>';
  renderOverviewChart(d);
}
function previewExpiry(row){const match=row.plan.match(/(\d+)個月/);if(!match)return null;const start=row.startDate||row.date,date=new Date(start+'T00:00:00Z');if(!Number.isFinite(+date))return null;const day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+Number(match[1]));const end=new Date(date);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);date.setUTCDate(Math.min(day,end.getUTCDate()));return date.toISOString().slice(0,10);}
function renderOverviewChart(d){
  const days=[];const end=new Date(d.day+'T00:00:00Z');const length=overviewPeriod==='today'?1:Math.min(7,end.getUTCDate());
  for(let i=length-1;i>=0;i--){const date=new Date(end);date.setUTCDate(end.getUTCDate()-i);const day=date.toISOString().slice(0,10),list=rows.filter(r=>r.status==='已完成'&&r.date===day);days.push({day,sales:list.reduce((n,r)=>n+metrics(r).sale,0),profit:list.filter(r=>r.cost!==null).reduce((n,r)=>n+metrics(r).profit,0),missing:list.filter(r=>r.cost===null).length});}
  $('trendTitle').textContent=overviewPeriod==='today'?'今日成交':'每日成交走勢';$('trendCaption').textContent=overviewPeriod==='today'?'依已完成訂單統計':'最近 7 天 · 按下單日期統計';
  $('chartSales').setAttribute('aria-pressed',String(overviewChartMetric==='sales'));$('chartProfit').setAttribute('aria-pressed',String(overviewChartMetric==='profit'));
  const values=days.map(d=>d[overviewChartMetric]),high=Math.max(...values,1),low=Math.min(...values,0),range=high-low||1,W=550,H=180,left=45,right=12,top=15,bottom=32;
  const y=n=>top+(high-n)/range*(H-top-bottom),x=i=>left+(days.length===1?(W-left-right)/2:i/(days.length-1)*(W-left-right));
  const color=overviewChartMetric==='sales'?'var(--accent)':'var(--positive)',label=overviewChartMetric==='sales'?'營業額':'估算利潤';
  const ticks=[low,(high+low)/2,high];
  const grid=ticks.map(n=>`<line x1="${left}" y1="${y(n)}" x2="${W-right}" y2="${y(n)}" stroke="var(--line)"/><text x="${left-8}" y="${y(n)+4}" text-anchor="end" fill="var(--muted)" font-size="10">${Math.round(n).toLocaleString('zh-TW')}</text>`).join('');
  const path=days.map((d,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(d[overviewChartMetric]).toFixed(1)}`).join(' ');
  const dates=days.map((d,i)=>`<text x="${x(i)}" y="${H-8}" text-anchor="middle" fill="var(--muted)" font-size="10">${d.day.slice(5).replace('-','/')}</text>`).join('');
  const dots=days.map((d,i)=>`<circle cx="${x(i)}" cy="${y(d[overviewChartMetric])}" r="3" fill="${color}"><title>${d.day} ${label} ${money(d[overviewChartMetric])}${d.missing?'（有成本待補）':''}</title></circle>`).join('');
  $('overviewChart').innerHTML=`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}趨勢，詳細金額見下方每日數字">${grid}${days.length>1?`<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`:''}${dots}${dates}</svg>`;
  $('overviewDailyTable').innerHTML=`<table><caption class="sr-only">每日成交與已知成本訂單的估算利潤</caption><thead><tr><th>日期</th><th class="number">營業額</th><th class="number">估算利潤</th></tr></thead><tbody>${days.map(d=>`<tr><td>${d.day.slice(5).replace('-','/')}</td><td class="number">${money(d.sales)}</td><td class="number">${money(d.profit)}${d.missing?' *':''}</td></tr>`).join('')}</tbody></table>${days.some(d=>d.missing)?'<p>* 尚有成本待補訂單，未計入估算利潤。</p>':''}`;
}
function initOverview(){
  $('overviewNew').addEventListener('click',()=>openOrder());
  for(const [id,period]of[['overviewMonth','month'],['overviewToday','today']])$(id).addEventListener('click',()=>{overviewPeriod=period;renderOverview();});
  for(const [id,metric]of[['chartSales','sales'],['chartProfit','profit']])$(id).addEventListener('click',()=>{overviewChartMetric=metric;renderOverviewChart(overviewData());});
  $('overviewRecent').addEventListener('click',e=>{const item=e.target.closest('[data-overview-order]');if(item)openOrder(item.dataset.overviewOrder);});
  $('overviewExpiry').addEventListener('click',e=>{const item=e.target.closest('[data-overview-order]');if(item)openOrder(item.dataset.overviewOrder);});
  $('overviewAllOrders').addEventListener('click',()=>{resetFilters();location.hash='orders';});
}
