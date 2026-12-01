import { IncidentsProcessor } from './incidents.processor';
import { INCIDENT_JOB_MONITOR_SWEEP } from './incidents.constants';

describe('IncidentsProcessor', () => {
  const service = {
    runMonitorSweep: jest.fn(async () => ({ checked: 2, incidents: 1, errors: 0 })),
    runDetectionCheck: jest.fn(async () => ({ status: 'SUCCESS', incidentCreated: false })),
  };
  const processor = new IncidentsProcessor(service as any);

  beforeEach(() => jest.clearAllMocks());

  it('runs the monitor sweep for the sweep job and does not touch releases', async () => {
    await processor.process({ id: 'j1', name: INCIDENT_JOB_MONITOR_SWEEP, data: {} } as any);
    expect(service.runMonitorSweep).toHaveBeenCalledTimes(1);
    expect(service.runDetectionCheck).not.toHaveBeenCalled();
  });

  it('runs a release check with the window from the job data', async () => {
    await processor.process({
      id: 'j2',
      name: 'check-release',
      data: { releaseId: 'rel-9', windowMinutes: 15 },
    } as any);
    expect(service.runDetectionCheck).toHaveBeenCalledWith('rel-9', 15);
  });

  it('defaults the window to the fast check when the job has none', async () => {
    await processor.process({ id: 'j3', name: 'check-release', data: { releaseId: 'rel-9' } } as any);
    expect(service.runDetectionCheck).toHaveBeenCalledWith('rel-9', 3);
  });

  it('skips a release job that has no releaseId instead of failing', async () => {
    await expect(
      processor.process({ id: 'j4', name: 'check-release', data: {} } as any),
    ).resolves.toBeUndefined();
    expect(service.runDetectionCheck).not.toHaveBeenCalled();
  });

  it('rethrows detection errors so BullMQ can retry the job', async () => {
    service.runDetectionCheck.mockRejectedValueOnce(new Error('db down'));
    await expect(
      processor.process({ id: 'j5', name: 'check-release', data: { releaseId: 'r', windowMinutes: 3 } } as any),
    ).rejects.toThrow('db down');
  });
});
