import time
from datetime import datetime, timezone
from fastapi import APIRouter

router = APIRouter()
START_TIME = time.monotonic()


@router.get("/health")
def check():
    return {
        "status": "ok",
        "uptime": round(time.monotonic() - START_TIME),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
