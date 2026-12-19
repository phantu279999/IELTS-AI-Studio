import pytest
from pydantic import BaseModel

from app.engines.writing_pipeline import (
    CriterionIssue,
    CriterionScore,
    LLMProvider,
    MockLLMProvider,
    WritingScoringPipeline,
    calculate_task_band,
    calculate_writing_overall_band,
    count_words,
    round_ielts_band,
)


class TestPurePythonWritingMath:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            (6.125, 6.0),
            (6.25, 6.5),
            (6.625, 6.5),
            (6.75, 7.0),
            (7.0, 7.0),
            (0.0, 0.0),
            (9.0, 9.0),
            (-0.5, 0.0),
            (9.8, 9.0),
        ],
    )
    def test_round_ielts_band(self, raw, expected):
        assert round_ielts_band(raw) == expected

    def test_calculate_task_band(self):
        assert calculate_task_band([6.0, 6.5, 6.0, 6.0]) == 6.0  # avg 6.125 -> 6.0
        assert calculate_task_band([6.5, 6.5, 6.0, 6.0]) == 6.5  # avg 6.25 -> 6.5
        assert calculate_task_band([7.0, 6.5, 6.5, 6.5]) == 6.5  # avg 6.625 -> 6.5
        assert calculate_task_band([7.0, 7.0, 6.5, 6.5]) == 7.0  # avg 6.75 -> 7.0

    def test_calculate_writing_overall_band(self):
        # (T1 + 2*T2) / 3
        assert calculate_writing_overall_band(6.0, 7.5) == 7.0
        assert calculate_writing_overall_band(6.0, 7.0) == 6.5  # 6.666... -> 6.5
        assert calculate_writing_overall_band(6.5, 7.0) == 7.0  # 6.833... -> 7.0
        assert calculate_writing_overall_band(7.0, None) == 7.0
        assert calculate_writing_overall_band(None, 6.5) == 6.5

    def test_count_words(self):
        assert count_words("") == 0
        assert count_words("   \n\t  ") == 0
        assert count_words("One two three four five.") == 5
        assert count_words("Urbanization is growing rapidly.\n\nCities must adapt.") == 7


class HallucinatingLLMProvider(LLMProvider):
    """Wraps MockLLMProvider and injects fabricated issues with non-existent offsets/text."""

    model_version = "mock-hallucinator-v1"

    def __init__(self) -> None:
        self._delegate = MockLLMProvider()

    async def generate_json(
        self, system_prompt: str, user_prompt: str, schema: type[BaseModel]
    ) -> BaseModel:
        result = await self._delegate.generate_json(system_prompt, user_prompt, schema)
        if isinstance(result, CriterionScore):
            result.issues.append(
                CriterionIssue(
                    criterion=result.criterion,
                    start_offset=99999,
                    end_offset=100040,
                    original="NON_EXISTENT_HALLUCINATED_PHRASE_XYZ",
                    replacement="better phrase",
                    explanation_vi="Hallucinated issue that must be dropped.",
                    severity="major",
                )
            )
        return result


SAMPLE_TASK1_PROMPT = (
    "The chart shows the percentage of households with internet access in three countries from 2010 to 2020. "
    "Summarise the information by selecting and reporting the main features."
)

SAMPLE_TASK1_ESSAY = (
    "The bar chart illustrates the proportion of households with internet connectivity across three nations "
    "between 2010 and 2020. Overall, internet adoption increased significantly in all three countries over the "
    "ten-year period, although the rate of growth varied considerably. In 2010, Country A had the highest figure "
    "at roughly sixty percent, whereas Country C lagged behind at twenty percent. By 2015, a lot of residents in "
    "Country B had gained broadband access, pushing its share to seventy-five percent. In the final year, Country A "
    "reached ninety-five percent, which is very good progress compared to earlier decades. Meanwhile, Country C "
    "experienced the steepest surge, tripling its initial proportion to reach sixty percent by 2020. To conclude, "
    "all nations achieved substantial digital expansion during the decade, with the gap between the highest and "
    "lowest figures narrowing markedly over time as infrastructure became more affordable for ordinary families."
)

SAMPLE_TASK2_PROMPT = (
    "Some people believe that governments should invest more in public transport rather than building new roads. "
    "To what extent do you agree or disagree?"
)

SAMPLE_TASK2_ESSAY = (
    "Traffic congestion has become a pressing challenge in modern cities, prompting debate over whether public funds "
    "should prioritize mass transit or road expansion. I think that investing in public transport is a far more "
    "sustainable and effective strategy for urban mobility. First of all, expanding highways often induces additional "
    "private vehicle demand, which means congestion returns within a few years. By contrast, a reliable rail and bus "
    "network can move a lot of commuters efficiently while occupying far less urban space. Furthermore, public transit "
    "significantly lowers greenhouse gas emissions per passenger, helping cities meet climate targets and improve air "
    "quality for residents. Secondly, well-funded public transport promotes social equity. Many low-income workers, "
    "students, and elderly citizens cannot afford private cars, so affordable buses and metros ensure they can access "
    "employment, education, and healthcare. Although building new roads can occasionally relieve bottlenecks in rural "
    "areas where public transit is not viable, this is very good only as a targeted supplement rather than a primary "
    "urban policy. In conclusion, governments should allocate the majority of transport budgets to public transit "
    "systems, as they deliver long-term congestion relief, environmental protection, and fairer access to cities."
)


class TestWritingScoringPipeline:
    @pytest.mark.asyncio
    async def test_mock_pipeline_end_to_end(self):
        pipeline = WritingScoringPipeline(provider=MockLLMProvider())
        output = await pipeline.score_submission(
            task1_prompt=SAMPLE_TASK1_PROMPT,
            task1_essay=SAMPLE_TASK1_ESSAY,
            task2_prompt=SAMPLE_TASK2_PROMPT,
            task2_essay=SAMPLE_TASK2_ESSAY,
        )

        # Official disclaimer & metadata
        assert output.is_official is False
        assert output.score_label == "AI Estimated Band Score"
        assert output.model_version
        assert output.prompt_version
        assert output.rubric_version
        assert output.processing_time_ms >= 0
        assert 0.0 <= output.confidence <= 1.0
        assert isinstance(output.evidence, dict)

        # Both tasks scored
        assert output.task1 is not None
        assert output.task2 is not None
        assert len(output.task1.criteria) == 4
        assert len(output.task2.criteria) == 4
        assert output.task1.word_count == count_words(SAMPLE_TASK1_ESSAY)
        assert output.task2.word_count == count_words(SAMPLE_TASK2_ESSAY)
        assert output.task1.minimal_revision
        assert output.task1.upgraded_revision
        assert output.task2.minimal_revision
        assert output.task2.upgraded_revision

        # Pure Python band math verification
        expected_t1 = calculate_task_band([c.band for c in output.task1.criteria])
        expected_t2 = calculate_task_band([c.band for c in output.task2.criteria])
        assert output.task1.task_band == expected_t1
        assert output.task2.task_band == expected_t2
        assert output.overall_band == calculate_writing_overall_band(expected_t1, expected_t2)

        # Every returned issue must point to an exact substring of the submitted essay
        for task_res, essay in [(output.task1, SAMPLE_TASK1_ESSAY), (output.task2, SAMPLE_TASK2_ESSAY)]:
            for crit in task_res.criteria:
                for issue in crit.issues:
                    assert 0 <= issue.start_offset < issue.end_offset <= len(essay)
                    assert essay[issue.start_offset : issue.end_offset] == issue.original

    @pytest.mark.asyncio
    async def test_anti_hallucination_drops_fabricated_offsets(self):
        pipeline = WritingScoringPipeline(provider=HallucinatingLLMProvider())
        output = await pipeline.score_submission(
            task2_prompt=SAMPLE_TASK2_PROMPT,
            task2_essay=SAMPLE_TASK2_ESSAY,
        )

        assert output.task2 is not None
        assert output.task2.dropped_hallucinated_issues >= 4
        for crit in output.task2.criteria:
            for issue in crit.issues:
                assert issue.original != "NON_EXISTENT_HALLUCINATED_PHRASE_XYZ"
                assert 0 <= issue.start_offset < issue.end_offset <= len(SAMPLE_TASK2_ESSAY)
                assert SAMPLE_TASK2_ESSAY[issue.start_offset : issue.end_offset] == issue.original
