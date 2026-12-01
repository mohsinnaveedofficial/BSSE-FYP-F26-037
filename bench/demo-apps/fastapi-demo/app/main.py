import json
import os
import sys
import time
import traceback
from datetime import datetime, timezone

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Gauge, Histogram, CollectorRegistry, generate_latest

from app.routes import health, orders, users

APP_VERSION = os.getenv("APP_VERSION", "dev")
GIT_SHA = os.getenv("GIT_SHA", "unknown")
APP_ENV = os.getenv("ENV", os.getenv("NODE_ENV", "production"))

registry = CollectorRegistry()
app_info = Gauge(
    "app_info",
    "Application version info",
    ["version", "git_sha", "app"],
    registry=registry,
)
app_info.labels(version=APP_VERSION, git_sha=GIT_SHA, app="fastapi-demo").set(1)

http_requests_total = Counter(
    "http_requests_total",
    "Total number of HTTP requests",
    ["method", "route", "status_code"],
    registry=registry,
)

http_request_duration_seconds = Histogram(
    "http_request_duration_seconds",
    "HTTP request duration in seconds",
    ["method", "route", "status_code"],
    buckets=[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registry=registry,
)


def log_json(
    level: str,
    message: str,
    route: str,
    method: str,
    status_code: int,
    err: dict | None = None,
) -> None:
    payload = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "level": level,
        "message": message,
        "app": "fastapi-demo",
        "version": APP_VERSION,
        "gitSha": GIT_SHA,
        "env": APP_ENV,
        "route": route,
        "method": method,
        "statusCode": status_code,
    }
    if err is not None:
        payload["err"] = err
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


app = FastAPI(title="fastapi-demo", version=APP_VERSION)


def _resolve_route(request: Request) -> str:
    route_obj = request.scope.get("route")
    if route_obj is not None and hasattr(route_obj, "path"):
        return str(route_obj.path)
    return request.url.path


@app.middleware("http")
async def observability_middleware(request: Request, call_next):
    if request.url.path == "/metrics":
        return await call_next(request)

    start = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        route = _resolve_route(request)
        duration = time.perf_counter() - start
        http_requests_total.labels(
            method=request.method, route=route, status_code=str(status_code)
        ).inc()
        http_request_duration_seconds.labels(
            method=request.method, route=route, status_code=str(status_code)
        ).observe(duration)
        level = "error" if status_code >= 500 else "info"
        log_json(
            level=level,
            message=f"{request.method} {route} {status_code}",
            route=route,
            method=request.method,
            status_code=status_code,
        )
        return response
    except Exception as exc:
        duration = time.perf_counter() - start
        route = _resolve_route(request)
        http_requests_total.labels(
            method=request.method, route=route, status_code="500"
        ).inc()
        http_request_duration_seconds.labels(
            method=request.method, route=route, status_code="500"
        ).observe(duration)
        stack = traceback.format_exc()
        log_json(
            level="error",
            message=f"Unhandled exception: {exc}",
            route=route,
            method=request.method,
            status_code=500,
            err={"message": str(exc), "stack": stack},
        )
        return JSONResponse(
            status_code=500,
            content={
                "statusCode": 500,
                "message": "Internal server error",
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "path": request.url.path,
            },
        )


@app.get("/metrics")
def metrics():
    return Response(content=generate_latest(registry), media_type=CONTENT_TYPE_LATEST)


app.include_router(health.router)
app.include_router(users.router)
app.include_router(orders.router)
