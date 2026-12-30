/* The Python implementation and validator remain the sole optimization logic. */
"use strict";
let runtime;
async function initialize() {
  if (runtime) return runtime;
  const root = new URL("../", self.location.href);
  const indexURL = new URL("runtime/", root).href;
  importScripts(indexURL + "pyodide.js");
  const py = await loadPyodide({indexURL});
  py.FS.mkdirTree("/atlas");
  for (const name of ["__init__.py","model.py","search.py"]) {
    const response = await fetch(new URL("src/atlas/" + name,root));
    if (!response.ok) throw new Error("Could not load Python source: "+name);
    py.FS.writeFile("/atlas/"+name,await response.text());
  }
  py.runPython("import sys\nsys.path.insert(0, '/')\nimport json\nfrom dataclasses import asdict\nfrom atlas import Problem, solve, validate");
  runtime=py;
  return py;
}
self.onmessage=async ({data})=>{
  try {
    const py=await initialize();
    self.postMessage({type:"ready"});
    py.globals.set("atlas_input",JSON.stringify(data));
    const output=py.runPython(`
payload=json.loads(atlas_input)
problem=Problem.from_dict(payload["problem"])
mode=payload["algorithm"]
if mode not in ("exact","beam") or len(problem.destinations)>24:
    raise ValueError("Unsupported browser workload")
result=solve(problem,mode,width=64,max_states=20000 if mode=="exact" else 3000)
if result.itinerary is not None:
    checked=validate(problem,result.itinerary.route)
    if checked!=result.itinerary:
        raise ValueError("Independent validation disagreed with solver")
json.dumps(asdict(result))
`);
    self.postMessage({type:"result",result:JSON.parse(output)});
  } catch(error) {
    self.postMessage({type:"error",message:String(error.message||error)});
  }
};
