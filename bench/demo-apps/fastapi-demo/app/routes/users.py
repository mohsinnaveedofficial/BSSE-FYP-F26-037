from fastapi import APIRouter, HTTPException
from app.data import USERS

router = APIRouter(prefix="/users", tags=["users"])


@router.get("")
def list_users():
    return {"data": USERS, "total": len(USERS)}


@router.get("/{user_id}")
def get_user(user_id: str):
    user = next((u for u in USERS if u["id"] == user_id), None)
    if user is None:
        raise HTTPException(status_code=404, detail=f"User {user_id} not found")
    return user
