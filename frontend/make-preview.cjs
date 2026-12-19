// Build a single-file, network-free demonstration of the actual React results view.
const fs=require("node:fs"), ts=require("typescript");
const read=f=>fs.readFileSync(f,"utf8");
const compile=src=>ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
const charts=process.argv.includes("--charts");
const library={
  react:"react/cjs/react.production.js",
  "react/jsx-runtime":"react/cjs/react-jsx-runtime.production.js",
  "react-dom":"react-dom/cjs/react-dom.production.js",
  "react-dom/client":"react-dom/cjs/react-dom-client.production.js",
  scheduler:"scheduler/cjs/scheduler.production.js"
};
const modules=Object.fromEntries(Object.entries(library).map(([k,v])=>[k,read("node_modules/"+v)]));
modules["@/components/ChartGallery"]=compile(read("src/components/ChartGallery.tsx"));
modules["@/components/exam/WritingResultsView"]=compile(read("src/components/exam/WritingResultsView.tsx")
  .replace(/^import (Link |\{ ArrowLeft|\{ tutorText).*$/gm,"")
  .replace(/<Link [^>]+>.*?<\/Link>/g,"")
  .replace(/async function generate\(\)\{[\s\S]*?\n  \}/,"function generate(){}"));
if(charts){
 delete modules["@/components/exam/WritingResultsView"];
 modules["@/components/admin/ChartEditor"]=compile(read("src/components/admin/ChartEditor.tsx"));
}
modules.demo=compile(read(charts?"src/app/demo/charts/page.tsx":"src/app/demo/page.tsx"));
const listening=process.argv.includes("--listening");
if(listening){
 delete modules["@/components/exam/WritingResultsView"];
 delete modules["@/components/ChartGallery"];
 const lines=read("../examples/phase17/listening.txt").trim().split("\n");
 const transcript=lines.slice(0,4).join("\n");
 const audio="data:audio/mpeg;base64,"+fs.readFileSync("../examples/phase17/garden.mp3").toString("base64");
 const details=lines.slice(4).map((s,i)=>{
   const [prompt,a,source_quote]=s.split(" | ");
   return {question_id:"q"+i,question_number:i+1,question_type:"Short answer",prompt,source_quote,accepted_answers:a.split(";"),is_correct:i!==1,explanation_vi:"Đáp án · "+a.split(";")[0]};
 });
 modules["./Shadow"]=compile(read("src/components/study/Shadow.tsx"));
 modules["@/components/exam/AudioPlayer"]="exports.resolveAudioUrl=x=>x";
 modules["@/lib/study"]="exports.errorText=e=>e.message;exports.send=async()=>{throw Error('Bản ngoại tuyến không gọi AI.')}";
 modules["./Review"]=compile(read("src/components/study/Review.tsx").replace(/\{rows\[cue\]&&<div className="space-y-2"><button[\s\S]*?<Shadow\/>/,"<Shadow/>"));
 modules.demo=compile('import {Review} from "./Review";export default function Demo(){return <div className="space-y-4"><section className="study-banner"><div><strong className="eyebrow">PROJECTLEARNEN · LISTENING · BẢN MẪU</strong><h1>Community garden · 2/3</h1><p>Chọn câu 2, nghe lại bằng chứng rồi ẩn lời thoại để chép câu. Bản ngoại tuyến dùng giọng tổng hợp, không lưu tiến độ.</p></div></section><Review {...'+JSON.stringify({raw:transcript,result:{skill:"listening",details},url:audio})+'}/></div>}');
}
const code=`const modules={${Object.entries(modules).map(([id,body])=>JSON.stringify(id)+":function(module,exports,require){"+body+"\n}").join(",")}};
const cache={};
function require(id){
 if(cache[id])return cache[id].exports;
 const mod=cache[id]={exports:{}};
 modules[id](mod,mod.exports,require);
 return mod.exports;
}
const app=require("react").createElement(require("demo").default);`;
const app=new Function("native",code.replace("function require(id){","function require(id){if(id.startsWith('react'))return native(id);")+"return app;")(require);
const initial=require("react-dom/server").renderToStaticMarkup(app);
const script=code+'require("react-dom/client").createRoot(document.getElementById("app")).render(app);';
new Function(script);
const css=fs.readdirSync(".next/static/css").filter(n=>n.endsWith(".css")).map(n=>read(".next/static/css/"+n)).join("");
const license=["react","react-dom","scheduler"].map(x=>read("node_modules/"+x+"/LICENSE")).join("\n");
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ProjectLearnEN · Bài chấm minh họa</title><style>${css} body{font-family:Arial,sans-serif;background:#f6f7fb}main{max-width:1260px;margin:24px auto;padding:0 16px}</style><main><div class="eyebrow">PROJECTLEARNEN · BẢN XEM THỬ NGOẠI TUYẾN</div><p style="margin:6px 0 16px">Chọn một trong tám mục phân tích. Trong mục Chữa câu, chọn một góp ý để tô sáng cụm từ trong bài.</p><div id="app">${initial}</div></main><!--${license}--><script>${script.replace(/<\/script/gi,"<\\/script")}</script></html>`;
if(listening) fs.writeFileSync("Listening-Demo.html",html.replaceAll("/study.svg","data:image/svg+xml;base64,"+fs.readFileSync("public/study.svg").toString("base64")).replace("Bài chấm minh họa","Community garden").replace(/<main>.*?<div id="app">/,"<main><div id=\"app\">"));
else if(charts) fs.writeFileSync("Writing-Charts-Demo.html",html.replace("Bài chấm minh họa","Thử thêm biểu đồ").replace(/<main>.*?<div id="app">/,"<main><div id=\"app\">"));
else fs.writeFileSync("Writing-Demo.html",html);
