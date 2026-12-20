// LibreDoc (AGPL-3.0).
export interface IAuthProvider {
  id: string;
  name: string;
  type: string;
  [key: string]: any;
}
