import 'reflect-metadata';
import { ROLES_KEY } from '../auth/auth.constants';
import { Role } from '../users/enums/role.enum';
import { MonitoringController } from './monitoring.controller';

describe('MonitoringController access metadata', () => {
  const proto = MonitoringController.prototype as unknown as Record<
    string,
    unknown
  >;

  it('limits the system status route to super admins', () => {
    expect(Reflect.getMetadata(ROLES_KEY, proto.status)).toEqual([
      Role.SUPER_ADMIN,
    ]);
  });

  it('leaves the project routes to the project access check, not a role', () => {
    expect(Reflect.getMetadata(ROLES_KEY, proto.metrics)).toBeUndefined();
    expect(Reflect.getMetadata(ROLES_KEY, proto.errorLogs)).toBeUndefined();
  });

  it('passes the caller, project and range through to the service', async () => {
    const monitoring = {
      getMetrics: jest.fn().mockResolvedValue({ points: [] }),
    };
    const controller = new MonitoringController(
      monitoring as never,
      {} as never,
    );
    const user = { id: 'user-7' } as never;

    await controller.metrics(user, 'proj-1', { range: '6h' });

    expect(monitoring.getMetrics).toHaveBeenCalledWith(
      'user-7',
      'proj-1',
      '6h',
    );
  });
});
