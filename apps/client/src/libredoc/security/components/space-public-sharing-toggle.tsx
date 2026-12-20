// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { ISpace } from "@/features/space/types/space.types.ts";
import { workspaceAtom } from "@/features/user/atoms/current-user-atom.ts";
import { Feature } from "@/libredoc/features";
import SpaceSettingSwitch from "./space-setting-switch";

export default function SpacePublicSharingToggle({ space }: { space: ISpace }) {
  const { t } = useTranslation();
  const workspace = useAtomValue(workspaceAtom);
  return (
    <SpaceSettingSwitch
      space={space}
      feature={Feature.SHARING_CONTROLS}
      field="disablePublicSharing"
      value={space?.settings?.sharing?.disabled === true}
      title="Disable public sharing"
      description="Nobody can share pages from this space publicly. Existing public links of this space are deleted."
      lockedReason={
        workspace?.settings?.sharing?.disabled === true
          ? t("Public sharing is already disabled for the whole workspace.")
          : null
      }
    />
  );
}
