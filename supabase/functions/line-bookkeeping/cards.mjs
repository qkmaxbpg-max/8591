import {money, taipeiDate} from './core.mjs';

const palette = {
  surface: '#171A25', inset: '#202539', text: '#F4F6FF', muted: '#B4BDD3',
  border: '#323A50', blue: '#A7B7FF', green: '#56E3A5', amber: '#FFD185', red: '#FF9CA2',
};
const frontend = 'https://qkmaxbpg-max.github.io/8591/';
const text = (value, options = {}) => ({type:'text', text:String(value ?? '—') || '—', wrap:true, size:'sm', color:palette.text, ...options});
const box = (contents, options = {}) => ({type:'box', layout:'vertical', contents, ...options});
const note = value => text(value, {size:'xs', color:palette.muted});
const divider = () => ({type:'separator', color:palette.border});
const row = (label, value) => box([
  text(label, {color:palette.muted, flex:2}),
  text(value, {align:'end', flex:3}),
], {layout:'horizontal', spacing:'sm'});
const metricBox = (label, value, color) => box([
  note(label), text(value, {size:'xxl', weight:'bold', color}),
], {backgroundColor:palette.inset, cornerRadius:'12px', paddingAll:'12px', spacing:'xs'});
const amount = (label, value, color) => metricBox(label, money(value), color);
const button = (action, color, style = 'primary') => ({type:'button', action, color, style, height:'sm'});
const openLedger = () => button({type:'uri', label:'開啟帳本', uri:frontend}, palette.blue, 'link');
const messageAction = (label, command) => ({type:'message', label, text:command});

export function withQuickActions(message, firstAction) {
  const actions = [
    messageAction('📊 營運總覽','查 營運總覽'),
    messageAction('💰 帳戶餘額','查 帳戶餘額'),
    messageAction('🧾 最近10筆','查 最近10筆'),
    messageAction('📖 記帳教學','記帳教學'),
  ];
  if (firstAction) actions.push(firstAction);
  return {...message,quickReply:{items:actions.map(action=>({type:'action',action}))}};
}

const templates = new Map([
  ['YT 個人年','YT 個人版 一年'], ['Nitro','Nitro'], ['Spotify','Spotify'],
  ['Netflix','Netflix'], ['美圖','美圖'],
]);

export function quickBookkeepingCard(name) {
  if (!name) return withQuickActions(card('快速記帳',palette.blue,[note('選一個常用範本')],
    [...templates.keys()].map(label=>button(messageAction(label,`範本 ${label}`),palette.blue,'link'))));
  const product=templates.get(name);
  if (!product) return withQuickActions(noticeCard('找不到範本','請從快速記帳選一個範本。'));
  const sample=`新\n[客戶暱稱]\n${product}\n$[成交金額]\n[收款途徑]`;
  return withQuickActions(card(name,palette.blue,[
    box([text(sample)],{backgroundColor:palette.inset,cornerRadius:'12px',paddingAll:'12px'}),
    note('複製後替換括號欄位。收款可填國泰、中信、LINE Pay、蝦皮或 8591。商品有多個方案時，補上版本或期間。'),
  ]),{type:'clipboard',label:'複製範本',clipboardText:sample});
}

function card(title, accent, contents, actions = []) {
  return {
    type:'flex', altText:`貓玩聚記帳｜${title}`,
    contents:{
      type:'bubble', size:'kilo',
      header:box([
        text('貓玩聚記帳', {color:palette.muted, size:'xs'}),
        text(title, {color:accent, size:'lg', weight:'bold'}),
      ], {backgroundColor:palette.inset, paddingAll:'16px', spacing:'xs'}),
      body:box(contents, {backgroundColor:palette.surface, paddingAll:'16px', spacing:'md'}),
      ...(actions.length ? {footer:box(actions, {backgroundColor:palette.surface, paddingAll:'12px', spacing:'sm'})} : {}),
    },
  };
}

export function draftCard(draft, id) {
  const preview = !id;
  const direct = draft.channel === '個人';
  const quantity = draft.qty ?? 1;
  const totalSale = draft.sale * quantity;
  const totalCost = draft.cost == null ? null : draft.cost * quantity;
  const platformFee = Math.round(totalSale * draft.fee / 100) * 100;
  const profit = totalCost == null ? null : totalSale - totalCost - platformFee;
  const details = [
    text(draft.plan, {weight:'bold', size:'md'}),
    ...(draft.temporary?[note('臨時商品 · 只記在這筆訂單')]:[]),
    amount('成交總額', totalSale, palette.blue),
    row('客戶', `${draft.customer_name}${draft.customer_id ? '' : '（新客）'}`),
    row('管道', draft.source),
    row('數量', `${quantity} 件`),
    row('單件售價', money(draft.sale)),
    row('單件成本', draft.cost == null ? '待補' : money(draft.cost)),
    row('成本合計', totalCost == null ? '待補' : money(totalCost)),
    row('平台手續費', money(platformFee)),
    profit == null ? row('本單預估獲利','待確認（成本待補）') : amount('本單預估獲利', profit, profit < 0 ? palette.red : palette.green),
    divider(),
    row('下單', draft.order_date),
    row('開通', draft.start_date),
    row('到期', draft.expiry_date),
    divider(),
    direct ? row('收款帳戶', draft.bank_name || '帳戶待設定') : row('收款平台', draft.channel),
  ];
  if (direct && draft.bank_name) details.push(row('收款日', draft.receipt_date));
  if (draft.supplier_name && draft.cost == null) details.push(row('待付採購',`${draft.supplier_name} · 成本補齊後建立`));
  if (draft.supplier_name && draft.cost > 0) details.push(row('待付採購', `${draft.supplier_name} ${money(totalCost)}`));
  if (draft.note_tags?.length) details.push(row('備註',draft.note_tags.join(' ')));
  if (draft.account_info) {
    const account=draft.account_info;
    const masked=account.includes('@')?account.replace(/^(.).*?@/, '$1•••@'):`${account.slice(0,4)}••••${account.slice(-2)}`;
    details.push(row('開通帳號',masked));
  }
  if (preview) {
    details.push(note('試單沒有寫入帳本。'), ...(draft.blockers || []).map(value => text(value, {color:palette.amber, size:'xs'})));
    return card('試單預覽', palette.blue, details);
  }
  details.push(note('已收款、已出貨。確認後才會寫入帳本。'));
  const suffix=draft.edit_rev?`:${draft.edit_rev}`:'';
  const postback = (label, action, value='') => ({type:'postback', label, data:`${action}:${id}${suffix}${value?`:${value}`:''}`, displayText:label});
  return card('訂單待確認', palette.amber, details, [
    button(postback('確認入帳', 'confirm'), '#246649'),
    ...(suffix?[box([button(postback('改成本','edit','cost'),palette.blue,'link'),button(postback('改數量','edit','qty'),palette.blue,'link')],{layout:'horizontal'})]:[]),
    button(postback('取消', 'cancel'), palette.muted, 'link'),
  ]);
}

export function completeDraftCard(draft,id){
  const {input,question,choices=[],edit_rev}=draft;
  const details=[text(question)];
  if(input.customer)details.push(row('客戶',input.customer));
  if(input.product)details.push(row('商品',input.product));
  if(input.sale>0&&!(input.sale_choices?.length>1))details.push(row('單件售價',money(input.sale)));
  if(input.bank||input.source)details.push(row('收款',input.bank||input.source));
  if(!choices.length||!['source','bank'].includes(draft.field))details.push(note('長按這張卡片選「回覆」，填這一項即可。'));
  const actions=choices.map(({label},index)=>button({type:'postback',label:Array.from(label).slice(0,40).join(''),data:`choose:${id}:${edit_rev}:${index}`},palette.blue,'link'));
  actions.push(button({type:'postback',label:'取消',data:`cancel:${id}:${edit_rev}`},palette.muted,'link'));
  return card('補充訂單資料',palette.amber,details,actions);
}

export function resultCard(result) {
  if (result.state === 'stale_card') return noticeCard('這張卡片已更新或過期','請用最新一張草稿卡繼續。');
  if (result.state === 'confirmed') return card('✓ 已入帳', palette.green, [
    note('訂單編號'), text(result.order_number, {size:'md', weight:'bold'}),
  ], [openLedger()]);
  if (result.state === 'stale') return noticeCard('請重新確認', '商品、客戶或財務設定已變更。這筆尚未入帳，請重新貼一次訂單。');
  return noticeCard('訂單未入帳', '這張確認卡已取消或過期。');
}

export function noticeCard(title, message, showLedger = false) {
  return card(title, palette.amber, [text(message)], showLedger ? [openLedger()] : []);
}

export function helpCard() {
  const day=taipeiDate().replaceAll('-','/');
  const example=[
    '新','[客戶暱稱]','商品 美圖 SVIP 一個月','售價$290','成本$200','數量1',
    '帳號：name@example.com',`下單 ${day}`,`開通 ${day}`,`收款日 ${day}`,
    '管道 IG','入帳 國泰','廠商 淘寶','#IG',
  ].join('\n');
  const blank='新\n客戶：\n商品：\n售價：\n成本：\n數量：\n帳號：\n下單：\n開通：\n收款日：\n管道：\n入帳：\n廠商：\n#';
  return card('記帳教學', palette.blue, [
    note('完整填寫示範'),
    box([text(example)], {backgroundColor:palette.inset, cornerRadius:'12px', paddingAll:'12px'}),
    divider(),
    note('單獨一行日期為下單日。開通日留空時會沿用下單日。'),
    note('日期支援 2026/1/1、2026/01/01、115/1/1、115/01/01；民國年自動轉西元，月日不用補零。'),
    note('售價、成本填單件金額。帳號可填手機或 Email。廠商請填方案的預設貨源。'),
    note('入帳可填國泰、中信或 LINE Pay。蝦皮或 8591 單請填對應管道，入帳留空。'),
    note('第一行用「試單」可先預覽。用「新」送出後，按確認入帳才會儲存。'),
    divider(),
    note('空白範本 · 可選欄位留空即可'),
    box([text(blank)], {backgroundColor:palette.inset, cornerRadius:'12px', paddingAll:'12px'}),
    divider(),note('轉帳／廠商往來'),
    note('只要輸入「轉帳」，依序點選轉出帳戶、轉入帳戶或廠商。轉給廠商時，再選付貨款或儲值。'),
    note('選好後，長按金額提示卡選「回覆」，輸入金額。最後按確認入帳，不會實際操作銀行轉帳。'),
  ], [button({type:'clipboard',label:'複製空白範本',clipboardText:blank},palette.blue,'link')]);
}

export function customerCard(customer, orders) {
  const entries = orders.flatMap(order => [
    divider(), text([order.platform, order.version].filter(Boolean).join(' '), {weight:'bold'}),
    note(`${order.order_date} · ${order.status}${order.expiry_date ? ` · 到期 ${order.expiry_date}` : ''}`),
  ]);
  return card('客戶最近訂單', palette.blue, [text(customer.name, {weight:'bold', size:'lg'}), ...(entries.length ? entries : [note('沒有訂單')])], [openLedger()]);
}

export function receiptsCard(period, direct, platform) {
  return card('本月已登記實收', palette.green, [
    note(period), amount('實收合計', direct + platform, palette.green),
    row('客戶直收', money(direct)), row('平台撥款', money(platform)),
    note('未撥款不列為實收。金額以帳本已登記的收款為準。'),
  ], [openLedger()]);
}

export function dailySummaryCard(summary, live = false) {
  const profit=summary.day_order_profit;
  return card(live?'今日營運':'每日記帳摘要', palette.green, [
    note(summary.day),
    amount('當日營業額',summary.day_sales,palette.blue),
    metricBox('訂單利潤',profit==null?'待載入':money(profit),palette.green),
    metricBox('完成單數',`${summary.day_orders} 筆`,palette.text),
    ...(summary.day_pending_cost?[note(`${summary.day_pending_cost} 筆成本待補，暫未計入利潤。`)]:[]),
  ], [
    button(messageAction('本月總覽','查 本月總覽'),palette.blue,'link'),
    box([button(messageAction('帳戶餘額','查 帳戶餘額'),palette.blue,'link'),
      button(messageAction('收款明細','查 本月收款'),palette.blue,'link')],{layout:'horizontal'}),
  ]);
}

export function overviewDetailsCard(summary) {
  return card('本月總覽',palette.green,[
    note(summary.start+' ～ '+summary.day),
    amount('當月營業額',summary.month_sales,palette.blue),
    amount('當月成本',summary.month_cost,palette.text),
    amount('訂單利潤',summary.month_order_profit,palette.green),
    metricBox('完成筆數',summary.month_orders+' 筆',palette.text),
    ...(summary.month_pending_cost?[note(`${summary.month_pending_cost} 筆成本待補，暫未計入成本及利潤合計。`)]:[]),
  ],[
    box([button(messageAction('帳戶餘額','查 帳戶餘額'),palette.blue,'link'),
      button(messageAction('收款明細','查 本月收款'),palette.blue,'link')],{layout:'horizontal'}),
  ]);
}

export function recentOrdersCard(orders) {
  const entries=orders.flatMap((order,index)=>[
    ...(index?[divider()]:[]),
    row([order.platform,order.version].filter(Boolean).join(' '),money(Math.round((order.qty??1)*Number(order.unit_price)*100))),
    note(`${order.order_date} · ${order.channel||'個人'} · ${order.status}`),
  ]);
  return card('最近 10 筆訂單',palette.blue,entries.length?entries:[note('目前沒有可顯示的訂單')],[openLedger()]);
}

export function bankBalancesCard(balances,suppliers=[],platforms=[]) {
  const configured=balances.filter(account=>account.balance!==null);
  const panel=contents=>box(contents,{backgroundColor:palette.inset,cornerRadius:'12px',paddingAll:'14px',spacing:'sm'});
  const heading=(title,caption)=>box([text(title,{weight:'bold',size:'md'}),note(caption)],{spacing:'xs'});
  const balanceRow=(label,value,color=palette.text)=>box([
    text(label,{color:palette.muted,flex:3}),
    text(value,{weight:'bold',size:'lg',color,align:'end',flex:3}),
  ],{layout:'horizontal',spacing:'md',alignItems:'center'});
  const entry=(name,value,color,caption)=>panel([
    balanceRow(name,value,color),...(caption?[note(caption)]:[]),
  ]);
  const details=[heading('銀行帳戶','帳本登記餘額・尚未與銀行實際餘額對帳')];
  if(configured.length)details.push(entry('銀行合計',money(configured.reduce((total,account)=>total+account.balance,0)),palette.green,configured.length<balances.length?'僅合計已設定期初的帳戶':null));
  details.push(...balances.map(a=>entry(a.name,a.balance===null?'期初待設定':money(a.balance),a.balance===null?palette.muted:a.balance<0?palette.red:palette.green)));
  if(!balances.length)details.push(note('尚未設定銀行帳戶。'));
  if(platforms.length){
    details.push(divider(),heading('平台款項','與銀行分開顯示・估算款項尚待核對'));
    for(const p of platforms)details.push(panel([
      balanceRow(p.name,p.balance===null?'待設定':money(p.balance),p.balance<0?palette.red:palette.blue),
      note(`${p.estimated?'待撥款估算':'已登記餘額'} · ${p.mode}`),note(p.basis),
    ]));
  }
  if(suppliers.length){
    details.push(divider(),heading('廠商往來','預存款＝還可拿貨的錢・欠款＝還要付的錢'));
    const supplierPanel=(name,advance,due)=>panel([
      text(name,{weight:'bold'}),
      box([
        box([note('預存款'),text(money(advance),{size:'lg',weight:'bold',color:palette.blue})],{flex:1,spacing:'xs'}),
        box([text('未付貨款',{size:'xs',color:palette.muted,align:'end'}),text(money(due),{size:'lg',weight:'bold',color:due>0?palette.amber:palette.muted,align:'end'})],{flex:1,spacing:'xs'}),
      ],{layout:'horizontal',spacing:'md'}),
    ]);
    details.push(supplierPanel('廠商合計',suppliers.reduce((n,s)=>n+s.advance,0),suppliers.reduce((n,s)=>n+s.due,0)));
    details.push(...suppliers.map(s=>supplierPanel(s.name,s.advance,s.due)));
  }
  details.push(divider(),note('銀行、平台、廠商分開計算。期初、收支、撥款與退款尚未核對完整時，登記餘額可能與實際不同。'));
  const message=card('帳戶餘額',palette.green,details,[button(messageAction('轉帳','轉帳'),palette.blue,'link'),openLedger()]);
  message.contents.size='mega';
  return message;
}

export function movementCard(result){
  if(!result||['stale_card','expired','cancelled','invalid'].includes(result.state))return noticeCard('資金移轉',result?.message||({stale_card:'這張卡已更新，請操作最新卡片。',expired:'這張卡已過期，請重新輸入。',cancelled:'已取消，沒有更動帳本。'}[result?.state])||'找不到這張卡，請重新輸入。');
  const d=result.draft,id=result.id;
  if(d.field)return card('補充轉帳資料',palette.amber,[text(d.question),...(d.field==='amount'?[note('金額填數字即可，例如 1000。')]:[])],[
    ...(d.choices||[]).map((choice,i)=>button({type:'postback',label:choice.label,data:`moneychoose:${id}:${d.edit_rev}:${i}`},palette.blue,'link')),
    button({type:'postback',label:'取消',data:`moneycancel:${id}:${d.edit_rev}`},palette.muted,'link'),
  ]);
  const done=result.state==='confirmed',kind=d.input.kind;
  return card(done?'已登記資金移轉':'資金移轉待確認',done?palette.green:palette.amber,[
    text({transfer:'帳戶轉帳',settlement:'支付廠商貨款',advance:'廠商儲值'}[kind],{weight:'bold'}),amount('金額',d.input.amount,palette.blue),row('日期',d.input.date),row('轉出',d.from_name),row(kind==='transfer'?'轉入':'廠商',d.to_name),
    row('轉出帳戶餘額',`${money(d.bank_before)} → ${money(d.bank_after)}`),
    ...(kind==='transfer'?[row('轉入帳戶餘額',`${money(d.destination_before)} → ${money(d.destination_after)}`)]:[row('廠商預存款',`${money(d.advance_before)} → ${money(d.advance_after)}`),row('未付貨款',`${money(d.due_before)} → ${money(d.due_after)}`)]),
    note(done?'已寫入帳本；不重複計算訂單成本。':'只登記已完成的轉帳，確認後寫入帳本，不會實際從銀行轉錢。'),
    ...(kind==='settlement'?[note('依叫貨日期先後抵付未付貨款。')]:[]),
  ],done?[button(messageAction('看帳戶與廠商餘額','查 帳戶餘額'),palette.blue,'link')]:[
    button({type:'postback',label:'確認入帳',data:`moneyconfirm:${id}:${d.edit_rev}`},'#25694F'),
    button({type:'postback',label:'取消',data:`moneycancel:${id}:${d.edit_rev}`},palette.muted,'link'),
  ]);
}

export function profitCard(period, report) {
  const details = [
    note(period), amount('經營淨利', report.net, report.net < 0 ? palette.red : palette.green),
    row('營收', money(report.revenue)), row('商品成本', money(report.cost)),
    row('手續費與抽成', money(report.fee + report.commission)), row('費用', money(report.expense)), row('補償', money(report.compensation)),
  ];
  if (report.warnings.length) details.push(note(`有 ${report.warnings.length} 項待確認，請到後台看明細。`));
  return card('本月經營試算', palette.blue, details, [openLedger()]);
}
