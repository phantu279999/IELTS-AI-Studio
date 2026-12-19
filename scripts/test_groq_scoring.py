#!/usr/bin/env python3
"""Standalone verification script for live Groq IELTS Writing Task 2 scoring.

Usage:
    # Ensure GROQ_API_KEY is set in .env or environment
    backend/.venv/bin/python scripts/test_groq_scoring.py
    # Optional custom model override:
    GROQ_MODEL=openai/gpt-oss-120b backend/.venv/bin/python scripts/test_groq_scoring.py
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
import time
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _load_dotenv(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


SAMPLE_TASK2_PROMPT = (
    "Some people believe that artificial intelligence will replace most human jobs in the near future, "
    "while others argue that it will create new opportunities and improve productivity. "
    "Discuss both views and give your own opinion."
)

SAMPLE_TASK2_ESSAY = """In recent years, artificial intelligence has developed very fast and changed a lot of industries around the world. Some people think that machines will take over almost every human job, whereas others believe AI will generate new careers and make work more efficient. In my opinion, although automation will displace some repetitive roles, it will ultimately create more valuable opportunities if societies adapt properly.

On the one hand, there is many reasons why workers feel worried about automation. Routine tasks in manufacturing, data entry, and even customer service can now be handled by algorithms much faster and cheaper than humans. For example, automated chatbots have already replaced large teams of support staff in global banks. If governments do not invest in retraining programs, millions of low-skilled employees may struggle to find stable income.

On the other hand, technological revolutions historically create brand-new sectors that nobody predicted before. AI systems still require human engineers, data ethicists, trainers, and creative strategists to design and supervise them. Moreover, when doctors or teachers use AI tools to handle administrative paperwork, they can spend more time on complex human interaction and empathy, which machines can't truly replicate.

In conclusion, while artificial intelligence poses a genuine threat to repetitive occupations, I believe its net impact will be positive. By updating education systems and encouraging lifelong learning, humanity can work alongside AI rather than be replaced by it."""


async def main() -> int:
    _load_dotenv(ROOT_DIR / ".env")
    _load_dotenv(BACKEND_DIR / ".env")

    api_key = os.getenv("GROQ_API_KEY", "").strip()
    model = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b").strip()

    if not api_key:
        print("ERROR: GROQ_API_KEY is not set in environment or .env.", file=sys.stderr)
        print("Set GROQ_API_KEY=<your-key> and re-run this script.", file=sys.stderr)
        return 1

    from app.engines.groq_provider import GroqLLMProvider
    from app.engines.writing_pipeline import WritingScoringPipeline

    print("=== Running Live Groq Writing Task 2 Scoring (Batched 1-Request Mode) ===")
    print(f"Model : {model}")
    print()

    provider = GroqLLMProvider(api_key=api_key, model=model)
    pipeline = WritingScoringPipeline(provider=provider)

    t0 = time.perf_counter()
    result = await pipeline.score_submission(
        task2_prompt=SAMPLE_TASK2_PROMPT,
        task2_essay=SAMPLE_TASK2_ESSAY,
    )
    wall_ms = int((time.perf_counter() - t0) * 1000)

    print("=== Structured Scoring JSON Output ===")
    print(json.dumps(result.model_dump(), ensure_ascii=False, indent=2))
    print()

    usage = provider.get_usage_stats()
    print("=== Summary ===")
    print(f"Label              : {result.score_label} (is_official={result.is_official})")
    print(f"Provider / Model   : {usage.actual_provider} / {result.model_version}")
    print(f"Response Time      : {wall_ms} ms (pipeline={result.processing_time_ms} ms)")
    if result.task2:
        print(f"Word Count         : {result.task2.word_count}")
        for crit in result.task2.criteria:
            print(f"  - {crit.criterion:28s}: Band {crit.band:.1f} ({len(crit.issues)} verified issues)")
        print(f"Task 2 Band (Code) : {result.task2.task_band:.1f}")
        print(f"Dropped Halluc.    : {result.task2.dropped_hallucinated_issues}")
    print(f"Overall Band (Code): {result.overall_band:.1f}")
    print(f"Confidence         : {result.confidence:.2f} (needs_manual_review={result.needs_manual_review})")
    print()
    print("=== Token Usage ===")
    print(f"API Calls          : {usage.call_count}")
    print(f"Prompt Tokens      : {usage.prompt_token_count}")
    print(f"Completion Tokens  : {usage.candidates_token_count}")
    print(f"Total Tokens       : {usage.total_token_count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
