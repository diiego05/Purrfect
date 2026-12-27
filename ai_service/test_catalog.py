import json
import unittest

from pydantic import ValidationError
from app.main import (
    ChatMessageRequest, RAGQueryRequest, RecommendationRequest,
    get_recommendations, rag_query_endpoint, rag_stream,
)
from app.rag_service import RAGChatbotEngine


COURSE = dict(course_id="42", title="QuantumZebra", slug="quantumzebra", price=500)


class CatalogTests(unittest.IsolatedAsyncioTestCase):
    async def test_stream_uses_its_own_catalog(self):
        request = dict(courseId="42", userPrompt="QuantumZebra")
        response = rag_stream(ChatMessageRequest(**request, courses=[COURSE]))
        empty = rag_query_endpoint(RAGQueryRequest(**request, courses=[]))
        self.assertNotIn("quantumzebra", empty.answer.lower())
        events = [json.loads(line) async for line in response.body_iterator]
        self.assertEqual(events[-1], {"done": True})
        answer = "".join(event["text"] for event in events[:-1])
        self.assertIn("/courses/quantumzebra", answer)
        self.assertIn("500", answer)

    def test_price_update_replaces_old_document(self):
        engine = RAGChatbotEngine()
        engine.update_course_knowledge([COURSE])
        engine.update_course_knowledge([COURSE, dict(COURSE, price=900)])
        answer = "".join(engine.stream_query("QuantumZebra", "42"))
        self.assertEqual(answer.count("/courses/quantumzebra"), 1)
        self.assertIn("900", answer)
        self.assertNotIn("500", answer)

    def test_recommendation_limits(self):
        with self.assertRaises(ValidationError):
            RecommendationRequest(all_courses=[], limit=-1)
        for limit in (0, 1):
            req = RecommendationRequest(all_courses=[COURSE], limit=limit)
            self.assertEqual(len(get_recommendations(req).recommended_course_ids), limit)
