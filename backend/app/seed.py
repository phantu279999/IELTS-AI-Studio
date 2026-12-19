from __future__ import annotations

import math
import struct
import wave
from io import BytesIO
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import hash_password
from app.config import settings
from app.models.entities import (
    ExamTest,
    SpeakingQuestion,
    SpeakingTest,
    User,
    VocabularyWord,
)

LISTENING_TEST_ID = "11111111-1111-4111-8111-111111111101"
READING_TEST_ID = "22222222-2222-4222-8222-222222222201"
WRITING_TEST_ID = "33333333-3333-4333-8333-333333333301"
SPEAKING_EXAM_TEST_ID = "44444444-4444-4444-8444-444444444401"
SPEAKING_TEST_ID = "55555555-5555-4555-8555-555555555501"
SPEAKING_GENERAL_EXAM_TEST_ID = "44444444-4444-4444-8444-444444444402"
SPEAKING_GENERAL_TEST_ID = "55555555-5555-4555-8555-555555555502"


def generate_demo_wav_bytes(duration_seconds: float = 18.0, sample_rate: int = 16000) -> bytes:
    """Generate a valid playable WAV audio stream with soft chime cues for the demo player."""
    buf = BytesIO()
    n_samples = int(duration_seconds * sample_rate)
    # Soft ambient chime sequence at 0.5s, 4.0s, 8.5s, 13.0s so the player has real audible signal
    chime_events = [
        (0.5, 0.8, 523.25),   # C5
        (1.4, 0.8, 659.25),   # E5
        (4.0, 0.7, 587.33),   # D5
        (8.5, 0.7, 659.25),   # E5
        (13.0, 0.9, 523.25),  # C5
    ]

    frames = bytearray()
    for i in range(n_samples):
        t = i / sample_rate
        val = 0.0
        for start, length, freq in chime_events:
            if start <= t < start + length:
                local_t = t - start
                # Smooth fade-in and exponential decay envelope
                env = min(1.0, local_t / 0.05) * math.exp(-3.5 * local_t)
                val += 0.25 * env * math.sin(2.0 * math.pi * freq * local_t)
        sample_int = max(-32767, min(32767, int(val * 32767)))
        frames.extend(struct.pack("<h", sample_int))

    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(frames))

    return buf.getvalue()


LISTENING_TRANSCRIPT = """Librarian: Good morning! Welcome to the Westbridge University Library. How can I help you today?
Student: Hi, I'm a new postgraduate student and I'd like to register for a library card.
Librarian: Certainly. Let's fill out your registration form. Could I take your surname first, please?
Student: Yes, it's Henderson. That's H-E-N-D-E-R-S-O-N.
Librarian: Great, Henderson. And which faculty are you enrolled in?
Student: I'm in the Faculty of Environmental Engineering.
Librarian: Lovely. Now, what is your current residential address?
Student: I'm staying at 42 Oakwood Avenue, flat 3B.
Librarian: Got it—42 Oakwood Avenue. And how many books would you like to be eligible to borrow at once? Standard postgraduate accounts allow fifteen books at a time for a four-week loan period.
Student: Fifteen sounds more than enough for my first semester.
Librarian: Wonderful. To search for journals and rare archives, you'll want to log into our online catalogue. That's available twenty-four hours a day.
Student: Does the library also have quiet spaces for group discussions?
Librarian: Yes! We have twelve bookable study rooms on the second floor, right beside the Media Centre. You can reserve them up to seven days in advance.
Student: That's really useful. What about printing and photocopying?
Librarian: Every student receives an initial credit of five pounds, and you can top up using the kiosks near the main entrance. Just remember that food is not permitted inside the reading halls, though bottled water is fine.
Student: Understood. When is the next orientation tour for new postgraduates?
Librarian: We run one every Wednesday at 2:30 p.m., starting from the Welcome Desk. Oh, and one more thing—for weekend access after 8 p.m., you must bring your student ID card to scan at the security gate.
Student: Thanks so much for your help!
Librarian: You're very welcome. Your card will be ready in ten minutes."""


LISTENING_QUESTIONS: list[dict[str, Any]] = [
    {
        "question_id": "l1",
        "question_number": 1,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write ONE WORD AND/OR A NUMBER for each answer.",
        "prompt": "Applicant's surname: _______________",
        "accepted_answers": ["Henderson"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 1,
        "max_numbers": 1,
        "explanation_en": "The student spells out their surname: H-E-N-D-E-R-S-O-N.",
        "explanation_vi": "Sinh viên đánh vần họ của mình là Henderson (H-E-N-D-E-R-S-O-N).",
    },
    {
        "question_id": "l2",
        "question_number": 2,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write NO MORE THAN TWO WORDS for each answer.",
        "prompt": "Faculty: _______________",
        "accepted_answers": ["Environmental Engineering"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "The student says: 'I'm in the Faculty of Environmental Engineering.'",
        "explanation_vi": "Sinh viên cho biết mình theo học khoa Environmental Engineering (Kỹ thuật Môi trường).",
    },
    {
        "question_id": "l3",
        "question_number": 3,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write ONE WORD AND/OR A NUMBER for each answer.",
        "prompt": "Street address: _______________ Oakwood Avenue",
        "accepted_answers": ["42"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 1,
        "max_numbers": 1,
        "explanation_en": "The student states their address as '42 Oakwood Avenue'. Both '42' and 'forty-two' are equivalent.",
        "explanation_vi": "Địa chỉ là số 42 Oakwood Avenue. Số 42 (hoặc forty-two) đều được chấp nhận.",
    },
    {
        "question_id": "l4",
        "question_number": 4,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write ONE WORD AND/OR A NUMBER for each answer.",
        "prompt": "Maximum number of books a postgraduate can borrow at once: _______________",
        "accepted_answers": ["15", "fifteen"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 1,
        "max_numbers": 1,
        "explanation_en": "The librarian explains: 'Standard postgraduate accounts allow fifteen books at a time.'",
        "explanation_vi": "Thủ thư nói tài khoản sau đại học được mượn tối đa 15 (fifteen) cuốn sách cùng lúc.",
    },
    {
        "question_id": "l5",
        "question_number": 5,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write ONE WORD ONLY for each answer.",
        "prompt": "Students can search journals and rare archives via the online _______________.",
        "accepted_answers": ["catalogue", "catalog"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "The librarian refers to 'our online catalogue'. Both UK ('catalogue') and US ('catalog') spellings are accepted.",
        "explanation_vi": "Thủ thư nhắc tới 'online catalogue'. Cả chính tả Anh-Anh (catalogue) và Anh-Mỹ (catalog) đều đúng.",
    },
    {
        "question_id": "l6",
        "question_number": 6,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write NO MORE THAN TWO WORDS for each answer.",
        "prompt": "Bookable group spaces on the second floor are called _______________.",
        "accepted_answers": ["study rooms", "study room"],
        "case_sensitive": False,
        "allow_plural": True,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "The librarian says: 'We have twelve bookable study rooms on the second floor.'",
        "explanation_vi": "Trên tầng hai có 12 phòng học nhóm có thể đặt trước gọi là 'study rooms'.",
    },
    {
        "question_id": "l7",
        "question_number": 7,
        "question_type": "fill_blank",
        "section": "Part 1: Registration Form (Q1–Q7)",
        "instruction": "Write ONE WORD ONLY for each answer.",
        "prompt": "The study rooms are located right beside the Media _______________.",
        "accepted_answers": ["centre", "center"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "Located 'right beside the Media Centre'. Both UK ('centre') and US ('center') spellings are accepted.",
        "explanation_vi": "Các phòng học nằm ngay cạnh Media Centre (cả 'centre' và 'center' đều được chấp nhận).",
    },
    {
        "question_id": "l8",
        "question_number": 8,
        "question_type": "mcq",
        "section": "Part 2: Library Policies & Orientation (Q8–Q10)",
        "instruction": "Choose the correct letter, A, B, or C.",
        "prompt": "What is allowed inside the reading halls?",
        "options": [
            "A. Hot coffee in covered cups",
            "B. Bottled water",
            "C. Light snacks",
        ],
        "accepted_answers": ["B"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "The librarian states: 'food is not permitted inside the reading halls, though bottled water is fine.'",
        "explanation_vi": "Đồ ăn bị cấm trong phòng đọc, nhưng nước đóng chai (bottled water) được phép mang vào.",
    },
    {
        "question_id": "l9",
        "question_number": 9,
        "question_type": "mcq",
        "section": "Part 2: Library Policies & Orientation (Q8–Q10)",
        "instruction": "Choose the correct letter, A, B, or C.",
        "prompt": "When does the postgraduate orientation tour take place?",
        "options": [
            "A. Every Monday at 10:00 a.m.",
            "B. Every Wednesday at 2:30 p.m.",
            "C. Every Friday at 4:00 p.m.",
        ],
        "accepted_answers": ["B"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "The librarian says: 'We run one every Wednesday at 2:30 p.m., starting from the Welcome Desk.'",
        "explanation_vi": "Buổi tham quan định hướng diễn ra vào mỗi thứ Tư lúc 2:30 chiều.",
    },
    {
        "question_id": "l10",
        "question_number": 10,
        "question_type": "mcq",
        "section": "Part 2: Library Policies & Orientation (Q8–Q10)",
        "instruction": "Choose the correct letter, A, B, or C.",
        "prompt": "What do students need for weekend access after 8 p.m.?",
        "options": [
            "A. A written permit from their supervisor",
            "B. A refundable deposit of five pounds",
            "C. Their student ID card",
        ],
        "accepted_answers": ["C"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "The librarian notes: 'for weekend access after 8 p.m., you must bring your student ID card to scan at the security gate.'",
        "explanation_vi": "Để vào thư viện cuối tuần sau 8 giờ tối, sinh viên phải mang thẻ sinh viên (student ID card) để quét ở cổng an ninh.",
    },
]


READING_PASSAGE_CONTENT = """Paragraph A
As the global population edges toward ten billion by 2050, more than two-thirds of humanity is projected to reside in urban centres. Feeding these sprawling metropolises without clearing additional rainforests or depleting freshwater aquifers has become one of the defining ecological challenges of the twenty-first century. Traditional open-field agriculture already occupies nearly half of Earth's habitable land and accounts for roughly seventy percent of global freshwater withdrawals. In response, architects, agronomists, and urban planners have increasingly turned their attention upward—toward vertical farming.

Paragraph B
Vertical farming refers to the practice of cultivating crops in vertically stacked layers inside controlled-environment facilities such as repurposed warehouses, shipping containers, or purpose-built skyscrapers. Rather than relying on sunlight and soil, most commercial vertical farms employ hydroponic or aeroponic systems. In hydroponics, plant roots are suspended in a mineral-rich aqueous solution; in aeroponics, roots hang in air and are periodically misted with nutrient vapour. Because water is continuously captured, filtered, and recirculated, these closed-loop installations use up to ninety-five percent less water than conventional field farming and require zero chemical pesticides.

Paragraph C
Proponents highlight several compelling advantages beyond water conservation. By situating production within or immediately adjacent to cities, vertical farms drastically shorten food supply chains, cutting transport emissions and reducing post-harvest spoilage—a major source of food waste for delicate leafy greens and herbs. Furthermore, indoor climate control insulates harvests from droughts, unseasonal frosts, and heatwaves, enabling year-round production with up to twenty crop cycles per year for fast-growing varieties like lettuce and basil.

Paragraph D
Nevertheless, vertical farming faces formidable economic and energetic hurdles. Replacing free sunlight with banks of light-emitting diodes (LEDs) and maintaining precise temperature and humidity levels demands substantial electricity. Even with rapid gains in LED efficiency over the past decade, energy costs frequently represent between twenty-five and forty percent of a facility's operating expenses. Consequently, vertical farms currently struggle to compete economically on calorie-dense staple crops such as wheat, rice, and maize, which require far more light energy per gram of edible yield than leafy greens or microgreens.

Paragraph E
Despite several high-profile bankruptcies in the sector between 2022 and 2024, researchers argue that vertical farming should not be dismissed as a passing fad, nor hailed as a wholesale replacement for rural agriculture. Instead, its most viable future lies in strategic integration: pairing facilities with renewable electricity grids, capturing waste heat from nearby data centres, and focusing on high-margin perishable produce, medicinal herbs, and disease-free seedlings for outdoor farmers. In this hybrid model, vertical farms serve as a resilient urban complement to—rather than a substitute for—conventional farming."""


READING_QUESTIONS: list[dict[str, Any]] = [
    {
        "question_id": "r1",
        "question_number": 1,
        "question_type": "tfng",
        "section": "Questions 1–5: TRUE / FALSE / NOT GIVEN",
        "instruction": "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
        "prompt": "By 2050, over two-thirds of the world's population is expected to live in cities.",
        "options": ["TRUE", "FALSE", "NOT GIVEN"],
        "accepted_answers": ["TRUE"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph A states: 'more than two-thirds of humanity is projected to reside in urban centres' by 2050.",
        "explanation_vi": "Đoạn A nêu rõ hơn 2/3 dân số thế giới dự kiến sống ở các trung tâm đô thị vào năm 2050 -> TRUE.",
    },
    {
        "question_id": "r2",
        "question_number": 2,
        "question_type": "tfng",
        "section": "Questions 1–5: TRUE / FALSE / NOT GIVEN",
        "instruction": "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
        "prompt": "Aeroponic systems submerge plant roots directly in a tank of mineral water.",
        "options": ["TRUE", "FALSE", "NOT GIVEN"],
        "accepted_answers": ["FALSE"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph B distinguishes the two: hydroponics suspends roots in a mineral-rich solution, whereas in aeroponics 'roots hang in air and are periodically misted with nutrient vapour.'",
        "explanation_vi": "Đoạn B chỉ ra thủy canh (hydroponics) mới ngâm rễ trong dung dịch khoáng, còn khí canh (aeroponics) treo rễ trong không khí và phun sương dinh dưỡng -> FALSE.",
    },
    {
        "question_id": "r3",
        "question_number": 3,
        "question_type": "tfng",
        "section": "Questions 1–5: TRUE / FALSE / NOT GIVEN",
        "instruction": "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
        "prompt": "Consumers generally report that vertically farmed lettuce tastes better than field-grown lettuce.",
        "options": ["TRUE", "FALSE", "NOT GIVEN"],
        "accepted_answers": ["NOT GIVEN"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "The passage mentions lettuce as a fast-growing crop in Paragraph C, but never compares consumer taste preferences.",
        "explanation_vi": "Bài đọc có nhắc tới rau xà lách (lettuce) ở đoạn C nhưng hoàn toàn không đề cập tới việc người tiêu dùng đánh giá hương vị ngon hơn hay không -> NOT GIVEN.",
    },
    {
        "question_id": "r4",
        "question_number": 4,
        "question_type": "tfng",
        "section": "Questions 1–5: TRUE / FALSE / NOT GIVEN",
        "instruction": "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
        "prompt": "Vertical farms can already grow staple grains like wheat and rice at a lower cost than open-field farms.",
        "options": ["TRUE", "FALSE", "NOT GIVEN"],
        "accepted_answers": ["FALSE"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph D explicitly says vertical farms 'currently struggle to compete economically on calorie-dense staple crops such as wheat, rice, and maize.'",
        "explanation_vi": "Đoạn D khẳng định nông trại thẳng đứng hiện gặp khó khăn trong việc cạnh tranh kinh tế đối với các cây lương thực chính như lúa mì, gạo, ngô -> FALSE.",
    },
    {
        "question_id": "r5",
        "question_number": 5,
        "question_type": "tfng",
        "section": "Questions 1–5: TRUE / FALSE / NOT GIVEN",
        "instruction": "Do the following statements agree with the information given in the passage? Choose TRUE, FALSE, or NOT GIVEN.",
        "prompt": "Researchers believe vertical farming will complement conventional agriculture rather than replace it completely.",
        "options": ["TRUE", "FALSE", "NOT GIVEN"],
        "accepted_answers": ["TRUE"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph E concludes that vertical farms 'serve as a resilient urban complement to—rather than a substitute for—conventional farming.'",
        "explanation_vi": "Đoạn E kết luận nông trại thẳng đứng đóng vai trò bổ trợ cho nông nghiệp truyền thống chứ không thay thế hoàn toàn -> TRUE.",
    },
    {
        "question_id": "r6",
        "question_number": 6,
        "question_type": "fill_blank",
        "section": "Questions 6–10: Summary Completion",
        "instruction": "Complete the summary below. Choose NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.",
        "prompt": "Conventional agriculture uses about _______________ percent of the world's freshwater withdrawals.",
        "accepted_answers": ["70", "seventy"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 2,
        "max_numbers": 1,
        "explanation_en": "Paragraph A: 'accounts for roughly seventy percent of global freshwater withdrawals.'",
        "explanation_vi": "Đoạn A cho biết nông nghiệp truyền thống chiếm khoảng 70% (seventy) lượng nước ngọt khai thác toàn cầu.",
    },
    {
        "question_id": "r7",
        "question_number": 7,
        "question_type": "fill_blank",
        "section": "Questions 6–10: Summary Completion",
        "instruction": "Choose NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.",
        "prompt": "Closed-loop vertical farms recirculate water and require zero chemical _______________.",
        "accepted_answers": ["pesticides", "pesticide"],
        "case_sensitive": False,
        "allow_plural": True,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph B: 'use up to ninety-five percent less water... and require zero chemical pesticides.'",
        "explanation_vi": "Đoạn B nêu hệ thống tuần hoàn khép kín không cần dùng thuốc trừ sâu hóa học (pesticides).",
    },
    {
        "question_id": "r8",
        "question_number": 8,
        "question_type": "fill_blank",
        "section": "Questions 6–10: Summary Completion",
        "instruction": "Choose NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.",
        "prompt": "Growing food near cities reduces transport emissions and post-harvest _______________.",
        "accepted_answers": ["spoilage"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph C: 'cutting transport emissions and reducing post-harvest spoilage.'",
        "explanation_vi": "Đoạn C nêu lợi ích giảm khí thải vận chuyển và giảm hư hỏng sau thu hoạch (spoilage).",
    },
    {
        "question_id": "r9",
        "question_number": 9,
        "question_type": "fill_blank",
        "section": "Questions 6–10: Summary Completion",
        "instruction": "Choose NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.",
        "prompt": "Fast-growing crops like lettuce and basil can achieve up to _______________ crop cycles per year indoors.",
        "accepted_answers": ["20", "twenty"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": True,
        "max_words": 2,
        "max_numbers": 1,
        "explanation_en": "Paragraph C: 'enabling year-round production with up to twenty crop cycles per year.'",
        "explanation_vi": "Đoạn C đề cập có thể đạt tới 20 (twenty) vụ thu hoạch mỗi năm đối với các loại cây phát triển nhanh.",
    },
    {
        "question_id": "r10",
        "question_number": 10,
        "question_type": "fill_blank",
        "section": "Questions 6–10: Summary Completion",
        "instruction": "Choose NO MORE THAN TWO WORDS AND/OR A NUMBER from the passage for each answer.",
        "prompt": "To improve sustainability, future facilities can capture waste heat from nearby _______________.",
        "accepted_answers": ["data centres", "data centers"],
        "case_sensitive": False,
        "allow_plural": True,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 2,
        "max_numbers": None,
        "explanation_en": "Paragraph E mentions 'capturing waste heat from nearby data centres'. Both UK and US spellings are accepted.",
        "explanation_vi": "Đoạn E đề xuất tận dụng nhiệt thải từ các trung tâm dữ liệu gần đó (data centres / data centers).",
    },
    {
        "question_id": "r11",
        "question_number": 11,
        "question_type": "mcq",
        "section": "Questions 11–13: Multiple Choice",
        "instruction": "Choose the correct letter, A, B, C, or D.",
        "prompt": "What percentage of a vertical farm's operating expenses is often taken up by energy costs?",
        "options": [
            "A. 5% to 15%",
            "B. 25% to 40%",
            "C. 50% to 65%",
            "D. 70% to 95%",
        ],
        "accepted_answers": ["B"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "Paragraph D states: 'energy costs frequently represent between twenty-five and forty percent of a facility's operating expenses.'",
        "explanation_vi": "Đoạn D nêu chi phí năng lượng thường chiếm từ 25% đến 40% chi phí vận hành.",
    },
    {
        "question_id": "r12",
        "question_number": 12,
        "question_type": "mcq",
        "section": "Questions 11–13: Multiple Choice",
        "instruction": "Choose the correct letter, A, B, C, or D.",
        "prompt": "Why did the author mention bankruptcies between 2022 and 2024 in Paragraph E?",
        "options": [
            "A. To prove that vertical farming has no commercial future",
            "B. To argue that governments should ban indoor farming",
            "C. To acknowledge recent setbacks before outlining a realistic hybrid model",
            "D. To show that outdoor farmers have lost market share",
        ],
        "accepted_answers": ["C"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "Paragraph E acknowledges the bankruptcies to provide balanced context before explaining how strategic integration creates a viable hybrid model.",
        "explanation_vi": "Tác giả nhắc tới các vụ phá sản để thừa nhận thách thức thực tế trước khi trình bày mô hình kết hợp khả thi hơn.",
    },
    {
        "question_id": "r13",
        "question_number": 13,
        "question_type": "mcq",
        "section": "Questions 11–13: Multiple Choice",
        "instruction": "Choose the correct letter, A, B, C, or D.",
        "prompt": "Which product is highlighted in Paragraph E as well-suited to vertical farming?",
        "options": [
            "A. Maize and wheat",
            "B. Disease-free seedlings for outdoor farmers",
            "C. Genetically modified rice",
            "D. Root vegetables requiring deep soil",
        ],
        "accepted_answers": ["B"],
        "case_sensitive": False,
        "allow_plural": False,
        "allow_uk_us_spelling": True,
        "allow_number_word_equiv": False,
        "max_words": 1,
        "max_numbers": None,
        "explanation_en": "Paragraph E lists 'high-margin perishable produce, medicinal herbs, and disease-free seedlings for outdoor farmers.'",
        "explanation_vi": "Đoạn E chỉ rõ cây giống sạch bệnh cho nông dân trồng ngoài trời (disease-free seedlings) là hướng đi phù hợp.",
    },
]


WRITING_TASK1_PROMPT = """The chart below shows the percentage of total electricity generated from renewable sources (solar, wind, and hydropower) in four countries — Germany, Denmark, Japan, and Vietnam — between 2005 and 2025.

Key data summary:
- Denmark: 28% (2005) -> 56% (2015) -> 84% (2025)
- Germany: 11% (2005) -> 30% (2015) -> 58% (2025)
- Vietnam: 24% (2005) -> 37% (2015) -> 49% (2025)
- Japan: 9% (2005) -> 15% (2015) -> 26% (2025)

Summarise the information by selecting and reporting the main features, and make comparisons where relevant.
Write at least 150 words."""


WRITING_TASK2_PROMPT = """Artificial intelligence tools are increasingly capable of drafting essays, solving complex mathematical problems, and tutoring students individually. Some educators believe universities should strictly restrict AI usage to protect critical thinking, while others argue that integrating AI into curricula better prepares graduates for the modern workforce.

Discuss both these views and give your own opinion.
Give reasons for your answer and include any relevant examples from your own knowledge or experience.
Write at least 250 words."""


SEED_VOCABULARY: list[dict[str, Any]] = [
    # Education (7 words)
    {
        "word": "pedagogy",
        "ipa": "/ˈped.ə.ɡɒdʒ.i/",
        "part_of_speech": "noun",
        "meaning_vi": "phương pháp sư phạm, khoa học giảng dạy",
        "collocations_json": ["modern pedagogy", "student-centred pedagogy", "innovative pedagogy"],
        "example_sentence": "Universities are redesigning their pedagogy to encourage active inquiry rather than rote memorisation.",
        "topic": "Education",
        "target_band": "8.0+",
    },
    {
        "word": "curriculum",
        "ipa": "/kəˈrɪk.jə.ləm/",
        "part_of_speech": "noun",
        "meaning_vi": "chương trình giảng dạy",
        "collocations_json": ["national curriculum", "broaden the curriculum", "integrate into the curriculum"],
        "example_sentence": "Many educators advocate integrating digital literacy directly into the secondary school curriculum.",
        "topic": "Education",
        "target_band": "6.5",
    },
    {
        "word": "rote learning",
        "ipa": "/rəʊt ˈlɜː.nɪŋ/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "học vẹt, học thuộc lòng máy móc",
        "collocations_json": ["rely on rote learning", "shift away from rote learning", "limitations of rote learning"],
        "example_sentence": "Over-reliance on rote learning can stifle creativity and hinder independent problem-solving.",
        "topic": "Education",
        "target_band": "7.5",
    },
    {
        "word": "vocational training",
        "ipa": "/vəʊˈkeɪ.ʃən.əl ˈtreɪ.nɪŋ/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "đào tạo nghề",
        "collocations_json": ["pursue vocational training", "subsidise vocational training", "vocational training programmes"],
        "example_sentence": "Expanding vocational training can bridge the skills gap for industries facing acute labour shortages.",
        "topic": "Education",
        "target_band": "7.0",
    },
    {
        "word": "academic rigour",
        "ipa": "/ˌæk.əˈdem.ɪk ˈrɪɡ.ər/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "tính chặt chẽ, nghiêm ngặt về mặt học thuật",
        "collocations_json": ["maintain academic rigour", "uphold academic rigour", "lack academic rigour"],
        "example_sentence": "Critics warn that unchecked AI assistance could undermine the academic rigour of university assessments.",
        "topic": "Education",
        "target_band": "8.0+",
    },
    {
        "word": "literacy",
        "ipa": "/ˈlɪt.ər.ə.si/",
        "part_of_speech": "noun",
        "meaning_vi": "khả năng đọc viết; sự am hiểu một lĩnh vực",
        "collocations_json": ["digital literacy", "financial literacy", "improve literacy rates"],
        "example_sentence": "Targeted investment in rural schools has significantly boosted adult literacy rates over the last decade.",
        "topic": "Education",
        "target_band": "6.5",
    },
    {
        "word": "holistic",
        "ipa": "/həʊˈlɪs.tɪk/",
        "part_of_speech": "adjective",
        "meaning_vi": "toàn diện, tổng thể",
        "collocations_json": ["holistic education", "holistic approach", "holistic development"],
        "example_sentence": "A holistic education balances academic achievement with emotional intelligence and civic responsibility.",
        "topic": "Education",
        "target_band": "7.5",
    },
    # Environment (7 words)
    {
        "word": "mitigate",
        "ipa": "/ˈmɪt.ɪ.ɡeɪt/",
        "part_of_speech": "verb",
        "meaning_vi": "giảm nhẹ, làm dịu bớt (tác động xấu)",
        "collocations_json": ["mitigate climate change", "mitigate environmental damage", "mitigate the risks"],
        "example_sentence": "Expanding urban green corridors can help mitigate the urban heat island effect during summer heatwaves.",
        "topic": "Environment",
        "target_band": "7.5",
    },
    {
        "word": "biodiversity",
        "ipa": "/ˌbaɪ.əʊ.daɪˈvɜː.sə.ti/",
        "part_of_speech": "noun",
        "meaning_vi": "đa dạng sinh học",
        "collocations_json": ["preserve biodiversity", "loss of biodiversity", "rich biodiversity"],
        "example_sentence": "Deforestation poses a direct threat to tropical biodiversity by fragmenting wildlife habitats.",
        "topic": "Environment",
        "target_band": "6.5",
    },
    {
        "word": "deplete",
        "ipa": "/dɪˈpliːt/",
        "part_of_speech": "verb",
        "meaning_vi": "làm cạn kiệt (tài nguyên)",
        "collocations_json": ["deplete natural resources", "deplete freshwater aquifers", "rapidly depleted"],
        "example_sentence": "Unsustainable irrigation practices continue to deplete underground aquifers across arid regions.",
        "topic": "Environment",
        "target_band": "7.0",
    },
    {
        "word": "carbon footprint",
        "ipa": "/ˈkɑː.bən ˈfʊt.prɪnt/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "dấu chân carbon (lượng khí thải nhà kính tạo ra)",
        "collocations_json": ["reduce one's carbon footprint", "offset carbon footprint", "lower carbon footprint"],
        "example_sentence": "Shortening food supply chains through local farming substantially reduces a city's carbon footprint.",
        "topic": "Environment",
        "target_band": "6.5",
    },
    {
        "word": "decarbonisation",
        "ipa": "/ˌdiː.kɑː.bə.naɪˈzeɪ.ʃən/",
        "part_of_speech": "noun",
        "meaning_vi": "quá trình khử carbon, giảm phát thải carbon",
        "collocations_json": ["accelerate decarbonisation", "industrial decarbonisation", "decarbonisation targets"],
        "example_sentence": "Achieving national decarbonisation targets requires simultaneous upgrades to power grids and public transit.",
        "topic": "Environment",
        "target_band": "8.0+",
    },
    {
        "word": "irreversible",
        "ipa": "/ˌɪr.ɪˈvɜː.sə.bəl/",
        "part_of_speech": "adjective",
        "meaning_vi": "không thể đảo ngược",
        "collocations_json": ["irreversible damage", "irreversible ecological shift", "cause irreversible harm"],
        "example_sentence": "Climate scientists warn that delayed policy action could trigger irreversible damage to coral reefs.",
        "topic": "Environment",
        "target_band": "7.0",
    },
    {
        "word": "resilient",
        "ipa": "/rɪˈzɪl.jənt/",
        "part_of_speech": "adjective",
        "meaning_vi": "kiên cường, có khả năng phục hồi tốt",
        "collocations_json": ["climate-resilient infrastructure", "resilient ecosystem", "build resilient cities"],
        "example_sentence": "Coastal municipalities are investing in climate-resilient infrastructure to withstand rising sea levels.",
        "topic": "Environment",
        "target_band": "7.5",
    },
    # Technology (7 words)
    {
        "word": "ubiquitous",
        "ipa": "/juːˈbɪk.wɪ.təs/",
        "part_of_speech": "adjective",
        "meaning_vi": "phổ biến khắp nơi, hiện diện ở mọi nơi",
        "collocations_json": ["become ubiquitous", "ubiquitous smartphones", "ubiquitous presence"],
        "example_sentence": "Generative AI assistants have become ubiquitous in knowledge-based workplaces within just a few years.",
        "topic": "Technology",
        "target_band": "8.0+",
    },
    {
        "word": "automation",
        "ipa": "/ˌɔː.təˈmeɪ.ʃən/",
        "part_of_speech": "noun",
        "meaning_vi": "sự tự động hóa",
        "collocations_json": ["workplace automation", "driven by automation", "automation of routine tasks"],
        "example_sentence": "While workplace automation boosts productivity, it also necessitates large-scale reskilling initiatives.",
        "topic": "Technology",
        "target_band": "6.5",
    },
    {
        "word": "algorithmic bias",
        "ipa": "/ˌæl.ɡəˈrɪð.mɪk ˈbaɪ.əs/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "thiên kiến thuật toán",
        "collocations_json": ["address algorithmic bias", "perpetuate algorithmic bias", "audit for algorithmic bias"],
        "example_sentence": "Transparent auditing is essential to prevent algorithmic bias in automated hiring and credit scoring.",
        "topic": "Technology",
        "target_band": "8.0+",
    },
    {
        "word": "obsolete",
        "ipa": "/ˌɒb.səlˈiːt/",
        "part_of_speech": "adjective",
        "meaning_vi": "lỗi thời, không còn được sử dụng",
        "collocations_json": ["render obsolete", "become obsolete", "obsolete technology"],
        "example_sentence": "Rapid breakthroughs in cloud computing have rendered many legacy on-premise systems obsolete.",
        "topic": "Technology",
        "target_band": "7.0",
    },
    {
        "word": "digital divide",
        "ipa": "/ˈdɪdʒ.ɪ.təl dɪˈvaɪd/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "khoảng cách số (giữa người có và không có tiếp cận công nghệ)",
        "collocations_json": ["bridge the digital divide", "widen the digital divide", "deepen the digital divide"],
        "example_sentence": "Affordable broadband access is vital to bridge the digital divide between metropolitan and remote areas.",
        "topic": "Technology",
        "target_band": "7.5",
    },
    {
        "word": "cybersecurity",
        "ipa": "/ˌsaɪ.bə.sɪˈkjʊə.rə.ti/",
        "part_of_speech": "noun",
        "meaning_vi": "an ninh mạng",
        "collocations_json": ["cybersecurity threats", "strengthen cybersecurity", "cybersecurity protocols"],
        "example_sentence": "As hospitals digitise patient records, strengthening cybersecurity protocols becomes a top priority.",
        "topic": "Technology",
        "target_band": "6.5",
    },
    {
        "word": "disruptive",
        "ipa": "/dɪsˈrʌp.tɪv/",
        "part_of_speech": "adjective",
        "meaning_vi": "mang tính đột phá, làm thay đổi hoàn toàn trật tự cũ",
        "collocations_json": ["disruptive innovation", "disruptive technology", "profoundly disruptive"],
        "example_sentence": "Ride-hailing platforms proved to be a disruptive innovation that reshaped urban transport globally.",
        "topic": "Technology",
        "target_band": "7.5",
    },
    # Society (7 words)
    {
        "word": "social cohesion",
        "ipa": "/ˈsəʊ.ʃəl kəʊˈhiː.ʒən/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "sự gắn kết xã hội",
        "collocations_json": ["foster social cohesion", "erode social cohesion", "strengthen social cohesion"],
        "example_sentence": "Public libraries and community parks play an understated yet vital role in fostering social cohesion.",
        "topic": "Society",
        "target_band": "7.5",
    },
    {
        "word": "socioeconomic",
        "ipa": "/ˌsəʊ.si.əʊ.iː.kəˈnɒm.ɪk/",
        "part_of_speech": "adjective",
        "meaning_vi": "thuộc về kinh tế - xã hội",
        "collocations_json": ["socioeconomic status", "socioeconomic background", "socioeconomic disparities"],
        "example_sentence": "Early childhood funding can significantly narrow attainment gaps linked to socioeconomic background.",
        "topic": "Society",
        "target_band": "7.5",
    },
    {
        "word": "demographic",
        "ipa": "/ˌdem.əˈɡræf.ɪk/",
        "part_of_speech": "adjective",
        "meaning_vi": "thuộc về nhân khẩu học",
        "collocations_json": ["demographic shift", "ageing demographic", "demographic trends"],
        "example_sentence": "Many East Asian nations are grappling with a rapid demographic shift driven by declining birth rates.",
        "topic": "Society",
        "target_band": "7.0",
    },
    {
        "word": "urbanisation",
        "ipa": "/ˌɜː.bən.aɪˈzeɪ.ʃən/",
        "part_of_speech": "noun",
        "meaning_vi": "sự đô thị hóa",
        "collocations_json": ["rapid urbanisation", "unplanned urbanisation", "pressures of urbanisation"],
        "example_sentence": "Rapid urbanisation places unprecedented strain on housing affordability and municipal transport networks.",
        "topic": "Society",
        "target_band": "6.5",
    },
    {
        "word": "disparity",
        "ipa": "/dɪˈspær.ə.ti/",
        "part_of_speech": "noun",
        "meaning_vi": "sự chênh lệch, bất bình đẳng",
        "collocations_json": ["income disparity", "widening disparity", "regional disparity"],
        "example_sentence": "Targeted regional investment is needed to curb the widening income disparity between capitals and provinces.",
        "topic": "Society",
        "target_band": "7.5",
    },
    {
        "word": "civic engagement",
        "ipa": "/ˈsɪv.ɪk ɪnˈɡeɪdʒ.mənt/",
        "part_of_speech": "noun phrase",
        "meaning_vi": "sự tham gia đóng góp của công dân vào đời sống cộng đồng",
        "collocations_json": ["promote civic engagement", "active civic engagement", "decline in civic engagement"],
        "example_sentence": "Participatory municipal budgets have been shown to boost civic engagement among younger residents.",
        "topic": "Society",
        "target_band": "8.0+",
    },
    {
        "word": "welfare",
        "ipa": "/ˈwel.feər/",
        "part_of_speech": "noun",
        "meaning_vi": "phúc lợi xã hội",
        "collocations_json": ["social welfare", "public welfare", "welfare system"],
        "example_sentence": "A robust social welfare system cushions vulnerable households against sudden economic downturns.",
        "topic": "Society",
        "target_band": "6.5",
    },
]


SPEAKING_QUESTIONS_SEED: list[dict[str, Any]] = [
    # Part 1: Daily routine & technology (4 questions)
    {
        "id": "55555555-5555-4555-8555-555555550001",
        "part": 1,
        "order_index": 1,
        "prompt_text": "Can you describe your typical weekday morning routine?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "On a typical weekday, I'm up by half past six so I don't feel rushed. "
            "After a quick shower and a cup of black coffee, I spend about twenty minutes "
            "reviewing my task list and skimming the headlines. I try to fit in a brisk walk "
            "before sitting down at my desk around eight, as it really clears my head and sets "
            "a productive tone for the rest of the day."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550002",
        "part": 1,
        "order_index": 2,
        "prompt_text": "Which digital device or app do you rely on most during the day, and why?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "Without a doubt, my laptop is indispensable because nearly all of my work and "
            "study happens on it. In terms of apps, I rely heavily on a calendar and note-taking "
            "workspace that syncs seamlessly with my phone. Having everything consolidated in one "
            "place prevents deadlines from slipping through the cracks."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550003",
        "part": 1,
        "order_index": 3,
        "prompt_text": "Do you ever try to take a break from screens or social media?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "Yes, I make a conscious effort to unplug at least once a week. On Sunday mornings, "
            "I usually leave my phone on airplane mode and read a physical book or meet friends "
            "for coffee. Stepping away from constant notifications noticeably lowers my stress "
            "levels and helps me sleep much better."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550004",
        "part": 1,
        "order_index": 4,
        "prompt_text": "Has technology changed the way you keep in touch with friends and family?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "Dramatically, yes. Several of my closest friends live abroad now, so video calls "
            "and voice messages allow us to stay genuinely involved in each other's lives rather "
            "than just catching up once a year. That said, I still think nothing quite replaces "
            "sharing a meal face to face."
        ),
    },
    # Part 2: Cue Card (60s prep + 120s speaking) + 1 Follow-up
    {
        "id": "55555555-5555-4555-8555-555555550005",
        "part": 2,
        "order_index": 5,
        "prompt_text": (
            "Describe a useful skill you learned recently with the help of technology. "
            "You have 1 minute to prepare and 1 to 2 minutes to speak."
        ),
        "cue_card_title": "Describe a useful skill you learned recently using technology",
        "cue_card_bullets_json": [
            "what the skill is and why you decided to learn it",
            "which online tools, apps, or platforms you used",
            "what challenges you faced while practising it",
            "and explain how this skill has benefited your study, work, or daily life.",
        ],
        "prep_seconds": 60,
        "max_speaking_seconds": 120,
        "is_follow_up": False,
        "sample_answer": (
            "A practical skill I picked up over the past few months is data visualisation using "
            "Python and interactive dashboards. I decided to learn it because I frequently had to "
            "present dense spreadsheets in university seminars, and plain tables rarely held my "
            "audience's attention. To get started, I combined structured video tutorials on an "
            "online learning platform with interactive coding notebooks where I could experiment "
            "with real public datasets. Whenever I got stuck on a tricky bug, I used developer "
            "forums and documentation to diagnose what had gone wrong. The biggest hurdle at "
            "first was resisting the temptation to just copy code passively; I realised I only "
            "truly retained concepts when I rebuilt charts from scratch. Another challenge was "
            "staying consistent alongside my regular coursework, so I carved out forty minutes "
            "every evening to practise. Looking back, the effort has paid off handsomely. Not "
            "only can I turn raw figures into clear, persuasive visuals in a fraction of the time, "
            "but it has also boosted my confidence in technical interviews and collaborative projects."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550006",
        "part": 2,
        "order_index": 6,
        "prompt_text": "Would you recommend learning this skill online to other people?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 30,
        "is_follow_up": True,
        "sample_answer": (
            "Absolutely, provided they pair online courses with hands-on mini-projects. "
            "Self-paced platforms make it affordable and flexible, but applying what you learn "
            "to real problems is what turns theory into genuine competence."
        ),
    },
    # Part 3: Discussion questions connected to Part 2 theme (4 questions)
    {
        "id": "55555555-5555-4555-8555-555555550007",
        "part": 3,
        "order_index": 7,
        "prompt_text": "How has online learning changed the way adults acquire new skills compared with twenty years ago?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "Twenty years ago, upskilling usually meant enrolling in a rigid evening class or "
            "taking time off work for a formal degree. Today, high-quality instruction is "
            "accessible on demand from anywhere in the world, which has democratised lifelong "
            "learning. However, this freedom also shifts the burden of discipline onto the "
            "learner, which is why completion rates for self-paced courses remain relatively low."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550008",
        "part": 3,
        "order_index": 8,
        "prompt_text": "Do you think artificial intelligence will replace human teachers, or mainly support them?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "I strongly believe AI will augment rather than replace human teachers. Software "
            "excels at personalising drills, offering instant feedback, and handling routine "
            "grading, which frees educators to focus on higher-value work. Yet mentorship, "
            "empathy, and reading subtle social cues in a classroom remain distinctly human "
            "strengths that algorithms cannot authentically replicate."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550009",
        "part": 3,
        "order_index": 9,
        "prompt_text": "Which practical skills do you think schools should prioritise to prepare young people for the future workplace?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "Because specific software tools evolve so rapidly, schools should prioritise "
            "transferable capabilities such as critical thinking, digital literacy, and clear "
            "communication. Teaching students how to evaluate information sources, collaborate "
            "across disciplines, and adapt to unfamiliar problems will serve them far better "
            "than memorising facts that can be looked up in seconds."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555550010",
        "part": 3,
        "order_index": 10,
        "prompt_text": "Should employers be responsible for funding ongoing training for their staff, or is it up to individuals?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "Ideally, it should be a shared responsibility. When companies invest in reskilling "
            "their workforce, they benefit directly from higher productivity and stronger staff "
            "retention, especially during periods of rapid automation. At the same time, "
            "individuals who take initiative to broaden their own horizons are far better "
            "positioned to pivot if their industry contracts."
        ),
    },
]


SPEAKING_GENERAL_QUESTIONS_SEED: list[dict[str, Any]] = [
    {
        "id": "55555555-5555-4555-8555-555555560001",
        "part": 1,
        "order_index": 1,
        "prompt_text": "Do you enjoy travelling to new cities or do you prefer relaxing in nature?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "I enjoy both, though if I have to choose, I lean towards exploring new cities. "
            "Walking through historic neighbourhoods and sampling local street food gives me "
            "an immediate sense of a place's culture."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555560002",
        "part": 1,
        "order_index": 2,
        "prompt_text": "What is one item you always pack whenever you go on a trip?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 45,
        "is_follow_up": False,
        "sample_answer": (
            "I never travel without noise-cancelling headphones. They make long flights and "
            "overnight train journeys infinitely more comfortable."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555560003",
        "part": 2,
        "order_index": 3,
        "prompt_text": (
            "Describe a memorable cultural festival or local event you attended. "
            "You have 1 minute to prepare and up to 2 minutes to speak."
        ),
        "cue_card_title": "Describe a memorable cultural festival or local event you attended",
        "cue_card_bullets_json": [
            "what the event was and where it took place",
            "who you went with",
            "what activities, food, or performances stood out",
            "and explain why this experience stayed in your memory.",
        ],
        "prep_seconds": 60,
        "max_speaking_seconds": 120,
        "is_follow_up": False,
        "sample_answer": (
            "A festival I remember vividly is the Mid-Autumn Lantern Festival in Hoi An. "
            "I went with two university friends, and as dusk fell, the entire riverside lit up "
            "with silk lanterns and paper boats floating downstream. We watched traditional "
            "music performances and tasted freshly baked mooncakes. What made it unforgettable "
            "was the warmth and sense of community shared by locals and visitors alike."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555560004",
        "part": 2,
        "order_index": 4,
        "prompt_text": "Would you like to attend that event again in the future?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 30,
        "is_follow_up": True,
        "sample_answer": (
            "Definitely, I would love to bring my family next time so they can experience "
            "the atmosphere first-hand."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555560005",
        "part": 3,
        "order_index": 5,
        "prompt_text": "How can tourism help preserve traditional customs rather than commercialise them?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "When local artisans and community leaders direct tourism initiatives, visitor "
            "revenue can fund craft apprenticeships and heritage restoration instead of turning "
            "traditions into superficial spectacles."
        ),
    },
    {
        "id": "55555555-5555-4555-8555-555555560006",
        "part": 3,
        "order_index": 6,
        "prompt_text": "Do you think international travel makes people more open-minded?",
        "cue_card_title": None,
        "cue_card_bullets_json": [],
        "prep_seconds": 0,
        "max_speaking_seconds": 60,
        "is_follow_up": False,
        "sample_answer": (
            "Generally yes, provided travellers engage respectfully with local customs rather "
            "than staying inside isolated resorts. Encountering different social norms broadens "
            "perspective and challenges stereotypes."
        ),
    },
]


def _make_library_extra_tests() -> list[ExamTest]:
    speaking_general_summary = [
        {
            "question_id": q["id"],
            "question_number": q["order_index"],
            "question_type": f"speaking_part_{q['part']}",
            "prompt": q["prompt_text"],
            "section": f"Part {q['part']}",
        }
        for q in SPEAKING_GENERAL_QUESTIONS_SEED
    ]
    return [
        ExamTest(
            id="22222222-2222-4222-8222-222222222202",
            slug="reading-general-workplace-ergonomics",
            title="IELTS General Reading: Workplace Ergonomics & Healthy Habits",
            skill="reading",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=15,
            description=(
                "Practical workplace handbook passage focusing on ergonomic desk setup, "
                "micro-breaks, and preventing eye strain for office staff."
            ),
            level="B1",
            band_range="4.0-5.5",
            exam_type="IELTS General",
            topic_tags_json=["Work", "Health"],
            status="published",
            popularity_count=98,
            passage_title="Creating an Ergonomic Workstation",
            passage_content=(
                "Spending eight hours a day at a desk can place gradual strain on the neck, "
                "shoulders, and lower back. Ergonomists recommend positioning the top edge of "
                "your monitor at or slightly below eye level, roughly an arm's length away. "
                "Your chair should support the natural curve of your lower spine while allowing "
                "both feet to rest flat on the floor. To prevent eye fatigue, follow the 20-20-20 "
                "rule: every twenty minutes, look at an object twenty feet away for twenty seconds. "
                "Short standing breaks every hour also boost circulation and afternoon focus."
            ),
            questions_json=[
                {
                    "question_id": "rg1",
                    "question_number": 1,
                    "question_type": "tfng",
                    "section": "Questions 1-3",
                    "instruction": "Choose TRUE, FALSE, or NOT GIVEN.",
                    "prompt": "Your monitor's top edge should be placed far above eye level.",
                    "options": ["TRUE", "FALSE", "NOT GIVEN"],
                    "accepted_answers": ["FALSE"],
                    "explanation_en": "The passage recommends positioning the top edge at or slightly below eye level.",
                    "explanation_vi": "Bài đọc khuyên đặt mép trên màn hình ngang tầm mắt hoặc thấp hơn một chút.",
                },
                {
                    "question_id": "rg2",
                    "question_number": 2,
                    "question_type": "fill_blank",
                    "section": "Questions 1-3",
                    "instruction": "Write ONE NUMBER ONLY.",
                    "prompt": "According to the 20-20-20 rule, look away for _______________ seconds.",
                    "accepted_answers": ["20", "twenty"],
                    "max_words": 1,
                    "max_numbers": 1,
                    "explanation_en": "Look at an object twenty feet away for twenty seconds.",
                    "explanation_vi": "Nhìn ra xa trong 20 giây.",
                },
                {
                    "question_id": "rg3",
                    "question_number": 3,
                    "question_type": "mcq",
                    "section": "Questions 1-3",
                    "instruction": "Choose A, B, or C.",
                    "prompt": "What is a benefit of short standing breaks every hour?",
                    "options": [
                        "A. Lower electricity bills",
                        "B. Better circulation and afternoon focus",
                        "C. Faster typing speed",
                    ],
                    "accepted_answers": ["B"],
                    "explanation_en": "Short standing breaks every hour boost circulation and afternoon focus.",
                    "explanation_vi": "Đứng nghỉ ngắn mỗi giờ giúp tăng tuần hoàn máu và sự tập trung buổi chiều.",
                },
            ],
        ),
        ExamTest(
            id="22222222-2222-4222-8222-222222222203",
            slug="reading-toeic-business-memos",
            title="TOEIC Part 7 Reading: Office Relocation & Client Notice",
            skill="reading",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=10,
            description=(
                "Short everyday business communication notice designed for A2/B1 learners "
                "practising TOEIC Part 7 reading comprehension."
            ),
            level="A2",
            band_range="4.0-5.5",
            exam_type="TOEIC",
            topic_tags_json=["Business", "Communication"],
            status="published",
            popularity_count=115,
            passage_title="Internal Memo: Branch Office Relocation",
            passage_content=(
                "To: All Marketing Staff\n"
                "From: Elena Park, Operations Manager\n"
                "Subject: Move to Riverview Tower\n\n"
                "Starting Monday, May 12, the Marketing Department will operate from the 9th "
                "floor of Riverview Tower. Packing boxes are available at the reception desk "
                "starting today. Please label all equipment with your employee ID by Thursday "
                "at 4:00 p.m. A shuttle bus will run every fifteen minutes from Central Station."
            ),
            questions_json=[
                {
                    "question_id": "rt1",
                    "question_number": 1,
                    "question_type": "fill_blank",
                    "section": "Memo Comprehension",
                    "instruction": "Write ONE WORD OR A NUMBER.",
                    "prompt": "Which floor of Riverview Tower will Marketing move to? Floor _______________",
                    "accepted_answers": ["9", "9th", "ninth"],
                    "max_words": 1,
                    "max_numbers": 1,
                    "explanation_en": "The memo says: 'the 9th floor of Riverview Tower.'",
                    "explanation_vi": "Thông báo nêu tầng 9 của tòa nhà Riverview Tower.",
                },
                {
                    "question_id": "rt2",
                    "question_number": 2,
                    "question_type": "mcq",
                    "section": "Memo Comprehension",
                    "instruction": "Choose A, B, or C.",
                    "prompt": "Where can employees pick up packing boxes?",
                    "options": [
                        "A. Central Station",
                        "B. The reception desk",
                        "C. The IT storeroom",
                    ],
                    "accepted_answers": ["B"],
                    "explanation_en": "Packing boxes are available at the reception desk.",
                    "explanation_vi": "Thùng đóng gói có sẵn tại quầy lễ tân.",
                },
            ],
        ),
        ExamTest(
            id="11111111-1111-4111-8111-111111111102",
            slug="listening-general-city-museum-tour",
            title="General English Listening: City Heritage Museum Audio Guide",
            skill="listening",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=12,
            description=(
                "Guided museum audio tour covering opening hours, ticket discounts, and "
                "featured maritime exhibits for B1 learners."
            ),
            level="B1",
            band_range="6.0-7.0",
            exam_type="General English",
            topic_tags_json=["Culture", "Travel"],
            status="published",
            popularity_count=87,
            audio_url="/api/v1/tests/11111111-1111-4111-8111-111111111102/audio",
            transcript=(
                "Welcome to the Harbour City Heritage Museum. Our galleries are open Tuesday "
                "through Sunday from 9:30 a.m. to 6:00 p.m. General admission is twelve dollars, "
                "while students with valid ID pay six dollars. Today's special exhibition on "
                "ancient wooden ships is located in the East Wing."
            ),
            questions_json=[
                {
                    "question_id": "lg1",
                    "question_number": 1,
                    "question_type": "fill_blank",
                    "section": "Museum Info",
                    "instruction": "Write ONE NUMBER ONLY.",
                    "prompt": "Student ticket price: $_______________",
                    "accepted_answers": ["6", "six"],
                    "max_words": 1,
                    "max_numbers": 1,
                    "explanation_en": "Students with valid ID pay six dollars.",
                    "explanation_vi": "Vé sinh viên có giá 6 đô la.",
                },
                {
                    "question_id": "lg2",
                    "question_number": 2,
                    "question_type": "fill_blank",
                    "section": "Museum Info",
                    "instruction": "Write NO MORE THAN TWO WORDS.",
                    "prompt": "The special exhibition on ancient ships is in the _______________.",
                    "accepted_answers": ["East Wing"],
                    "max_words": 2,
                    "explanation_en": "Located in the East Wing.",
                    "explanation_vi": "Triển lãm đặc biệt nằm tại khu East Wing.",
                },
            ],
        ),
        ExamTest(
            id="11111111-1111-4111-8111-111111111103",
            slug="listening-toeic-office-briefing",
            title="TOEIC Listening Part 4: Quarterly Product Launch Briefing",
            skill="listening",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=15,
            description=(
                "Short business talk announcing software release milestones, QA deadlines, "
                "and customer webinar schedules."
            ),
            level="B2",
            band_range="6.0-7.0",
            exam_type="TOEIC",
            topic_tags_json=["Business", "Technology"],
            status="published",
            popularity_count=134,
            audio_url="/api/v1/tests/11111111-1111-4111-8111-111111111103/audio",
            transcript=(
                "Good afternoon everyone. Our mobile app version 3.0 launches on October 15. "
                "The QA team needs all final bug reports submitted by Friday noon. "
                "After launch, Customer Success will host a live onboarding webinar for "
                "enterprise clients on October 18."
            ),
            questions_json=[
                {
                    "question_id": "lt1",
                    "question_number": 1,
                    "question_type": "fill_blank",
                    "section": "Briefing Notes",
                    "instruction": "Write ONE WORD AND/OR A NUMBER.",
                    "prompt": "Final bug reports must be submitted by _______________ noon.",
                    "accepted_answers": ["Friday"],
                    "max_words": 1,
                    "explanation_en": "All final bug reports are due by Friday noon.",
                    "explanation_vi": "Báo cáo lỗi cuối cùng phải nộp trước trưa thứ Sáu.",
                },
                {
                    "question_id": "lt2",
                    "question_number": 2,
                    "question_type": "mcq",
                    "section": "Briefing Notes",
                    "instruction": "Choose A, B, or C.",
                    "prompt": "Who will host the live onboarding webinar on October 18?",
                    "options": [
                        "A. The QA team",
                        "B. Customer Success",
                        "C. Human Resources",
                    ],
                    "accepted_answers": ["B"],
                    "explanation_en": "Customer Success will host the live onboarding webinar.",
                    "explanation_vi": "Đội Customer Success sẽ tổ chức webinar hướng dẫn trực tuyến.",
                },
            ],
        ),
        ExamTest(
            id="33333333-3333-4333-8333-333333333302",
            slug="writing-general-remote-work-letter",
            title="IELTS General Writing: Hybrid Work Request & Work-Life Balance",
            skill="writing",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=60,
            description=(
                "IELTS General Training Writing set featuring a formal Task 1 letter to your "
                "manager and a Task 2 essay on flexible working hours."
            ),
            level="B2",
            band_range="6.0-7.0",
            exam_type="IELTS General",
            topic_tags_json=["Work", "Society"],
            status="published",
            popularity_count=76,
            task1_prompt=(
                "You would like to work from home two days a week. Write a letter to your "
                "manager explaining why this arrangement would benefit both you and the team, "
                "and how you will stay reachable. Write at least 150 words."
            ),
            task1_min_words=150,
            task2_prompt=(
                "Many companies now allow employees to choose flexible working hours. Do the "
                "advantages of this trend outweigh the disadvantages? Write at least 250 words."
            ),
            task2_min_words=250,
            questions_json=[],
        ),
        ExamTest(
            id=SPEAKING_GENERAL_EXAM_TEST_ID,
            slug="speaking-general-travel-culture",
            title="Speaking Practice (General English): Travel, Festivals & Cultural Exchange",
            skill="speaking",
            test_format="general_training",
            test_version="v1.0.0",
            duration_minutes=12,
            description=(
                "Interactive 3-part speaking mock test focused on travel habits, a memorable "
                "local festival cue card, and sustainable cultural tourism."
            ),
            level="B1",
            band_range="6.0-7.0",
            exam_type="General English",
            topic_tags_json=["Travel", "Culture"],
            status="published",
            popularity_count=92,
            questions_json=speaking_general_summary,
        ),
        ExamTest(
            id="22222222-2222-4222-8222-222222222299",
            slug="draft-reading-quantum-computing",
            title="[Draft] IELTS Academic Reading: Quantum Error Correction",
            skill="reading",
            test_format="academic",
            test_version="v0.9.0",
            duration_minutes=20,
            description=(
                "Upcoming C1/Band 7.5+ academic reading passage currently in editorial review "
                "(draft status — visible only in Admin Materials Manager)."
            ),
            level="C1",
            band_range="7.5+",
            exam_type="IELTS Academic",
            topic_tags_json=["Technology", "Science"],
            status="draft",
            popularity_count=0,
            passage_title="Stabilising Qubits for Fault-Tolerant Computing",
            passage_content=(
                "Quantum computers harness superposition and entanglement to tackle optimisation "
                "and molecular simulation tasks intractable for classical supercomputers. "
                "However, physical qubits remain acutely sensitive to thermal noise, making "
                "logical error correction the decisive milestone for practical deployment."
            ),
            questions_json=[
                {
                    "question_id": "qd1",
                    "question_number": 1,
                    "question_type": "tfng",
                    "section": "Draft Question",
                    "instruction": "Choose TRUE, FALSE, or NOT GIVEN.",
                    "prompt": "Physical qubits are sensitive to thermal noise.",
                    "options": ["TRUE", "FALSE", "NOT GIVEN"],
                    "accepted_answers": ["TRUE"],
                    "explanation_en": "Physical qubits remain acutely sensitive to thermal noise.",
                    "explanation_vi": "Qubit vật lý rất nhạy cảm với nhiễu nhiệt.",
                }
            ],
        ),
    ]


async def seed_database(db: AsyncSession) -> None:
    """Idempotently seed IELTS mock tests (Listening, Reading, Writing, Speaking) and vocabulary words."""
    speaking_summary_questions = [
        {
            "question_id": q["id"],
            "question_number": q["order_index"],
            "question_type": f"speaking_part_{q['part']}",
            "prompt": q["prompt_text"],
            "section": f"Part {q['part']}",
        }
        for q in SPEAKING_QUESTIONS_SEED
    ]

    tests_to_seed = [
        ExamTest(
            id=LISTENING_TEST_ID,
            slug="listening-s1-library-registration",
            title="IELTS Listening Section 1: University Library Registration",
            skill="listening",
            test_format="academic",
            test_version="v1.0.0",
            duration_minutes=15,
            description=(
                "Section 1 everyday social dialogue between a new postgraduate student and a "
                "university librarian. Tests form completion, word/number limits, UK/US spelling, "
                "singular/plural, and multiple choice (10 questions)."
            ),
            level="B2",
            band_range="6.0-7.0",
            exam_type="IELTS Academic",
            topic_tags_json=["Education", "Daily Life"],
            status="published",
            popularity_count=164,
            audio_url=f"/api/v1/tests/{LISTENING_TEST_ID}/audio",
            transcript=LISTENING_TRANSCRIPT,
            questions_json=LISTENING_QUESTIONS,
        ),
        ExamTest(
            id=READING_TEST_ID,
            slug="reading-p1-urban-vertical-farming",
            title="IELTS Academic Reading Passage 1: Urban Vertical Farming & Sustainable Cities",
            skill="reading",
            test_format="academic",
            test_version="v1.0.0",
            duration_minutes=20,
            description=(
                "Full IELTS Academic Reading passage exploring controlled-environment urban "
                "agriculture. Includes True/False/Not Given, Summary Completion with strict word "
                "limits, and Multiple Choice (13 questions)."
            ),
            level="C1",
            band_range="7.5+",
            exam_type="IELTS Academic",
            topic_tags_json=["Environment", "Urbanization"],
            status="published",
            popularity_count=218,
            passage_title="Urban Vertical Farming and the Future of Sustainable Cities",
            passage_content=READING_PASSAGE_CONTENT,
            questions_json=READING_QUESTIONS,
        ),
        ExamTest(
            id=WRITING_TEST_ID,
            slug="writing-academic-renewable-and-ai",
            title="IELTS Academic Writing: Renewable Energy & AI in Universities",
            skill="writing",
            test_format="academic",
            test_version="v1.0.0",
            duration_minutes=60,
            description=(
                "Complete IELTS Academic Writing mock test with Task 1 (Renewable Electricity "
                "chart summary, min 150 words) and Task 2 (AI in university curricula discussion "
                "essay, min 250 words). Scored by the 3-level AI Writing Pipeline."
            ),
            level="C1",
            band_range="7.5+",
            exam_type="IELTS Academic",
            topic_tags_json=["Environment", "Technology", "Education"],
            status="published",
            popularity_count=189,
            task1_prompt=WRITING_TASK1_PROMPT,
            task1_min_words=150,
            task2_prompt=WRITING_TASK2_PROMPT,
            task2_min_words=250,
            questions_json=[],
        ),
        ExamTest(
            id=SPEAKING_EXAM_TEST_ID,
            slug="speaking-full-01",
            title="IELTS Speaking Full Mock Test: Daily Routine, Technology & Learning",
            skill="speaking",
            test_format="academic",
            test_version="v1.0.0",
            duration_minutes=15,
            description=(
                "Complete 3-part IELTS Speaking mock test with Mic Check, Part 1 (4 questions), "
                "Part 2 (Cue Card with 60s prep + 120s long turn + follow-up), and Part 3 "
                "(4 in-depth discussion questions). Scored on 4 official IELTS Speaking criteria."
            ),
            level="B2",
            band_range="6.0-7.0",
            exam_type="IELTS Academic",
            topic_tags_json=["Technology", "Education", "Daily Life"],
            status="published",
            popularity_count=175,
            questions_json=speaking_summary_questions,
        ),
        *_make_library_extra_tests(),
    ]

    # Idempotently seed default dev superuser/admin
    admin_email = settings.default_admin_email.strip().lower()
    admin_username = settings.default_admin_username.strip()
    existing_admin = (
        await db.execute(
            select(User).where(
                or_(
                    func.lower(User.email) == admin_email,
                    func.lower(User.username) == admin_username.lower(),
                )
            )
        )
    ).scalar_one_or_none()
    if existing_admin is None:
        db.add(
            User(
                email=admin_email,
                username=admin_username,
                full_name="System Administrator",
                hashed_password=hash_password(settings.default_admin_password),
                is_active=True,
                is_staff=True,
                is_superuser=True,
            )
        )

    for test_obj in tests_to_seed:
        test_obj.owner_id = None
        test_obj.visibility = "public"
        test_obj.is_official = True
        test_obj.review_status = "approved" if test_obj.status == "published" else "draft"
        existing_row = (
            await db.execute(select(ExamTest).where(ExamTest.slug == test_obj.slug))
        ).scalar_one_or_none()
        if existing_row is None:
            db.add(test_obj)
        elif existing_row.owner_id is None:
            existing_row.visibility = "public"
            existing_row.is_official = True
            if existing_row.status == "published" and existing_row.review_status == "draft":
                existing_row.review_status = "approved"

    await db.flush()

    # Seed SpeakingTests + SpeakingQuestions idempotently
    speaking_packs = [
        (
            SPEAKING_TEST_ID,
            SPEAKING_EXAM_TEST_ID,
            "IELTS Speaking Full Mock Test: Daily Routine, Technology & Learning",
            "Daily Routine, Technology & Continuous Learning",
            (
                "This test simulates a full 3-part IELTS Speaking interview. Complete the "
                "microphone check first, then answer each question clearly in English. "
                "In Part 2, you will have 60 seconds to prepare and up to 2 minutes to speak."
            ),
            SPEAKING_QUESTIONS_SEED,
        ),
        (
            SPEAKING_GENERAL_TEST_ID,
            SPEAKING_GENERAL_EXAM_TEST_ID,
            "Speaking Practice (General English): Travel, Festivals & Cultural Exchange",
            "Travel, Festivals & Cultural Exchange",
            (
                "Complete the microphone check, then answer each Part 1, Part 2, and Part 3 "
                "question naturally in English."
            ),
            SPEAKING_GENERAL_QUESTIONS_SEED,
        ),
    ]

    for st_id, exam_id, title, theme, instructions, q_list in speaking_packs:
        existing_st = (
            await db.execute(select(SpeakingTest).where(SpeakingTest.exam_test_id == exam_id))
        ).scalar_one_or_none()
        if existing_st is None:
            st = SpeakingTest(
                id=st_id,
                exam_test_id=exam_id,
                title=title,
                topic_theme=theme,
                instructions=instructions,
            )
            db.add(st)
            await db.flush()
            target_st_id = st.id
        else:
            target_st_id = existing_st.id

        for q_data in q_list:
            existing_q = await db.get(SpeakingQuestion, q_data["id"])
            if existing_q is None:
                db.add(SpeakingQuestion(speaking_test_id=target_st_id, **q_data))

    for vocab in SEED_VOCABULARY:
        existing = await db.execute(
            select(VocabularyWord).where(VocabularyWord.word == vocab["word"])
        )
        if existing.scalar_one_or_none() is None:
            db.add(VocabularyWord(**vocab))

    await db.commit()
