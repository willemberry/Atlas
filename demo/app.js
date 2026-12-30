"use strict";
const $=id=>document.getElementById(id);
const money=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);
const num=n=>Number(n).toLocaleString("en-US",{maximumFractionDigits:2,minimumFractionDigits:2});
const coords={
 "Nairobi":[-1.29,36.82],"Moshi":[-3.35,37.34],"Zanzibar":[-6.16,39.19],"Kigali":[-1.94,30.06],
 "Bangkok":[13.76,100.50],"Hanoi":[21.03,105.85],"Luang Prabang":[19.88,102.13],"Manila":[14.60,120.98],"Siem Reap":[13.36,103.86],
 "Almaty":[43.24,76.89],"Bishkek":[42.87,74.60],"Dushanbe":[38.56,68.77],"Samarkand":[39.65,66.96],
 "Istanbul":[41.01,28.98],"Budapest":[47.50,19.04],"Vienna":[48.21,16.37],"Lisbon":[38.72,-9.14]
};
const ns="http://www.w3.org/2000/svg";
function svg(tag,attrs={},content){
 const el=document.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
 if(content!==undefined)el.textContent=content;
 return el;
}
function el(tag,cls,content){
 const x=document.createElement(tag); if(cls)x.className=cls; if(content!==undefined)x.textContent=content; return x;
}
async function read(path){const r=await fetch(path);if(!r.ok)throw new Error(path+" unavailable ("+r.status+")");return r.json()}
const xy=name=>{const [lat,lon]=coords[name];return [(lon+180)*1000/360,(90-lat)*500/180]};
const regionView="420 88 465 232.5";
let results,scenario,selected,world=false,current;
function choose(name){
 selected=name;
 $("destination").value=name;
 for(const n of $("markers").children)n.dataset.selected=String(n.dataset.name===name);
 const d=scenario.destinations.find(x=>x.name===name);
 const v=current.itinerary?.visits.find(x=>x.name===name);
 const index=current.itinerary?.visits.indexOf(v);
 const detail=$("details");detail.replaceChildren(el("h3",null,name),el("p","note",(d.mandatory?"Mandatory":"Optional")+" · "+(v?"Stop "+(index+1):"Not scheduled")));
 const pairs=[["Utility",d.utility],["Minimum stay",d.stay+" days"],["Allowed window","Day "+d.opens+"–"+d.closes]];
 if(v)pairs.push(["Arrival","Day "+v.arrival],["Service begins","Day "+v.begin],["Departure","Day "+v.depart],["Waiting",(v.begin-v.arrival)+" days"]);
 const dl=el("dl");for(const [k,val] of pairs)dl.append(el("dt",null,k),el("dd",null,val));detail.append(dl);
}
function drawMap(){
 const visits=current.itinerary?.visits||[];
 const route=$("route"),markers=$("markers");route.replaceChildren();markers.replaceChildren();
 if(visits.length) route.append(svg("polyline",{points:visits.map(v=>xy(v.name).join(",")).join(" "),fill:"none",stroke:"#416f88","stroke-width":1.5,"stroke-linejoin":"round","stroke-dasharray":"3 2","vector-effect":"non-scaling-stroke"}));
 const ordered=[...scenario.destinations.filter(d=>!visits.some(v=>v.name===d.name)),...visits.map(v=>scenario.destinations.find(d=>d.name===v.name))];
 for(const d of ordered){
   const [x,y]=xy(d.name),i=visits.findIndex(v=>v.name===d.name);
   const g=svg("g",{transform:"translate("+x+" "+y+")",class:"marker",tabindex:0,role:"button","aria-label":d.name+(i<0?", omitted":", stop "+(i+1))});
   g.dataset.name=d.name;
   const fill=i<0?"#fff":d.mandatory?"#193d53":"#277e78";
   g.append(svg("title",{},d.name),svg("circle",{r:world?6.5:3.8,fill,stroke:i<0?"#889ba6":"white","stroke-width":0.8,"stroke-dasharray":i<0?"2 1":"none"}));
   if(i>=0)g.append(svg("text",{"font-size":world?7:3.8,style:"font-size:"+(world?7:3.8)+"px"},i+1));
   g.addEventListener("click",()=>choose(d.name));
   g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(d.name)}});
   markers.append(g);
 }
 choose(selected||scenario.start);
}
function drawTimeline(){
 const target=$("timeline");target.replaceChildren();
 const visits=current.itinerary?.visits||[];
 if(!visits.length){target.append(el("p","note","No feasible itinerary for this budget."));return}
 const ticks=el("div","time-row"),axis=el("div","tickrow");for(const day of [0,30,60,90])axis.append(el("span",null,day));ticks.append(el("span"),axis,el("span"));target.append(ticks);
 let prior=0;
 for(const v of visits){
   const row=el("div","time-row"),name=el("span",null,v.name),track=el("div","track");
   for(const [a,b,k] of [[prior,v.arrival,"transit"],[v.arrival,v.begin,"wait"],[v.begin,v.depart,"stay"]]){
     if(b<=a)continue;const seg=el("div","segment "+k);seg.style.left=(a/scenario.horizon*100)+"%";seg.style.width=((b-a)/scenario.horizon*100)+"%";seg.title=k+" · day "+a+"–"+b;track.append(seg);
   }
   row.append(name,track,el("span",null,v.begin+"–"+v.depart));target.append(row);prior=v.depart;
 }
}
function update(){
 current=results.find(r=>r.budget===Number($("budget").value));
 const i=current.itinerary,status=$("status");
 status.dataset.status=current.status;status.textContent=current.status==="optimal"?"Proven optimal":current.status==="infeasible"?"Proven infeasible":current.status;
 $("utility").textContent=i?i.utility:"—";$("cost").textContent=i?money(i.cost):"—";$("travel").textContent=i?i.travel:"—";$("finish").textContent=i?i.finish:"—";$("count").textContent=i?i.visits.length+"/"+scenario.destinations.length:"—";
 drawMap();drawTimeline();
}
function benchmarks(data){
 const sizes=[...new Set(data.map(d=>d.size))];const tbody=$("bench");
 const chart=svg("svg",{viewBox:"0 0 680 236",role:"img","aria-label":"Median runtime comparison, log scale; exact versus beam"});
 const x=i=>53+i*112,y=ms=>200-((Math.log10(ms)+1)/5*171);
 for(const tick of [-1,0,1,2,3,4]){
   const yy=y(10**tick);chart.append(svg("line",{x1:53,x2:626,y1:yy,y2:yy,stroke:"#dce2e2"}),svg("text",{x:45,y:yy+4,"text-anchor":"end","font-size":11,fill:"#596b76"},10**tick));
 }
 sizes.forEach((n,i)=>chart.append(svg("text",{x:x(i),y:219,"text-anchor":"middle","font-size":11,fill:"#596b76"},n)));
 for(const [method,color] of [["exact","#193d53"],["beam","#277e78"]]){
   const points=sizes.map((n,i)=>[x(i),y(data.find(d=>d.size===n&&d.algorithm===method).median_ms)]);
   chart.append(svg("polyline",{points:points.map(p=>p.join(",")).join(" "),fill:"none",stroke:color,"stroke-width":2.3}));
   points.forEach(([cx,cy],i)=>{const dot=svg("circle",{cx,cy,r:4,fill:color});dot.append(svg("title",{},method+" · "+sizes[i]+" nodes · "+num(data.find(d=>d.size===sizes[i]&&d.algorithm===method).median_ms)+" ms"));chart.append(dot)});
 }
 $("chart").append(chart);
 for(const n of sizes){const tr=el("tr");tr.append(el("td",null,n));for(const m of ["exact","beam"]){const r=data.find(d=>d.size===n&&d.algorithm===m);tr.append(el("td",null,num(r.median_ms)),el("td",null,r.feasible+"/"+r.runs),el("td",null,r.proven+"/"+r.runs))}tbody.append(tr)}
}
(async()=>{
 try{
   const [r,s,b,land]=await Promise.all([read("../benchmarks/case_results.json"),read("../examples/ninety_days.json"),read("../benchmarks/summary.json"),read("land.json")]);
   results=r;scenario=s;
   if(scenario.destinations.some(d=>!coords[d.name]))throw new Error("Missing city coordinates");
   $("base").append(svg("path",{d:land.path,fill:"#cdd8d0",stroke:"#a9b9b1","stroke-width":.35,"fill-rule":"evenodd"}));
   $("map").setAttribute("viewBox",regionView);
   for(const r of results){const o=el("option",null,money(r.budget));o.value=r.budget;$("budget").append(o)}
   for(const d of scenario.destinations){const o=el("option",null,d.name+(d.mandatory?" · required":""));o.value=d.name;$("destination").append(o)}
   $("budget").value=3000;$("budget").disabled=false;$("budget").addEventListener("change",update);
   $("destination").addEventListener("change",e=>choose(e.target.value));
   $("zoom").addEventListener("click",()=>{world=!world;$("map").setAttribute("viewBox",world?"0 0 1000 500":regionView);$("zoom").textContent=world?"Route view":"World view";$("zoom").setAttribute("aria-pressed",world);drawMap()});
   benchmarks(b);update();
 }catch(error){$("error").hidden=false;$("error").textContent="Unable to load demo data: "+error.message;$("status").textContent="Unavailable"}
})();
