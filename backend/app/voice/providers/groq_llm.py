import asyncio
from typing import Any

import groq
import structlog

from app.core.config import Settings
from app.voice.providers.base import LLMResult, ProviderRateLimited, ToolCall, call_with_retries
from app.voice.providers.groq_client import get_groq_client, translate_error

log = structlog.get_logger()


class GroqLLM:
    def __init__(self, settings: Settings):
        self.name = f"groq:{settings.groq_llm_model}"
        self._models = [settings.groq_llm_model]
        if settings.groq_llm_fallback_model and settings.groq_llm_fallback_model != settings.groq_llm_model:
            self._models.append(settings.groq_llm_fallback_model)
        self._reasoning_effort = settings.groq_reasoning_effort
        self._timeout = settings.llm_timeout_seconds
        self._retries = settings.provider_max_retries
        self._max_wait = settings.llm_rate_limit_wait_seconds

    async def complete(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], *, force_tool: str | None = None
    ) -> LLMResult:
        request: dict[str, Any] = {"messages": messages, "temperature": 0.2, "max_completion_tokens": 1024}
        if self._reasoning_effort:
            request["reasoning_effort"] = self._reasoning_effort
        if tools:
            request["tools"] = tools
            request["tool_choice"] = (
                {"type": "function", "function": {"name": force_tool}} if force_tool else "auto"
            )

        waited = 0.0
        while True:
            limits: list[ProviderRateLimited] = []
            for model in self._models:
                try:
                    return await self._call(model, request)
                except ProviderRateLimited as limited:
                    limits.append(limited)
                    log.warning("llm_rate_limited", model=model, retry_after=limited.retry_after)
            # Every model is rate limited. Wait for the soonest one if that is bearable in a live call.
            soonest = min(limits, key=lambda e: e.retry_after)
            pause = soonest.retry_after + 0.25
            if waited + pause > self._max_wait:
                raise soonest
            await asyncio.sleep(pause)
            waited += pause

    async def _call(self, model: str, request: dict[str, Any]) -> LLMResult:
        async def call() -> LLMResult:
            try:
                response = await get_groq_client().chat.completions.create(model=model, **request)
            except groq.APIError as exc:
                raise translate_error("groq-llm", exc) from exc
            usage = response.usage
            if usage:
                log.info(
                    "llm_usage",
                    model=model,
                    prompt_tokens=usage.prompt_tokens,
                    completion_tokens=usage.completion_tokens,
                )
            message = response.choices[0].message
            calls = [
                ToolCall(id=c.id, name=c.function.name, arguments=c.function.arguments or "{}")
                for c in (message.tool_calls or [])
            ]
            return LLMResult(text=message.content, tool_calls=calls, model=model)

        return await call_with_retries(
            call, provider="groq-llm", timeout=self._timeout, retries=self._retries
        )
