import { LicenseCheckService } from './license-check.service';
import { LIBREDOC_FEATURES } from '../../libredoc/features';

describe('LicenseCheckService (LibreDoc)', () => {
  const service = new LicenseCheckService();

  it('has no seat limit', () => {
    expect(service.getHardSeatLimit('key')).toBeNull();
  });

  it('refreshSeatUsage resolves without doing anything', async () => {
    await expect(service.refreshSeatUsage('key')).resolves.toBeUndefined();
  });

  it('never treats a key as valid EE license', () => {
    expect(service.isValidEELicense('any')).toBe(false);
  });

  it('reports exactly the LibreDoc feature list', () => {
    expect(service.getFeatures('k')).toEqual([...LIBREDOC_FEATURES]);
    expect(service.resolveFeatures('k', 'plan')).toEqual([...LIBREDOC_FEATURES]);
    expect(service.hasFeature('k', 'not-a-feature')).toBe(false);
    for (const f of LIBREDOC_FEATURES) {
      expect(service.hasFeature('k', f)).toBe(true);
    }
  });

  it('keeps the tier at "free" (client skips license endpoints)', () => {
    expect(service.resolveTier('k', 'x')).toBe('free');
  });
});
