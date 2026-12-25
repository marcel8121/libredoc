import { VersionService } from './version.service';

describe('VersionService.getVersion', () => {
  it('reports the running version without calling out', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');

    const version = await new VersionService().getVersion();

    expect(version.currentVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(version.latestVersion).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRestore();
  });
});
