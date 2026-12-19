// Run with node study-check.cjs after npm ci.
const fs=require("node:fs"),assert=require("node:assert/strict"),ts=require("typescript");
const React=require("react"),{renderToStaticMarkup}=require("react-dom/server");
function load(file,stubs={}){
 const js=ts.transpileModule(fs.readFileSync("src/"+file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 const out={};
 new Function("exports","require",js)(out,id=>stubs[id]||require(id));
 return out;
}
const {Review,cues}=load("components/study/Review.tsx",{
 "@/lib/study":{},"./Shadow":load("components/study/Shadow.tsx"),
 "@/components/exam/AudioPlayer":{resolveAudioUrl:x=>x}
});
assert.deepEqual(cues("[1.20] We swim.\n[01:02.5] Try again."),[{start:1.2,text:"We swim."},{start:62.5,text:"Try again."}]);
for(const s of ["WEBVTT\n\n00:01.000 --> 00:05.000\nHello","1\n00:00:01,000 --> 00:00:05,000\nHello"])
 assert.deepEqual(cues(s),[{start:1,text:"Hello"}]);
const details=[{question_id:"one",question_number:1,is_correct:false,source_quote:"lake",question_type:"fill_blank"}];
function render(skill){
 return renderToStaticMarkup(React.createElement(Review,{result:{skill,details},raw:"[00:04] A lake.",url:"/test.mp3"}));
}
assert.ok(render("reading").includes("<mark>lake</mark>"));
assert.ok(render("listening").includes("Nghe đoạn có bằng chứng"));
const {Revision}=load("components/study/Revision.tsx",{"@/lib/api":{},"@/lib/study":{}});
assert.ok(renderToStaticMarkup(React.createElement(Revision,{sid:"abc",task:{task_number:1,criteria:[]},original:"Sample <tag>",mock:true})).includes("Sample &lt;tag&gt;"));
const storage=new Map();
global.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const calls=[];
const {storeDraft,syncDraft,recover}=load("lib/drafts.ts",{"./api":{saveSessionAnswers:async(id,p)=>{calls.push(p);return {id}}}});
(async()=>{
 const test={id:"A",is_locked:false};
 const v1={answers:{x:"1"}},v2={answers:{x:"2"}};
 storeDraft("A",v1);
 assert.ok(recover(test));assert.deepEqual(test.answers,v1.answers);
 assert.equal(recover({id:"B"}),false);
 const save=syncDraft("A",v1);
 storeDraft("A",v2);await save;
 assert.ok(recover(test));assert.deepEqual(test.answers,v2.answers);
 await syncDraft("A",v2);assert.equal(storage.size,0);
 storeDraft("A",v1);assert.equal(recover({...test,is_locked:true}),false);
 assert.equal(storage.size,0);assert.deepEqual(calls,[v1,v2]);
 console.log("Cues, evidence, replay, editor and interrupted draft sync passed");
})().catch(e=>{console.error(e);process.exitCode=1});
