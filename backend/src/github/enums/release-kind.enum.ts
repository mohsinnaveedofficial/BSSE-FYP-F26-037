export enum ReleaseKind {
  DEPLOY = 'DEPLOY',
  /** Deployment created by an approved remediation. Detection verifies it but never raises faults on it. */
  ROLLBACK = 'ROLLBACK',
}
