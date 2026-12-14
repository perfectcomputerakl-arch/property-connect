const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...corsHeaders }
});
const uid = () => crypto.randomUUID();

async function hashPassword(password, salt) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2", salt:enc.encode(salt), iterations:120000, hash:"SHA-256"}, key, 256);
  return [...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function tokenFor(user, env) {
  const payload = btoa(JSON.stringify({id:user.id,email:user.email,role:user.role,exp:Date.now()+7*86400000}));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.AUTH_SECRET || "CHANGE_THIS_SECRET"), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return payload+"."+btoa(String.fromCharCode(...new Uint8Array(sig)));
}
async function currentUser(request, env) {
  const h=request.headers.get("Authorization")||"";
  const token=h.startsWith("Bearer ")?h.slice(7):"";
  if(!token.includes(".")) return null;
  const [payload,sig]=token.split(".");
  try {
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.AUTH_SECRET||"CHANGE_THIS_SECRET"),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const bytes=Uint8Array.from(atob(sig),c=>c.charCodeAt(0));
    const valid=await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode(payload));
    const u=JSON.parse(atob(payload));
    return valid && u.exp>Date.now()?u:null;
  } catch { return null; }
}

export default {
 async fetch(request, env) {
  if(request.method==="OPTIONS") return new Response(null,{headers:corsHeaders});
  const url=new URL(request.url), path=url.pathname;
  try {
   if(path==="/api/health") return json({success:true,app:"PROPERTY CONNECT",database:"connected"});
   if(path==="/api/register" && request.method==="POST") {
    const b=await request.json();
    if(!b.name||!b.email||!b.password||b.password.length<8) return json({success:false,message:"Name, email and password (8+ characters) are required."},400);
    const id=uid(), salt=uid(), password_hash=salt+":"+await hashPassword(b.password,salt);
    try { await env.DB.prepare("INSERT INTO users(id,name,email,phone,password_hash) VALUES(?,?,?,?,?)").bind(id,b.name.trim(),b.email.toLowerCase().trim(),b.phone||"",password_hash).run(); }
    catch(e){ return json({success:false,message:"This email is already registered."},409); }
    const user={id,email:b.email.toLowerCase().trim(),role:"user"};
    return json({success:true,token:await tokenFor(user,env),user:{id,name:b.name,email:user.email,role:"user"}});
   }
   if(path==="/api/login" && request.method==="POST") {
    const b=await request.json();
    const row=await env.DB.prepare("SELECT * FROM users WHERE email=?").bind((b.email||"").toLowerCase().trim()).first();
    if(!row) return json({success:false,message:"Invalid email or password."},401);
    const [salt,stored]=row.password_hash.split(":");
    if(await hashPassword(b.password||"",salt)!==stored) return json({success:false,message:"Invalid email or password."},401);
    const user={id:row.id,email:row.email,role:row.role};
    return json({success:true,token:await tokenFor(user,env),user:{id:row.id,name:row.name,email:row.email,role:row.role}});
   }
   if(path==="/api/listings" && request.method==="GET") {
    const q=url.searchParams.get("q")||"", city=url.searchParams.get("city")||"", purpose=url.searchParams.get("purpose")||"", type=url.searchParams.get("type")||"";
    let sql="SELECT l.*,u.name AS seller_name FROM listings l JOIN users u ON u.id=l.user_id WHERE l.status='approved'";
    const args=[];
    if(q){sql+=" AND (l.title LIKE ? OR l.description LIKE ?)";args.push("%"+q+"%","%"+q+"%");}
    if(city){sql+=" AND l.city LIKE ?";args.push("%"+city+"%");}
    if(purpose){sql+=" AND l.purpose=?";args.push(purpose);}
    if(type){sql+=" AND l.property_type=?";args.push(type);}
    sql+=" ORDER BY l.created_at DESC LIMIT 100";
    const {results}=await env.DB.prepare(sql).bind(...args).all();
    return json({success:true,listings:results});
   }
   if(path==="/api/listings" && request.method==="POST") {
    const user=await currentUser(request,env); if(!user) return json({success:false,message:"Please log in first."},401);
    const b=await request.json();
    const required=["title","category","purpose","property_type","city","state","contact_name","contact_phone"];
    if(required.some(k=>!b[k])) return json({success:false,message:"Please complete all required fields."},400);
    const id=uid();
    await env.DB.prepare(`INSERT INTO listings(id,user_id,title,description,category,purpose,property_type,price,area_value,area_unit,city,state,address,contact_name,contact_phone)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,user.id,b.title,b.description||"",b.category,b.purpose,b.property_type,Number(b.price)||0,Number(b.area_value)||0,b.area_unit||"sqft",b.city,b.state,b.address||"",b.contact_name,b.contact_phone).run();
    return json({success:true,message:"Listing submitted for admin review.",id});
   }
   if(path==="/api/me/listings") {
    const user=await currentUser(request,env); if(!user) return json({success:false,message:"Please log in."},401);
    const {results}=await env.DB.prepare("SELECT * FROM listings WHERE user_id=? ORDER BY created_at DESC").bind(user.id).all();
    return json({success:true,listings:results});
   }
   if(path==="/api/admin/listings") {
    const user=await currentUser(request,env); if(!user||user.role!=="admin") return json({success:false,message:"Admin access required."},403);
    const {results}=await env.DB.prepare("SELECT l.*,u.email AS seller_email FROM listings l JOIN users u ON u.id=l.user_id ORDER BY l.created_at DESC").all();
    return json({success:true,listings:results});
   }
   if(path.match(/^\/api\/admin\/listings\/[^/]+\/(approve|reject)$/) && request.method==="POST") {
    const user=await currentUser(request,env); if(!user||user.role!=="admin") return json({success:false,message:"Admin access required."},403);
    const [,id,action]=path.match(/^\/api\/admin\/listings\/([^/]+)\/(approve|reject)$/);
    await env.DB.prepare("UPDATE listings SET status=? WHERE id=?").bind(action==="approve"?"approved":"rejected",id).run();
    return json({success:true,message:"Listing status updated."});
   }
   if(path.startsWith("/api/")) return json({success:false,message:"API route not found"},404);
   return env.ASSETS.fetch(request);
  } catch(e) { return json({success:false,message:"Server error",detail:String(e.message||e)},500); }
 }
};
