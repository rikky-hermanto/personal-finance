"""AdvisorService — wraps the compiled LangGraph for the /advisor endpoint."""
from __future__ import annotations

import logging
import uuid

from langchain_core.messages import AIMessage, HumanMessage
from langgraph.errors import GraphRecursionError
from langfuse.langchain import CallbackHandler

from app.agents.advisor_tools import caller_token
from app.agents.chat_model_factory import GRAPH_RECURSION_LIMIT
from app.agents.financial_advisor import advisor_graph, call_fallback
from app.models import AdvisorRequest, AdvisorResponse
from app.observability import tracing_enabled

logger = logging.getLogger(__name__)


class AdvisorService:
    async def ask(
        self, request: AdvisorRequest, *, owner_id: uuid.UUID, user_token: str
    ) -> AdvisorResponse:
        session_id = request.session_id or str(uuid.uuid4())
        # PF-S15: memory is keyed by owner plus session, so a session id that belongs
        # to another user starts an empty thread instead of resuming their memory.
        thread_id = f"{owner_id}:{session_id}"

        # LangGraph checkpointer key — same owner + session_id = same memory thread.
        # callbacks: routes every node's LLM/tool spans into the existing
        # Langfuse dashboard (PF-AI001) with zero new tracing code — the
        # CallbackHandler reads the default client configured in observability.py.
        # With tracing off (PF-149) no handler is attached, so it never builds a client.
        config = {
            "configurable": {"thread_id": thread_id},
            "callbacks": [CallbackHandler()] if tracing_enabled else [],
            # Groups a conversation's turns into one Langfuse session.
            "metadata": {"langfuse_session_id": session_id},
            "recursion_limit": GRAPH_RECURSION_LIMIT,
        }

        initial_state = {
            "messages": [HumanMessage(content=self._build_query(request))],
            "error": None,
            "session_id": session_id,
            "model_calls": 0,
        }

        logger.info("advisor.ask session=%s", session_id)

        # Every tool call inside this block carries the caller's own bearer token.
        with caller_token(user_token):
            # LangGraph ainvoke runs the graph to completion and returns final state.
            try:
                final_state = await advisor_graph.ainvoke(initial_state, config=config)
            except GraphRecursionError:
                logger.warning("advisor recursion limit reached")
                snapshot = await advisor_graph.aget_state(config)
                fallback = call_fallback(snapshot.values)
                # Finish the saved turn so a subsequent request can resume cleanly.
                await advisor_graph.aupdate_state(config, fallback, as_node="fallback")
                final_state = {**snapshot.values, "messages": snapshot.values.get("messages", []) + fallback["messages"]}

        # The last AIMessage IS the agent's final answer — should_continue only
        # reaches END once the latest AIMessage carries no pending tool_calls, so
        # the last AIMessage in the list is always the synthesized reply.
        messages = final_state.get("messages", [])
        last_ai = next((m for m in reversed(messages) if isinstance(m, AIMessage)), None)
        answer = self._answer_text(last_ai.content) if last_ai else "No response generated."

        # Tool hops in this turn only: the saved thread also holds earlier turns.
        this_turn = max((i for i, m in enumerate(messages) if isinstance(m, HumanMessage)), default=0)
        steps_taken = sum(
            1 for m in messages[this_turn:]
            if isinstance(m, AIMessage) and m.tool_calls
        )

        return AdvisorResponse(
            answer=answer,
            session_id=session_id,
            steps_taken=steps_taken,
        )

    @staticmethod
    def _answer_text(content: str | list) -> str:
        if isinstance(content, str):
            return content or "No response generated."
        parts = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and block.get("type") == "text" and isinstance(block.get("text"), str):
                parts.append(block["text"])
        return "\n".join(parts) or "No response generated."

    @staticmethod
    def _build_query(request: AdvisorRequest) -> str:
        """Fold an optional date range into the question text. The tools take
        no date arguments of their own (get_cashflow_summary/get_spending_by_category
        always return the latest month with data — see advisor_tools.py), so a period the user
        asked about travels as part of the prompt instead of as structured tool input."""
        if not request.date_from and not request.date_to:
            return request.query
        return (
            f"{request.query}\n\n(Period requested: "
            f"{request.date_from or 'earliest'} to {request.date_to or 'today'})"
        )
