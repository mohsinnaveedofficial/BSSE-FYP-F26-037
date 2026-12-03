import { IncidentsController } from './incidents.controller';

describe('IncidentsController GET projects/:id/detection-checks', () => {
  const user = { id: 'user-owner' } as any;
  const service = {
    listChecksForProject: jest.fn(async () => [{ id: 'check-1', summary: { isIncident: false } }]),
  };
  const controller = new IncidentsController(
    service as any,
    {} as any,
    {} as any,
  );

  it('passes the caller, page size and optional deployment id to the service', async () => {
    const out = await controller.listChecks(user, '11111111-1111-4111-8111-111111111111', {
      perPage: 10,
      githubDeploymentId: '12345',
    } as any);
    expect(service.listChecksForProject).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      'user-owner',
      10,
      '12345',
    );
    expect(out).toEqual([{ id: 'check-1', summary: { isIncident: false } }]);
  });

  it('defaults to 30 checks per page', async () => {
    await controller.listChecks(user, 'p', {} as any);
    expect(service.listChecksForProject).toHaveBeenLastCalledWith('p', 'user-owner', 30, undefined);
  });
});
