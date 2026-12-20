import { Injectable } from '@nestjs/common';
import { LIBREDOC_FEATURES, LIBREDOC_TIER } from '../../libredoc/features';

@Injectable()
export class LicenseCheckService {
  // Es gibt keine Lizenzen: Schluessel werden nie als gueltige EE-Lizenz gewertet.
  isValidEELicense(_licenseKey: string): boolean {
    return false;
  }

  hasFeature(_licenseKey: string, feature: string, _plan?: string): boolean {
    return LIBREDOC_FEATURES.has(feature);
  }

  getHardSeatLimit(_licenseKey: string): number | null {
    return null;
  }

  async refreshSeatUsage(_licenseKey: string): Promise<void> {
    return;
  }

  getFeatures(_licenseKey: string): string[] {
    return [...LIBREDOC_FEATURES];
  }

  resolveFeatures(_licenseKey: string, _plan: string): string[] {
    return this.getFeatures(_licenseKey);
  }

  resolveTier(_licenseKey: string, _plan: string): string {
    return LIBREDOC_TIER;
  }
}
