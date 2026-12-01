from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert isinstance(body["uptime"], int)


def test_list_users():
    res = client.get("/users")
    assert res.status_code == 200
    assert res.json()["total"] == 4


def test_get_user_found_and_missing():
    assert client.get("/users/u1").status_code == 200
    assert client.get("/users/missing").status_code == 404


def test_list_orders():
    res = client.get("/orders")
    assert res.status_code == 200
    assert res.json()["total"] == 4


def test_get_order_and_items():
    res = client.get("/orders/o1")
    assert res.status_code == 200
    assert res.json()["user"]["id"] == "u1"
    items_res = client.get("/orders/o2/items")
    assert items_res.status_code == 200
    assert items_res.json()["total"] == 2
    assert client.get("/orders/missing").status_code == 404


def test_metrics_endpoint():
    res = client.get("/metrics")
    assert res.status_code == 200
    assert "http_requests_total" in res.text
    assert "app_info" in res.text
