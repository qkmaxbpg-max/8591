-- Blank order cost is unknown, not zero. No historical values are rewritten.
alter table public.orders alter column unit_cost drop not null;
alter table public.orders add column if not exists cost_supplier_id text;
alter table public.orders add column if not exists cost_supplier_name text;
alter table public.orders add column if not exists cost_purchase_mode text;

CREATE OR REPLACE FUNCTION public.mwj_order_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare ref uuid;target record;account public.service_accounts;d date:=(now() at time zone 'Asia/Taipei')::date;
begin
 if new.user_id is distinct from auth.uid() then raise exception 'Invalid owner';end if;
 perform pg_advisory_xact_lock(hashtextextended('orders/'||new.user_id::text||coalesce(new.store_id::text,''),0));
 if TG_OP='INSERT' and (new.order_no='MWJ-AUTO' or new.order_no ~ '^MWJ-[0-9]+$') then
  select 'MWJ-'||lpad(seq::text,greatest(5,length(seq::text)),'0') into new.order_no
  from (
   select coalesce(max(substring(o.order_no from '^MWJ-([0-9]+)$')::numeric),0)+1 as seq
   from public.orders o
   where o.user_id=new.user_id and o.store_id is not distinct from new.store_id and o.order_no ~ '^MWJ-[0-9]+$'
  ) next_order;
 end if;

 if new.store_id is not null and not exists(select 1 from public.stores where id=new.store_id and user_id=new.user_id) then raise exception 'Invalid store';end if;
 if TG_OP='INSERT' or new.qty is distinct from old.qty or new.unit_price is distinct from old.unit_price or new.unit_cost is distinct from old.unit_cost then
  if new.qty is null or new.qty<=0 or new.qty>1000000 or new.unit_price is null or new.unit_price<0 or new.unit_price>999999999 or (new.unit_cost is not null and (new.unit_cost<0 or new.unit_cost>999999999)) then raise exception 'Invalid order quantity/amount';end if;
 end if;
 if (TG_OP='INSERT' or new.start_date is distinct from old.start_date or new.expiry_date is distinct from old.expiry_date) and new.expiry_date<coalesce(new.start_date,new.order_date) then raise exception 'Invalid order service dates';end if;
 if (TG_OP='INSERT' or new.order_no is distinct from old.order_no) and exists(select 1 from public.orders where user_id=new.user_id and store_id is not distinct from new.store_id and order_no=new.order_no and id<>new.id) then raise exception 'Order number already exists; reload';end if;
 if new.renewal_parent_id is not null then
  if new.renewal_parent_id=new.id or not exists(select 1 from public.orders p where p.id=new.renewal_parent_id and p.user_id=new.user_id and p.store_id is not distinct from new.store_id and p.customer_id is not distinct from new.customer_id) then raise exception 'Invalid renewal parent';end if;
  if exists(with recursive chain as(select id,renewal_parent_id,1 depth from public.orders where id=new.renewal_parent_id union all select o.id,o.renewal_parent_id,c.depth+1 from public.orders o join chain c on o.id=c.renewal_parent_id where c.depth<256) select 1 from chain where id=new.id or depth=256) then raise exception 'Renewal cycle';end if;
  if new.status not in ('已取消','已退款') and exists(select 1 from public.orders where renewal_parent_id=new.renewal_parent_id and id<>new.id and status not in ('已取消','已退款')) then raise exception 'Renewal already exists';end if;
 end if;
 if new.product_id is not null and not exists(select 1 from public.products where id=new.product_id and user_id=new.user_id and store_id is not distinct from new.store_id) then raise exception 'Invalid product reference';end if;
 if new.customer_id is not null and not exists(select 1 from public.customers where id=new.customer_id and user_id=new.user_id and store_id is not distinct from new.store_id) then raise exception 'Invalid customer reference';end if;
 if new.agent_id is not null and not exists(select 1 from public.agents where id=new.agent_id and user_id=new.user_id and store_id is not distinct from new.store_id) then raise exception 'Invalid agent reference';end if;
 if new.service_account_id is not null then
  select * into account from public.service_accounts where id=new.service_account_id and user_id=new.user_id and store_id is not distinct from new.store_id for update;
  if account.id is null or new.seat_number is null or new.seat_number<1 or new.seat_number>account.max_seats then raise exception 'Invalid seat';end if;
  if new.status not in ('已取消','已退款') and (TG_OP='INSERT' or new.service_account_id is distinct from old.service_account_id or new.seat_number is distinct from old.seat_number or new.start_date is distinct from old.start_date or new.expiry_date is distinct from old.expiry_date or new.status is distinct from old.status) then
   if exists(select 1 from public.orders o where o.id<>new.id and o.service_account_id=new.service_account_id and o.seat_number=new.seat_number and o.status not in ('已取消','已退款') and coalesce(o.start_date,o.order_date)<=coalesce(new.expiry_date,'infinity'::date) and coalesce(o.expiry_date,'infinity'::date)>=coalesce(new.start_date,new.order_date) and not(o.id=new.renewal_parent_id and coalesce(new.start_date,new.order_date)>=o.expiry_date) and not exists(select 1 from jsonb_array_elements(account.seat_events) e where e->>'undone_at' is null and e->'order_ids' ? o.id::text)) then raise exception 'Seat already assigned in this period';end if;
  end if;
 end if;
 if TG_OP='UPDATE' then new.updated_at:=clock_timestamp();end if;
 return new;
end;
$function$;


CREATE OR REPLACE FUNCTION public.mwj_line_order_action(p_store uuid, p_actor text, p_action text, p_event text, p_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 s public.stores; d mwj_line_private.order_drafts; b jsonb; prod public.products; c public.customers;
 f public.mwj_finance_state; doc jsonb; preset jsonb; supplier jsonb; bank jsonb;
 customer_key uuid; oid uuid; num text; sales_channel text; order_day date; receipt_day date;
 start_day date; expiry_day date; today_local date:=(now() at time zone 'Asia/Taipei')::date;
 fee numeric; sale bigint; cost bigint; quantity integer; changed boolean:=false;
begin
 if p_actor is null or p_actor !~ '^U[0-9a-fA-F]{32}$' then raise exception 'Invalid LINE identity';end if;
 select * into strict s from public.stores where id=p_store;
 if p_action='draft' then
  if p_event is null or char_length(p_event) not between 8 and 100 or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>4500 or coalesce(p_data->>'message_id','') !~ '^[0-9]{1,40}$' then raise exception 'Invalid draft';end if;
  delete from mwj_line_private.order_drafts where store_id=p_store and actor=p_actor and created_at<now()-interval '30 days';
  update mwj_line_private.order_drafts set state='cancelled',body=null where store_id=p_store and actor=p_actor and state='pending' and expires_at<=now();
  insert into mwj_line_private.order_drafts(store_id,actor,event_id,message_id,body) values(p_store,p_actor,p_event,p_data->>'message_id',p_data-'message_id')
  on conflict(store_id,actor,event_id) do nothing;
  select * into strict d from mwj_line_private.order_drafts where store_id=p_store and actor=p_actor and event_id=p_event;
  return jsonb_build_object('state',d.state,'id',d.id,'draft',d.body,'order_number',d.order_number);
 end if;
 if p_action='unsend' then
  update mwj_line_private.order_drafts set state='cancelled',body=null where store_id=p_store and actor=p_actor and message_id=p_event and state='pending';
  return jsonb_build_object('state','cancelled');
 end if;
 if p_action not in ('confirm','cancel') then raise exception 'Invalid action';end if;
 select * into d from mwj_line_private.order_drafts where store_id=p_store and actor=p_actor and id=p_id for update;
 if not found then return jsonb_build_object('state','missing');end if;
 if d.state='confirmed' then return jsonb_build_object('state','confirmed','order_number',d.order_number);end if;
 if d.state='pending' and d.body ? 'edit_rev' and
 (d.body->>'edit_rev' is distinct from p_data->>'edit_rev' or d.body->>'chat' is distinct from p_data->>'chat'
 or (p_action='confirm' and d.body->>'field' is not null)) then return jsonb_build_object('state','stale_card');end if;

 if d.state<>'pending' or d.expires_at<=now() or p_action='cancel' then
  update mwj_line_private.order_drafts set state='cancelled',body=null where id=d.id;
  return jsonb_build_object('state','cancelled');
 end if;
 b:=d.body;
 sales_channel:=case when b->>'source' in ('8591','蝦皮') then b->>'source' else '個人' end;
 if coalesce(b->>'source','') not in ('8591','蝦皮','官方LINE','LINE','IG','DC','個人') or sales_channel is distinct from b->>'channel' then raise exception 'Invalid sales channel';end if;
 order_day:=(b->>'order_date')::date; receipt_day:=(b->>'receipt_date')::date; start_day:=(b->>'start_date')::date; expiry_day:=(b->>'expiry_date')::date;
 sale:=(b->>'sale')::bigint; cost:=(b->>'cost')::bigint;
 quantity:=coalesce((b->>'qty')::integer,1);
 if quantity not between 1 and 1000000 or sale::numeric*quantity>9999999999 or cost::numeric*quantity>9999999999 then raise exception 'Invalid quantity or total';end if;

 if order_day is null or receipt_day is null or start_day is null or greatest(order_day,receipt_day,start_day)>today_local or sale is null or sale not between 1 and 9999999999 or (cost is not null and cost not between 0 and 9999999999) then raise exception 'Invalid order data';end if;
 fee:=case sales_channel when '8591' then .03 when '蝦皮' then coalesce(s.shopee_fee,.15) else 0 end;
 if fee is distinct from (b->>'fee')::numeric or fee not between 0 and 1 then return jsonb_build_object('state','stale');end if;
 perform pg_advisory_xact_lock(hashtextextended('orders/'||s.user_id::text||s.id::text,0));

 if b->'temporary'='true'::jsonb then
  if b->>'product_id' is not null or char_length(btrim(coalesce(b->>'temporary_name',''))) not between 1 and 150 or expiry_day is not null then raise exception 'Invalid temporary product';end if;
  prod.platform:=btrim(b->>'temporary_name');
  prod.version:='';
  prod.duration:='單次';
 else
  select * into prod from public.products where id=(b->>'product_id')::uuid and store_id=s.id and user_id=s.user_id for share;
 if not found or prod.status<>'啟用' or prod.updated_at is distinct from (b->>'product_updated_at')::timestamptz then return jsonb_build_object('state','stale');end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('finance/'||s.user_id::text||s.id::text,0));
 select * into f from public.mwj_finance_state where store_id=s.id and user_id=s.user_id for update;
 doc:=coalesce(f.payload,'{}'::jsonb);
 select x into preset from jsonb_array_elements(doc->'defaults') x where x->>'product_id'=prod.id::text;
 if b->'temporary' is distinct from 'true'::jsonb and ((preset->>'supplier_id') is distinct from (b->>'supplier_id') or preset->>'mode'='shared') then return jsonb_build_object('state','stale');end if;
 if b->>'supplier_id' is not null then
  select x into supplier from jsonb_array_elements(doc->'suppliers') x where x->>'id'=b->>'supplier_id' and x->>'active'='true';
  if supplier is null or supplier->>'name' is distinct from b->>'supplier_name' then return jsonb_build_object('state','stale');end if;
 end if;
 if sales_channel='個人' then
  select x into bank from jsonb_array_elements(doc->'accounts') x where x->>'id'=b->>'bank_id' and x->>'kind'='bank' and x->>'opening_amount' is not null and (x->>'opening_date')::date<=receipt_day;
  if bank is null or bank->>'name' is distinct from b->>'bank_name' then return jsonb_build_object('state','stale');end if;
 end if;
 if char_length(btrim(coalesce(b->>'customer_name',''))) not between 1 and 80 then raise exception 'Invalid customer';end if;
 customer_key:=(b->>'customer_id')::uuid;
 if customer_key is not null then
  select * into c from public.customers where id=customer_key and store_id=s.id and user_id=s.user_id and name=b->>'customer_name' for share;
  if not found then return jsonb_build_object('state','stale');end if;
 elsif exists(select 1 from public.customers where store_id=s.id and user_id=s.user_id and name=b->>'customer_name') then return jsonb_build_object('state','stale');
 end if;
 -- Existing order and finance functions continue enforcing owner/store and ledger invariants.
 perform set_config('request.jwt.claim.sub',s.user_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s.user_id,'role','authenticated')::text,true);
 if customer_key is null then
  insert into public.customers(user_id,store_id,name,platform,contact,notes) values(s.user_id,s.id,b->>'customer_name',b->>'source','','') returning id into customer_key;
 end if;
 -- The orders trigger allocates the shared MWJ number.
 oid:=gen_random_uuid(); num:='MWJ-AUTO';
 insert into public.orders(id,user_id,store_id,order_no,order_date,customer_id,channel,status,product_id,platform,version,duration,qty,unit_price,unit_cost,fee_type,fee_value,commission_type,commission_value,start_date,expiry_date,notes,account_info,cost_supplier_id,cost_supplier_name,cost_purchase_mode)
 values(oid,s.user_id,s.id,num,order_day,customer_key,sales_channel,'已完成',prod.id,prod.platform,prod.version,prod.duration,quantity,sale::numeric/100,cost::numeric/100,'百分比',fee,'百分比',0,start_day,expiry_day,'LINE 小幫手｜下單管道：'||(b->>'source')||coalesce('｜'||(select string_agg(tag,' ' order by n) from jsonb_array_elements_text(case when jsonb_typeof(b->'note_tags')='array' then b->'note_tags' else '[]'::jsonb end) with ordinality t(tag,n) where tag ~ '^#[^[:space:]]'),''),case when char_length(b->>'account_info')<=254 and ((b->>'account_info') ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or (b->>'account_info') ~ '^(09|[+]8869)[0-9]{8}$') then b->>'account_info' else null end,b->>'supplier_id',b->>'supplier_name',coalesce(preset->>'mode','individual')) returning order_no into num;
 if bank is not null then
  doc:=jsonb_set(doc,'{cashEntries}',coalesce(doc->'cashEntries','[]')||jsonb_build_array(jsonb_build_object('id','line-receipt-'||oid,'kind','receipt','date',receipt_day,'account_id',bank->>'id','amount',sale*quantity,'order_id',oid,'note','LINE 客戶實收：'||num)));
  changed:=true;
 end if;
 if supplier is not null and cost>0 then
  doc:=jsonb_set(doc,'{purchases}',coalesce(doc->'purchases','[]')||jsonb_build_array(jsonb_build_object('id','line-purchase-'||oid,'date',order_day,'supplier_id',supplier->>'id','supplier_name',supplier->>'name','title',prod.platform||'・'||prod.version||' '||prod.duration,'amount',cost*quantity,'mode','individual','order_id',oid,'note','LINE 開單帶入，尚未付款')));
  changed:=true;
 end if;
 if changed then perform public.mwj_commit_finance(s.id,doc,coalesce(f.revision,0),d.id,'LINE 訂單與收付款確認',null);end if;
 update mwj_line_private.order_drafts set state='confirmed',body=null,order_number=num where id=d.id;
 return jsonb_build_object('state','confirmed','order_number',num);
end;
$function$;



create or replace function public.mwj_capture_cost_supplier() returns trigger
language plpgsql security invoker set search_path='' as $$
declare doc jsonb; preset jsonb; supplier jsonb;
begin
 if new.user_id is distinct from auth.uid() then raise exception 'Invalid owner';end if;
 if new.unit_cost is null and new.cost_supplier_id is null then
  select f.payload into doc from public.mwj_finance_state f where f.user_id=new.user_id and f.store_id is not distinct from new.store_id;
  select d into preset from jsonb_array_elements(coalesce(doc->'defaults','[]')) d where d->>'product_id'=new.product_id::text;
  select s into supplier from jsonb_array_elements(coalesce(doc->'suppliers','[]')) s where s->>'id'=preset->>'supplier_id' and s->>'active'='true';
  if supplier is not null then new.cost_supplier_id:=supplier->>'id';new.cost_supplier_name:=supplier->>'name';new.cost_purchase_mode:=preset->>'mode';end if;
 end if;
 return new;
end $$;
create trigger mwj_capture_pending_cost before insert or update on public.orders for each row execute function public.mwj_capture_cost_supplier();
create or replace function public.mwj_record_completed_cost() returns trigger
language plpgsql security invoker set search_path='' as $$
declare f public.mwj_finance_state; doc jsonb;preset jsonb;supplier jsonb;amount numeric;accounting_start date;source text;
begin
 if new.user_id is distinct from auth.uid() then raise exception 'Invalid owner';end if;
 if new.status<>'已完成' or new.unit_cost is null or new.unit_cost=0 then return new;end if;
 if not (old.unit_cost is null or (old.status<>'已完成' and new.cost_supplier_id is not null)) then return new;end if;
 perform pg_advisory_xact_lock(hashtextextended('finance/'||new.user_id::text||coalesce(new.store_id::text,''),0));
 select * into f from public.mwj_finance_state where user_id=new.user_id and store_id is not distinct from new.store_id for update;
 if f.id is null then raise exception '請先設定財務與廠商，成本尚未儲存';end if;doc:=f.payload;
 if exists(select 1 from jsonb_array_elements(coalesce(doc->'purchases','[]')) p where p->>'order_id'=new.id::text) then return new;end if;
 select d into preset from jsonb_array_elements(coalesce(doc->'defaults','[]')) d where d->>'product_id'=new.product_id::text;
 if new.service_account_id is not null or coalesce(new.cost_purchase_mode,preset->>'mode')='shared' then return new;end if;
 source:=coalesce(new.cost_supplier_id,preset->>'supplier_id');
 select s into supplier from jsonb_array_elements(coalesce(doc->'suppliers','[]')) s where s->>'id'=source and s->>'active'='true';
 if supplier is null then raise exception '請先設定這筆訂單的有效廠商，成本與採購均未儲存';end if;
 select (s->>'start_date')::date into accounting_start from jsonb_array_elements(coalesce(doc->'settings','[]')) s where s->>'id'='accounting';
 if accounting_start is null or new.order_date<accounting_start then raise exception '訂單早於財務起算日，請先核對採購日期';end if;
 amount:=round(new.unit_cost*new.qty*100);if amount>9999999999 then raise exception '採購金額超出上限';end if;
 doc:=jsonb_set(doc,'{purchases}',coalesce(doc->'purchases','[]')||jsonb_build_array(jsonb_build_object('id','pending-cost-'||new.id::text,'date',new.order_date,'supplier_id',supplier->>'id','supplier_name',coalesce(new.cost_supplier_name,supplier->>'name'),'title',new.platform||'・'||new.version||' '||new.duration,'amount',amount,'mode','individual','order_id',new.id::text,'note','補齊訂單成本自動帶入，尚未付款')));
 perform public.mwj_commit_finance(new.store_id,doc,f.revision,gen_random_uuid(),'補齊成本與待付採購：'||new.order_no,null);
 return new;
end $$;
create trigger mwj_complete_pending_cost after update of unit_cost,status on public.orders for each row execute function public.mwj_record_completed_cost();
revoke all on function public.mwj_capture_cost_supplier() from public;
revoke all on function public.mwj_record_completed_cost() from public;
