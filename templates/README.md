# Onboarding templates (P1)

Dockerfile, GitHub Actions, log-shipper, and `/metrics` snippets for the **two supported stacks**: NestJS and FastAPI.

## Status

Not implemented. Phase 1.

## Layout to create

```
templates/
  nestjs/
    Dockerfile
    .github/workflows/ci.yml
    metrics.ts          # or snippet to paste into main.ts
    promtail.yml
  fastapi/
    Dockerfile
    .github/workflows/ci.yml
    metrics.py          # Prometheus instrumentator snippet
    promtail.yml
  README.md
```

## Rules

- Generated files are opened as a **bootstrap PR**. Developers merge. OpsIntel does not force-push to `main`.  
- CI must build, test, and push an image. The deploy job must emit the **image digest**.  
- Detection: NestJS if `@nestjs/core` in `package.json`; FastAPI if the FastAPI package is imported/required.  
- Validate with a build-and-test loop. Target: ≥ 80% of 10 sample repos green with **no manual edits**.

## Out of scope

Kubernetes manifests (stretch), Terraform/IaC, extra languages.
