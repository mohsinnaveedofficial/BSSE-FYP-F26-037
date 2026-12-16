export enum DeployTargetType {
  /** Dispatches the project's rollback workflow through the GitHub App (workflow_dispatch). */
  GITHUB_WORKFLOW = 'GITHUB_WORKFLOW',
  /** Demo and benchmark stack: redeploys with docker compose. Needs LOCAL_COMPOSE_ROLLBACK_ENABLED=true. */
  LOCAL_COMPOSE = 'LOCAL_COMPOSE',
}
