import { DeployTargetType } from '../../projects/enums/deploy-target-type.enum';
import { GitHubWorkflowDispatchTarget } from './github-workflow-dispatch.target';
import { LocalComposeTarget } from './local-compose.target';
import { DeploymentTargetResolver } from './deployment-target-resolver.service';
import { makeProject, makeRelease, testConfig } from '../remediation-test-utils';

const rollbackRequest = (projectOverrides = {}) => ({
  project: makeProject(projectOverrides),
  badRelease: makeRelease(),
  rollbackTo: makeRelease({ id: 'rel-good', sha: 'a1b2c3d4e5f6' }),
  remediationId: 'rem-1',
});

describe('GitHubWorkflowDispatchTarget', () => {
  it('dispatches the rollback workflow with the previous sha as the image tag input', async () => {
    const githubApp = { dispatchWorkflow: jest.fn().mockResolvedValue(undefined) };
    const installations = { findOne: jest.fn().mockResolvedValue({ installationId: '777' }) };
    const target = new GitHubWorkflowDispatchTarget(githubApp as never, installations as never, testConfig());

    const dispatch = await target.rollback(rollbackRequest());

    expect(dispatch).toEqual({ mode: 'ASYNC_RELEASE' });
    expect(installations.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ accountLogin: 'acme' }) }),
    );
    expect(githubApp.dispatchWorkflow).toHaveBeenCalledWith(
      '777',
      'acme/checkout-api',
      'rollback.yml',
      'main',
      { image_tag: 'a1b2c3d4e5f6' },
    );
  });

  it('refuses when the project has no workflow file', async () => {
    const target = new GitHubWorkflowDispatchTarget(
      { dispatchWorkflow: jest.fn() } as never,
      { findOne: jest.fn() } as never,
      testConfig(),
    );
    await expect(target.rollback(rollbackRequest({ rollbackWorkflowFile: null }))).rejects.toThrow(/rollbackWorkflowFile/);
  });

  it('refuses when no active installation exists for the repo owner', async () => {
    const githubApp = { dispatchWorkflow: jest.fn() };
    const target = new GitHubWorkflowDispatchTarget(
      githubApp as never,
      { findOne: jest.fn().mockResolvedValue(null) } as never,
      testConfig(),
    );
    await expect(target.rollback(rollbackRequest())).rejects.toThrow(/No active GitHub App installation/);
    expect(githubApp.dispatchWorkflow).not.toHaveBeenCalled();
  });
});

describe('LocalComposeTarget', () => {
  const enabled = testConfig({
    localCompose: { enabled: true, file: 'docker-compose.yml', service: 'checkout', imageTagVariable: 'OPSINTEL_IMAGE_TAG' },
  });

  it('is refused unless LOCAL_COMPOSE_ROLLBACK_ENABLED is set', async () => {
    const runner = { run: jest.fn() };
    const target = new LocalComposeTarget(testConfig(), runner as never);
    await expect(target.rollback(rollbackRequest())).rejects.toThrow(/disabled/);
    expect(runner.run).not.toHaveBeenCalled();
  });

  it('runs docker compose with an argument array and the previous tag in the environment', async () => {
    const runner = { run: jest.fn().mockResolvedValue({ stdout: '', stderr: '' }) };
    const target = new LocalComposeTarget(enabled, runner as never);

    const dispatch = await target.rollback(rollbackRequest());

    expect(dispatch).toEqual({ mode: 'SYNC' });
    const [file, args, options] = runner.run.mock.calls[0];
    expect(file).toBe('docker');
    expect(args).toEqual(['compose', '-f', 'docker-compose.yml', 'up', '-d', '--no-deps', 'checkout']);
    expect(options.env.OPSINTEL_IMAGE_TAG).toBe('a1b2c3d4e5f6');
  });

  it('refuses a sha that is not hex, before any command runs', async () => {
    const runner = { run: jest.fn() };
    const target = new LocalComposeTarget(enabled, runner as never);
    const request = rollbackRequest();
    request.rollbackTo = makeRelease({ id: 'rel-good', sha: 'abc; rm -rf /' });
    await expect(target.rollback(request)).rejects.toThrow(/non-hex sha/);
    expect(runner.run).not.toHaveBeenCalled();
  });
});

describe('DeploymentTargetResolver', () => {
  const github = { type: DeployTargetType.GITHUB_WORKFLOW };
  const local = { type: DeployTargetType.LOCAL_COMPOSE };

  it('returns the GitHub target only when a workflow file is configured', () => {
    const resolver = new DeploymentTargetResolver(github as never, local as never, testConfig());
    expect(resolver.resolve({ deployTargetType: DeployTargetType.GITHUB_WORKFLOW, rollbackWorkflowFile: 'rollback.yml' })).toBe(github);
    expect(resolver.resolve({ deployTargetType: DeployTargetType.GITHUB_WORKFLOW, rollbackWorkflowFile: null })).toBeNull();
  });

  it('returns the local target only when the environment flag is on', () => {
    const off = new DeploymentTargetResolver(github as never, local as never, testConfig());
    expect(off.resolve({ deployTargetType: DeployTargetType.LOCAL_COMPOSE, rollbackWorkflowFile: null })).toBeNull();

    const on = new DeploymentTargetResolver(
      github as never,
      local as never,
      testConfig({ localCompose: { enabled: true, file: 'c.yml', service: 's', imageTagVariable: 'X' } }),
    );
    expect(on.resolve({ deployTargetType: DeployTargetType.LOCAL_COMPOSE, rollbackWorkflowFile: null })).toBe(local);
  });

  it('returns null when no target type is set', () => {
    const resolver = new DeploymentTargetResolver(github as never, local as never, testConfig());
    expect(resolver.resolve({ deployTargetType: null, rollbackWorkflowFile: null })).toBeNull();
  });
});
