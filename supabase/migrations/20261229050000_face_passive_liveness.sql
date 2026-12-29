-- Demo only: the browser reports scores and pose. They are not hardware attestation.
-- Store only one template per person. Keep existing compatible 128D templates
-- so the approval guard never switches off during rollout.
alter table face_demo.events add column method text
  check (method in ('passive', 'challenge', 'enroll', 'blocked'));

-- Match src/lib/facePolicy.ts. Five frontal frames, optionally followed by
-- a server-selected tilt and return. Enrollment requires both tilts and return.
create function face_demo.capture_method(p_samples real[][], p_checks float8[][],
  p_direction text, p_enroll boolean) returns text
language plpgsql immutable set search_path=pg_catalog as $$
declare
  n int := array_length(p_samples,1);
  strong int := 0; usable int := 0;
  sample real[]; first_sample real[]; previous_sample real[];
  i int := 0; roll float8; score float8; sign int;
begin
  if n is null or n not in (5,7,8) or p_enroll is null or (n=8)<>p_enroll
    or array_dims(p_samples) is distinct from format('[1:%s][1:128]',n)
    or array_dims(p_checks) is distinct from format('[1:%s][1:3]',n)
  then return 'blocked'; end if;
  if p_enroll then
    sign := case when p_checks[6][3]>0 then 1 else -1 end;
  elsif p_direction in ('left','right') then
    sign := case when p_direction='left' then 1 else -1 end;
  else return 'blocked'; end if;

  foreach sample slice 1 in array p_samples loop
    i := i+1;
    if not face_demo.valid_vector(sample) or sample=previous_sample
      or (i>1 and face_demo.distance(first_sample,sample)>0.48)
    then return 'blocked'; end if;
    if i=1 then first_sample := sample; end if;
    previous_sample := sample;
    roll := p_checks[i][3];
    if roll is null or (p_checks[i][1] between 0.1 and 1) is not true
      or (p_checks[i][2] between 0.1 and 1) is not true
    then return 'blocked'; end if;
    score := least(p_checks[i][1],p_checks[i][2]);
    if i<=5 then
      if abs(roll)>8 then return 'blocked'; end if;
      if score>=0.6 then strong := strong+1; end if;
      if score>=0.35 then usable := usable+1; end if;
    elsif score<0.35 then return 'blocked';
    elsif i=6 then
      if roll*sign not between 13 and 28 then return 'blocked'; end if;
    elsif i=7 and p_enroll then
      if -roll*sign not between 13 and 28 then return 'blocked'; end if;
    elsif abs(roll)>8 then return 'blocked';
    end if;
  end loop;
  if usable<3 then return 'blocked'; end if;
  if p_enroll then return 'enroll'; end if;
  if strong>=4 and usable=5 then
    return case when n=5 then 'passive' else 'blocked' end;
  end if;
  return case when n=7 then 'challenge' else 'blocked' end;
end $$;
revoke all on function face_demo.capture_method(real[],float8[],text,boolean) from public,anon,authenticated;

-- Retire both old signatures. No compatibility endpoint may skip the new checks.
drop function public.face_enroll(text,text,real[],boolean);
drop function public.face_match(text,real[]);

create function public.face_enroll(p_name text,p_title text,p_samples real[][],
  p_checks float8[][],p_consent boolean) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare org uuid := face_demo.check_access('admin'); member uuid; template real[];
begin
  if p_consent is not true or face_demo.capture_method(p_samples,p_checks,null,true)<>'enroll'
  then raise exception 'Invalid enrollment'; end if;
  select array_agg(v order by j) into template from (
    select j,avg(p_samples[i][j])::real as v
    from generate_series(1,8) i cross join generate_series(1,128) j group by j
  ) t;
  if not face_demo.valid_vector(template) then raise exception 'Invalid enrollment'; end if;
  perform 1 from public.organizations where id=org for update;
  if exists(select 1 from face_demo.staff where org_id=org and face_demo.distance(embedding,template)<0.45)
  then raise exception 'Khuôn mặt này đã được đăng ký.'; end if;
  insert into face_demo.staff(org_id,full_name,job_title,embedding,created_by)
    values(org,trim(p_name),trim(p_title),template,auth.uid()) returning id into member;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,result,method)
    values(org,auth.uid(),trim(p_name),trim(p_title),'enroll','enrolled','enroll');
  return member;
end $$;

create function public.face_match(p_phone text,p_samples real[][],p_checks float8[][]) returns boolean
language plpgsql security definer set search_path=pg_catalog as $$
declare req face_demo.requests; member face_demo.staff; sample real[]; ok boolean; mode text;
begin
  select * into req from face_demo.requests where phone_hash=sha256(convert_to(p_phone,'UTF8')) and state='pending';
  if not found or req.expires_at<=clock_timestamp() then return false; end if;
  if req.channel='camera' and (auth.uid() is distinct from req.actor or
      (auth.jwt()->>'session_id') is distinct from req.session_key) then return false; end if;
  -- Lock in the same order as revocation and face_finish.
  select * into member from face_demo.staff where id=req.staff_id and org_id=req.org_id for share;
  if not found then return false; end if;
  select * into req from face_demo.requests where phone_hash=sha256(convert_to(p_phone,'UTF8')) and state='pending' for update;
  if not found or req.expires_at<=clock_timestamp() then return false; end if;
  mode := face_demo.capture_method(p_samples,p_checks,req.direction,false);
  ok := mode in ('passive','challenge');
  if ok then
    foreach sample slice 1 in array p_samples loop
      if face_demo.distance(member.embedding,sample)>0.48 then ok := false; end if;
    end loop;
  end if;
  update face_demo.requests set state=case when ok then 'matched' else 'failed' end where id=req.id;
  insert into face_demo.events(org_id,actor,staff_name,job_title,purpose,reference,result,channel,request_id,method)
    values(req.org_id,req.actor,member.full_name,member.job_title,req.purpose,req.reference,
      case when ok then 'matched' else 'failed' end,req.channel,req.id,mode);
  return ok;
end $$;

create or replace function public.face_history(p_before bigint default null) returns jsonb language plpgsql security definer
set search_path=pg_catalog as $$
declare org uuid := face_demo.check_access('admin');
begin
  return coalesce((select jsonb_agg(entry order by entry.id desc) from (
    select e.id,e.staff_name,e.job_title,e.reference,e.purpose,e.channel,e.method,e.result,e.occurred_at,
      coalesce(nullif(p.full_name,''),p.email,'Tài khoản cũ') as requester
    from face_demo.events e left join public.profiles p on p.id=e.actor and p.org_id=org
    where e.org_id=org and (p_before is null or e.id<p_before) order by e.id desc limit 20
  ) entry),'[]'::jsonb);
end $$;

revoke all on function public.face_enroll(text,text,real[],float8[],boolean),
  public.face_match(text,real[],float8[]) from public,anon,authenticated;
grant execute on function public.face_enroll(text,text,real[],float8[],boolean) to authenticated;
grant execute on function public.face_match(text,real[],float8[]) to anon,authenticated;
notify pgrst, 'reload schema';
