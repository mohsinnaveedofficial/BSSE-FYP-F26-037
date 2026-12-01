from typing import Any, Dict, List, Optional

USERS: List[Dict[str, Any]] = [
    {"id": "u1", "name": "Alice Smith", "email": "alice@example.com", "createdAt": "2026-01-01T00:00:00Z"},
    {"id": "u2", "name": "Bob Jones", "email": "bob@example.com", "createdAt": "2026-01-05T00:00:00Z"},
    {"id": "u3", "name": "Carol Wu", "email": "carol@example.com", "createdAt": "2026-02-10T00:00:00Z"},
    {"id": "u4", "name": "Dan Kim", "email": "dan@example.com", "createdAt": "2026-03-15T00:00:00Z"},
]

ORDERS: List[Dict[str, Any]] = [
    {
        "id": "o1",
        "userId": "u1",
        "items": [{"sku": "SKU-A", "qty": 2, "unitPrice": 29.99}],
        "status": "delivered",
        "total": 59.98,
        "createdAt": "2026-04-01T10:00:00Z",
        "metadata": {"notes": "Leave at door"},
    },
    {
        "id": "o2",
        "userId": "u2",
        "items": [
            {"sku": "SKU-B", "qty": 1, "unitPrice": 149.00},
            {"sku": "SKU-C", "qty": 3, "unitPrice": 9.99},
        ],
        "status": "shipped",
        "total": 178.97,
        "createdAt": "2026-04-15T14:30:00Z",
        "metadata": None,
    },
    {
        "id": "o3",
        "userId": "u1",
        "items": [{"sku": "SKU-D", "qty": 5, "unitPrice": 4.50}],
        "status": "pending",
        "total": 22.50,
        "createdAt": "2026-05-01T08:00:00Z",
        "metadata": {"notes": "Gift wrap"},
    },
    {
        "id": "o4",
        "userId": "u3",
        "items": [{"sku": "SKU-E", "qty": 1, "unitPrice": 999.00}],
        "status": "cancelled",
        "total": 999.00,
        "createdAt": "2026-05-20T09:15:00Z",
        "metadata": None,
    },
]


def get_order_with_user(order_id: str) -> Optional[Dict[str, Any]]:
    order = next((o for o in ORDERS if o["id"] == order_id), None)
    if order is None:
        return None
    user = next((u for u in USERS if u["id"] == order["userId"]), None)
    return {**order, "user": user}
