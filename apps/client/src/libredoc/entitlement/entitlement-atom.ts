// LibreDoc (AGPL-3.0).
import { atom } from "jotai";

export interface IEntitlements {
  cloud?: boolean;
  tier?: string;
  features?: string[];
}

const initialEntitlements: IEntitlements = null;

export const entitlementAtom = atom<IEntitlements>(initialEntitlements);
