"use strict";
const $=id=>document.getElementById(id),MAX=24,KEY="atlas.scenario.v1",LIB="atlas.saved-trips.v2";
const ns="http://www.w3.org/2000/svg",money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const svg=(tag,attrs={},content)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(content!==undefined)e.textContent=content;return e};
const option=(text,value=text)=>{const e=node("option",null,text);e.value=value;return e};
const clone=o=>JSON.parse(JSON.stringify(o));
const date=(start,offset)=>new Date(Date.parse(start+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);
const offset=(start,end)=>Math.round((Date.parse(end+"T00:00:00Z")-Date.parse(start+"T00:00:00Z"))/86400000);
const defaultDate=()=>new Date().toISOString().slice(0,10);
let catalogue,scenario,answer=null,selected=null,view=[0,0,1000,500],saved=[],compareWorker=null,compareBusy=false,compareCancelled=false,activeWorker=null,activeJob=null,mainBusy=false;
const problem=()=>scenario.problem,meta=()=>scenario.meta;
const dest=name=>problem().destinations.find(d=>d.name===name);
const edge=(a,b,p=problem())=>p.edges.find(e=>e.from===a&&e.to===b);
const required=(d,p=problem())=>d.mandatory||d.name===p.start||d.name===p.end;
const info=(name,s=scenario)=>catalogue.get(name)||{country:s.meta?.countries?.[name]||"Custom / unspecified",region:"Custom",coords:s.coordinates[name]};
const coord=(n,s=scenario)=>s.coordinates[n]||catalogue.get(n)?.coords;
const xy=(name,s=scenario)=>{const [lat,lon]=coord(name,s);return [(lon+180)*1000/360,(90-lat)*500/180]};
const dateLabel=(n,s=scenario)=>date(s.departure,n);
const costEstimate=(i,s=scenario)=>({lodging:i.finish*s.meta.lodging,living:i.finish*s.meta.living,total:i.cost+i.finish*(s.meta.lodging+s.meta.living)});
async function read(url){const r=await fetch(url);if(!r.ok)throw new Error("Could not load "+url);return r.json()}
function status(message,kind="info"){$("state").textContent=message;$("state").dataset.kind=kind}
function integer(value,min,max,label){if(typeof value==="string"&&!value.trim())throw new Error(label+" is required.");const n=Number(value);if(!Number.isSafeInteger(n)||n<min||n>max)throw new Error(label+" must be an integer from "+min+" to "+max+".");return n}
function checked(value,min,max,label){if(typeof value!=="number")throw new Error(label+" must be numeric.");return integer(value,min,max,label)}
function validDate(s){return typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&date(s,0)===s&&s>="1900-01-01"&&s<="2199-12-31"}
function validName(n){return typeof n==="string"&&n.trim()&&n.length<=80&&!["__proto__","constructor","prototype"].includes(n)}
const defaultMeta=()=>({lodging:25,living:25,notes:{},countries:{}});
function checkScenario(s,draft=false){
 if(!s||typeof s!=="object"||!s.problem||!s.coordinates||typeof s.coordinates!=="object"||!s.meta)throw new Error("Expected an Atlas scenario with problem, coordinates and trip settings.");
 if(!validDate(s.departure))throw new Error("Enter a valid departure date (1900–2199).");
 const p=s.problem;
 if(Object.keys(p).sort().join(",")!=="budget,destinations,edges,end,horizon,start")throw new Error("Unexpected or missing problem fields.");
 checked(p.horizon,1,365,"Duration");checked(p.budget,0,10000000,"Transportation budget");checked(s.meta.lodging,0,10000,"Lodging");checked(s.meta.living,0,10000,"Living costs");
 if(!Array.isArray(p.destinations)||p.destinations.length>(MAX)||(!draft&&p.destinations.length<2))throw new Error("Select 2–"+MAX+" destinations.");
 const names=new Set();
 for(const d of p.destinations){
  if(!validName(d.name)||names.has(d.name))throw new Error("Destination names must be unique and valid.");names.add(d.name);
  checked(d.utility,0,10000,"Priority");checked(d.stay,1,365,"Minimum stay");checked(d.opens,0,365,"Window opening");checked(d.closes,1,365,"Window close");
  if(d.opens+d.stay>d.closes)throw new Error(d.name+": the minimum stay must fit within its date window.");
  if(typeof d.mandatory!=="boolean"||Object.keys(d).sort().join(",")!=="closes,mandatory,name,opens,stay,utility")throw new Error("Invalid destination fields.");
  const c=s.coordinates[d.name];if(!Array.isArray(c)||c.length!==2||!c.every(x=>typeof x==="number"&&Number.isFinite(x))||Math.abs(c[0])>90||Math.abs(c[1])>180)throw new Error("Invalid coordinates for "+d.name+".");
  if(s.meta.notes[d.name]!==undefined&&(typeof s.meta.notes[d.name]!=="string"||s.meta.notes[d.name].length>1000))throw new Error("Notes must be no longer than 1,000 characters.");
  if(s.meta.countries[d.name]!==undefined&&(typeof s.meta.countries[d.name]!=="string"||s.meta.countries[d.name].length>80))throw new Error("Invalid country.");
 }
 if((p.start&&!names.has(p.start))||(p.end&&!names.has(p.end))||p.start&&p.start===p.end||(!draft&&(!p.start||!p.end)))throw new Error("Choose distinct fixed starting and ending cities.");
 if(!Array.isArray(p.edges)||p.edges.length>MAX*(MAX-1))throw new Error("Invalid transportation matrix.");
 const seen=new Set();for(const e of p.edges){
  const k=JSON.stringify([e.from,e.to]);if(Object.keys(e).sort().join(",")!=="cost,from,time,to"||!names.has(e.from)||!names.has(e.to)||e.from===e.to||seen.has(k))throw new Error("Invalid or duplicate directed edge.");seen.add(k);checked(e.time,0,365,"Transit days");checked(e.cost,0,10000000,"Edge cost")
 }return s
}
function estimate(a,b,coordinates){
 const [lat1,lon1]=coordinates[a].map(x=>x*Math.PI/180),[lat2,lon2]=coordinates[b].map(x=>x*Math.PI/180);
 const h=Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2;
 const km=6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
 return {from:a,to:b,time:Math.max(1,Math.ceil(km/4500)),cost:Math.round(50+.09*km)}
}
function makeEdges(s){const p=s.problem;p.edges=p.destinations.flatMap(a=>p.destinations.filter(b=>a!==b).map(b=>estimate(a.name,b.name,s.coordinates)))}
function blank(days=30,budget=2000){return {version:1,departure:defaultDate(),coordinates:{},meta:defaultMeta(),problem:{start:"",end:"",horizon:days,budget,destinations:[],edges:[]}}}
function preset(days,budget,rows,lodging,living){
 const s=blank(days,budget);s.meta.lodging=lodging;s.meta.living=living;
 s.problem.start=rows[0][0];s.problem.end=rows.at(-1)[0];
 for(const [name,stay,utility,mandatory,opens=0,closes=days] of rows){s.coordinates[name]=catalogue.get(name).coords.slice();s.problem.destinations.push({name,utility,stay,opens,closes,mandatory})}
 makeEdges(s);return checkScenario(s)
}
const presets={
 scratch:()=>blank(),
 small:()=>preset(14,650,[["Lisbon",2,0,true],["Madrid",2,10,false],["Barcelona",2,12,false],["Paris",2,0,true]],35,30),
 expedition:()=>preset(90,4500,[["Moshi",7,18,true,0,27],["Nairobi",3,12,true,0,27],["Zanzibar",3,10,false,0,27],["Jakarta",3,12,true,20,55],["Ubud",3,11,false,20,55],["Manila",3,12,true,20,55],["Bangkok",3,12,true,20,55],["Luang Prabang",3,11,false,20,55],["Hanoi",3,12,false,20,55],["Siem Reap",3,11,false,20,55],["Almaty",3,12,true,43,78],["Bishkek",3,12,false,43,78],["Dushanbe",3,11,false,43,78],["Samarkand",3,12,true,43,78],["Tashkent",2,10,false,43,78],["Ashgabat",2,10,false,43,78],["Istanbul",3,12,false,65,90],["Budapest",3,12,true,65,90],["Sarajevo",3,10,false,65,90],["Lisbon",2,0,true,65,90]],24,25),
 sea:()=>preset(30,1600,[["Jakarta",2,10,true],["Ubud",4,12,false],["Manila",3,12,true],["Cebu City",3,10,false],["Bangkok",3,12,true],["Chiang Mai",3,10,false],["Luang Prabang",3,12,false],["Hanoi",3,12,true],["Siem Reap",3,12,false],["Singapore",2,0,true]],22,22),
 central:()=>preset(21,1100,[["Almaty",3,10,true],["Bishkek",3,12,true],["Karakol",3,10,false],["Osh",2,9,false],["Dushanbe",3,11,false],["Samarkand",3,12,true],["Bukhara",2,10,false],["Ashgabat",2,10,false],["Tashkent",2,0,true]],20,18),
 africa:()=>preset(30,1500,[["Nairobi",3,10,true],["Naivasha",2,9,false],["Moshi",7,15,true],["Zanzibar",4,12,false],["Kigali",3,11,false],["Entebbe",2,10,false],["Livingstone",3,12,false],["Cape Town",4,0,true]],28,25),
};
function normalize(raw){
 if(raw?.version!==undefined&&raw.version!==1)throw new Error("Unsupported scenario version.");let s;
 if(raw?.problem)s=clone(raw);else if(raw?.destinations){const p=clone(raw);s={version:1,departure:defaultDate(),problem:p,coordinates:Object.fromEntries(p.destinations.map(d=>[d.name,catalogue.get(d.name)?.coords]))}}else throw new Error("Invalid Atlas JSON.");
 if(!Array.isArray(s.problem.destinations))throw new Error("Invalid destinations.");
 s.meta={...defaultMeta(),...s.meta};for(const k of ["notes","countries"]){if(!s.meta[k]||typeof s.meta[k]!=="object"||Array.isArray(s.meta[k]))throw new Error("Invalid trip metadata.");s.meta[k]=Object.fromEntries(Object.entries(s.meta[k]).filter(([n])=>validName(n)))}
 for(const d of s.problem.destinations)if(d.mandatory===undefined)d.mandatory=false;
 return checkScenario(s,true)
}
function invalidate(message="Inputs changed. Optimize to compute a new route."){
 if(mainBusy)cancelMain(false);answer=null;$("result").hidden=true;$("csv").disabled=true;$("itinerary-json").disabled=true;$("print").disabled=true;$("timer").textContent="";status(message);drawMap()
}
function update(mutator,refresh=false){
 const before=clone(scenario);
 try{mutator();checkScenario(scenario,true);invalidate();if(refresh)renderForm();else renderBudget()}
 catch(e){scenario=before;renderForm();status(e.message,"error")}
}
function chooseOptions(select,names,value,blankLabel){select.replaceChildren(...(blankLabel?[option(blankLabel,"")]:[]),...names.map(n=>option(n)));select.value=value}
function country(n,s=scenario){return info(n,s).country}
function namesAll(){return [...new Set([...catalogue.keys(),...problem().destinations.map(d=>d.name)])]}
function filtered(){
 const q=$("city-search").value.trim().toLowerCase(),r=$("region-filter").value,c=$("country-filter").value;
 return namesAll().filter(n=>{const a=info(n);return (!r||a.region===r)&&(!c||a.country===c)&&(n+" "+a.country+" "+a.region).toLowerCase().includes(q)})
}
function renderFilters(){
 for(const [id,key,label] of [["region-filter","region","All regions"],["country-filter","country","All countries"]]){
  const old=$(id).value,values=[...new Set(namesAll().map(n=>info(n)[key]))].sort();$(id).replaceChildren(option(label,""),...values.map(v=>option(v)));$(id).value=values.includes(old)?old:""
 }
}
function renderCatalog(){
 const matching=filtered().filter(n=>!dest(n)),old=$("catalog").value;
 $("catalog").replaceChildren(...matching.map(n=>option(n+" · "+country(n),n)));if(matching.includes(old))$("catalog").value=old;
 $("add-city").disabled=!matching.length||problem().destinations.length>=MAX;$("matches").textContent=matching.length+" matching cities available";
 renderInspectOptions();drawMap()
}
function renderInspectOptions(){
 const names=[...new Set([...problem().destinations.map(d=>d.name),...filtered()])];$("inspect").replaceChildren(...names.map(n=>option(n+" · "+country(n),n)));
 if(!names.includes(selected))selected=names[0]||null;$("inspect").value=selected||"";inspect(selected)
}
function numberInput(value,min,max,label,change){
 const input=node("input");input.type="number";input.min=min;input.max=max;input.step="1";input.value=value;input.setAttribute("aria-label",label);
 input.addEventListener("change",()=>update(()=>change(integer(input.value,min,max,label)),true));return input
}
function renderDestinations(){
 const tbody=$("destinations");tbody.replaceChildren();for(const d of problem().destinations){
  const tr=node("tr"),td=node("td"),b=node("button",null,d.name);b.addEventListener("click",()=>{inspect(d.name);$("details").scrollIntoView({block:"nearest"})});td.append(b,node("small",null,country(d.name)));tr.append(td);
  const check=node("input");check.type="checkbox";check.checked=required(d);check.disabled=d.name===problem().start||d.name===problem().end;check.setAttribute("aria-label",d.name+" mandatory");check.addEventListener("change",()=>update(()=>{d.mandatory=check.checked},true));const cell=node("td");cell.append(check);tr.append(cell);
  for(const [key,min,max] of [["utility",0,10000],["stay",1,365]]){const c=node("td");c.append(numberInput(d[key],min,max,d.name+" "+key,n=>d[key]=n));tr.append(c)}
  const window=node("td",null,d.opens===0&&d.closes===problem().horizon?"Flexible":dateLabel(d.opens)+" – "+dateLabel(d.closes));tr.append(window);
  const remove=node("button",null,"Remove");remove.setAttribute("aria-label","Remove "+d.name);remove.disabled=d.name===problem().start||d.name===problem().end;remove.addEventListener("click",()=>removeCity(d.name));const last=node("td");last.append(remove);tr.append(last);tbody.append(tr)
 }$("city-count").textContent=problem().destinations.length+" / "+MAX+" cities";
 if(!problem().destinations.length){const tr=node("tr"),td=node("td","note","No destinations yet. Choose your start and finish or add a city on the map.");td.colSpan=6;tr.append(td);tbody.append(tr)}
}
function renderMatrix(){
 const a=$("origin").value,tbody=$("legs");tbody.replaceChildren();if(!a)return;
 for(const d of problem().destinations.filter(d=>d.name!==a)){
  const existing=edge(a,d.name),guess=existing||estimate(a,d.name,scenario.coordinates),tr=node("tr");tr.append(node("td",null,d.name));
  const enabled=node("input");enabled.type="checkbox";enabled.checked=!!existing;enabled.setAttribute("aria-label",a+" to "+d.name+" allowed");enabled.addEventListener("change",()=>update(()=>{if(enabled.checked)problem().edges.push(guess);else problem().edges=problem().edges.filter(e=>e!==existing)},true));const cell=node("td");cell.append(enabled);tr.append(cell);
  for(const [key,min,max] of [["time",0,365],["cost",0,10000000]]){const input=numberInput(guess[key],min,max,a+" to "+d.name+" "+key,n=>existing[key]=n);input.disabled=!existing;const td=node("td");td.append(input);tr.append(td)}tbody.append(tr)
 }
}
function renderBudget(){const d=problem().horizon,m=meta();$("budget-estimate").textContent="At full duration: "+money(problem().budget)+" transport budget + "+money(d*m.lodging)+" lodging + "+money(d*m.living)+" living = "+money(problem().budget+d*(m.lodging+m.living))+" estimated ceiling."}
function renderEndpoints(){
 const list=namesAll().sort((a,b)=>a.localeCompare(b));for(const [key,label] of [["start","Choose start city"],["end","Choose finish city"]]){$(key).replaceChildren(option(label,""),...list.map(n=>option(n+" · "+country(n),n)));$(key).value=problem()[key]}
}
function renderForm(){
 $("departure").value=scenario.departure;$("end-date").value=dateLabel(problem().horizon);$("horizon").value=problem().horizon;$("budget").value=problem().budget;$("lodging").value=meta().lodging;$("living").value=meta().living;
 const names=problem().destinations.map(d=>d.name),origin=$("origin").value;renderEndpoints();chooseOptions($("origin"),names,names.includes(origin)?origin:names[0]||"");
 renderFilters();renderDestinations();renderCatalog();renderMatrix();renderBudget();$("optimize").disabled=mainBusy||compareBusy
}
function appendCity(name,coords,customCountry){
 if(problem().destinations.length>=MAX)throw new Error("Maximum "+MAX+" selected cities.");
 if(dest(name))return;
 if(!validName(name)||!Array.isArray(coords)||coords.length!==2||!coords.every(Number.isFinite)||Math.abs(coords[0])>90||Math.abs(coords[1])>180)throw new Error("Invalid city name or coordinates.");
 const others=problem().destinations.map(d=>d.name);scenario.coordinates[name]=coords.slice();if(customCountry)meta().countries[name]=customCountry;
 problem().destinations.push({name,utility:10,stay:Math.min(2,problem().horizon),opens:0,closes:problem().horizon,mandatory:false});
 for(const n of others)problem().edges.push(estimate(n,name,scenario.coordinates),estimate(name,n,scenario.coordinates))
}
function addCity(name,coords,customCountry){update(()=>{appendCity(name,coords,customCountry);selected=name},true)}
function removeCity(name){update(()=>{if(name===problem().start||name===problem().end)throw new Error("Change the fixed endpoint before removing this city.");problem().destinations=problem().destinations.filter(d=>d.name!==name);problem().edges=problem().edges.filter(e=>e.from!==name&&e.to!==name);delete scenario.coordinates[name];delete meta().notes[name];delete meta().countries[name];if(selected===name&&!catalogue.has(name))selected=null},true)}
function setEndpoint(key,name){update(()=>{if(!name){problem()[key]="";return}if(!dest(name))appendCity(name,coord(name));problem()[key]=name;selected=name},true);fitMap()}
function adjustHorizon(n){const old=problem().horizon;problem().horizon=n;for(const d of problem().destinations)if(d.closes===old&&d.opens+d.stay<=n)d.closes=n}
function setPreset(s){scenario=s;answer=null;selected=s.problem.start||null;view=[0,0,1000,500];$("city-search").value="";$("region-filter").value="";$("country-filter").value="";invalidate("Trip loaded. Edit your choices, then optimize.");renderForm();if(problem().destinations.length)fitMap()}
function download(name,data,type){const url=URL.createObjectURL(new Blob([data],{type})),a=node("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function csvCell(value){let s=String(value);if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'}
function outputRows(){
 const rows=[["stop","destination","country","arrival","service_begin","departure","priority","incoming_cost","incoming_days","must_visit","notes"]];
 for(const [i,v] of answer.itinerary.visits.entries()){const d=dest(v.name),e=i?edge(answer.itinerary.visits[i-1].name,v.name):null;rows.push([i+1,v.name,country(v.name),dateLabel(v.arrival),dateLabel(v.begin),dateLabel(v.depart),d.utility,e?.cost||0,e?.time||0,required(d),meta().notes[v.name]||""])}
 const i=answer.itinerary,c=costEstimate(i);rows.push([],["transport_cost",i.cost],["lodging_estimate",c.lodging],["living_estimate",c.living],["trip_estimate",c.total],["transport_budget",problem().budget],["status",answer.status]);return rows
}
function pathSegments(visits){
 const points=visits.map(v=>xy(v.name)),chunks=[];if(points.length<2)return chunks;let current=[points[0]];
 for(let i=1;i<points.length;i++){const [ax,ay]=points[i-1],[bx,by]=points[i],dx=bx-ax;if(Math.abs(dx)>500){const bx2=dx>500?bx-1000:bx+1000,wall=dx>500?0:1000,y=ay+(by-ay)*(wall-ax)/(bx2-ax);current.push([wall,y]);chunks.push(current);current=[[1000-wall,y],[bx,by]]}else current.push([bx,by])}chunks.push(current);return chunks
}
function applyView(next){
 const w=Math.max(65,Math.min(1000,next[2])),h=w/2;view=[Math.max(0,Math.min(1000-w,next[0])),Math.max(0,Math.min(500-h,next[1])),w,h];$("map").setAttribute("viewBox",view.join(" "));
 const size=Math.max(.55,w/105);
 for(const g of $("markers").children){const c=g.querySelector("circle"),t=g.querySelector("text");const r=g.classList.contains("catalog")?size*.34:size;c.setAttribute("r",r);c.setAttribute("stroke-width",r*.20);if(t)t.style.fontSize=r*1.05+"px"}
}
function zoomAt(factor,cx=view[0]+view[2]/2,cy=view[1]+view[3]/2){const w=Math.max(65,Math.min(1000,view[2]*factor)),ratio=w/view[2];applyView([cx-(cx-view[0])*ratio,cy-(cy-view[1])*ratio,w,w/2])}
function fitMap(names=problem().destinations.map(d=>d.name)){
 if(!Array.isArray(names))names=problem().destinations.map(d=>d.name);const points=names.map(n=>xy(n));if(!points.length){applyView([0,0,1000,500]);return}
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2,w=Math.min(1000,Math.max(90,Math.max(...xs)-Math.min(...xs)+55,2*(Math.max(...ys)-Math.min(...ys)+40)));applyView([cx-w/2,cy-w/4,w,w/2])
}
function mapPoint(e){const p=$("map").createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform($("map").getScreenCTM().inverse())}
let drag=null,dragged=false;
function wireMap(){
 const m=$("map");m.addEventListener("pointerdown",e=>{if(e.button!==0)return;drag={x:e.clientX,y:e.clientY,view:[...view],p:mapPoint(e),id:e.pointerId};dragged=false});
 m.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId)return;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>5){dragged=true;m.classList.add("dragging");m.setPointerCapture(e.pointerId)}if(dragged){const scale=drag.view[2]/m.getBoundingClientRect().width;applyView([drag.view[0]-(e.clientX-drag.x)*scale,drag.view[1]-(e.clientY-drag.y)*scale,drag.view[2],drag.view[3]])}});
 for(const event of ["pointerup","pointercancel","lostpointercapture"])m.addEventListener(event,()=>{drag=null;m.classList.remove("dragging")});
 m.addEventListener("wheel",e=>{e.preventDefault();const p=mapPoint(e);zoomAt(e.deltaY>0?1.2:.83,p.x,p.y)},{passive:false});
 $("zoom-in").addEventListener("click",()=>zoomAt(.72));$("zoom-out").addEventListener("click",()=>zoomAt(1.4));$("zoom").addEventListener("click",fitMap);$("world").addEventListener("click",()=>applyView([0,0,1000,500]))
}
function drawMap(){
 if(!scenario)return;const visits=answer?.itinerary?.visits||[],route=$("route"),markers=$("markers");route.replaceChildren();markers.replaceChildren();
 for(const points of pathSegments(visits))route.append(svg("polyline",{points:points.map(p=>p.join(",")).join(" "),fill:"none",stroke:"#193d53","stroke-width":1.7,"stroke-dasharray":"3 2","vector-effect":"non-scaling-stroke"}));
 const names=[...new Set([...filtered().filter(n=>!dest(n)),...problem().destinations.map(d=>d.name)])];
 for(const name of names){
  const d=dest(name),[x,y]=xy(name),i=visits.findIndex(v=>v.name===name),endpoint=d&&(name===problem().start||name===problem().end),omitted=d&&answer?.itinerary&&i<0;
  const mark=svg("g",{transform:"translate("+x+" "+y+")",class:"marker"+(!d?" catalog":""),tabindex:d?0:-1,role:"button","aria-label":name+", "+country(name)+(i>=0?", stop "+(i+1):endpoint?", endpoint":omitted?", omitted":d?", selected":", available")});mark.dataset.name=name;
  mark.append(svg("title",{},name+" · "+country(name)),svg("circle",{r:3,fill:omitted?"#fff":endpoint?"#b77734":d?required(d)?"#193d53":"#277e78":"#94abb4",stroke:omitted?"#78919b":d?"white":"#78919b","stroke-dasharray":omitted?"2 1":"none"}));
  if(i>=0)mark.append(svg("text",{},i+1));else if(endpoint)mark.append(svg("text",{},name===problem().start?"S":"F"));
  mark.addEventListener("click",()=>{if(!dragged)inspect(name);dragged=false});mark.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(name)}});markers.append(mark)
 }applyView(view);markSelected()
}
function markSelected(){for(const g of $("markers").children)g.dataset.selected=String(g.dataset.name===selected)}
function inspect(name){
 selected=name;const detail=$("details");detail.replaceChildren();if(!name||!coord(name)){detail.append(node("p","note","Choose a city."));return}
 if(![...$("inspect").options].some(o=>o.value===name))$("inspect").append(option(name+" · "+country(name),name));$("inspect").value=name;markSelected();
 const d=dest(name),visits=answer?.itinerary?.visits||[],v=visits.find(v=>v.name===name),i=visits.indexOf(v),incoming=i>0?edge(visits[i-1].name,name):null;
 detail.append(node("h3",null,name),node("p","note",country(name)+" · "+info(name).region+(d?" · "+(required(d)?"Must visit":"Optional"):"")));
 const start=problem().start;const fromStart=start&&start!==name?(edge(start,name)||(!d?estimate(start,name,{...scenario.coordinates,[name]:coord(name)}):null)):null;
 const pairs=[];if(fromStart)pairs.push(["From start (estimate)",money(fromStart.cost)+" / "+fromStart.time+" d"]);
 if(d)pairs.push(["Priority contribution",v?d.utility:"—"],["Minimum stay",d.stay+" days"]);
 if(v)pairs.push(["Stop",i+1],["Arrival",dateLabel(v.arrival)],["Check-in",dateLabel(v.begin)],["Departure",dateLabel(v.depart)],["Incoming cost",money(incoming?.cost||0)]);
 else if(d&&answer?.itinerary)pairs.push(["Result","Omitted"]);
 const dl=node("dl");for(const [k,val] of pairs)dl.append(node("dt",null,k),node("dd",null,val));detail.append(dl);
 const b=node("button",d?null:"primary",d?"Remove from trip":"Add to trip");
 b.disabled=d?(d.name===problem().start||d.name===problem().end):problem().destinations.length>=MAX;
 b.addEventListener("click",()=>d?removeCity(name):addCity(name,coord(name)));detail.append(b);
 if(!d)return;
 const controls=node("details","city-controls"),summary=node("summary",null,"Date commitments & destination notes");controls.append(summary);
 const form=node("div","form-grid");
 const dateInput=(label,value,handler)=>{const lab=node("label",null,label),input=node("input");input.type="date";input.value=value;input.addEventListener("change",()=>{if(!validDate(input.value)){status("Choose a valid date.","error");return}update(()=>handler(offset(scenario.departure,input.value)),true);inspect(name);const visible=$("details").querySelector("details");if(visible)visible.open=true});lab.append(input);return lab};
 form.append(dateInput("Earliest check-in",dateLabel(d.opens),n=>{d.opens=integer(n,0,365,"Earliest arrival")}),dateInput("Latest check-out",dateLabel(d.closes),n=>{d.closes=integer(n,1,365,"Latest departure")}));
 form.append(dateInput("Arrive by (check-in deadline)",dateLabel(d.closes-d.stay),n=>{d.closes=integer(n+d.stay,1,365,"Deadline + stay");d.mandatory=true}));
 form.append(dateInput("Fix check-in on date",d.closes===d.opens+d.stay?dateLabel(d.opens):"",n=>{d.opens=integer(n,0,365,"Fixed check-in");d.closes=n+d.stay;d.mandatory=true}));
 controls.append(form,node("p","note","A fixed check-in requires the entire minimum stay on those dates. An earlier arrival may wait. Arrival-deadline and fixed-date commitments mark the city as must visit."));
 const note=node("textarea","city-notes");note.maxLength=1000;note.placeholder="Hostel, reservation, reminders…";note.value=meta().notes[name]||"";note.setAttribute("aria-label",name+" notes");note.addEventListener("change",()=>update(()=>{meta().notes[name]=note.value},false));controls.append(note);detail.append(controls)
}
function drawTimeline(){
 const t=$("timeline"),tbody=$("schedule"),daily=$("daily-rows");t.replaceChildren();tbody.replaceChildren();daily.replaceChildren();
 const ticks=node("div","time-row"),axis=node("div","tickrow");for(const f of [0,1/3,2/3,1])axis.append(node("span",null,Math.round(problem().horizon*f)));ticks.append(node("span"),axis,node("span"));t.append(ticks);
 let previous=0;const visits=answer.itinerary.visits;
 for(const [i,v] of visits.entries()){
  const row=node("div","time-row"),b=node("button",null,v.name),track=node("div","track");b.addEventListener("click",()=>inspect(v.name));
  for(const [a,z,k] of [[previous,v.arrival,"transit"],[v.arrival,v.begin,"wait"],[v.begin,v.depart,"stay"]]){if(z<=a)continue;const seg=node("span","segment "+k);seg.style.left=a/problem().horizon*100+"%";seg.style.width=(z-a)/problem().horizon*100+"%";seg.title=k+" · day "+a+"–"+z;track.append(seg);for(let n=a;n<z;n++){const line=node("div");line.append(node("strong",null,dateLabel(n)),node("span",null,k==="transit"?"Travel to "+v.name:k==="wait"?"Waiting in "+v.name:"Explore "+v.name));daily.append(line)}}
  row.append(b,track,node("span",null,v.begin+"–"+v.depart));t.append(row);
  const tr=node("tr"),td=node("td"),button=node("button",null,(i+1)+". "+v.name);button.addEventListener("click",()=>inspect(v.name));td.append(button);tr.append(td);
  const incoming=i?edge(visits[i-1].name,v.name):null;
  for(const val of [dateLabel(v.arrival),dateLabel(v.begin),dateLabel(v.depart),dest(v.name).utility,money(incoming?.cost||0)])tr.append(node("td",null,val));tr.append(node("td","schedule-notes",meta().notes[v.name]||"—"));tbody.append(tr);previous=v.depart
 }
}
const proofText=r=>({optimal:"Proven optimal for the supplied scenario.",infeasible:"Proven infeasible: no valid itinerary satisfies these constraints.",feasible:"Feasible route found by fast search; optimality is not proven.",limit:r.itinerary?"State limit reached; validated incumbent, no optimality proof.":"State limit reached; no feasible incumbent found. Infeasibility is not proven.",no_solution_found:"Fast search found no feasible route. Infeasibility is not proven."}[r.status]||r.status);
function conflicts(p){
 const req=p.destinations.filter(d=>required(d,p)),out=[];
 if(req.reduce((n,d)=>n+d.stay,0)>p.horizon)out.push("Required minimum stays alone exceed the trip duration.");
 for(const d of req){if(d.opens+d.stay>Math.min(d.closes,p.horizon))out.push(d.name+": its required stay cannot fit in the date window and trip duration.");if(d.name!==p.start&&!p.edges.some(e=>e.to===d.name&&e.from!==p.end&&e.cost<=p.budget))out.push(d.name+": no allowed incoming leg fits the transport budget.");if(d.name!==p.end&&!p.edges.some(e=>e.from===d.name&&e.to!==p.start&&e.cost<=p.budget))out.push(d.name+": no allowed outgoing leg fits the transport budget.")}
 return out
}
function renderResult(r){
 answer=r;const i=r.itinerary,p=problem(),proof=proofText(r),req=p.destinations.filter(d=>required(d,p)),chosen=new Set(i?.visits.map(v=>v.name)||[]),countries=new Set((i?.visits||[]).map(v=>country(v.name)).filter(c=>c!=="Custom / unspecified")),stay=i?i.visits.reduce((a,v)=>a+v.depart-v.begin,0):0,c=i?costEstimate(i):null,requiredDone=req.filter(d=>chosen.has(d.name)).length;
 $("result").hidden=false;$("result-title").textContent=p.start+" → "+p.end+" · "+scenario.departure+" to "+dateLabel(i?i.finish:p.horizon);$("proof").textContent=proof;$("csv").disabled=!i;$("itinerary-json").disabled=!i;$("print").disabled=!i;
 $("plain-summary").textContent=i?"Visit "+i.visits.length+" of "+p.destinations.length+" cities"+(countries.size?" across "+countries.size+" known countries":"")+", including all "+requiredDone+" required stops. Spend an estimated "+money(i.cost)+" on transport and "+money(c.total)+" total including daily expenses. Finish "+(p.horizon-i.finish)+(p.horizon-i.finish===1?" day":" days")+" before the deadline.":"No itinerary is available for this run. Review the dates, required destinations, transport links or budget and try again.";
 $("stats").textContent="Solver runtime "+r.seconds.toFixed(3)+" s · "+r.stats.expanded.toLocaleString("en-US")+" expanded states. Returned routes independently validated. Daily expenses are not solver-enforced.";
 const metrics=$("metrics");metrics.replaceChildren();
 for(const [label,value] of [["Transport spend",i?money(i.cost):"—"],["Priority score",i?i.utility:"—"],["Transit days",i?i.travel:"—"],["Exploring / stay days",i?stay:"—"],["Waiting days",i?i.finish-stay-i.travel:"—"],["Elapsed days",i?i.finish:"—"],["Transport remaining",i?money(p.budget-i.cost):"—"],["Selected cities",i?i.visits.length+"/"+p.destinations.length:"—"],["Known countries",i?countries.size:"—"],["Lodging estimate",c?money(c.lodging):"—"],["Living estimate",c?money(c.living):"—"],["Estimated total spend",c?money(c.total):"—"],["Must-visit completion",i?requiredDone+"/"+req.length:"—"],["Days remaining",i?p.horizon-i.finish:"—"]]){
  const box=node("div");box.append(node("small",null,label),node("strong",null,value));metrics.append(box)
 }
 const conflictsNode=$("conflicts");conflictsNode.replaceChildren();if(!i){const reasons=conflicts(p);if(reasons.length){const box=node("div","conflict-list");box.append(node("strong",null,"Identifiable constraint conflicts"));const ul=node("ul");reasons.forEach(x=>ul.append(node("li",null,x)));box.append(ul);conflictsNode.append(box)}else conflictsNode.append(node("p","note","No single constraint conflict was identified by these simple checks; multiple constraints may interact."))}
 $("timeline").closest("section").hidden=!i;
 if(i){selected=i.visits[0].name;drawTimeline();fitMap();const omitted=p.destinations.filter(d=>!chosen.has(d.name));$("omitted").textContent=omitted.length?"Omitted: "+omitted.map(d=>d.name).join(", ")+". The solver did not select these places; no individual causal explanation is inferred.":"All selected cities visited."}else $("omitted").textContent="";
 renderInspectOptions();drawMap();status(proof,r.status==="optimal"||i?"success":"info");$("result").scrollIntoView({block:"start"})
}
function launchWorker(existing,p,algorithm,onReady,onFinish,onFail){
 let w=existing||new Worker("worker.js"),limit=setTimeout(()=>{w.terminate();onFail("Runtime initialization timed out.")},90000);
 const fail=message=>{clearTimeout(limit);w.terminate();onFail(message)};
 w.onerror=e=>fail("Worker failed: "+e.message);w.onmessage=({data})=>{if(data.type==="ready"){clearTimeout(limit);limit=setTimeout(()=>fail("Computation deadline reached. No proof."),30000);onReady();return}clearTimeout(limit);if(data.type==="result")onFinish(data.result);else fail("Solver error: "+data.message)};
 w.postMessage({problem:clone(p),algorithm});return {worker:w,cancel:()=>{clearTimeout(limit);w.terminate()}}
}
function mainControls(){ $("optimize").disabled=mainBusy||compareBusy;$("cancel").disabled=!mainBusy;$("run-comparison").disabled=mainBusy||compareBusy;$("cancel-comparison").disabled=!compareBusy}
let timer=null;
function cancelMain(message=true){activeJob?.cancel();activeJob=null;activeWorker=null;mainBusy=false;clearInterval(timer);mainControls();if(message){answer=null;$("result").hidden=true;$("timer").textContent="";status("Cancelled. No proof or itinerary returned.");drawMap()}}
function run(){
 try{checkScenario(scenario)}catch(e){status(e.message,"error");return}if(mainBusy||compareBusy)return;
 answer=null;$("result").hidden=true;$("csv").disabled=true;$("itinerary-json").disabled=true;$("print").disabled=true;drawMap();mainBusy=true;mainControls();const started=performance.now();
 status(activeWorker?"Optimizing…":"Loading browser Python runtime…");timer=setInterval(()=>$("timer").textContent=((performance.now()-started)/1000).toFixed(1)+" s",100);
 activeJob=launchWorker(activeWorker,problem(),$("mode").value,()=>status("Running Atlas Python solver…"),r=>{clearInterval(timer);mainBusy=false;activeJob=null;mainControls();$("timer").textContent=((performance.now()-started)/1000).toFixed(2)+" s wall time";renderResult(r)},message=>{clearInterval(timer);mainBusy=false;activeJob=null;activeWorker=null;mainControls();status(message,"error")});activeWorker=activeJob.worker
}
function readLibrary(){try{const raw=JSON.parse(localStorage.getItem(LIB)||"[]");if(Array.isArray(raw))saved=raw.slice(0,8).filter(x=>typeof x.name==="string").map(x=>({name:x.name,scenario:normalize(x.scenario)}))}catch{saved=[]}}
function renderSaved(){
 const list=$("saved-scenarios"),previous=new Map([...list.querySelectorAll("input[data-name]")].map(c=>[c.dataset.name,c.checked]));list.replaceChildren();if(!saved.length){list.append(node("p","note","No saved scenarios yet. Save a named trip to begin."));return}
 saved.forEach((item,index)=>{const row=node("div","saved-row"),lab=node("label"),check=node("input");check.type="checkbox";check.checked=previous.has(item.name)?previous.get(item.name):index<3;check.dataset.name=item.name;check.dataset.index=index;check.disabled=compareBusy;lab.append(check,node("span",null,item.name+" · "+item.scenario.problem.horizon+"d · "+money(item.scenario.problem.budget)));row.append(lab);const actions=node("div"),load=node("button",null,"Load"),remove=node("button",null,"Delete");load.disabled=compareBusy;remove.disabled=compareBusy;load.addEventListener("click",()=>setPreset(clone(item.scenario)));remove.addEventListener("click",()=>{saved.splice(index,1);try{localStorage.setItem(LIB,JSON.stringify(saved));renderSaved()}catch(e){$("compare-status").textContent="Storage unavailable: "+e.message}});actions.append(load,remove);row.append(actions);list.append(row)})
}
let comparisonJob=null;
function saveSnapshot(){
 try{checkScenario(scenario);const name=$("scenario-name").value.trim();if(!name)throw new Error("Enter a scenario name.");if(saved.some(x=>x.name===name))throw new Error("Use a different name for another snapshot.");if(saved.length>=8)throw new Error("Save up to eight snapshots; delete an old one first.");const next=[...saved,{name,scenario:clone(scenario)}];localStorage.setItem(LIB,JSON.stringify(next));saved=next;renderSaved();$("compare-status").textContent="Snapshot saved locally.";$("scenario-name").value=""}catch(e){$("compare-status").textContent=e.message}
}
function compareTable(rows){
 const target=$("compare-results"),table=node("table"),thead=node("thead"),tr=node("tr");
 for(const label of ["Scenario","Coverage","Transport","Trip estimate","Transit days","Priority","Status"])tr.append(node("th",null,label));thead.append(tr);table.append(thead);const tbody=node("tbody");
 for(const {item,result,message} of rows){const tr=node("tr"),i=result?.itinerary,c=i?costEstimate(i,item.scenario):null;for(const v of [item.name,i?i.visits.length+"/"+item.scenario.problem.destinations.length:"—",i?money(i.cost):"—",c?money(c.total):"—",i?i.travel:"—",i?i.utility:"—",result?result.status==="optimal"?"Proven optimal":result.status==="infeasible"?"Proven infeasible":result.status==="feasible"?"Feasible, unproven":"Incomplete / unproven":message])tr.append(node("td",null,v));tbody.append(tr)}table.append(tbody);target.replaceChildren(table)
}
async function runComparison(){
 if(compareBusy||mainBusy)return;const items=[...$("saved-scenarios").querySelectorAll("input:checked")].map(c=>saved[Number(c.dataset.index)]);if(items.length<2){$("compare-status").textContent="Select at least two saved scenarios.";return}
 const algorithm=$("compare-mode").value;compareBusy=true;compareCancelled=false;mainControls();renderSaved();$("save-scenario").disabled=true;$("compare-mode").disabled=true;if(activeWorker){activeWorker.terminate();activeWorker=null}
 const rows=items.map(item=>({item,message:"Queued"}));compareTable(rows);
 for(const row of rows){if(compareCancelled){row.message="Cancelled";continue}row.message="Running";compareTable(rows);$("compare-status").textContent="Solving "+row.item.name+"…";
  try{checkScenario(row.item.scenario);row.result=await new Promise((resolve,reject)=>{comparisonJob=launchWorker(compareWorker,row.item.scenario.problem,algorithm,()=>{},resolve,reject);compareWorker=comparisonJob.worker;comparisonJob.reject=reject})}
  catch(e){row.message=compareCancelled?"Cancelled":String(e);compareWorker=null}
  comparisonJob=null;compareTable(rows)
 }
 compareWorker?.terminate();compareWorker=null;compareBusy=false;mainControls();renderSaved();$("save-scenario").disabled=false;$("compare-mode").disabled=false;$("compare-status").textContent=compareCancelled?"Comparison cancelled. Completed results retained.":"Comparison complete. Every result was computed from its saved scenario.";compareTable(rows)
}
function cancelComparison(){
 // Terminating a worker alone cannot settle an awaiting Promise. Invoke its
 // cancellation callback, which rejects the current comparison and ends the loop.
 compareCancelled=true;if(comparisonJob){comparisonJob.cancel();comparisonJob.reject?.("Cancelled")}
}
function wire(){
 wireMap();
 for(const id of ["city-search","region-filter","country-filter"])$(id).addEventListener(id==="city-search"?"input":"change",()=>{renderCatalog();const matches=filtered();if(matches.length&&matches.length<=30&&($("city-search").value.length>=2||$("region-filter").value||$("country-filter").value))fitMap(matches)});
 $("add-city").addEventListener("click",()=>{const n=$("catalog").value;if(n)addCity(n,coord(n))});
 $("custom").addEventListener("submit",e=>{e.preventDefault();const name=$("custom-name").value.trim();addCity(name,[$("latitude").valueAsNumber,$("longitude").valueAsNumber],$("custom-country").value.trim());if(dest(name))e.target.reset()});
 $("load-example").addEventListener("click",async()=>{try{const key=$("example").value;setPreset(key==="ninety"?normalize(await read("../examples/ninety_days.json")):presets[key]())}catch(e){status(e.message,"error")}});
 $("departure").addEventListener("change",()=>update(()=>scenario.departure=$("departure").value,true));
 $("end-date").addEventListener("change",()=>update(()=>{if(!validDate($("end-date").value))throw new Error("Choose a valid finish date.");adjustHorizon(integer(offset(scenario.departure,$("end-date").value),1,365,"Duration"))},true));
 $("horizon").addEventListener("change",()=>update(()=>adjustHorizon(integer($("horizon").value,1,365,"Duration")),true));
 $("budget").addEventListener("change",()=>update(()=>problem().budget=integer($("budget").value,0,10000000,"Transportation budget"),true));
 for(const key of ["lodging","living"])$(key).addEventListener("change",()=>update(()=>meta()[key]=integer($(key).value,0,10000,key),true));
 for(const key of ["start","end"])$(key).addEventListener("change",()=>setEndpoint(key,$(key).value));
 $("mode").addEventListener("change",()=>invalidate("Optimization mode changed. Optimize again."));
 $("origin").addEventListener("change",renderMatrix);$("estimate").addEventListener("click",()=>{if(confirm("Replace all directed legs, including original values and exclusions, with synthetic estimates?"))update(()=>makeEdges(scenario),true)});
 $("save").addEventListener("click",()=>{try{checkScenario(scenario,true);localStorage.setItem(KEY,JSON.stringify(scenario));status("Trip saved in this browser.")}catch(e){status("Save failed: "+e.message,"error")}});
 $("export").addEventListener("click",()=>download("atlas-scenario.json",JSON.stringify(scenario,null,2)+"\n","application/json"));
 $("import").addEventListener("click",()=>$("file").click());$("file").addEventListener("change",async()=>{try{const f=$("file").files[0];if(!f)return;if(f.size>1000000)throw new Error("Scenario file exceeds 1 MB.");setPreset(normalize(JSON.parse(await f.text())));status("Scenario imported. Optimize when ready.")}catch(e){status("Import failed: "+e.message,"error")}finally{$("file").value=""}});
 $("optimize").addEventListener("click",run);$("cancel").addEventListener("click",()=>cancelMain());
 $("inspect").addEventListener("change",e=>inspect(e.target.value));$("csv").addEventListener("click",()=>{if(answer?.itinerary)download("atlas-itinerary.csv",outputRows().map(r=>r.map(csvCell).join(",")).join("\r\n")+"\r\n","text/csv")});
 $("itinerary-json").addEventListener("click",()=>{if(!answer?.itinerary)return;const i=answer.itinerary;const visits=i.visits.map((v,k)=>({...v,country:country(v.name),arrival_date:dateLabel(v.arrival),check_in_date:dateLabel(v.begin),departure_date:dateLabel(v.depart),notes:meta().notes[v.name]||"",priority:dest(v.name).utility,must_visit:required(dest(v.name)),incoming_cost:k?edge(i.visits[k-1].name,v.name).cost:0}));download("atlas-itinerary.json",JSON.stringify({scenario,solver:answer,calendar_visits:visits,estimated_expenses:costEstimate(i)},null,2)+"\n","application/json")});
 $("print").addEventListener("click",()=>{if(answer?.itinerary){$("daily").open=true;window.print()}});
 $("save-scenario").addEventListener("click",saveSnapshot);$("run-comparison").addEventListener("click",runComparison);$("cancel-comparison").addEventListener("click",cancelComparison)
}
(async()=>{
 try{
  const [cities,geo]=await Promise.all([read("catalog.json"),read("../demo/land.json")]);catalogue=new Map(cities.map(([name,region,lat,lon,country])=>[name,{region,country,coords:[lat,lon]}]));$("base").append(svg("path",{d:geo.path,fill:"#cdd8d0",stroke:"#a9b9b1","stroke-width":.35,"fill-rule":"evenodd"}));scenario=presets.small();let restored=false;
  try{const raw=localStorage.getItem(KEY);if(raw){scenario=normalize(JSON.parse(raw));restored=true}}catch{/* use starter */}
  wire();readLibrary();renderSaved();renderForm();fitMap();mainControls();status(restored?"Saved trip restored.":"Ready. Select a preset or build your own trip.")
 }catch(e){status("Planner initialization failed: "+e.message,"error")}
})();
