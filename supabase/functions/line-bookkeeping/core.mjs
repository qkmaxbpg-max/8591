import { productExpiryDate } from './shared-rules.mjs';

const normalize = s => String(s ?? '').normalize('NFKC').trim();
const key = s => normalize(s).toLowerCase().replace(/\s+/g, '');
const bankShortcuts = new Map([['國泰','國泰代儲收款帳'],['中信','中信'],['linepay','LINE Pay']]);
const emailLine = /^(?:(?:email|e-mail|信箱|電子郵件|帳號(?:資料)?)(?:\s*[:：]\s*|\s+))?([a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/i;
const mobileLine = /^(?:(手機(?:號碼)?|電話|帳號(?:資料)?)(?:\s*[:：]\s*|\s+))?((?:09|\+886[ -]?9)(?:[ -]?\d){8})$/u;
export const taipeiDate = (date = new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const money = cents => `NT$${(cents/100).toLocaleString('en-US',{maximumFractionDigits:2})}`;
const date = s => {
  s=normalize(s).replaceAll('/','-');
  const match=s.match(/^(\d{3}|\d{4})-(\d{1,2})-(\d{1,2})$/);
  if(!match) throw new InputError('日期可填西元 2026/1/1 或民國 115/1/1，月日不用補零。');
  const year=Number(match[1])+(match[1].length===3?1911:0);
  if(Number(match[1])===0)throw new InputError('日期不正確。');
  s=`${String(year).padStart(4,'0')}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
  const d=new Date(s+'T00:00:00Z');
  if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s) throw new InputError('日期不正確。');
  return s;
};
function cents(s) {
  s=normalize(s).replace(/^(?:NT\$|\$)/i,'').replaceAll(',','').trim();
  if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(s)) throw new InputError('金額請填台幣數字，例如 $1480。');
  return Math.round(Number(s)*100);
}
export class InputError extends Error {
  constructor(message,field,choices){super(message);this.field=field;this.choices=choices;}
}
export function orderQuantity(value){
  if(!/^[1-9]\d{0,5}$/.test(String(value))&&String(value)!=='1000000')throw new InputError('數量請填 1 到 1,000,000 的整數。','qty');
  return Number(value);
}
export const orderMoney = cents;
export const help = '新\n小安\nNitro 一年 登入版\n$1480\n8591\n\n商品可用 YT、Nitro、B站等縮寫。365天、一年和12個月可互用。直接寫客戶暱稱，找不到時會標示新客，確認入帳才建立。第一行改「試單」可只預覽。管道也可寫蝦皮、官方LINE、LINE、IG、DC、個人。單獨一行日期為下單日，開通日預設同一天。不同時加「開通 YYYY/MM/DD」。個人直收可加「入帳 帳戶名稱」，成本待補可加「成本 實際金額」。查詢：查 本月損益、查 本月收款、查 客戶 暱稱。不要傳登入帳密。';

export function parseOrder(text, today, partial=false) {
  const emptyField=/^(?:客戶|商品|售價|成本|數量|帳號|下單|開通|收款日|管道|入帳|廠商)\s*:$|^#$/u;
  const lines=String(text).split(/\r?\n/).map((line,index)=>({value:normalize(line),raw:line.trim(),number:index+1})).filter(line=>line.value&&!emptyField.test(line.value));
  if(!['新','新訂單'].includes(lines.shift()?.value))throw new InputError('第一行請填「新」或「新訂單」。');
  if(lines.length>16)throw new InputError(`第 ${lines[16].number} 行超出訂單欄位上限。請保留最多 16 行訂單資料。`);
  const data={order_date:today, start_date:null, sale:null, cost:null, source:null, bank:null, customer:null, product:null, create_customer:null};
  const seen=new Set(); const put=(k,v)=>{
    if(partial&&k==='sale'&&seen.has(k)){data.sale_choices=[...new Set([...(data.sale_choices||[data.sale]),v])];return;}
    if(seen.has(k))throw new InputError('有欄位重複，請修正後重貼。');seen.add(k);data[k]=v;
  };
  for(const {value:l,raw,number} of lines){
    if(l.startsWith('#')){
      const note=raw.slice(1).trim();
      if(note)(data.note_tags??=[]).push('#'+note);
      continue;
    }
    const m=l.match(/^(新客|客戶|商品|開通|下單|收款日|管道|入帳|成本|售價|數量|廠商|貨源)(?:[ :：]+|(?<=成本|售價|數量|開通|下單|收款日)(?=NT\$|\$|\d))(.+)$/iu);
    const email=l.match(emailLine);
    const mobile=l.match(mobileLine);
    const mobileAccount=mobile&&(mobile[1]||data.customer)?mobile[2].replace(/[ -]/g,'').replace(/^\+886/,'0'):null;
    const label=m?.[1]||(/^(?:NT\$|\$)/i.test(l)?'售價':/^\d{3,4}[-/]\d/.test(l)?'下單日期':/^(?:手機(?:號碼)?|電話|帳號(?:資料)?|信箱|電子郵件|e-?mail)(?:[ :：]|$)/i.test(l)||email||mobileAccount?'帳號資料':'');
    try {
    if(m){const [,k,v]=m;
      if(['客戶','新客','商品'].includes(k))data.explicit_identity=true;
      if(k==='新客'||k==='客戶'){put('customer',v);data.create_customer=k==='新客'?true:l.startsWith('客戶:')?null:false;}
      else if(k==='商品')put('product',v);
      else if(k==='開通')put('start_date',date(v));
      else if(k==='下單')put('order_date',date(v));
      else if(k==='收款日')put('receipt_date',date(v));
      else if(k==='管道')put('source',v);
      else if(k==='入帳')put('bank',v);
      else if(k==='成本')put('cost',cents(v));
      else if(k==='廠商'||k==='貨源')put('supplier_hint',v);
      else if(k==='數量')put('qty',orderQuantity(v));
      else put('sale',cents(v));
    }else if(email||mobileAccount){
      const account=email?email[1]:mobileAccount;
      if(account.length>254)throw new InputError('帳號資料太長，請確認後再送出。');
      if(data.account_info&&data.account_info!==account)throw new InputError('偵測到兩個帳號，請只保留要開通的那一個。');
      data.account_info=account;
    }
    else if(/^(?:NT\$|\$)/i.test(l))put('sale',cents(l));
    else if(label==='下單日期')put('order_date',date(l));
    else if(label==='帳號資料')throw new InputError('請填台灣手機號碼或電子信箱。');
    else if(!data.customer)put('customer',l);
    else if(bankShortcuts.has(key(l)))put('bank',l);
    else if(sources.has(key(l))&&(data.product||!Object.hasOwn(aliases,key(l))))put('source',l);
    else if(!data.product)put('product',l);
    else throw new InputError('無法判斷用途。請補欄位名稱，例如「成本 200」或「廠商 胡桃」。');
    } catch(error) {
      if(!(error instanceof InputError))throw error;
      throw new InputError(`第 ${number} 行${label?`（${label}）`:''}：${error.message}`,error.field,error.choices);
    }
  }
  const missing=[];
  if(!data.customer||data.customer==='[客戶暱稱]')missing.push('客戶暱稱');
  if(!data.product)missing.push('商品方案');
  if(data.sale===null||data.sale<=0)missing.push('大於 0 的成交價');
  if(missing.length&&!partial)throw new InputError(`請補上${missing.join('、')}。`);
  if(data.customer?.length>80||data.product?.length>150||data.bank?.length>80)throw new InputError('名稱太長。');
  data.start_date??=data.order_date;data.receipt_date??=data.order_date;
  if([data.order_date,data.start_date,data.receipt_date].some(d=>d>today))throw new InputError('這個流程只收已出貨、已收款的訂單，日期不能晚於今天。');
  return data;
}

const aliases = {
  yt:'youtubepremium', youtube:'youtubepremium', ytp:'youtubepremium',
  nitro:'discordnitro', dcnitro:'discordnitro', dc:'discordnitro',
  dc伺服器加成:'discord伺服器加成', dc加成:'discord伺服器加成',
  chatgpt:'gpt', spotify:'spotifypremium', nf:'netflix',
  迪士尼:'disney+', 迪士尼加:'disney+', '迪士尼+':'disney+', disney:'disney+',
  nba:'nbaleaguepass', nbapass:'nbaleaguepass', mlb:'mlbtv', f1:'f1tv',
  b站:'bilibili',
  wetv台版:'wetv', nord:'nordvpn', surfshark:'surfsharkvpn',
  鯊魚vpn:'surfsharkvpn', 冰山vpn:'nordvpn',
  iqiyi:'愛奇藝', 酷狗:'酷狗音樂', 美圖:'美圖秀秀', 美顏:'美顏相機',
};
const daysToMonths = new Map([[30,1],[60,2],[90,3],[120,4],[150,5],[180,6],[210,7],[240,8],[270,9],[300,10],[330,11],[360,12],[365,12]]);
const chineseDigits = '零一二三四五六七八九';

function planKey(value) {
  return key(value)
    .replace(/[・·/／,，]/g,'')
    .replace(/胡桃代購/g,'胡桃')
    .replace(/(個人|家庭)版/g,'$1')
    .replace(/(?<![\d一二兩三四五六七八九十半])年$/,'一年')
    .replace(/半年/g,'6月')
    .replace(/(\d+|[一二兩三四五六七八九十]+)(個月|個禮拜|星期|週|周|年|月|天|日|months?|mo|days?|d|weeks?|w|years?|yr|y)/g, (_, number, unit) => {
      const normalized = number.replaceAll('兩','二');
      const [tens, ones] = normalized.split('十');
      const count = /^\d+$/.test(number) ? Number(number) :
        ones === undefined ? chineseDigits.indexOf(tens) :
        (tens ? chineseDigits.indexOf(tens) : 1) * 10 + (ones ? chineseDigits.indexOf(ones) : 0);
      if (count < 1 || !Number.isSafeInteger(count)) return _;
      if (/^(年|years?|yr|y)$/.test(unit)) return `${count * 12}月`;
      if (/^(個月|月|months?|mo)$/.test(unit)) return `${count}月`;
      const days = /^(個禮拜|星期|週|周|weeks?|w)$/.test(unit) ? count * 7 : count;
      return daysToMonths.has(days) ? `${daysToMonths.get(days)}月` : `${days}天`;
    })
    .replace(/免登入版?|免登版?/g,'免登')
    .replace(/登入版?|登錄版?/g,'登入')
    .replace(/贈禮版?|送禮版?/g,'贈禮');
}
export function resolveProduct(input, products) {
  const raw=key(input);
  const brands=[...new Set(products.map(p=>key(p.platform)))];
  const matches=[...brands.map(b=>[b,b]),...Object.entries(aliases).filter(([,b])=>brands.includes(b))].sort((a,b)=>b[0].length-a[0].length);
  const match=matches.find(([a])=>raw.startsWith(a));
  if(!match)throw new InputError('商品庫找不到這個品項。這筆是臨時單嗎？','product',[
    {value:'temporary',label:'是，開臨時單'},
    {value:'correct_product',label:'否，更正商品名稱'},
  ]);
  const tail=planKey(raw.slice(match[0].length));
  const group=products.filter(p=>key(p.platform)===match[1]);
  let candidates=group.filter(p=>{const v=planKey(p.version),d=planKey(p.duration);return !tail||tail===v||tail===d||tail===v+d||tail===d+v;});
  if(!candidates.length)candidates=group.filter(p=>{const v=planKey(String(p.version||'').split('・')[0]),d=planKey(p.duration);return tail===v+d||tail===d+v;});
  if(candidates.length===1)return candidates[0];
  const opts=(candidates.length?candidates:group).slice(0,10).map(p=>`${p.platform} ${p.version} ${p.duration}`).join('\n');
  throw new InputError(`請選完整方案：\n${opts}`,'product',(candidates.length?candidates:group).map(p=>({value:p.id,label:[p.version,p.duration].filter(Boolean).join(' ')})));
}

export function correctOrderIdentity(input,products){
  if(input.explicit_identity||input.selected_product_id||!input.customer||!input.product||input.product.length>80)return;
  function matchesCatalog(value){
    try{resolveProduct(value,products);return true;}
    catch(error){
      if(!(error instanceof InputError))throw error;
      return Boolean(error.choices?.length&&error.choices[0].value!=='temporary');
    }
  }
  if(!matchesCatalog(input.product)&&matchesCatalog(input.customer)){
    [input.customer,input.product]=[input.product,input.customer];
  }
}
const sources=new Map([['8591','8591'],['蝦皮','蝦皮'],['官方line','官方LINE'],['line','LINE'],['line(個人)','LINE'],['ig','IG'],['dc','DC'],['discord','DC'],['個人','個人']]);
export function makeDraft(input, context, today, preview=false) {
  const {products,customers,finance,shopFee}=context;
  const temporary=input.selected_product_id==='temporary';
  const product=temporary?{id:null,platform:input.product,duration:'單次'}:input.selected_product_id?products.find(p=>p.id===input.selected_product_id):resolveProduct(input.product,products);
  if(!product)throw new InputError('這個方案已停用，請補商品名稱。','product');
  if(customers.length>1)throw new InputError('有同名客戶，請先在後台辨識或改成不同暱稱。');
  if(input.create_customer&&customers.length)throw new InputError('已有同名客戶，請改用「客戶 暱稱」。');
  if(input.create_customer===false&&!customers.length)throw new InputError('找不到這位客戶。請檢查暱稱，或直接寫暱稱讓系統判斷是否為新客。');
  const source=sources.get(key(input.source||(input.bank?'個人':customers[0]?.platform)));
  if(!source)throw new InputError('請選收款途徑。','source');
  const channel=['8591','蝦皮'].includes(source)?source:'個人';
  const cost=input.cost??(product.cost==null?null:Math.round(Number(product.cost)*100));
  const qty=orderQuantity(input.qty??1);
  if(input.sale*qty>9999999999||cost*qty>9999999999)throw new InputError('這筆的總金額超出可入帳上限，請檢查數量與單價。','qty');
  const expiry=productExpiryDate(input.start_date,product.duration)||null;
  if(!expiry&&!['單次','永久','終身'].includes(product.duration))throw new InputError('這個方案的期間需要先在後台確認。');
  const supplierDefault=finance.defaults?.find(x=>x.product_id===product.id);
  if(supplierDefault?.mode==='shared')throw new InputError('此方案需要選共用帳號及座位，請先用後台開單。');
  const supplierKey=value=>key(value).replace(/^胡桃代購$/,'胡桃');
  const supplier=temporary&&input.supplier_hint?finance.suppliers?.find(x=>x.active&&supplierKey(x.name)===supplierKey(input.supplier_hint)):supplierDefault&&finance.suppliers?.find(x=>x.id===supplierDefault.supplier_id&&x.active);
  if(supplierDefault&&!supplier)throw new InputError('預設廠商已停用，請先調整商品設定。');
  if(input.supplier_hint){
    if(temporary&&!supplier)throw new InputError('找不到這個啟用的廠商，請核對名稱。');
    if(!supplier||supplierKey(input.supplier_hint)!==supplierKey(supplier.name)){
      throw new InputError(supplier?`這個方案的預設廠商是「${supplier.name}」，和你填的廠商不同。請核對方案或商品的預設貨源。`:'這個方案還沒設定預設廠商，請先在商品頁設定貨源。');
    }
  }
  const opening=finance.settings?.find(x=>x.id==='accounting')?.start_date;
  const blockers=[];
  if((channel==='個人'||supplier&&cost>0)&&(!opening||input.order_date<opening||channel==='個人'&&input.receipt_date<opening))blockers.push('這筆需要先完成後台的財務起算日設定，或確認交易日期不早於起算日。');
  let bank=null;
  if(channel==='個人'){
    const banks=(finance.accounts||[]).filter(x=>x.kind==='bank'&&x.opening_date&&x.opening_date<=input.receipt_date&&Number.isSafeInteger(x.opening_amount));
    const bankName=bankShortcuts.get(key(input.bank))||input.bank;
    bank=bankName?banks.find(x=>key(x.name)===key(bankName)):banks.length===1?banks[0]:null;
    if(!bank&&!bankName&&banks.length&&!preview)throw new InputError('請選收款帳戶。','bank',banks.map(x=>({value:x.name,label:x.name})));
    if(!bank)blockers.push(bankName&&finance.accounts?.some(x=>x.kind==='bank'&&key(x.name)===key(bankName))?`${bankName}在收款日尚未有可用期初，請先到後台設定。`:banks.length?`請補「入帳 帳戶名稱」。可用：${banks.map(x=>x.name).join('、')}`:'找不到已設定期初的銀行帳戶，請先在後台設定。');
  }else if(input.bank)throw new InputError('平台款先走平台月結，這筆請移除「入帳」欄位。');
  if(blockers.length&&!preview)throw new InputError(blockers.join('\n'));
  if(channel==='蝦皮'&&(!Number.isFinite(Number(shopFee))||Number(shopFee)<0||Number(shopFee)>1))throw new InputError('蝦皮費率設定異常，請先到後台確認。');
  return {product_id:product.id, product_updated_at:product.updated_at, customer_id:customers[0]?.id??null,customer_name:input.customer,source,channel,bank_id:bank?.id??null,bank_name:bank?.name??null,sale:input.sale,cost,qty,order_date:input.order_date,start_date:input.start_date,receipt_date:input.receipt_date,expiry_date:expiry,plan:[product.platform,product.version,product.duration].filter(Boolean).join('・'),supplier_id:supplier?.id??null,supplier_name:supplier?.name??null,fee:channel==='8591'?.03:channel==='蝦皮'?Number(shopFee):0,...(temporary?{temporary:true,temporary_name:product.platform}:{}),...(input.account_info?{account_info:input.account_info}:{}),...(input.note_tags?{note_tags:input.note_tags}:{}),...(preview?{blockers}:{})};
}

