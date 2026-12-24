/* Gym system - zero dependencies. Run: node server.js */
const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto");
const PORT=process.env.PORT||3000;
const DATA_FILE=process.env.DATA_FILE||path.join(__dirname,"store.json");
const SEED_FILE=path.join(__dirname,"data.json");
const ROOT=__dirname;

const DEFAULTS={
  settings:{gymName:"الجيم",adminUser:"admin",adminPass:"1234",tz:"Africa/Cairo",currency:"ج.م"},
  plans:[
    {id:"p1",name:"شهر",days:30,price:400},
    {id:"p2",name:"٣ شهور",days:90,price:1050},
    {id:"p3",name:"٦ شهور",days:180,price:1800},
    {id:"p4",name:"سنة",days:365,price:3200}
  ],
  members:[],payments:[],checkins:[]
};
let DB=load();
function load(){
  try{
    const src=fs.existsSync(DATA_FILE)?DATA_FILE:SEED_FILE;
    const d=JSON.parse(fs.readFileSync(src,"utf8"));
    d.settings=Object.assign({},DEFAULTS.settings,d.settings||{});
    d.plans=Array.isArray(d.plans)&&d.plans.length?d.plans:DEFAULTS.plans.slice();
    d.members=Array.isArray(d.members)?d.members:[];
    d.payments=Array.isArray(d.payments)?d.payments:[];
    d.checkins=Array.isArray(d.checkins)?d.checkins:[];
    return d;
  }catch(e){ return JSON.parse(JSON.stringify(DEFAULTS)); }
}
function save(){ const t=DATA_FILE+".tmp"; fs.writeFileSync(t,JSON.stringify(DB,null,2),"utf8"); fs.renameSync(t,DATA_FILE); }
function json(res,code,obj){ const b=JSON.stringify(obj); res.writeHead(code,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}); res.end(b); }
function readBody(req){ return new Promise(function(ok,no){ let d=""; req.on("data",c=>{ d+=c; if(d.length>8e6) req.destroy(); }); req.on("end",()=>{ try{ ok(d?JSON.parse(d):{}); }catch(e){ no(e); } }); }); }
function pad(n){ return String(n).padStart(2,"0"); }
function today(){ const d=new Date(); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function addDays(s,n){ const p=String(s).split("-").map(Number); const d=new Date(p[0],p[1]-1,p[2]); d.setDate(d.getDate()+n); return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function daysLeft(end){ const a=new Date(today()),b=new Date(String(end||today())); return Math.round((b-a)/86400000); }
function planById(id){ return DB.plans.find(p=>p.id===id)||null; }
function newId(p){ return p+crypto.randomBytes(4).toString("hex"); }
function newCode(){ let n=1; while(DB.members.some(m=>m.code==="G"+String(n).padStart(4,"0"))) n++; return "G"+String(n).padStart(4,"0"); }

const TOKENS=new Map();
function auth(req){ const t=req.headers["x-token"]||""; return t&&TOKENS.has(t); }

function publicMember(m){
  const d=daysLeft(m.end);
  return {id:m.id,code:m.code,name:m.name,phone:m.phone,planId:m.planId,planName:(planById(m.planId)||{}).name||"",start:m.start,end:m.end,daysLeft:d,
    status:d<0?"expired":(d<=7?"soon":"ok"),active:!!m.active,note:m.note||""};
}

function serveStatic(req,res,p){
  let f=path.join(ROOT,p==="/"?"index.html":p.replace(/^\/+/,""));
  if(!f.startsWith(ROOT)) return json(res,403,{error:"no"});
  fs.readFile(f,function(e,buf){
    if(e){ res.writeHead(404,{"Content-Type":"text/plain; charset=utf-8"}); return res.end("not found"); }
    const ext=path.extname(f).toLowerCase();
    const t={".html":"text/html; charset=utf-8",".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".png":"image/png",".json":"application/json; charset=utf-8"}[ext]||"application/octet-stream";
    res.writeHead(200,{"Content-Type":t,"Cache-Control":"no-cache"}); res.end(buf);
  });
}

const server=http.createServer(async function(req,res){
  const u=new URL(req.url,"http://x"); const p=u.pathname;
  try{
    if(p==="/api/login"&&req.method==="POST"){
      const b=await readBody(req);
      if(String(b.user||"")!==DB.settings.adminUser||String(b.password||"")!==DB.settings.adminPass) return json(res,401,{error:"بيانات الدخول غلط"});
      const t=crypto.randomBytes(16).toString("hex"); TOKENS.set(t,Date.now());
      return json(res,200,{token:t});
    }
    if(p==="/api/state"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const t=today();
      const todays=DB.checkins.filter(c=>c.date===t).slice().reverse();
      return json(res,200,{settings:DB.settings,plans:DB.plans,members:DB.members.map(publicMember),
        payments:DB.payments.slice().reverse().slice(0,200),checkins:todays.map(c=>({id:c.id,memberId:c.memberId,name:c.name,time:c.time,date:c.date})),
        today:t});
    }
    if(p==="/api/checkin"&&req.method==="POST"){
      const b=await readBody(req);
      const code=String(b.code||"").trim().toUpperCase();
      if(!code) return json(res,400,{error:"اكتب الكود"});
      const m=DB.members.find(x=>x.code.toUpperCase()===code);
      if(!m) return json(res,404,{error:"العضو مش موجود",code:code});
      const pm=publicMember(m);
      if(pm.status==="expired") return json(res,200,{ok:false,blocked:true,member:pm,checkin:null});
      const now=new Date();
      const rec={id:newId("c"),memberId:m.id,name:m.name,date:today(),time:pad(now.getHours())+":"+pad(now.getMinutes()),ts:now.toISOString()};
      DB.checkins.push(rec); save();
      return json(res,200,{ok:true,member:pm,checkin:rec});
    }
    if(p==="/api/member"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const name=String(b.name||"").trim().slice(0,60);
      if(name.length<2) return json(res,400,{error:"اكتب اسم العضو"});
      const plan=planById(b.planId)||DB.plans[0];
      const start=/^\d{4}-\d{2}-\d{2}$/.test(b.start||"")?b.start:today();
      if(b.id){
        const m=DB.members.find(x=>x.id===b.id); if(!m) return json(res,404,{error:"مش موجود"});
        m.name=name; m.phone=String(b.phone||"").trim().slice(0,20); m.note=String(b.note||"").slice(0,200);
        if(b.planId&&plan){ m.planId=plan.id; m.start=start; m.end=addDays(start,plan.days); }
        m.active=b.active===false?false:true;
        save(); return json(res,200,{member:publicMember(m)});
      }
      const m={id:newId("m"),code:newCode(),name:name,phone:String(b.phone||"").trim().slice(0,20),planId:plan.id,start:start,end:addDays(start,plan.days),active:true,note:String(b.note||"").slice(0,200),created:new Date().toISOString()};
      DB.members.push(m);
      if(+b.paid>0) DB.payments.push({id:newId("pay"),memberId:m.id,memberName:m.name,amount:+b.paid,date:today(),method:String(b.method||"كاش").slice(0,20),note:"اشتراك جديد"});
      save(); return json(res,200,{member:publicMember(m)});
    }
    if(p==="/api/member/delete"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      DB.members=DB.members.filter(m=>m.id!==b.id); save();
      return json(res,200,{ok:true});
    }
    if(p==="/api/renew"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const m=DB.members.find(x=>x.id===b.memberId); if(!m) return json(res,404,{error:"مش موجود"});
      const plan=planById(b.planId)||planById(m.planId)||DB.plans[0];
      const base=(daysLeft(m.end)>0?m.end:today());
      m.planId=plan.id; m.start=base; m.end=addDays(base,plan.days); m.active=true;
      if(+b.paid>0) DB.payments.push({id:newId("pay"),memberId:m.id,memberName:m.name,amount:+b.paid,date:today(),method:String(b.method||"كاش").slice(0,20),note:"تجديد "+plan.name});
      save(); return json(res,200,{member:publicMember(m)});
    }
    if(p==="/api/payment"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const m=DB.members.find(x=>x.id===b.memberId); if(!m) return json(res,404,{error:"مش موجود"});
      const amount=+b.amount||0; if(amount<=0) return json(res,400,{error:"اكتب المبلغ"});
      DB.payments.push({id:newId("pay"),memberId:m.id,memberName:m.name,amount:amount,date:today(),method:String(b.method||"كاش").slice(0,20),note:String(b.note||"").slice(0,80)});
      save(); return json(res,200,{ok:true});
    }
    if(p==="/api/payment/delete"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const i=DB.payments.findIndex(x=>x.id===String(b.id||""));
      if(i<0) return json(res,404,{error:"الدفعة مش موجودة"});
      DB.payments.splice(i,1); save();
      return json(res,200,{ok:true});
    }
    if(p==="/api/payment/update"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const pay=DB.payments.find(x=>x.id===String(b.id||""));
      if(!pay) return json(res,404,{error:"الدفعة مش موجودة"});
      const amount=+b.amount;
      if(!(amount>0)) return json(res,400,{error:"اكتب المبلغ"});
      pay.amount=amount;
      if(typeof b.note==="string") pay.note=b.note.slice(0,80);
      save();
      return json(res,200,{ok:true,payment:pay});
    }
    if(p==="/api/plan"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const name=String(b.name||"").trim().slice(0,30),days=+b.days||0,price=+b.price||0;
      if(!name||days<1) return json(res,400,{error:"اسم ومدة مطلوبين"});
      if(b.id){ const pl=planById(b.id); if(pl){ pl.name=name; pl.days=days; pl.price=price; } }
      else DB.plans.push({id:newId("p"),name:name,days:days,price:price});
      save(); return json(res,200,{plans:DB.plans});
    }
    if(p==="/api/settings"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      if(b.gymName) DB.settings.gymName=String(b.gymName).slice(0,40);
      if(b.adminUser) DB.settings.adminUser=String(b.adminUser).slice(0,30);
      if(b.adminPass&&String(b.adminPass).length>=4) DB.settings.adminPass=String(b.adminPass);
      save(); return json(res,200,{ok:true});
    }
    if(p==="/api/export"&&req.method==="GET"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const copy=JSON.parse(JSON.stringify(DB));
      delete copy.settings.adminPass;
      const body=JSON.stringify({app:"gym",version:1,exported:new Date().toISOString(),data:copy},null,2);
      res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Content-Disposition":'attachment; filename="gym-backup-'+today()+'.json"',"Cache-Control":"no-store"});
      return res.end(body);
    }
    if(p==="/api/import"&&req.method==="POST"){
      if(!auth(req)) return json(res,401,{error:"لازم تدخل"});
      const b=await readBody(req);
      const d=b&&b.data?b.data:(b&&Array.isArray(b.members)?b:null);
      if(!d||!Array.isArray(d.members)) return json(res,400,{error:"الملف مش نسخة صحيحة"});
      try{ fs.writeFileSync(DATA_FILE+".before-restore-"+Date.now()+".json",JSON.stringify(DB,null,2),"utf8"); }catch(e){}
      const oldPass=DB.settings.adminPass;
      DB.settings=Object.assign({},DEFAULTS.settings,d.settings||{});
      DB.settings.adminPass=oldPass;
      DB.plans=Array.isArray(d.plans)&&d.plans.length?d.plans:DEFAULTS.plans.slice();
      DB.members=Array.isArray(d.members)?d.members:[];
      DB.payments=Array.isArray(d.payments)?d.payments:[];
      DB.checkins=Array.isArray(d.checkins)?d.checkins:[];
      save();
      return json(res,200,{ok:true,members:DB.members.length,payments:DB.payments.length});
    }
    if(p.startsWith("/api/")) return json(res,404,{error:"not found"});
    return serveStatic(req,res,p);
  }catch(e){ return json(res,500,{error:"خطأ في السيرفر"}); }
});
server.listen(PORT,function(){ console.log("gym running on "+PORT); });
