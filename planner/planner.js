"use strict";
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);
const ns="http://www.w3.org/2000/svg";
const MAX=24, KEY="atlas.scenario.v1";
let catalogue,land,scenario,worker=null,timer=null,deadline=null,busy=false,started=0,answer=null,selected=null,world=true;
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const svg=(tag,attrs={},content)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(content!==undefined)e.textContent=content;return e};
const option=(text,value=text)=>{const o=node("option",null,text);o.value=value;return o};
const clone=o=>JSON.parse(JSON.stringify(o));
const day=(start,offset)=>new Date(Date.parse(start+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);
const dateLabel=(offset)=>day(scenario.departure,offset);
const problem=()=>scenario.problem;
const dest=name=>problem().destinations.find(d=>d.name===name);
const edge=(a,b)=>problem().edges.find(e=>e.from===a&&e.to===b);
const isRequired=d=>d.mandatory||d.name===problem().start||d.name===problem().end;
const xy=name=>{const [lat,lon]=scenario.coordinates[name];return [(lon+180)*1000/360,(90-lat)*500/180]};
async function read(url){const r=await fetch(url);if(!r.ok)throw new Error("Could not load "+url);return r.json()}
function status(message,kind="info"){$("state").textContent=message;$("state").dataset.kind=kind}
function integer(value,min,max,label){
 if(typeof value==="string"&&value.trim()==="")throw new Error(label+" is required.");
 const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)throw new Error(label+" must be an integer from "+min+" to "+max+".");return n
}
function checkedInteger(value,min,max,label){if(typeof value!=="number")throw new Error(label+" must be numeric.");return integer(value,min,max,label)}
function checkScenario(s){
 if(!s||typeof s!=="object"||!s.problem||!s.coordinates||typeof s.coordinates!=="object")throw new Error("Expected an Atlas scenario with problem and coordinates.");
 if(typeof s.departure!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s.departure)||!Number.isFinite(Date.parse(s.departure+"T00:00:00Z"))||day(s.departure,0)!==s.departure||s.departure<"1900-01-01"||s.departure>"2199-12-31")throw new Error("Enter a valid departure date (1900–2199).");
 const p=s.problem;
 if(Object.keys(p).sort().join(",")!=="budget,destinations,edges,end,horizon,start")throw new Error("Unexpected or missing problem fields.");
 checkedInteger(p.horizon,1,365,"Duration");checkedInteger(p.budget,0,10000000,"Budget");
 if(!Array.isArray(p.destinations)||p.destinations.length<2||p.destinations.length>MAX)throw new Error("Select 2–"+MAX+" destinations.");
 const names=new Set();
 for(const d of p.destinations){
  if(typeof d.name!=="string"||!d.name.trim()||d.name.length>80||names.has(d.name)||["__proto__","constructor","prototype"].includes(d.name))throw new Error("Destination names must be unique and valid.");
  names.add(d.name);
  checkedInteger(d.utility,0,10000,"Utility");checkedInteger(d.stay,1,365,"Stay");checkedInteger(d.opens,0,365,"Window opening");checkedInteger(d.closes,1,365,"Window close");
  if(d.opens+d.stay>d.closes)throw new Error(d.name+": the stay must fit inside its visit window.");
  if(typeof d.mandatory!=="boolean")throw new Error("Mandatory must be true or false.");
  if(Object.keys(d).sort().join(",")!=="closes,mandatory,name,opens,stay,utility")throw new Error("Unexpected destination fields.");
  const c=s.coordinates[d.name];if(!Array.isArray(c)||c.length!==2||!c.every(x=>typeof x==="number"&&Number.isFinite(x))||Math.abs(c[0])>90||Math.abs(c[1])>180)throw new Error("Invalid coordinates for "+d.name+".");
 }
 if(!names.has(p.start)||!names.has(p.end)||p.start===p.end)throw new Error("Choose distinct fixed starting and ending cities.");
 if(!Array.isArray(p.edges)||p.edges.length>MAX*(MAX-1))throw new Error("Invalid transport matrix.");
 const seen=new Set();
 for(const e of p.edges){
  const k=JSON.stringify([e.from,e.to]);
  if(Object.keys(e).sort().join(",")!=="cost,from,time,to"||!names.has(e.from)||!names.has(e.to)||e.from===e.to||seen.has(k))throw new Error("Invalid or duplicate directed edge.");
  seen.add(k);checkedInteger(e.time,0,365,"Transit time");checkedInteger(e.cost,0,10000000,"Edge cost");
 }
 return s;
}
function estimate(a,b,coordinates){
 const [lat1,lon1]=coordinates[a].map(x=>x*Math.PI/180),[lat2,lon2]=coordinates[b].map(x=>x*Math.PI/180);
 const h=Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2;
 const km=6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
 return {from:a,to:b,time:Math.max(1,Math.ceil(km/4500)),cost:Math.round(50+.09*km)};
}
function makeEdges(s){const p=s.problem;p.edges=p.destinations.flatMap(a=>p.destinations.filter(b=>a!==b).map(b=>estimate(a.name,b.name,s.coordinates)))}
function defaultDate(){return new Date().toISOString().slice(0,10)}
function small(){
 const names=["Lisbon","Madrid","Barcelona","Paris"];
 const s={version:1,departure:defaultDate(),coordinates:Object.fromEntries(names.map(n=>[n,catalogue.get(n).slice(1)])),problem:{start:names[0],end:names[3],horizon:14,budget:650,destinations:names.map((name,i)=>({name,utility:[0,10,12,0][i],stay:2,opens:0,closes:14,mandatory:i===0||i===3})),edges:[]}};
 makeEdges(s);return s
}
function normalize(raw){
 if(raw?.version!==undefined&&raw.version!==1)throw new Error("Unsupported scenario version.");
 let s;
 if(raw?.problem)s=clone(raw);
 else if(raw?.destinations){
  const p=clone(raw);
  s={version:1,departure:defaultDate(),problem:p,coordinates:Object.fromEntries(p.destinations.map(d=>[d.name,catalogue.get(d.name)?.slice(1)]))};
 }else throw new Error("Invalid Atlas JSON.");
 if(!Array.isArray(s.problem.destinations))throw new Error("Invalid destinations.");
 for(const d of s.problem.destinations)if(d.mandatory===undefined)d.mandatory=false;
 return checkScenario(s);
}
function stopWorker(){
 if(worker)worker.terminate();worker=null;clearInterval(timer);clearTimeout(deadline);timer=deadline=null;busy=false;$("optimize").disabled=false;$("cancel").disabled=true;
}
function invalidate(message="Inputs changed. Optimize to compute a new route."){
 if(busy)stopWorker();
 answer=null;$("result").hidden=true;$("csv").disabled=true;$("timer").textContent="";status(message);
}
function update(mutator,refresh=false){
 const before=clone(scenario);
 try{
  mutator();checkScenario(scenario);invalidate();
  if(refresh)renderForm();
 }catch(e){scenario=before;renderForm();status(e.message,"error")}
}
function chooseOptions(select,names,value){select.replaceChildren(...names.map(n=>option(n)));select.value=value}
function renderCatalog(){
 const q=$("city-search").value.trim().toLowerCase();
 const matching=[...catalogue].filter(([n,c])=>!dest(n)&&(n+" "+c[0]).toLowerCase().includes(q));
 $("catalog").replaceChildren(...matching.map(([n,c])=>option(n+" · "+c[0],n)));
 $("add-city").disabled=matching.length===0||problem().destinations.length>=MAX;
}
function numberInput(value,min,max,label,change){
 const input=node("input");input.type="number";input.min=min;input.max=max;input.step="1";input.value=value;input.setAttribute("aria-label",label);
 input.addEventListener("change",()=>update(()=>change(integer(input.value,min,max,label))));
 return input
}
function renderDestinations(){
 const tbody=$("destinations");tbody.replaceChildren();
 for(const d of problem().destinations){
  const tr=node("tr"),td=node("td",null,d.name);tr.append(td);
  const required=node("input");required.type="checkbox";required.checked=isRequired(d);required.disabled=d.name===problem().start||d.name===problem().end;required.setAttribute("aria-label",d.name+" mandatory");
  required.addEventListener("change",()=>update(()=>{d.mandatory=required.checked}));
  const check=node("td");check.append(required);tr.append(check);
  for(const [key,min,max] of [["utility",0,10000],["stay",1,365],["opens",0,365],["closes",1,365]]){
   const cell=node("td");cell.append(numberInput(d[key],min,max,d.name+" "+key,n=>{d[key]=n}));tr.append(cell);
  }
  const remove=node("button",null,"Remove");remove.setAttribute("aria-label","Remove "+d.name);remove.disabled=d.name===problem().start||d.name===problem().end||problem().destinations.length<=2;
  remove.addEventListener("click",()=>update(()=>{problem().destinations=problem().destinations.filter(x=>x.name!==d.name);problem().edges=problem().edges.filter(e=>e.from!==d.name&&e.to!==d.name);delete scenario.coordinates[d.name]},true));
  const last=node("td");last.append(remove);tr.append(last);tbody.append(tr)
 }
 $("city-count").textContent=problem().destinations.length+" / "+MAX;
}
function renderMatrix(){
 const a=$("origin").value,tbody=$("legs");tbody.replaceChildren();
 for(const d of problem().destinations.filter(d=>d.name!==a)){
  const existing=edge(a,d.name),guess=existing||estimate(a,d.name,scenario.coordinates);
  const tr=node("tr");tr.append(node("td",null,d.name));
  const enabled=node("input");enabled.type="checkbox";enabled.checked=!!existing;enabled.setAttribute("aria-label",a+" to "+d.name+" allowed");
  enabled.addEventListener("change",()=>update(()=>{if(enabled.checked)problem().edges.push(guess);else problem().edges=problem().edges.filter(e=>e!==existing)},true));
  const check=node("td");check.append(enabled);tr.append(check);
  for(const [key,min,max] of [["time",0,365],["cost",0,10000000]]){
   const input=numberInput(guess[key],min,max,a+" to "+d.name+" "+key,n=>{existing[key]=n});input.disabled=!existing;const cell=node("td");cell.append(input);tr.append(cell);
  }
  tbody.append(tr)
 }
}
function renderForm(){
 $("departure").value=scenario.departure;$("horizon").value=problem().horizon;$("budget").value=problem().budget;
 const names=problem().destinations.map(d=>d.name),origin=$("origin").value;
 chooseOptions($("start"),names,problem().start);chooseOptions($("end"),names,problem().end);chooseOptions($("origin"),names,names.includes(origin)?origin:names[0]);
 renderCatalog();renderDestinations();renderMatrix();
}
function addCity(name,coords){
 update(()=>{
  if(problem().destinations.length>=MAX)throw new Error("Maximum "+MAX+" cities.");
  if(dest(name))throw new Error("City already selected.");
  if(!name.trim()||name.length>80||["__proto__","constructor","prototype"].includes(name))throw new Error("Invalid city name.");
  const others=problem().destinations.map(d=>d.name);
  scenario.coordinates[name]=coords;
  problem().destinations.push({name,utility:10,stay:Math.min(2,problem().horizon),opens:0,closes:problem().horizon,mandatory:false});
  for(const n of others)problem().edges.push(estimate(n,name,scenario.coordinates),estimate(name,n,scenario.coordinates));
 },true)
}
function download(name,data,type){
 const url=URL.createObjectURL(new Blob([data],{type}));const a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function csvCell(x){let s=String(x);if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function outputRows(){
 const rows=[["stop","destination","arrival","service_begin","departure","utility","incoming_cost","incoming_days","mandatory"]];
 for(const [i,v] of answer.itinerary.visits.entries()){
  const d=dest(v.name),e=i?edge(answer.itinerary.visits[i-1].name,v.name):null;
  rows.push([i+1,v.name,dateLabel(v.arrival),dateLabel(v.begin),dateLabel(v.depart),d.utility,e?.cost||0,e?.time||0,isRequired(d)])
 }
 return rows;
}
function pathSegments(visits){
 const points=visits.map(v=>xy(v.name));const chunks=[];if(points.length<2)return chunks;
 // Split the polyline at the dateline so an Asia–Americas leg uses the short wrap.
 let current=[points[0]];
 for(let i=1;i<points.length;i++){
  const [ax,ay]=points[i-1],[bx,by]=points[i],dx=bx-ax;
  if(Math.abs(dx)>500){
   const bx2=dx>500?bx-1000:bx+1000,wall=dx>500?0:1000;
   const y=ay+(by-ay)*(wall-ax)/(bx2-ax);
   current.push([wall,y]);chunks.push(current);current=[[1000-wall,y],[bx,by]];
  }else current.push([bx,by])
 }
 chunks.push(current);return chunks
}
function inspect(name){
 selected=name;$("inspect").value=name;
 for(const g of $("markers").children)g.dataset.selected=String(g.dataset.name===name);
 const visits=answer?.itinerary?.visits||[],v=visits.find(v=>v.name===name),i=visits.indexOf(v),d=dest(name),e=i>0?edge(visits[i-1].name,name):null;
 const detail=$("details");detail.replaceChildren(node("h3",null,name),node("p","note",(isRequired(d)?"Mandatory":"Optional")+" · "+(v?"Stop "+(i+1):"Omitted")));
 const pairs=[["Utility contribution",v?d.utility:0],["Priority",d.utility],["Minimum stay",d.stay+" days"],["Allowed window","Day "+d.opens+"–"+d.closes]];
 if(v)pairs.push(["Arrival",dateLabel(v.arrival)],["Begin stay",dateLabel(v.begin)],["Departure",dateLabel(v.depart)],["Waiting",(v.begin-v.arrival)+" days"],["Incoming cost",money(e?.cost||0)]);
 const dl=node("dl");for(const [k,val] of pairs)dl.append(node("dt",null,k),node("dd",null,val));detail.append(dl);
}
function drawMap(){
 const visits=answer.itinerary.visits,route=$("route"),markers=$("markers");route.replaceChildren();markers.replaceChildren();
 for(const points of pathSegments(visits))route.append(svg("polyline",{points:points.map(p=>p.join(",")).join(" "),fill:"none",stroke:"#416f88","stroke-width":1.6,"stroke-dasharray":"3 2","vector-effect":"non-scaling-stroke"}));
 let view=[0,0,1000,500];
 if(!world){
  const points=problem().destinations.map(d=>xy(d.name)),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2;
  const w=Math.min(1000,Math.max(100,Math.max(...xs)-Math.min(...xs)+50,2*(Math.max(...ys)-Math.min(...ys)+40)));
  view=[Math.max(0,Math.min(1000-w,cx-w/2)),Math.max(0,Math.min(500-w/2,cy-w/4)),w,w/2];
 }
 $("map").setAttribute("viewBox",view.join(" "));$("zoom").textContent=world?"Route view":"World view";$("zoom").setAttribute("aria-pressed",String(!world));
 const radius=Math.max(1.2,view[2]/145);
 const ordered=[...problem().destinations.filter(d=>!visits.some(v=>v.name===d.name)),...visits.map(v=>dest(v.name))];
 for(const d of ordered){const [x,y]=xy(d.name),i=visits.findIndex(v=>v.name===d.name),g=svg("g",{transform:"translate("+x+" "+y+")",class:"marker",tabindex:0,role:"button","aria-label":d.name+(i<0?", omitted":", stop "+(i+1))});g.dataset.name=d.name;
  g.append(svg("title",{},d.name),svg("circle",{r:radius,fill:i<0?"#fff":isRequired(d)?"#193d53":"#277e78",stroke:i<0?"#889ba6":"white","stroke-width":radius*.17,"stroke-dasharray":i<0?"2 1":"none"}));
  if(i>=0)g.append(svg("text",{style:"font-size:"+radius*1.05+"px"},i+1));
  g.addEventListener("click",()=>inspect(d.name));g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(d.name)}});markers.append(g)
 }
 inspect(selected||visits[0].name)
}
function drawTimeline(){
 const t=$("timeline"),tbody=$("schedule");t.replaceChildren();tbody.replaceChildren();
 const ticks=node("div","time-row"),axis=node("div","tickrow");for(const f of [0,1/3,2/3,1])axis.append(node("span",null,Math.round(problem().horizon*f)));ticks.append(node("span"),axis,node("span"));t.append(ticks);
 let previous=0;
 for(const [i,v] of answer.itinerary.visits.entries()){
  const row=node("div","time-row"),b=node("button",null,v.name),track=node("div","track");b.addEventListener("click",()=>inspect(v.name));
  for(const [a,z,k] of [[previous,v.arrival,"transit"],[v.arrival,v.begin,"wait"],[v.begin,v.depart,"stay"]]){
   if(z<=a)continue;const seg=node("span","segment "+k);seg.style.left=a/problem().horizon*100+"%";seg.style.width=(z-a)/problem().horizon*100+"%";seg.title=k+" · day "+a+"–"+z;track.append(seg)
  }
  row.append(b,track,node("span",null,v.begin+"–"+v.depart));t.append(row);
  const tr=node("tr"),td=node("td"),button=node("button",null,(i+1)+". "+v.name);button.addEventListener("click",()=>inspect(v.name));td.append(button);tr.append(td);
  const incoming=i?edge(answer.itinerary.visits[i-1].name,v.name):null;
  for(const val of [dateLabel(v.arrival),dateLabel(v.begin),dateLabel(v.depart),dest(v.name).utility,money(incoming?.cost||0)])tr.append(node("td",null,val));
  tbody.append(tr);previous=v.depart;
 }
}
function renderResult(r){
 answer=r;const i=r.itinerary;
 const proof={optimal:"Proven optimal for the supplied scenario.",infeasible:"Proven infeasible: no valid itinerary satisfies these constraints.",feasible:"Feasible route found by beam search; optimality is not proven.",limit:i?"State limit reached; validated incumbent, no optimality proof.":"State limit reached; no feasible incumbent found. Infeasibility is not proven.",no_solution_found:"Beam search found no feasible route. Infeasibility is not proven."}[r.status]||r.status;
 $("result").hidden=false;$("proof").textContent=proof;$("csv").disabled=!i;
 $("stats").textContent="Solver runtime "+r.seconds.toFixed(3)+" s · "+r.stats.expanded.toLocaleString("en-US")+" expanded states · independently validated when a route exists.";
 const metrics=$("metrics");metrics.replaceChildren();
 const stay=i?i.visits.reduce((a,v)=>a+v.depart-v.begin,0):0;
 for(const [label,value] of [["Transport spend",i?money(i.cost):"—"],["Total utility",i?i.utility:"—"],["Transit days",i?i.travel:"—"],["Stay days",i?stay:"—"],["Waiting days",i?i.finish-stay-i.travel:"—"],["Elapsed days",i?i.finish:"—"],["Budget remaining",i?money(problem().budget-i.cost):"—"],["Selected",i?i.visits.length+"/"+problem().destinations.length:"—"]]){
  const box=node("div");box.append(node("small",null,label),node("strong",null,value));metrics.append(box)
 }
 for(const section of [$("map").closest("section"),$("timeline").closest("section")])section.hidden=!i;
 if(i){selected=null;world=true;chooseOptions($("inspect"),problem().destinations.map(d=>d.name),i.visits[0].name);drawMap();drawTimeline();const omitted=problem().destinations.filter(d=>!i.visits.some(v=>v.name===d.name));$("omitted").textContent=omitted.length?"Omitted destinations: "+omitted.map(d=>d.name).join(", "):"All selected cities visited."}
 status(proof,r.status==="optimal"||i?"success":"info");
}
function run(){
 try{checkScenario(scenario)}catch(e){status(e.message,"error");return}
 if(busy)return;
 answer=null;$("result").hidden=true;$("csv").disabled=true;
 busy=true;$("optimize").disabled=true;$("cancel").disabled=false;started=performance.now();status(worker?"Optimizing…":"Loading browser Python runtime…");
 timer=setInterval(()=>$("timer").textContent=((performance.now()-started)/1000).toFixed(1)+" s",100);
 if(!worker){
  worker=new Worker("worker.js");
  worker.onerror=e=>{stopWorker();status("Worker failed: "+e.message,"error")};
  worker.onmessage=({data})=>{
   if(data.type==="ready"){clearTimeout(deadline);deadline=setTimeout(()=>{stopWorker();status("Computation deadline reached. Search stopped without an optimality proof.","error")},30000);status("Running Atlas Python solver…");return}
   clearInterval(timer);clearTimeout(deadline);busy=false;$("optimize").disabled=false;$("cancel").disabled=true;
   $("timer").textContent=((performance.now()-started)/1000).toFixed(2)+" s wall time";
   if(data.type==="result")renderResult(data.result);else{stopWorker();status("Solver error: "+data.message,"error")}
  }
 }
 deadline=setTimeout(()=>{stopWorker();status("Runtime initialization timed out. Retry optimization.","error")},90000);
 worker.postMessage({problem:clone(problem()),algorithm:$("mode").value});
}
function wire(){
 $("city-search").addEventListener("input",renderCatalog);
 $("add-city").addEventListener("click",()=>{const name=$("catalog").value;if(name)addCity(name,catalogue.get(name).slice(1))});
 $("custom").addEventListener("submit",e=>{e.preventDefault();const name=$("custom-name").value.trim(),c=[$("latitude").valueAsNumber,$("longitude").valueAsNumber];addCity(name,c);if(dest(name))e.target.reset()});
 $("load-example").addEventListener("click",async()=>{try{const s=$("example").value==="small"?small():normalize(await read("../examples/ninety_days.json"));scenario=s;invalidate("Example loaded. Optimize when ready.");renderForm()}catch(e){status(e.message,"error")}});
 $("departure").addEventListener("change",()=>update(()=>scenario.departure=$("departure").value));
 $("horizon").addEventListener("change",()=>update(()=>{const old=problem().horizon,n=integer($("horizon").value,1,365,"Duration");problem().horizon=n;for(const d of problem().destinations)if(d.closes===old&&d.opens+d.stay<=n)d.closes=n},true));
 $("budget").addEventListener("change",()=>update(()=>problem().budget=integer($("budget").value,0,10000000,"Budget")));
 for(const key of ["start","end"])$(key).addEventListener("change",()=>update(()=>problem()[key]=$(key).value,true));
 $("mode").addEventListener("change",()=>invalidate("Solver mode changed. Optimize again."));
 $("origin").addEventListener("change",renderMatrix);
 $("estimate").addEventListener("click",()=>{if(confirm("Replace every directed leg, including original values and excluded edges, with synthetic estimates?"))update(()=>makeEdges(scenario),true)});
 $("save").addEventListener("click",()=>{try{checkScenario(scenario);localStorage.setItem(KEY,JSON.stringify(scenario));status("Scenario saved in this browser.")}catch(e){status("Save failed: "+e.message,"error")}});
 $("export").addEventListener("click",()=>download("atlas-scenario.json",JSON.stringify(scenario,null,2)+"\n","application/json"));
 $("import").addEventListener("click",()=>$("file").click());$("file").addEventListener("change",async()=>{try{const f=$("file").files[0];if(!f)return;if(f.size>1_000_000)throw new Error("Scenario file exceeds 1 MB.");const next=normalize(JSON.parse(await f.text()));scenario=next;invalidate("Scenario imported. Optimize when ready.");renderForm()}catch(e){status("Import failed: "+e.message,"error")}finally{$("file").value=""}});
 $("optimize").addEventListener("click",run);$("cancel").addEventListener("click",()=>{stopWorker();answer=null;$("result").hidden=true;$("timer").textContent="";status("Cancelled. No proof or itinerary returned.")});
 $("inspect").addEventListener("change",e=>inspect(e.target.value));$("zoom").addEventListener("click",()=>{world=!world;drawMap()});
 $("csv").addEventListener("click",()=>{if(answer?.itinerary)download("atlas-itinerary.csv",outputRows().map(r=>r.map(csvCell).join(",")).join("\r\n")+"\r\n","text/csv")});
}
(async()=>{
 try{
  const [cities,geo]=await Promise.all([read("catalog.json"),read("../demo/land.json")]);catalogue=new Map(cities.map(([name,...rest])=>[name,rest]));land=geo;
  $("base").append(svg("path",{d:land.path,fill:"#cdd8d0",stroke:"#a9b9b1","stroke-width":.35,"fill-rule":"evenodd"}));
  scenario=small();let saved=false;
  try{const raw=localStorage.getItem(KEY);if(raw){scenario=normalize(JSON.parse(raw));saved=true}}catch{/* invalid or inaccessible stored scenario: use example */}
  wire();renderForm();$("optimize").disabled=false;status(saved?"Saved scenario restored.":"Ready. Edit the example or load the 90-day case.")
 }catch(e){status("Planner initialization failed: "+e.message,"error")}
})();
