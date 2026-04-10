from __future__ import annotations

import os
import unittest

from fastapi.testclient import TestClient

from backend.app.db import init_db
from backend.app.main import create_app


class ApiFlowTests(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
        self.app = create_app(database_url="sqlite+pysqlite:///:memory:")
        init_db()
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        self.client.close()

    def test_campaign_flow_export_import_and_visibility(self) -> None:
        create_response = self.client.post(
            "/api/campaigns",
            json={
                "name": "API Campaign",
                "description": "Integration flow",
                "player_name": "Ari",
                "premise": "A vanished envoy leaves behind a storm of clues."
            },
        )
        self.assertEqual(create_response.status_code, 200)
        bundle = create_response.json()
        campaign_id = bundle["campaign"]["id"]
        player_actor_id = bundle["campaign"]["player_actor_id"]

        note_response = self.client.post(
            f"/api/campaigns/{campaign_id}/actions/director",
            json={
                "title": "Hidden Note",
                "content": "Keep this secret from the GM.",
                "command_type": "note",
                "payload": {"share_with_gm": False}
            },
        )
        self.assertEqual(note_response.status_code, 200)

        action_response = self.client.post(
            f"/api/campaigns/{campaign_id}/actions/player",
            json={"actor_id": player_actor_id, "content": "I inspect the route and follow the freshest footprints."},
        )
        self.assertEqual(action_response.status_code, 200)

        step_response = self.client.post(f"/api/campaigns/{campaign_id}/run/step", json={})
        self.assertEqual(step_response.status_code, 200)
        step_payload = step_response.json()
        self.assertEqual(step_payload["status"], "paused")
        self.assertIsNotNone(step_payload["resolution"])

        gm_view = self.client.get(f"/api/campaigns/{campaign_id}/views/gm").json()
        actor_view = self.client.get(f"/api/campaigns/{campaign_id}/views/agent/{player_actor_id}").json()
        self.assertEqual(gm_view["audience"], "gm")
        self.assertNotIn("director_notes", actor_view["layers"])
        self.assertEqual(gm_view["layers"]["layer4"]["director_cues"], [])

        export_response = self.client.get(f"/api/campaigns/{campaign_id}/export?format=json")
        self.assertEqual(export_response.status_code, 200)
        export_payload = export_response.json()["payload"]

        import_response = self.client.post(
            f"/api/campaigns/{campaign_id}/import",
            json={"payload": export_payload, "preserve_ids": False},
        )
        self.assertEqual(import_response.status_code, 200)

        list_response = self.client.get("/api/campaigns")
        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(len(list_response.json()), 2)


if __name__ == "__main__":
    unittest.main()
