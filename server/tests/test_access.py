"""Access control tests."""
from __future__ import annotations

from conftest import DEMO_ADMIN


def test_patient_gets_403_on_admin_routes(client, signup):
    signup("Patient User")
    paths = ["/api/admin/stats", "/api/admin/facilities", "/api/admin/users", "/api/admin/feedback", "/api/admin/audit"]
    for path in paths:
        assert client.get(path).status_code == 403, path

    # non-admin cannot create/update/delete
    assert client.post("/api/admin/facilities", json={"name": "X", "area": "Y", "address": "Z", "lat": 1.0, "lon": 2.0}).status_code == 403


def test_admin_gets_200_on_admin_routes(client):
    from conftest import DEMO_ADMIN
    assert client.post("/api/auth/login", json=DEMO_ADMIN).status_code == 200
    for path in ["/api/admin/stats", "/api/admin/facilities", "/api/admin/users", "/api/admin/feedback", "/api/admin/audit"]:
        assert client.get(path).status_code == 200, path
