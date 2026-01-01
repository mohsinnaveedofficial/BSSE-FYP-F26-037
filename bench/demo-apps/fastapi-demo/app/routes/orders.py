import os
from fastapi import APIRouter, HTTPException
from app.data import ORDERS, get_order_with_user

router = APIRouter(prefix="/orders", tags=["orders"])

# Toggle via env: BUG_ENABLED=true or via injected fault commit
BUG_ENABLED = os.getenv("BUG_ENABLED", "false").lower() == "true"


@router.get("")
def list_orders():
    return {"data": ORDERS, "total": len(ORDERS)}


@router.get("/{order_id}")
def get_order(order_id: str):
    order = get_order_with_user(order_id)
    if order is None:
        raise HTTPException(status_code=404, detail=f"Order {order_id} not found")

    if BUG_ENABLED:
        # Deliberate null-deref when metadata is None (orders o2, o4)
        notes = order["metadata"]["notes"]
        return {**order, "notes": notes}

    return order


@router.get("/{order_id}/items")
def list_order_items(order_id: str):
    order = next((o for o in ORDERS if o["id"] == order_id), None)
    if order is None:
        raise HTTPException(status_code=404, detail=f"Order {order_id} not found")
    return {"data": order["items"], "total": len(order["items"])}
