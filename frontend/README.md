# OpsIntel dashboard

Next.js (App Router) + React UI for onboarding, incidents, evidence, and approve/reject flows (**P2**).

## Status

Create-next-app starter. `src/app/page.js` is still the default Next.js page. Replace it in Phase 0 with the OpsIntel shell.

## Stack

- Next.js 16, React 19, Tailwind CSS 4
- Talks to NestJS at `http://localhost:4000` (set `NEXT_PUBLIC_API_URL`)

## Scripts

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
npm run start
npm run lint
```

## Planned routes

| Route | Purpose |
| --- | --- |
| `/` | Overview / connect GitHub |
| `/repos` | Installed repositories and onboarding |
| `/incidents` | Incident list |
| `/incidents/[id]` | Timeline, metrics, suspect hunks, decision, approve/reject |
| `/settings` | Rollback policy, alert channels, LLM mode, members (RBAC) |

## UI requirements (from the FYP)

- Incident timeline  
- Metric graph  
- Suspect commit with highlighted lines  
- Approve or reject a proposed PR or a rollback  
- Surfaces for Slack / email / Telegram alert status  

Evaluation later: SUS with ≥ 8 developers and a timed diagnosis task with vs without the tool.

## Notes

Keep secrets out of the browser. GitHub App credentials stay on the backend. The dashboard only holds the user session.
