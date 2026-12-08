import {correctOrderIdentity,InputError,makeDraft,money,orderMoney,orderQuantity,parseOrder,taipeiDate} from './core.mjs';
import {financeAccountBalance,monthlyReport,orderProfitForLine} from './shared-rules.mjs';
import {bankBalancesCard,completeDraftCard,customerCard,dailySummaryCard,draftCard,helpCard,movementCard,noticeCard,overviewDetailsCard,profitCard,quickBookkeepingCard,receiptsCard,recentOrdersCard,resultCard,withQuickActions} from './cards.mjs';
import {parseMovement,platformBalances,positiveMoney,prepareMovement,supplierBalances} from './finance.mjs';

const idPattern=/^U[a-f0-9]{32}$/i;
const groupIdPattern=/^C[a-f0-9]{32}$/i;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const encoder=new TextEncoder();
const emptyFinance={version:1,accounts:[],suppliers:[],purchases:[],payments:[],allocations:[],defaults:[]};

export async function verifySignature(body, signature, secret){
  if(!/^[A-Za-z0-9+/]{43}=$/.test(signature||''))return false;
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(signature),s=>s.charCodeAt(0)),body);
}

function makeDatabase(config, fetcher){
  const auth={apikey:config.dbKey,Authorization:`Bearer ${config.dbKey}`};
  const base=new URL('/rest/v1/',config.dbUrl);
  async function request(path, params, body){
    const url=new URL(path,base);if(params)url.search=new URLSearchParams(params).toString();
    const r=await fetcher(url,{method:body?'POST':'GET',headers:{...auth,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(9000)});
    if(!r.ok)throw new Error('Database request failed');
    return r.json();
  }
  return {
    financeAction:(actor,chat,action,id=null,revision=null,event=null,quote=null,body=null)=>request('rpc/mwj_line_finance_action',null,{p_store:config.storeId,p_actor:actor,p_chat:chat,p_action:action,p_id:id,p_revision:revision,p_event:event,p_quote:quote,p_body:body}),
    editDraft:(actor,chat,action,id=null,revision=null,quote=null,body=null)=>request('rpc/mwj_line_edit_draft',null,{p_store:config.storeId,p_actor:actor,p_chat:chat,p_action:action,p_id:id,p_revision:revision,p_quote:quote,p_body:body}),
    groupBinding:(groupId,action)=>request('rpc/mwj_line_group_binding',null,{p_store:config.storeId,p_group:groupId,p_action:action}),
    dailySummary: job=>request('rpc/mwj_line_daily_summary',null,{p_store:config.storeId,p_job:job}),
    recentOrders:(scope,today)=>request('orders',{
      select:'id,platform,version,order_date,channel,status,qty,unit_price',user_id:`eq.${scope.user_id}`,store_id:`eq.${scope.id}`,
      order_date:`lte.${today}`,order:'order_date.desc,created_at.desc.nullslast,id.desc',limit:'10',
    }),
    async scope(){const [s]=await request('stores',{select:'id,user_id,name,shopee_fee',id:`eq.${config.storeId}`,limit:'1'});if(!s)throw new Error('Configured store missing');return s;},
    async rows(scope,table,fields,filters={},cap=12000){
      const rows=[];
      for(let offset=0;offset<=cap;offset+=500){
        const batch=await request(table,{select:fields,user_id:`eq.${scope.user_id}`,store_id:`eq.${scope.id}`,order:'id.asc',...filters,limit:'500',offset:String(offset)});
        rows.push(...batch);if(rows.length>cap)break;if(batch.length<500)return rows;
      }
      throw new InputError('資料筆數超過 LINE 查詢上限，請開後台查看完整內容。');
    },
    action: (actor,action,event=null,id=null,data=null)=>request('rpc/mwj_line_order_action',null,{p_store:config.storeId,p_actor:actor,p_action:action,p_event:event,p_id:id,p_data:data})
  };
}
const orderFields='id,order_no,order_date,start_date,expiry_date,platform,version,duration,qty,unit_price,unit_cost,product_id,channel,status,fee_type,fee_value,commission_type,commission_value,service_account_id';
const customerFields='id,name,platform';
async function readFinance(db,s){return (await db.rows(s,'mwj_finance_state','payload',{},10))[0]?.payload||emptyFinance;}
const customerFilter=name=>`eq.${name}`;

const payoutChoices=['國泰','中信','LINE Pay','蝦皮','8591'].map(label=>({label,value:label}));
const editQuestions={cost:'請回覆新的單件成本，例如 900。',qty:'請回覆新的數量，例如 2。'};

async function evaluateOrder(input,db,today,preview){
  if(!input.customer||input.customer==='[客戶暱稱]')throw new InputError('請補客戶暱稱。','customer');
  if(!input.product)throw new InputError('請補商品與方案。','product');
  if(input.sale_choices?.length>1)throw new InputError('哪個是單件成交價？','sale',input.sale_choices.filter(value=>value>0).map(value=>({value,label:money(value)})));
  if(!(input.sale>0))throw new InputError('請補單件成交價，例如 $1880。','sale');
  const scope=await db.scope();
  const [products,finance]=await Promise.all([
    db.rows(scope,'products','id,platform,version,duration,cost,updated_at',{status:'eq.啟用'}),
    readFinance(db,scope),
  ]);
  correctOrderIdentity(input,products);
  const customers=await db.rows(scope,'customers',customerFields,{name:customerFilter(input.customer)},500);
  return makeDraft(input,{products,customers,finance,shopFee:scope.shopee_fee??.15},today,preview);
}

async function prepareDraft(input,db,today,chat,edit_rev){
  const metadata={input,chat,edit_rev};
  try{return {...await evaluateOrder(input,db,today,false),...metadata};}
  catch(error){
    if(!(error instanceof InputError)||!error.field)throw error;
    const choices=(error.choices||(error.field==='source'?payoutChoices:[])).slice(0,10);
    return {...metadata,field:error.field,question:error.choices&&error.field==='product'&&choices[0]?.value!=='temporary'?'請點選要用的商品方案。':error.message,choices};
  }
}

function applyDraftValue(input,field,value,isChoice){
  const next={...input};
  if(field==='product'||field==='customer')next.explicit_identity=true;
  if(field==='product'){
    if(isChoice)next.selected_product_id=value;
    else{if(value.length>150)throw new InputError('商品名稱太長。');next.product=value;delete next.selected_product_id;}
  }else if(field==='source'){
    if(['國泰','中信','LINE Pay'].includes(value)){next.bank=value;next.source='個人';}
    else {next.source=value;next.bank=null;}
  }else if(field==='sale'){
    next.sale=isChoice?value:orderMoney(value.replace(/^售價[\s:：]*/u,''));delete next.sale_choices;
  }else if(field==='cost')next.cost=orderMoney(value.replace(/^成本[\s:：]*/u,''));
  else if(field==='qty')next.qty=orderQuantity(value.replace(/^數量[\s:：]*/u,''));
  else if(field==='customer'){
    if(value.length>80||value.includes('@'))throw new InputError('請只填客戶暱稱。');
    next.customer=value;next.create_customer=null;
  }else if(field==='bank')next.bank=value;
  return next;
}

async function overviewSummary(db,scope,day){
  const finance=await readFinance(db,scope);
  const opening=finance.settings?.find(setting=>setting.id==='accounting')?.start_date;
  if(!opening||opening>day)return null;
  const start=[opening,day.slice(0,7)+'-01'].sort().at(-1);
  const orders=await db.rows(scope,'orders',orderFields,{
    status:'eq.已完成',and:`(order_date.gte.${start},order_date.lte.${day})`,
  });
  const amounts=orders.map(order=>orderProfitForLine(order,scope.shopee_fee??.15));
  const sum=key=>amounts.reduce((total,order)=>total+Math.round(order[key]*100),0);
  return {day,start,month_orders:orders.length,month_sales:sum('rev'),
    month_cost:sum('cost'),month_order_profit:sum('profit'),month_pending_cost:amounts.filter(order=>order.cost==null).length};
}

async function dailyOrderSummary(db,scope,day){
  const finance=await readFinance(db,scope);
  const opening=finance.settings?.find(setting=>setting.id==='accounting')?.start_date;
  if(!opening||opening>day)return null;
  const orders=await db.rows(scope,'orders',orderFields,{status:'eq.已完成',order_date:`eq.${day}`});
  const amounts=orders.map(order=>orderProfitForLine(order,scope.shopee_fee??.15));
  return {day,day_orders:orders.length,day_pending_cost:amounts.filter(order=>order.cost==null).length,
    day_sales:amounts.reduce((total,order)=>total+Math.round(order.rev*100),0),
    day_order_profit:amounts.reduce((total,order)=>total+Math.round(order.profit*100),0),
  };
}

async function runQuery(text,db,scope,today){
  if(text==='查 最近10筆')return recentOrdersCard(await db.recentOrders(scope,today));
  if(['查 帳戶餘額','查 本月損益'].includes(text)){
    const finance=await readFinance(db,scope);
    const opening=finance.settings?.find(setting=>setting.id==='accounting')?.start_date;
    const platformOrders=opening?await db.rows(scope,'orders',orderFields,{status:'eq.已完成',and:`(order_date.gte.${opening},order_date.lte.${today})`}):[];
    return bankBalancesCard(finance.accounts.filter(account=>account.kind==='bank').map(account=>({
      name:account.name,balance:financeAccountBalance(finance,account.id,today),
    })),supplierBalances(finance,today),platformBalances(finance,platformOrders,today,scope.shopee_fee??.15));
  }
  if(text==='查 營運總覽'){
    const summary=await dailyOrderSummary(db,scope,today);
    return summary?dailySummaryCard(summary,true):noticeCard('營運總覽','請先設定財務起算日。',true);
  }
  if(text==='查 本月總覽'){
    const summary=await overviewSummary(db,scope,today);
    return summary?overviewDetailsCard(summary):noticeCard('本月總覽','請先設定財務起算日。',true);
  }
  const m=text.match(/^查\s+客戶\s+(.+)$/u);
  if(m){
    const customers=await db.rows(scope,'customers',customerFields,{name:customerFilter(m[1].trim())},500);
    if(customers.length!==1)return noticeCard('查詢客戶',customers.length?'有同名客戶，請到後台確認。':'找不到這位客戶。');
    const rows=await db.rows(scope,'orders','id,order_no,order_date,platform,version,expiry_date,status',{customer_id:`eq.${customers[0].id}`});
    rows.sort((a,b)=>b.order_date.localeCompare(a.order_date)||b.id.localeCompare(a.id));
    return customerCard(customers[0],rows.slice(0,5));
  }
  if(!['查 本月損益','查 本月收款'].includes(text))return helpCard();
  const finance=await readFinance(db,scope);
  const start=today.slice(0,7)+'-01';
  if(text==='查 本月收款'){
    if(!finance.settings?.some(x=>x.id==='accounting'&&x.start_date))return noticeCard('本月收款', '請先設定財務起算日，再查看實收報表。', true);
    const received=(finance.cashEntries||[]).filter(e=>e.kind==='receipt'&&e.date>=start&&e.date<=today);
    const sum=rows=>rows.reduce((total,r)=>total+Number(r.amount),0);
    return receiptsCard(`${start}～${today}`,sum(received.filter(e=>!e.platform_month_id)),sum(received.filter(e=>e.platform_month_id)));
  }
  const [orders,accounts]=await Promise.all([db.rows(scope,'orders',orderFields,{status:'in.(已完成,已退款)'}),db.rows(scope,'service_accounts','id,platform')]);
  const report=monthlyReport(finance,orders,accounts,start,today,today);
  return profitCard(`${start}～${today}`,report);
}

export function createWebhook(config,{fetcher=fetch,clock=()=>new Date(),database}={}){
  return async request=>{
    if(request.method!=='POST')return new Response('Method not allowed',{status:405});
    const dailyJob=request.headers.get('x-mwj-daily-job');
    if(dailyJob!==null){
      if(!uuid.test(dailyJob)||!idPattern.test(config.allowedUser||'')||!uuid.test(config.storeId||'')||!config.token||(!database&&(!config.dbUrl||!config.dbKey)))return new Response('Unauthorized',{status:401});
      try {
        const db=database||makeDatabase(config,fetcher);
        const summary=await db.dailySummary(dailyJob);
        if(!summary)return new Response('Unauthorized',{status:401});
        const detailed=await db.scope().then(scope=>dailyOrderSummary(db,scope,summary.day)).catch(()=>null);
        const sent=await fetcher('https://api.line.me/v2/bot/message/push',{
          method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json','X-Line-Retry-Key':dailyJob},
          body:JSON.stringify({to:config.allowedUser,messages:[withQuickActions(dailySummaryCard(detailed||summary))]}),signal:AbortSignal.timeout(8000),
        });
        if(sent.ok||(sent.status===409&&sent.headers.has('x-line-accepted-request-id')))return new Response('ok');
      }catch{}
      return new Response('Delivery failed',{status:503});
    }
    if(!config.secret)return new Response('Not configured',{status:503});
    if(Number(request.headers.get('content-length'))>131072)return new Response('Too large',{status:413});
    const bytes=await request.arrayBuffer();
    if(bytes.byteLength>131072)return new Response('Too large',{status:413});
    if(!await verifySignature(bytes,request.headers.get('x-line-signature'),config.secret))return new Response('Invalid signature',{status:401});
    let payload;try{payload=JSON.parse(new TextDecoder().decode(bytes));}catch{return new Response('Invalid body',{status:400});}
    if(!Array.isArray(payload?.events)||payload.events.length>100)return new Response('Invalid events',{status:400});
    if(!payload.events.length)return new Response('ok'); // LINE webhook verification
    if(!idPattern.test(config.allowedUser||'')||!uuid.test(config.storeId||'')||!config.token||(!database&&(!config.dbUrl||!config.dbKey)))return new Response('Not configured',{status:503});
    const db=database||makeDatabase(config,fetcher);
    const now=clock(), today=taipeiDate(now);
    let failed=false;
    for(const e of payload.events){
      if(e?.mode!=='active'||e.source?.userId!==config.allowedUser)continue;
      const groupId=e.source.type==='group'?e.source.groupId:null;
      if(e.source.type!=='user'&&!groupIdPattern.test(groupId||''))continue;
      const raw=e.type==='message'&&e.message?.type==='text'?String(e.message.text).trim():null;
      const bindGroup=groupId&&raw==='綁定群組';
      let groupNotice;
      if(groupId){
        if(!['message','postback','unsend'].includes(e.type))continue;
        if(bindGroup&&(!e.replyToken||!Number.isFinite(e.timestamp)||Math.abs(+now-e.timestamp)>300000))continue;
        try {
          if(!bindGroup&&!await db.groupBinding(groupId,'check'))continue;
          const response=await fetcher(`https://api.line.me/v2/bot/group/${groupId}/members/count`,{
            headers:{Authorization:`Bearer ${config.token}`},signal:AbortSignal.timeout(5000),
          });
          if(!response.ok)throw new Error('Group verification failed');
          if((await response.json()).count!==1){
            if(!bindGroup)continue;
            groupNotice=noticeCard('群組未綁定','請在只有你和記帳小幫手的群組操作。');
          }else if(bindGroup){
            const bound=await db.groupBinding(groupId,'bind');
            groupNotice=bound?noticeCard('群組已綁定','可以在這裡輸入「新」記帳，或用底部按鍵查詢。'):
              noticeCard('已有記帳群組','若要更換，先私訊小幫手「解除群組」。');
          }
        }catch{failed=true;continue;}
      }
      if(e.type==='unsend'){
        try{if(/^\d{1,40}$/.test(e.unsend?.messageId||'')){
          await db.action(config.allowedUser,'unsend',e.unsend.messageId);
          await db.financeAction(config.allowedUser,groupId||'private','unsend',null,null,e.unsend.messageId);
        }}catch{failed=true;}
        continue;
      }
      if(typeof e.replyToken!=='string'||!e.replyToken)continue;
      let message;
      let replyTarget;
      const chat=groupId||'private';
      const financial=(action,id=null,rev=null,event=null,quote=null,body=null)=>db.financeAction(config.allowedUser,chat,action,id,rev,event,quote,body);
      const prepareMoney=async(input,edit_rev)=>{
        const scope=await db.scope();
        const [state]=await db.rows(scope,'mwj_finance_state','payload,revision',{},10);
        if(!state)throw new InputError('請先設定財務帳本。');
        return prepareMovement(input,state.payload,state.revision,today,edit_rev);
      };
      const showMoney=result=>{
        if(result?.state==='pending'&&result.draft.field==='amount')replyTarget={id:result.id,revision:result.draft.edit_rev,finance:true};
        return movementCard(result);
      };
      const showDraft=result=>{
        if(!result||result.state!=='pending')return resultCard(result||{state:'stale_card'});
        if(result.draft.field){replyTarget={id:result.id,revision:result.draft.edit_rev};return completeDraftCard(result.draft,result.id);}
        return draftCard(result.draft,result.id);
      };
      try{
        if(groupNotice){
          message=groupNotice;
        }else if(!groupId&&raw==='解除群組'){
          await db.groupBinding(null,'unbind');
          message=noticeCard('群組已解除','可在另一個只有你和小幫手的群組輸入「綁定群組」。');
        }else if(e.type==='postback'&&String(e.postback?.data||'').startsWith('money')){
          const m=String(e.postback.data).match(/^money(confirm|cancel|choose):([a-f0-9-]{36}):([1-9]\d{0,5})(?::(\d{1,2}))?$/i);
          if(!m||!uuid.test(m[2])||((m[1]==='choose')!==(m[4]!==undefined)))continue;
          const [,act,id,revision,index]=m,rev=Number(revision);
          if(act==='confirm'||act==='cancel'){
            const result=await financial(act,id,rev);
            if(result?.state==='stale'){
              const next=await prepareMoney(result.draft.input,rev+1);
              message=showMoney(await financial('replace',id,rev,null,null,next));
            }else message=showMoney(result);
          }else{
            const current=await financial('read',id,rev);
            if(current?.state!=='pending')message=showMoney(current);
            else{
              const d=current.draft,choice=d.choices?.[Number(index)];
              if(!choice||!['kind','from_id','to_id'].includes(d.field))continue;
              const next=await prepareMoney({...d.input,[d.field]:choice.value},rev+1);
              message=showMoney(await financial('replace',id,rev,null,null,next));
            }
          }
        }else if(e.type==='postback'){
          const [act,id,rev,value,...extra]=String(e.postback?.data||'').split(':');
          if(!['confirm','cancel','edit','choose'].includes(act)||!uuid.test(id||'')||extra.length||(rev!==undefined&&!/^[1-9]\d{0,5}$/.test(rev)))continue;
          const revision=rev===undefined?null:Number(rev);
          if(act==='confirm'||act==='cancel'){
            if(value!==undefined)continue;
            const result=await db.action(config.allowedUser,act,null,id,revision?{chat,edit_rev:revision}:null);
            if(act==='confirm'&&result.state==='stale'&&revision){
              const current=await db.editDraft(config.allowedUser,chat,'read',id,revision);
              if(current?.draft.input){
                const next=await prepareDraft(current.draft.input,db,today,chat,revision+1);
                message=showDraft(await db.editDraft(config.allowedUser,chat,'replace',id,revision,null,next));
              }else message=resultCard({state:'stale_card'});
            }else message=resultCard(result);
          }else{
            if(!revision)continue;
            const current=await db.editDraft(config.allowedUser,chat,'read',id,revision);
            if(!current){message=resultCard({state:'stale_card'});}
            else{
              const old=current.draft;
              let next;
              if(act==='edit'&&!old.field&&Object.hasOwn(editQuestions,value)){
                next={input:old.input,chat,edit_rev:revision+1,field:value,question:editQuestions[value],choices:[]};
              }else if(act==='choose'&&/^\d+$/.test(value||'')&&old.choices?.[Number(value)]){
                const choice=old.choices[Number(value)].value;
                next=choice==='correct_product'&&old.field==='product'
                  ? {input:old.input,chat,edit_rev:revision+1,field:'product',question:'請回覆正確的商品名稱與方案。',choices:[]}
                  : await prepareDraft(applyDraftValue(old.input,old.field,choice,true),db,today,chat,revision+1);
              }else continue;
              message=showDraft(await db.editDraft(config.allowedUser,chat,'replace',id,revision,null,next));
            }
          }
        }else if(e.type==='message'&&e.message?.type==='text'){
          if(raw.length>2000)throw new InputError('訊息太長，請只貼必要的訂單欄位。');
          if(/^(轉帳|付貨款|付廠商款|廠商儲值|儲值)(?:\s|\$|NT\$|[0-9０-９]|$)/iu.test(raw)){
            if(typeof e.webhookEventId!=='string'||!Number.isFinite(e.timestamp)||+now-e.timestamp>900000||e.timestamp-+now>60000)throw new InputError('轉帳訊息已過期，請重新輸入。');
            const input=parseMovement(raw,today);
            if(!input)throw new InputError('請輸入「轉帳1000」、「付貨款1000」或「儲值1000」。');
            const d=await prepareMoney(input,1);
            message=showMoney(await financial('draft',null,null,e.webhookEventId,null,{...d,message_id:e.message.id}));
          }else if(/^(新訂單|新|試單)(?:\r?\n|$)/u.test(raw)){
            if(typeof e.webhookEventId!=='string'||!Number.isFinite(e.timestamp)||+now-e.timestamp>900000||e.timestamp-+now>60000)throw new InputError('訂單訊息已過期，請重貼。');
            const preview=raw.startsWith('試單'),parsed=parseOrder(preview?raw.replace(/^試單/u,'新訂單'):raw,today,!preview);
            if(preview)message=draftCard(await evaluateOrder(parsed,db,today,true));
            else {
              const d=await prepareDraft(parsed,db,today,chat,1);
              const result=await db.action(config.allowedUser,'draft',e.webhookEventId,null,{...d,message_id:e.message.id});
              message=showDraft(result);
            }
          }else if(/^查\s/u.test(raw))message=await runQuery(raw,db,await db.scope(),today);
          else if(raw==='快速記帳')message=quickBookkeepingCard();
          else if(raw.startsWith('範本 '))message=quickBookkeepingCard(raw.slice(3).trim());
          else if(['記帳教學','說明','help','開始'].includes(raw))message=helpCard();
          else if(raw&&raw.length<=150&&!raw.includes('\n')&&/^\d{1,40}$/.test(e.message.quotedMessageId||'')){
            const moneyDraft=await financial('read',null,null,null,e.message.quotedMessageId);
            if(moneyDraft?.state==='pending'&&moneyDraft.draft.field==='amount'){
              const old=moneyDraft.draft;
              const next=await prepareMoney({...old.input,amount:positiveMoney(raw)},old.edit_rev+1);
              message=showMoney(await financial('replace',moneyDraft.id,old.edit_rev,null,null,next));
            }else{
            const current=await db.editDraft(config.allowedUser,chat,'read',null,null,e.message.quotedMessageId);
            if(!current?.draft.field)continue;
            const old=current.draft;
            const next=await prepareDraft(applyDraftValue(old.input,old.field,raw,false),db,today,chat,old.edit_rev+1);
            message=showDraft(await db.editDraft(config.allowedUser,chat,'replace',current.id,old.edit_rev,null,next));
            }
          }
          else continue;
        }else continue;
      }catch(err){
        message=err instanceof InputError
          ? noticeCard('請檢查資料',err.message)
          : noticeCard('操作未完成','若剛按確認，請重按同一張卡或到後台查詢，先別重貼開新單。',true);
      }
      if(!message.quickReply)message=withQuickActions(message);
      try{
        const r=await fetcher('https://api.line.me/v2/bot/message/reply',{method:'POST',headers:{Authorization:`Bearer ${config.token}`,'Content-Type':'application/json'},body:JSON.stringify({replyToken:e.replyToken,messages:[message]}),signal:AbortSignal.timeout(8000)});
        if(r.ok&&replyTarget){
          const sent=await r.json().catch(()=>null),quoted=sent?.sentMessages?.[0]?.id;
          if(quoted){
            if(replyTarget.finance)await financial('remember',replyTarget.id,replyTarget.revision,null,quoted);
            else await db.editDraft(config.allowedUser,chat,'remember',replyTarget.id,replyTarget.revision,quoted);
          }
        }
        if(!r.ok&&!(r.status===400&&e.deliveryContext?.isRedelivery===true))failed=true;
      }catch{failed=true;}
    }
    return new Response(failed?'Retry later':'ok',{status:failed?503:200});
  };
}
