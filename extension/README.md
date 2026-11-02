# OpsIntel VS Code extension

Second client of the NestJS API. Developers should see incidents, suspect commits, and approve/reject without leaving the editor.

## Status

Not implemented. Phase 0: stub that calls `GET /health`.

## Planned capabilities

- Sign in against the same backend session/token as the dashboard  
- Incident list and detail  
- Open the suspect file at the blamed line  
- Approve / reject proposed PR or rollback (never merge from the extension automatically)  
- Show rollback-blocked-because-migration clearly  

## Suggested stack

VS Code Extension API + TypeScript. Webviews only if the evidence UI cannot be done with TreeViews + editors.

Package name (proposed): `opsintel`. Publisher TBD.

## Dev

```bash
# after scaffolding with yo code or vsce-equivalent
npm install
# F5 in VS Code to launch the Extension Development Host
```

Point `opsintel.apiUrl` at `http://localhost:4000`.
