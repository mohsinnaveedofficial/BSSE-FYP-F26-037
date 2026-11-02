# OpsIntel — project overview (condensed)

**Type:** Final Year Project academic prototype  
**Domain:** AI-assisted DevOps automation and application reliability  
**Stack:** Node.js, React/Next.js, NestJS, FastAPI (supported apps), Docker, GitHub Actions, Prometheus, Loki  
**Status:** Proposal / early development (NestJS + Next.js starters in repo)

## Problem

Small teams lack dedicated DevOps/SRE. Writing Dockerfiles, GitHub Actions, and wiring Prometheus/Loki is slow. After deploy, correlating crashes with recent commits is fragmented. Existing tools automate pieces; few connect pipeline automation to evidence-based incident diagnosis.

## Solution

1. Connect GitHub, detect stack (NestJS or FastAPI), generate Docker + CI + log-shipper + `/metrics`.  
2. Monitor with Prometheus and Loki. Detect post-deploy anomalies statistically.  
3. Rank commits in the release with a **custom model** (heuristic, then logistic regression or gradient boosting).  
4. Calibrated choice: propose PR, roll back previous **image digest**, or notify only.  
5. LLM explains and drafts a patch; PR opens only after sandbox tests pass.  
6. Humans approve merges. VS Code extension is a second client.

The original technical contribution is the **change-attribution ranking model**, not a trained LLM.

## Limitations

Likely cause, not a guarantee. Academic prototype, not a fully autonomous production SRE. Confidence is calibrated; the system abstains when the incident is likely not a code change.

## Future

More languages, better ranking data, migration-aware rollback, Kubernetes target, learning from developer feedback.

Full implementation order: [BUILD_PLAN.md](BUILD_PLAN.md).
