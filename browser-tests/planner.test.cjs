const {test}=require("node:test");
const assert=require("node:assert/strict");
const http=require("node:http");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {execFileSync}=require("node:child_process");
const {chromium}=require("playwright");

function serve(){
 const root=path.resolve("_site"),types={".html":"text/html",".js":"application/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm",".zip":"application/zip",".py":"text/plain"};
 return http.createServer((req,res)=>{
  let target=path.resolve(root,"."+new URL(req.url,"http://localhost").pathname);
  if(!target.startsWith(root+path.sep)&&target!==root){res.writeHead(403).end();return}
  if(fs.existsSync(target)&&fs.statSync(target).isDirectory())target=path.join(target,"index.html");
  if(!fs.existsSync(target)){res.writeHead(404).end();return}
  res.writeHead(200,{"Content-Type":types[path.extname(target)]||"application/octet-stream"});fs.createReadStream(target).pipe(res);
 });
}
async function exportScenario(page){
 const d=page.waitForEvent("download");await page.click("#export");const file=await d;
 return JSON.parse(fs.readFileSync(await file.path(),"utf8"));
}
function cli(p,algorithm){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"atlas-browser-cli-"));
 try{
  const f=path.join(dir,"problem.json");fs.writeFileSync(f,JSON.stringify(p));
  return JSON.parse(execFileSync(process.env.PYTHON||"python",["-m","atlas.cli",f,"--algorithm",algorithm,"--width","64","--max-states",algorithm==="exact"?"20000":"3000"],{env:{...process.env,PYTHONPATH:path.resolve("src")},encoding:"utf8"}));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
async function compare(page,algorithm){
 const s=await exportScenario(page),expected=cli(s.problem,algorithm);await page.selectOption("#mode",algorithm);
 await page.click("#optimize");await page.waitForFunction(()=>!document.querySelector("#result").hidden||document.querySelector("#state").dataset.kind==="error",{},{timeout:120000});
 assert.equal(await page.locator("#result").isVisible(),true,await page.locator("#state").innerText());
 if(expected.itinerary){
  const it=expected.itinerary;
  const values=await page.locator("#metrics strong").allTextContents();
  assert.equal(values[0],"$"+it.cost.toLocaleString("en-US"));
  assert.equal(values[1],String(it.utility));assert.equal(values[2],String(it.travel));assert.equal(values[5],String(it.finish));
  const route=await page.locator("#schedule td:first-child button").allTextContents();
  assert.deepEqual(route,it.visits.map((v,j)=>(j+1)+". "+v.name));
  assert.equal(await page.locator("#timeline .time-row").count(),it.visits.length+1);
  assert.match(await page.locator("#proof").innerText(),expected.status==="optimal"?/^Proven optimal/:/not proven|no optimality proof/);
 }else{
  assert.match(await page.locator("#proof").innerText(),expected.status==="infeasible"?/^Proven infeasible/:/not proven/);
  assert.equal(await page.locator("#csv").isDisabled(),true);
 }
 return expected;
}
test("browser optimizer agrees with independent CLI execution and scenario edits",{timeout:240000},async()=>{
 const server=serve();await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--no-proxy-server"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:"+server.address().port+"/");
  await page.waitForSelector("#optimize:not([disabled])",{timeout:10000});
  const initial=await compare(page,"exact");assert.equal(initial.status,"optimal");
  await page.fill("#city-search","Vienna");await page.click("#add-city");
  await page.fill("#horizon","18");await page.locator("#horizon").press("Tab");
  await page.fill("#budget","1000");await page.locator("#budget").press("Tab");
  const changed=await compare(page,"exact");assert.equal(changed.status,"optimal");assert.ok(changed.itinerary.utility>initial.itinerary.utility);
  const city=await page.locator("#inspect").locator("option").allTextContents();assert.ok(city.some(n=>n.startsWith("Vienna")));
  await page.selectOption("#inspect","Vienna");assert.match(await page.locator("#details").innerText(),/Vienna/);
  if(process.env.ATLAS_SCREENSHOT){await page.screenshot({path:process.env.ATLAS_SCREENSHOT,fullPage:true})}
  await page.setViewportSize({width:390,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll("*")].filter(e=>e.getBoundingClientRect().right>391&&!e.closest(".scroll")&&e.getBoundingClientRect().width>0).map(e=>[e.tagName,e.id,e.className?.baseVal??e.className,Math.round(e.getBoundingClientRect().right)]).slice(0,20))));
  await page.setViewportSize({width:1440,height:1000});
  await page.click("#save");const saved=await exportScenario(page);assert.equal(saved.problem.horizon,18);
  await page.reload();await page.waitForSelector("#optimize:not([disabled])");assert.equal(await page.inputValue("#horizon"),"18");
  // Exercise custom coordinates, the directed edge editor and JSON round-trip.
  await page.locator(".custom summary").click();
  await page.fill("#custom-name","Test waypoint");await page.fill("#latitude","45");await page.fill("#longitude","12");
  await page.locator("#custom button").click();
  await page.locator("#matrix summary").click();
  await page.selectOption("#origin","Lisbon");
  await page.getByRole("spinbutton",{name:"Lisbon to Test waypoint cost",exact:true}).fill("123");await page.getByRole("spinbutton",{name:"Lisbon to Test waypoint cost",exact:true}).press("Tab");
  await page.getByRole("checkbox",{name:"Lisbon to Test waypoint allowed",exact:true}).uncheck();
  const edited=await exportScenario(page);assert.ok(edited.problem.destinations.some(x=>x.name==="Test waypoint"));assert.deepEqual(edited.coordinates["Test waypoint"],[45,12]);assert.ok(!edited.problem.edges.some(e=>e.from==="Lisbon"&&e.to==="Test waypoint"));
  await page.locator("#file").setInputFiles({name:"scenario.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(saved))});
  await page.waitForFunction(()=>document.querySelector("#state").textContent.includes("Scenario imported"));
  assert.deepEqual(await exportScenario(page),saved);

  await page.fill("#budget","0");await page.locator("#budget").press("Tab");assert.equal((await compare(page,"exact")).status,"infeasible");
  await page.selectOption("#example","ninety");await page.click("#load-example");await page.waitForFunction(()=>document.querySelector("#horizon").value==="90");
  const ninety=await compare(page,"beam");assert.ok(ninety.itinerary);assert.equal(ninety.status,"feasible");
  const csv=page.waitForEvent("download");await page.click("#csv");assert.match(fs.readFileSync(await (await csv).path(),"utf8"),/destination.*arrival/);
  await page.evaluate(()=>{document.querySelector("#optimize").click();document.querySelector("#cancel").click()});assert.match(await page.locator("#state").innerText(),/Cancelled/);
  await page.locator("a[href='../demo/']").first().click();await page.waitForSelector("#budget:not([disabled])");assert.equal(await page.locator("#utility").innerText(),"148");
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});

test("backpacking workflow, date commitments, presets and measured scenario comparisons",{timeout:240000},async()=>{
 const server=serve();await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox","--no-proxy-server"]});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1024},acceptDownloads:true});const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:"+server.address().port+"/planner/");await page.waitForSelector("#optimize:not([disabled])");
  await page.selectOption("#example","scratch");await page.click("#load-example");assert.equal((await exportScenario(page)).problem.destinations.length,0);
  await page.selectOption("#start","Moshi");await page.selectOption("#end","Nairobi");
  await page.fill("#departure","2027-01-10");await page.locator("#departure").press("Tab");await page.fill("#end-date","2027-01-24");await page.locator("#end-date").press("Tab");assert.equal(await page.inputValue("#horizon"),"14");
  await page.selectOption("#country-filter","Tanzania");await page.fill("#city-search","Zanzibar");await page.locator('#markers [data-name="Zanzibar"]').click();await page.locator("#details").getByRole("button",{name:"Add to trip"}).click();
  assert.ok((await exportScenario(page)).problem.destinations.some(d=>d.name==="Zanzibar"));
  await page.getByRole("button",{name:"Remove Zanzibar",exact:true}).click();assert.ok(!(await exportScenario(page)).problem.destinations.some(d=>d.name==="Zanzibar"));
  await page.fill("#city-search","Arusha");await page.click("#add-city");
  await page.fill("#city-search","Zanzibar");await page.click("#add-city");
  await page.getByRole("spinbutton",{name:"Arusha utility",exact:true}).fill("12");await page.getByRole("spinbutton",{name:"Arusha utility",exact:true}).press("Tab");
  await page.selectOption("#inspect","Arusha");await page.locator("#details summary").click();await page.getByLabel("Fix check-in on date", {exact:true}).fill("2027-01-13");await page.getByLabel("Fix check-in on date",{exact:true}).press("Tab");
  assert.equal((await exportScenario(page)).problem.destinations.find(d=>d.name==="Arusha").opens,3);
  await page.getByRole("textbox",{name:"Arusha notes"}).fill("Illustrative hostel reservation");await page.getByRole("textbox",{name:"Arusha notes"}).press("Tab");
  await page.locator("#matrix summary").click();await page.selectOption("#origin","Moshi");const cost=page.getByRole("spinbutton",{name:"Moshi to Arusha cost",exact:true});await cost.fill("80");await cost.press("Tab");
  await page.locator(".expense-controls summary").click();await page.fill("#lodging","30");await page.locator("#lodging").press("Tab");await page.fill("#living","20");await page.locator("#living").press("Tab");
  const snapshots=[];
  for(const b of [800,160,0]){
   await page.fill("#budget",String(b));await page.locator("#budget").press("Tab");
   const s=await exportScenario(page),r=cli(s.problem,"exact");snapshots.push(r);
   await page.fill("#scenario-name","Budget "+b);await page.click("#save-scenario");
  }
  assert.ok(snapshots[0].itinerary);assert.equal(snapshots[2].status,"infeasible");
  await page.selectOption("#compare-mode","exact");await page.click("#run-comparison");await page.waitForFunction(()=>document.querySelector("#compare-status").textContent.includes("Comparison complete"),{},{timeout:180000});
  const cells=await page.locator("#compare-results tbody tr").evaluateAll(rows=>rows.map(row=>[...row.cells].map(c=>c.textContent)));assert.equal(cells.length,3);
  for(const [i,r] of snapshots.entries()){if(r.itinerary){assert.equal(cells[i][2],"$"+r.itinerary.cost.toLocaleString("en-US"));assert.equal(cells[i][4],String(r.itinerary.travel));assert.equal(cells[i][5],String(r.itinerary.utility));assert.equal(cells[i][6],"Proven optimal")}else assert.equal(cells[i][6],"Proven infeasible")}
  await page.fill("#budget","800");await page.locator("#budget").press("Tab");const r=await compare(page,"exact");assert.ok(r.itinerary);assert.match(await page.locator("#schedule").innerText(),/Illustrative hostel reservation/);assert.equal(await page.locator("#print").isEnabled(),true);
  const csv=page.waitForEvent("download");await page.click("#csv");const exported=fs.readFileSync(await (await csv).path(),"utf8");assert.match(exported,/Illustrative hostel reservation/);assert.match(exported,/trip_estimate/);assert.match(exported,/2027-01-/);
  const jsonDownload=page.waitForEvent("download");await page.click("#itinerary-json");const itinerary=JSON.parse(fs.readFileSync(await (await jsonDownload).path(),"utf8"));assert.equal(itinerary.solver.itinerary.cost,r.itinerary.cost);assert.equal(itinerary.calendar_visits.find(v=>v.name==="Arusha").check_in_date,"2027-01-13");assert.equal(itinerary.estimated_expenses.total,r.itinerary.cost+50*r.itinerary.finish);
  await page.evaluate(()=>{window.print=()=>{window.didPrint=true}});await page.click("#print");assert.equal(await page.evaluate(()=>window.didPrint),true);
  // Every curated trip loads as a valid, feasible synthetic problem.
  for(const key of ["sea","central","small","africa","expedition"]){
   await page.selectOption("#example",key);await page.click("#load-example");const s=await exportScenario(page);const r=cli(s.problem,"beam");assert.ok(r.itinerary,key+" preset should have a feasible beam itinerary");
  }
  const expedition=await exportScenario(page);assert.ok(expedition.problem.destinations.some(d=>d.name==="Ashgabat"));assert.equal(expedition.problem.horizon,90);
  await compare(page,"beam");assert.ok(await page.locator("#result").isVisible());
  await page.evaluate(()=>document.querySelector(".expense-controls").open=false);
  if(process.env.ATLAS_SCREENSHOT){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:process.env.ATLAS_SCREENSHOT})}
  if(process.env.ATLAS_RESULT_SCREENSHOT){await page.locator(".result-panel").screenshot({path:process.env.ATLAS_RESULT_SCREENSHOT})}
  await page.setViewportSize({width:390,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll("*")].filter(e=>e.getBoundingClientRect().right>391&&!e.closest(".scroll")&&e.getBoundingClientRect().width>0).map(e=>[e.tagName,e.id,e.className?.baseVal??e.className,Math.round(e.getBoundingClientRect().right)]).slice(0,20))));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});
