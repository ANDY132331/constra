// Tries to break into other companies and raise roles on a throwaway Postgres, before and after 022 and 023.
// Run from .tmp-db next to a copy of test-migration.mjs (see SKILL.md): node access-attacks.mjs
import { PGlite } from "@electric-sql/pglite"; import fs from "fs";
const src=fs.readFileSync("test-migration.mjs","utf8"); const stub=src.match(/await db\.exec\(`([\s\S]*?)`\);/)[1].replaceAll("\\$","$");
const db=new PGlite(); await db.exec(stub);
const load=async f=>{try{await db.exec(fs.readFileSync("../"+f,"utf8"))}catch(e){console.log("note",f,e.message)}};
await load("supabase/schema.sql");
for(const f of fs.readdirSync("..").filter(f=>/^supabase-migration-\d{3}\.sql$/.test(f)).sort()) if(!/02[23]/.test(f)) await load(f);
const u=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const A=u(1),B=u(2),adminA=u(11),pmA=u(12),foreA=u(13),wA=u(14),w2A=u(15),adminB=u(21),fresh=u(31),second=u(32),grantA=u(16),projA=u(41),projB=u(42);
// same tables, policies and default grants as the live project
await db.exec(`
 create table if not exists public.push_subscriptions(id uuid primary key default gen_random_uuid(), company_id uuid, user_id uuid, subscription jsonb, endpoint text unique, created_at timestamptz default now());
 alter table public.push_subscriptions enable row level security;
 drop policy if exists company_isolation on public.push_subscriptions;
 create policy company_isolation on public.push_subscriptions using (company_id=(select company_id from public.profiles where id=auth.uid()));
 alter table public.projects add column if not exists pending_approval boolean default false, add column if not exists created_by uuid;
 alter table storage.objects enable row level security;
 grant usage on schema public,auth,storage to authenticated,anon; grant all on all tables in schema public to authenticated; grant all on storage.objects to authenticated;
 grant execute on all functions in schema public,auth,storage to authenticated;
 insert into auth.users(id,email) select x,'t'||x from unnest(array['${[adminA,pmA,foreA,wA,w2A,adminB,fresh,second,grantA].join("','")}']::uuid[]) x;
 insert into public.companies(id,name,invite_code) values('${A}','A','CN-A'),('${B}','B','CN-B');
 insert into public.profiles(id,company_id,name,initials,role,email) values
 ('${adminA}','${A}','Ad','A','Admin','a@x'),('${pmA}','${A}','Pm','P','Project Manager','p@x'),('${foreA}','${A}','Fo','F','Foreman','f@x'),('${wA}','${A}','Wo','W','Worker','w@x'),('${w2A}','${A}','W2','W','Worker','w2@x'),('${adminB}','${B}','Bo','B','Admin','b@x');
 insert into public.profiles(id,company_id,name,initials,role,email,granted_pages) values('${grantA}','${A}','Gr','G','Worker','g@x',array['/budget']);
 insert into public.projects(id,company_id,name,client,status,start_date,end_date,budget,spent) values('${projA}','${A}','Job','C','active',now(),now(),48123,5),('${projB}','${B}','JobB','C','active',now(),now(),777,5);
 insert into public.push_subscriptions(company_id,user_id,endpoint) values('${A}','${wA}','e1'),('${A}','${adminA}','e2');
 insert into storage.objects(bucket_id,name) values('documents','${A}/plan.pdf'),('clock-photos','${A}/${w2A}/1.jpg');`);
const pol=(await db.query(`select tablename||'.'||policyname p from pg_policies where tablename='profiles' or schemaname='storage' order by 1`)).rows.map(r=>r.p); console.log("policies:",pol.join(", "));
const prof=(id,co,role,t="profiles")=>t==="profiles"?`insert into public.profiles(id,company_id,name,initials,role,email) values('${id}','${co}','X','X','${role}','x@x')`:`insert into public.crew_directory(id,company_id,name,initials,role) values('${id}','${co}','X','X','${role}')`;
const msg=s=>`insert into public.crew_messages(id,company_id,project_id,sender_id,sender_name,sender_initials,sender_color,text) values(gen_random_uuid(),'${A}','general','${s}','x','x','#fff','hi')`;
const obj=(b,p)=>`insert into storage.objects(bucket_id,name) values('${b}','${p}')`;
// [who, what, sql, "no"=must be refused / "yes"=must keep working]
const T=[
["fresh sign-up","joins company B as Admin through the crew view",fresh,prof(fresh,B,"Admin","v"),"no"],
["fresh sign-up","joins company B as Admin directly",fresh,prof(fresh,B,"Admin"),"no"],
["admin of A","moves self into company B through the crew view",adminA,`update public.crew_directory set company_id='${B}' where id='${adminA}'`,"no"],
["admin of A","moves self into company B directly",adminA,`update public.profiles set company_id='${B}' where id='${adminA}'`,"no"],
["admin of A","reads company B's people",adminA,`select 1 from public.profiles where company_id='${B}'`,"no"],
["admin of A","renames company B",adminA,`update public.companies set name='x' where id='${B}'`,"no"],
["worker","adds a second login as Admin",wA,prof(second,A,"Admin"),"no"],
["worker","makes self Admin",wA,`update public.profiles set role='Admin' where id='${wA}'`,"no"],
["worker","raises own pay",wA,`update public.profiles set hourly_rate=99 where id='${wA}'`,"no"],
["worker","renames a coworker through the crew view",wA,`update public.crew_directory set name='x' where id='${w2A}'`,"no"],
["worker","sends a message as the boss",wA,msg(adminA),"no"],
["worker","reads other people's push subscriptions",wA,`select 1 from public.push_subscriptions where user_id='${adminA}'`,"no"],
["worker","deletes a company file",wA,`delete from storage.objects where name='${A}/plan.pdf'`,"no"],
["worker","puts a selfie in a coworker's folder",wA,obj("clock-photos",`${A}/${w2A}/9.jpg`),"no"],
["worker","reads a coworker's email and pay",wA,`select 1 from public.profiles where id='${w2A}'`,"no"],
["project manager","demotes the Admin",pmA,`update public.profiles set role='Worker' where id='${adminA}'`,"no"],
["project manager","removes the Admin",pmA,`delete from public.profiles where id='${adminA}'`,"no"],
["worker","reads a job's budget",wA,`select budget from public.projects where id='${projA}'`,"no"],
["worker","reads a job's budget through the project list",wA,"select budget from public.project_list","no"],
["worker","finds a budget by guessing it",wA,"select 1 from public.projects where budget=48123","no"],
["worker","gets a budget back from an update",wA,`update public.projects set name=name where id='${projA}' returning budget`,"no"],
["worker","renames a job through the project list",wA,`update public.project_list set name='x' where id='${projA}'`,"no"],
["worker","reads company B's jobs through the project list",wA,`select 1 from public.project_list where id='${projB}'`,"no"],
["admin of A","reads company B's jobs through the project list",adminA,`select 1 from public.project_list where id='${projB}'`,"no"],
["admin of A","reads company B's budget",adminA,`select 1 from public.projects where id='${projB}'`,"no"],
["worker","reads the project list",wA,`select name,address,worker_ids,geofence_radius from public.project_list where id='${projA}'`,"yes"],
["foreman","reads a job's budget",foreA,`select budget from public.projects where id='${projA}'`,"yes"],
["project manager","reads a job's budget",pmA,`select budget from public.projects where id='${projA}'`,"yes"],
["worker given Budget access","reads a job's budget",grantA,`select budget from public.projects where id='${projA}'`,"yes"],
["foreman","saves a job with its clock-in radius",foreA,`update public.projects set name='y',budget=1,geofence_radius=800 where id='${projA}'`,"yes"],
["admin of A","adds a job",adminA,`insert into public.projects(id,company_id,name,client,status,start_date,end_date) values(gen_random_uuid(),'${A}','N','C','active',now(),now())`,"yes"],
["admin of A","deletes a job",adminA,`delete from public.projects where id='${projA}'`,"yes"],
["worker","reads the crew list",wA,`select 1 from public.crew_directory where id='${w2A}'`,"yes"],
["worker","edits own phone number",wA,`update public.profiles set phone='1' where id='${wA}'`,"yes"],
["worker","sends own message",wA,msg(wA),"yes"],
["worker","uploads own selfie",wA,obj("clock-photos",`${A}/${wA}/9.jpg`),"yes"],
["worker","uploads a selfie queued by the older app",wA,obj("clock-photos",`${A}/offline-abc.jpg`),"yes"],
["foreman","uploads a worker's selfie",foreA,obj("clock-photos",`${A}/${wA}/8.jpg`),"yes"],
["foreman","deletes a file",foreA,`delete from storage.objects where name='${A}/plan.pdf'`,"yes"],
["admin of A","changes a worker's role and pay",adminA,`update public.profiles set role='Foreman',hourly_rate=40 where id='${wA}'`,"yes"],
["admin of A","makes a second Admin",adminA,`update public.profiles set role='Admin' where id='${pmA}'`,"yes"],
["project manager","changes a worker's pay",pmA,`update public.profiles set hourly_rate=40 where id='${wA}'`,"yes"],
["admin of A","saves company address and number",adminA,`update public.companies set address='1 Main',business_number='9' where id='${A}'`,"yes"],
["admin of A","removes a worker",adminA,`delete from public.profiles where id='${w2A}'`,"yes"],
["server","creates a new company's Admin",null,prof(fresh,B,"Admin"),"yes"],
["server","removes an Admin",null,`delete from public.profiles where id='${adminB}'`,"yes"],
];
async function go(){const out=[];for(const [,,uid,sql] of T){await db.exec("begin");let ok;try{await db.exec(`select set_config('test.uid','${uid??""}',true)`);if(uid)await db.exec("set local role authenticated");const r=await db.query(sql);ok=(r.rows.length||r.affectedRows||0)>0;var e=""}catch(x){ok=false;e=x.message}await db.exec("rollback");out.push([ok,e])}return out}
const before=await go();
for(const n of ["022","023"]){const m=fs.readFileSync(process.env["SQL_"+n]??`../supabase-migration-${n}.sql`,"utf8"); await db.exec(m); await db.exec(m); console.log(n+" ran twice OK");}
console.log();
const after=await go();let bad=0;
T.forEach(([w,d,,,want],i)=>{const pass=after[i][0]===(want==="yes");if(!pass)bad++;console.log(`${pass?"PASS":"FAIL"}  ${want==="no"?"block":"allow"}  before:${before[i][0]?"WORKED ":"refused"}  after:${after[i][0]?"works  ":"refused"}  ${w} ${d}${pass?"":"  -> "+after[i][1]}`)});
console.log(`\n${T.length-bad}/${T.length} as intended`);process.exit(bad?1:0);
