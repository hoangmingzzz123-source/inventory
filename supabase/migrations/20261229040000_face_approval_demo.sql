-- Opt-in demonstration. Never expose biometric templates or approval secrets to a table API.
create schema face_demo;
revoke all on schema face_demo from public, anon, authenticated;
create table face_demo.staff (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 100),
  job_title text not null check (length(job_title) between 1 and 100),
  embedding real[] not null,
  created_at timestamptz not null default now(),
  created_by uuid not null
);
create index face_staff_org on face_demo.staff(org_id);
create table face_demo.requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor uuid not null, session_key text not null, staff_id uuid not null,
  purpose text not null, reference text not null, payload_hash bytea not null,
  phone_hash bytea unique not null, browser_hash bytea not null,
  channel text not null check(channel in ('camera','qr')),
  direction text not null, state text not null default 'pending',
  expires_at timestamptz not null default now() + interval '3 minutes',
  created_at timestamptz not null default now()
);
create index face_actor_open on face_demo.requests(actor, created_at);
create index face_request_expiry on face_demo.requests(expires_at);
create index face_request_staff on face_demo.requests(org_id,staff_id);
create table face_demo.events (
  id bigint generated always as identity primary key, org_id uuid not null references public.organizations(id) on delete cascade,
  actor uuid not null, staff_name text not null, job_title text not null,
  purpose text not null, reference text not null default '', result text not null,
  channel text, request_id uuid, occurred_at timestamptz not null default now()
);
create index face_log_org on face_demo.events(org_id,id desc);
alter table face_demo.staff enable row level security;
alter table face_demo.requests enable row level security;
alter table face_demo.events enable row level security;
revoke all on all tables in schema face_demo from public, anon, authenticated;

create function face_demo.check_access(p_purpose text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare org uuid := public.get_org_id();
begin
  if org is null or auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_purpose='admin' then
    if not exists(select 1 from public.profiles where id=auth.uid() and org_id=org and lower(role)='admin')
    then raise exception 'Administrator required'; end if;
  elsif p_purpose in ('quote_pdf','quote_xlsx','quote_list') then
    perform public.require_permission('Sales','export');
  elsif p_purpose in ('company','defaults') then
    perform public.require_permission('Administration','update');
  else raise exception 'Invalid purpose'; end if;
  return org;
end $$;

create function face_demo.valid_vector(v real[]) returns boolean language sql immutable
set search_path=pg_catalog as $$
  select coalesce(array_ndims(v)=1 and array_lower(v,1)=1 and cardinality(v)=128 and
    (select bool_and(x is not null and abs(x)<3) and sum(x*x) between 0.25 and 6.25 from unnest(v) x),false)
$$;
create function face_demo.distance(a real[], b real[]) returns float8 language sql immutable
set search_path=pg_catalog as $$
  select sqrt(sum(power(a[i]-b[i],2))) from generate_series(1,128) i
$$;

create function public.face_directory(p_purpose text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access(p_purpose);
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.full_name,'title',s.job_title)
    order by s.full_name,s.id) from face_demo.staff s where s.org_id=org),'[]'::jsonb);
end $$;

create function public.face_enroll(p_name text,p_title text,p_embedding real[],p_consent boolean) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access('admin'); member uuid;
begin
  if p_consent is not true or not face_demo.valid_vector(p_embedding) then raise exception 'Invalid enrollment'; end if;
  perform 1 from public.organizations where id=org for update;
  if exists(select 1 from face_demo.staff where org_id=org and face_demo.distance(embedding,p_embedding)<0.45)
  then raise exception 'Khuôn mặt này đã được đăng ký.'; end if;
  insert into face_demo.staff(org_id,full_name,job_title,embedding,created_by)
    values(org,trim(p_name),trim(p_title),p_embedding,auth.uid()) returning id into member;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,result)
    values(org,auth.uid(),trim(p_name),trim(p_title),'enroll','enrolled');
  return member;
end $$;

create function public.face_revoke(p_staff uuid) returns void language plpgsql security definer
set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access('admin'); member face_demo.staff;
begin
  perform 1 from public.organizations where id=org for update;
  select * into strict member from face_demo.staff where id=p_staff and org_id=org for update;
  update face_demo.requests set state='cancelled' where staff_id=p_staff and org_id=org and state in ('pending','matched');
  delete from face_demo.staff where org_id=org and id=p_staff;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,result)
    values(org,auth.uid(),member.full_name,member.job_title,'revoke','revoked');
end $$;

create function public.face_history(p_before bigint default null) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access('admin');
begin
  return coalesce((select jsonb_agg(entry order by entry.id desc) from (
    select e.id, e.staff_name,e.job_title,e.reference,e.purpose,e.channel,e.result,e.occurred_at,
      coalesce(nullif(p.full_name,''),p.email,'Tài khoản cũ') as requester
    from face_demo.events e left join public.profiles p on p.id=e.actor and p.org_id=org
    where e.org_id=org and (p_before is null or e.id<p_before) order by e.id desc limit 20
  ) entry),'[]'::jsonb);
end $$;

create function public.face_begin(p_staff uuid,p_purpose text,p_reference text,p_channel text,
  p_browser text,p_phone text,p_payload jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access(p_purpose); req face_demo.requests; member face_demo.staff;
begin
  if p_purpose='admin' or coalesce(auth.jwt()->>'session_id','')='' or p_browser=p_phone
    or length(p_browser)<>64 or length(p_phone)<>64 then raise exception 'Invalid request'; end if;
  select * into strict member from face_demo.staff where id=p_staff and org_id=org for share;
  delete from face_demo.requests where expires_at<now()-interval '1 day';
  if (select count(*) from face_demo.requests where actor=auth.uid() and created_at>now()-interval '1 minute')>=10
    then raise exception 'Quá nhiều yêu cầu. Vui lòng chờ một phút.'; end if;
  insert into face_demo.requests(org_id,actor,session_key,staff_id,purpose,reference,channel,browser_hash,phone_hash,payload_hash,direction)
    values(org,auth.uid(),auth.jwt()->>'session_id',p_staff,p_purpose,left(coalesce(p_reference,''),120),p_channel,
      sha256(convert_to(p_browser,'UTF8')),sha256(convert_to(p_phone,'UTF8')),sha256(convert_to(p_payload::text,'UTF8')),
      case when random()<0.5 then 'left' else 'right' end) returning * into req;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,reference,result,channel,request_id)
    values(org,auth.uid(),member.full_name,member.job_title,p_purpose,req.reference,'requested',p_channel,req.id);
  return jsonb_build_object('id',req.id,'direction',req.direction,'expires',req.expires_at);
end $$;

-- Only these two narrowly scoped endpoints are callable without a login.
create function public.face_prompt(p_phone text) returns jsonb language sql security definer
set search_path=pg_catalog,public as $$
  select jsonb_build_object('purpose',purpose,'reference',reference,'direction',direction,'expires',expires_at)
    from face_demo.requests where phone_hash=sha256(convert_to(p_phone,'UTF8'))
    and channel='qr' and state='pending' and expires_at>clock_timestamp()
$$;
create function public.face_match(p_phone text,p_samples real[][]) returns boolean
language plpgsql security definer set search_path=pg_catalog,public as $$
declare req face_demo.requests; member face_demo.staff; sample real[]; ok boolean := true;
begin
  select * into req from face_demo.requests where phone_hash=sha256(convert_to(p_phone,'UTF8')) and state='pending';
  if not found or req.expires_at<=clock_timestamp() then return false; end if;
  select * into member from face_demo.staff where id=req.staff_id and org_id=req.org_id for share;
  if not found then return false; end if;
  select * into req from face_demo.requests where phone_hash=sha256(convert_to(p_phone,'UTF8')) and state='pending' for update;
  if not found or req.expires_at<=clock_timestamp() then return false; end if;
  if array_dims(p_samples) is distinct from '[1:3][1:128]' then ok := false;
  else
    foreach sample slice 1 in array p_samples loop
      if not face_demo.valid_vector(sample) or face_demo.distance(member.embedding,sample)>0.48 then ok := false; end if;
    end loop;
  end if;
  update face_demo.requests set state=case when ok then 'matched' else 'failed' end where id=req.id;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,reference,result,channel,request_id)
    values(req.org_id,req.actor,member.full_name,member.job_title,req.purpose,req.reference,
      case when ok then 'matched' else 'failed' end,req.channel,req.id);
  return ok;
end $$;

-- Only the originating signed-in session, holding a second secret never in
-- the QR, can spend an approval. Settings and audit commit together.
create function public.face_finish(p_id uuid,p_browser text,p_purpose text,p_payload jsonb,p_cancel boolean default false)
returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare org uuid := face_demo.check_access(p_purpose); req face_demo.requests; member face_demo.staff; outcome text;
begin
  select s.* into member from face_demo.staff s join face_demo.requests r on s.id=r.staff_id
    where r.id=p_id and s.org_id=org and r.actor=auth.uid() for share of s;
  if not found then return 'cancelled'; end if;
  select * into strict req from face_demo.requests where id=p_id and org_id=org and actor=auth.uid()
    and session_key=auth.jwt()->>'session_id' and purpose=p_purpose
    and browser_hash=sha256(convert_to(p_browser,'UTF8'))
    and payload_hash=sha256(convert_to(p_payload::text,'UTF8')) for update;
  if req.state not in ('pending','matched') then return req.state; end if;
  if p_cancel then outcome:='cancelled';
  elsif req.expires_at<=clock_timestamp() then outcome:='expired';
  elsif req.state='pending' then return 'pending';
  else
    outcome:='approved';
    perform set_config('face_demo.request',req.id::text,true);
    if p_purpose='defaults' then
      perform public.save_quotation_settings(p_payload);
    elsif p_purpose='company' then
      if coalesce(trim(p_payload->>'name'),'')='' then raise exception 'Company name required'; end if;
      insert into public.company_settings(org_id,name,english_name,representative,tax_id,address,phone,website,email,
        logo_url,bank_account_name,bank_account_number,bank_name,bank_branch,costing_method,updated_at)
      values(org,p_payload->>'name',p_payload->>'englishName',p_payload->>'representative',p_payload->>'taxId',
        p_payload->>'address',p_payload->>'phone',p_payload->>'website',p_payload->>'email',p_payload->>'logoUrl',
        p_payload->>'bankAccountName',p_payload->>'bankAccountNumber',p_payload->>'bankName',
        p_payload->>'bankBranch',p_payload->>'costingMethod',now())
      on conflict(org_id) do update set name=excluded.name,english_name=excluded.english_name,
        representative=excluded.representative,tax_id=excluded.tax_id,address=excluded.address,
        phone=excluded.phone,website=excluded.website,email=excluded.email,logo_url=excluded.logo_url,
        bank_account_name=excluded.bank_account_name,bank_account_number=excluded.bank_account_number,
        bank_name=excluded.bank_name,bank_branch=excluded.bank_branch,costing_method=excluded.costing_method,updated_at=now();
    end if;
    perform set_config('face_demo.request','',true);
  end if;
  update face_demo.requests set state=case when outcome='approved' then 'spent' else outcome end where id=req.id;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,reference,result,channel,request_id)
    values(org,auth.uid(),member.full_name,member.job_title,p_purpose,req.reference,outcome,req.channel,req.id);
  return outcome;
end $$;

create function face_demo.settings_guard() returns trigger language plpgsql security definer
set search_path=pg_catalog,public as $$
begin
  if auth.uid() is not null and exists(select 1 from face_demo.staff where org_id=new.org_id)
    and not exists(select 1 from face_demo.requests where id::text=current_setting('face_demo.request',true)
      and org_id=new.org_id and actor=auth.uid() and state='matched'
      and purpose=case tg_table_name when 'company_settings' then 'company' else 'defaults' end)
  then raise exception 'Face approval required'; end if;
  return new;
end $$;
create trigger require_face_company after insert or update on public.company_settings
for each row execute function face_demo.settings_guard();
create trigger require_face_defaults after insert or update on public.quotation_settings
for each row execute function face_demo.settings_guard();
-- Organization reset keeps its existing MFA-only security definer path.
revoke delete on public.company_settings,public.quotation_settings from public, anon, authenticated;

revoke all on all functions in schema face_demo from public,anon,authenticated;
revoke all on function public.face_directory(text),public.face_enroll(text,text,real[],boolean),
  public.face_revoke(uuid), public.face_history(bigint),public.face_begin(uuid,text,text,text,text,text,jsonb),
  public.face_finish(uuid,text,text,jsonb,boolean),public.face_match(text,real[]),public.face_prompt(text) from public,anon,authenticated;
grant execute on function public.face_directory(text),public.face_enroll(text,text,real[],boolean),
  public.face_revoke(uuid),public.face_history(bigint),public.face_begin(uuid,text,text,text,text,text,jsonb),
  public.face_finish(uuid,text,text,jsonb,boolean) to authenticated;
grant execute on function public.face_match(text,real[]),public.face_prompt(text) to anon,authenticated;
