// LibreDoc (AGPL-3.0).
import { Navigate } from "react-router-dom";
import useUserRole from "@/hooks/use-user-role.tsx";
import ApiKeysPage from "../api-keys-page";

export default function WorkspaceApiKeys() {
  const { can } = useUserRole();
  if (!can("api")) return <Navigate to="/settings/account/api-keys" replace />;
  return <ApiKeysPage workspaceView />;
}
