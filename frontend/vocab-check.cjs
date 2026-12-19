const fs=require("node:fs"),ts=require("typescript"),React=require("react"),assert=require("node:assert/strict");
const {renderToStaticMarkup}=require("react-dom/server");
function load(file,stubs){
 const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{
  jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS
 }}).outputText;
 const out={};
 new Function("exports","require",code)(out,id=>stubs[id]||require(id));
 return out;
}
const api=load("src/lib/decks.ts",{"./api":{}});
const {Training,modes}=load("src/components/vocab/Training.tsx",{"@/lib/decks":api,"./Speech":{Listen:({label})=>label}});
const cards=["river","lake","forest"].map((word,i)=>({word,id:String(i),meaning_vi:["sông","hồ","rừng"][i],is_due:true,example_sentence:"This is a "+word+"."}));
function render(mode,cards){
 return renderToStaticMarkup(React.createElement(Training,{mode,cards,id:"a",voice:{locale:"en-US"}}));
}
assert.equal(modes.length,10);
for(const mode of modes){
 assert.ok(render(mode,cards).includes(mode+" · 3 thẻ"));
 assert.ok(render(mode,[]).includes("0 thẻ"));
}
assert.ok(render("Ghép cặp",[...cards,{...cards[0],id:"9",meaning_vi:"dòng sông"}]).includes("3 thẻ"));
console.log("10 vocabulary modes, empty decks and ambiguous pairs passed");
