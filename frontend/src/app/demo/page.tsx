import {WritingResultsView} from "@/components/exam/WritingResultsView";
import type {CriterionKey, CriterionScore, WritingScoringOutput} from "@/types/ielts";

const question="Some cities are making public transport free. Do the advantages of this policy outweigh the disadvantages?";
const essay=`Free public transport can make city life more affordable. Although the policy is expensive, I believe its benefits outweigh its drawbacks.

The main disadvantage is the cost to taxpayers. Bus companies still need to pay drivers and maintain vehicles. Without ticket revenue, local authorities might have to cut spending on other services.

However, one major advantages is that more people can accept jobs far from home. For example, a worker who earns a low wage might spend an hour's pay on the bus every day. A free bus pass would allow her to keep that money for groceries. Free buses are also very good for the environment.

In conclusion, I believe cities should make public transport free because it helps people find work and reduces pollution.`;
const fixed=essay.replace("one major advantages","one major advantage").replace("very good for the environment","likely to reduce emissions if drivers switch to buses");
const upgrade=fixed.replace("In conclusion,",`The benefits are likely to outweigh the cost in districts where fares are a genuine barrier to employment. If a new job allows a resident to support a family without relying on income assistance, some of the money spent on transport may return to the city through lower welfare costs. In contrast, making every journey free in affluent districts is harder to justify.

In conclusion,`);
const sample=`Whether cities should abolish fares depends on what prevents residents from taking the bus in the first place. I would prioritise reliable services over free tickets because an infrequent bus remains impractical even when it costs nothing to board.

There is a compelling case for removing fares for passengers on low incomes. Consider a parent who needs to take two children to school before travelling to work. The cost of several tickets each morning may be a significant part of the household budget. Eliminating that expense could make a job in a neighbouring district financially worthwhile.

However, making all trips free would also subsidise commuters who can comfortably afford the fare. The money needed to replace their payments could otherwise fund additional routes or evening services. For a nurse whose shift ends after the last bus leaves, a later departure would be considerably more valuable than free travel during the day.

The same trade-off matters for the environment. Drivers are unlikely to give up their cars if a journey by bus takes twice as long. A frequent service with convenient connections could attract those drivers while still charging a modest fare. By contrast, free tickets on an unreliable network might mainly attract people who previously walked, with little benefit for air quality.

For these reasons, I believe the costs of universal free travel generally outweigh its advantages. Targeted fare reductions combined with a more dependable timetable would help those who need financial support while making public transport useful to more residents.`;

function criterion(key:CriterionKey,band:number,name:string,level:number,quote:string,positive:string,improve:string,fix?:[string,string,string]):CriterionScore {
  const start=essay.indexOf(quote);
  return {criterion:key,band,summary_vi:positive+" "+improve,strengths:[positive],weaknesses:[improve],
    dimensions:[{name,level,quote,reason_vi:positive}],
    issues:fix?[{criterion:key,original:quote,category:fix[0],replacement:fix[1],explanation_vi:fix[2],severity:"moderate",start_offset:start,end_offset:start+quote.length}]:[]};
}
const result:WritingScoringOutput={
  model_version:"mock-demo",rubric_version:"demo",prompt_version:"demo",score_label:"Minh họa",
  is_official:false,overall_band:6,confidence:0,needs_manual_review:false,processing_time_ms:0,evidence:{simulation:true},
  task2:{task_number:2,question,task_band:6,word_count:essay.split(/\s+/).length,
    prompt_requirements:{task_number:2,min_words:250,prompt_type:"outweigh",expected_register:"academic",
      required_elements:["Nêu rõ lập trường","Giải thích chi phí","Minh họa lợi ích","So sánh tầm quan trọng của hai phía"],
      checks:[
        {status:"met",quote:"I believe its benefits outweigh its drawbacks",suggestion_vi:"Giữ lập trường này ở phần kết."},
        {status:"met",quote:"local authorities might have to cut spending on other services",suggestion_vi:"Nêu cụ thể dịch vụ có thể bị cắt giảm."},
        {status:"met",quote:"A free bus pass would allow her to keep that money for groceries.",suggestion_vi:"Ví dụ này cho thấy tác động lên chi tiêu gia đình."},
        {status:"partial",quote:"it helps people find work and reduces pollution",suggestion_vi:"So sánh trực tiếp lợi ích việc làm với chi phí trợ giá."}
      ]},
    criteria:[
      criterion("task_achievement",5.5,"Phát triển ý",3,"an hour's pay","Ví dụ về tiền vé giúp người đọc hình dung gánh nặng chi phí.","Giải thích vì sao lợi ích lớn hơn chi phí."),
      criterion("coherence_cohesion",6.5,"Mạch lập luận",4,"The main disadvantage is the cost to taxpayers.","Mỗi đoạn có ý chính rõ.","Tách ý môi trường thành một đoạn có dẫn chứng."),
      criterion("lexical_resource",6,"Độ chính xác",3,"very good for the environment","Bài có từ vựng đúng chủ đề như ticket revenue.","Thay very good bằng tác động cụ thể.",["word_choice","likely to reduce emissions if drivers switch to buses","Nêu rõ điều kiện và tác động lên khí thải."]),
      criterion("grammatical_range_accuracy",6,"Số ít và số nhiều",3,"one major advantages","Bạn dùng được mệnh đề nhượng bộ với although.","Kiểm tra danh từ sau one.",["singular_plural","one major advantage","Sau one cần danh từ đếm được số ít."])
    ],minimal_revision:fixed,upgraded_revision:upgrade,consistency_warnings:["Bài minh họa rút gọn, chưa đủ 250 từ. Điểm chỉ dùng để giới thiệu giao diện."],dropped_hallucinated_issues:0}
};
export default function Demo(){
  return <WritingResultsView testTitle="Writing Task 2 · Giao thông công cộng" sessionId="demo" questions={["",question]} task1Essay="" task2Essay={essay} result={result} demoSample={sample}/>;
}
