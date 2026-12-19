// Offline render check for the main results panel. Run after npm ci.
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const {renderToStaticMarkup} = require("react-dom/server");
const assert = require("node:assert/strict");
const code = ts.transpileModule(fs.readFileSync("src/components/exam/WritingResultsView.tsx","utf8"),{
 compilerOptions:{jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}
}).outputText;
const gallery = {};
new Function("exports","require",ts.transpileModule(fs.readFileSync("src/components/ChartGallery.tsx","utf8"),{
 compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText)(gallery,require);
const mod = {};
new Function("exports","require",code)(mod,id=>id==="@/lib/api"?{}:id==="@/components/ChartGallery"?gallery:require(id));
const criteria = ["task_achievement","coherence_cohesion","lexical_resource","grammatical_range_accuracy"].map(criterion=>({
 criterion,band:6.5,issues:[],strengths:[],weaknesses:[],summary_vi:"Ví dụ"
}));
for(const n of [1,2]){
 const task={task_number:n,task_band:6.5,criteria,prompt_requirements:{min_words:150,required_elements:[]},consistency_warnings:[],word_count:150};
 const result={overall_band:6.5,model_version:"fixture",evidence:{},["task"+n]:task};
 const markup=renderToStaticMarkup(React.createElement(mod.WritingResultsView,{
  result,figures:["/first.png","/second.png"],testTitle:"Test",sessionId:"example",task1Essay:"<strong>example</strong>",task2Essay:"Text",questions:["Task one","Task two"]
 }));
 assert.equal(markup.includes("Phóng to hình 2"),n===1);
 assert(markup.includes(n===1?"Task Achievement":"Task Response"));
 if(n===1) assert(markup.includes("&lt;strong&gt;"));
 for(const title of ["Tổng quan","Đáp ứng đề","Điểm mạnh","Cần cải thiện","Chữa câu","Nâng cấp","Bài mẫu","Kế hoạch"]) assert(markup.includes(title));
}
console.log("Writing Task 1 and Task 2 results rendered");
