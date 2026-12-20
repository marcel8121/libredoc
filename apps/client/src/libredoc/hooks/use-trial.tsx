// LibreDoc (AGPL-3.0).
export default function useTrial() {
  return { isTrial: false, trialDaysLeft: 0 } as { isTrial: boolean; trialDaysLeft: number };
}
