import {InputError,orderMoney} from './core.mjs';
import {financeAccountBalance,orderProfitForLine} from './shared-rules.mjs';

const norm=s=>String(s||'').normalize('NFKC').replace(/[\s：:]/gu,'').toLowerCase();
export function platformBalances(finance,orders,day,shopFee=.15){
  const opening=finance.settings?.find(s=>s.id==='accounting')?.start_date;
  return ['蝦皮','8591'].map(name=>{
    const latest=(finance.platformMonths||[]).filter(m=>m.platform===name&&m.month<=day.slice(0,7)).sort((a,b)=>b.month.localeCompare(a.month))[0];
    const rows=orders.filter(o=>(o.channel||'8591')===name&&o.status==='已完成'&&o.order_date<=day&&opening&&o.order_date>=opening&&(!latest||o.order_date.slice(0,7)>latest.month));
    const net=rows.reduce((sum,o)=>{const p=orderProfitForLine(o,shopFee);return sum+Math.round(p.rev*100)-Math.round(p.fee)*100;},0);
    return {name,balance:opening||latest?(latest?.closing||0)+net:null,estimated:!latest||latest.month<day.slice(0,7),
      basis:latest?`${latest.month.replace('-','/')} 已登記期末${rows.length?'＋後續訂單扣手續費':''}`:'已完成訂單扣手續費；未含平台期初與未登記撥款',
      mode:name==='蝦皮'?'自動撥款至國泰':'手動提領'};
  });
}
export function supplierBalances(finance,day){
  return finance.suppliers.filter(s=>s.active!==false).map(s=>{
    const purchases=finance.purchases.filter(p=>p.supplier_id===s.id&&p.date<=day);
    const pools=[...finance.payments.filter(p=>p.kind==='advance'),...(finance.supplierCredits||[])].filter(p=>p.supplier_id===s.id&&p.date<=day);
    const used=id=>finance.allocations.filter(a=>a.payment_id===id).reduce((n,a)=>n+a.amount,0);
    const due=p=>p.amount-finance.allocations.filter(a=>a.purchase_id===p.id).reduce((n,a)=>n+a.amount,0);
    return {id:s.id,name:s.name,due:purchases.reduce((n,p)=>n+due(p),0),advance:pools.reduce((n,p)=>n+p.amount-used(p.id),0)};
  });
}
export function parseMovement(raw,day){
  const lines=raw.normalize('NFKC').trim().split(/\r?\n/u).map(s=>s.trim()).filter(Boolean);
  const match=lines[0].match(/^(轉帳|付貨款|付廠商款|廠商儲值|儲值)\s*(.*)$/u);
  if(!match)return null;
  if(lines.length>3)throw new InputError('轉帳請分三行：用途與金額、轉出帳戶、轉入帳戶或廠商。');
  return {kind:match[1]==='轉帳'?'transfer':match[1].includes('付')?'settlement':'advance',
    amount:match[2]?positiveMoney(match[2]):null,date:day,from_hint:lines[1]||null,to_hint:lines[2]||null};
}
export function positiveMoney(raw){
  const value=orderMoney(raw.replace(/^(?:金額|轉帳|付貨款|儲值)[\s:：]*/u,''));
  if(value<=0)throw new InputError('金額須大於零。');return value;
}
function resolveHint(hint,rows){
  const key=norm(hint);if(!key)return null;
  const alias={'國泰':'國泰代儲收款帳','胡桃':'胡桃代購','中信':'中信','linepay':'LINE Pay'}[key];
  const exact=rows.filter(r=>norm(r.name)===norm(alias||hint));
  return exact.length===1?exact[0]:null;
}
export function prepareMovement(input,finance,revision,day,edit_rev=1){
  const next={...input};
  const banks=finance.accounts.filter(a=>a.kind==='bank'&&a.opening_date<=day&&Number.isSafeInteger(a.opening_amount));
  const suppliers=supplierBalances(finance,day);
  const result={input:next,edit_rev,finance_revision:revision};
  const ask=(field,question,choices=[])=>({...result,field,question,choices:choices.map(r=>({label:r.name,value:r.id}))});
  if(next.date!==day)throw new InputError('這張轉帳卡已跨日，請重新輸入。');
  if(!['transfer','settlement','advance'].includes(next.kind))throw new InputError('請選轉帳、付貨款或廠商儲值。');
  if(next.amount!==null&&(!Number.isSafeInteger(next.amount)||next.amount<=0||next.amount>9999999999))throw new InputError('金額超出可用範圍。');
  if(!next.from_id&&next.from_hint)next.from_id=resolveHint(next.from_hint,banks)?.id;
  const from=banks.find(b=>b.id===next.from_id);
  if(!from){
    if(!banks.length)throw new InputError('請先在帳本設定銀行帳戶與期初餘額。');
    return ask('from_id',next.from_hint?`找不到轉出帳戶「${next.from_hint}」，請點選。`:'請選轉出帳戶。',banks);
  }
  const targets=next.kind==='transfer'?[...banks.filter(b=>b.id!==from.id),...suppliers]:suppliers;
  if(!next.to_id&&next.to_hint)next.to_id=resolveHint(next.to_hint,targets)?.id;
  const to=targets.find(t=>t.id===next.to_id);
  if(!to){if(!targets.length)throw new InputError('沒有可用的轉入帳戶或廠商。');return ask('to_id',next.to_hint?`找不到轉入對象「${next.to_hint}」，請點選。`:'請選轉入帳戶或廠商。',targets);}
  if(next.kind==='transfer'&&suppliers.some(s=>s.id===to.id))return ask('kind','這筆轉給廠商的錢，要用來付欠款，還是儲值？',[{id:'settlement',name:'付貨款（減少欠款）'},{id:'advance',name:'廠商儲值（增加預存款）'}]);
  if(next.amount===null)return ask('amount',`轉出：${from.name}\n轉入：${to.name}\n請長按這張卡片選「回覆」，輸入金額，例如 1000。`);
  const before=financeAccountBalance(finance,from.id,day);
  if(before===null||before<next.amount)throw new InputError('轉出帳戶登記餘額不足，請先核對帳本。');
  if(next.kind==='settlement'&&next.amount>to.due)throw new InputError(`付款超過這位廠商的未付貨款（NT$${to.due/100}）。若要預存，請改用「儲值」。`);
  return {...result,from_name:from.name,to_name:to.name,bank_before:before,bank_after:before-next.amount,
    ...(next.kind==='transfer'?{destination_before:financeAccountBalance(finance,to.id,day),destination_after:financeAccountBalance(finance,to.id,day)+next.amount}:
      {due_before:to.due,due_after:to.due-(next.kind==='settlement'?next.amount:0),advance_before:to.advance,advance_after:to.advance+(next.kind==='advance'?next.amount:0)})};
}
