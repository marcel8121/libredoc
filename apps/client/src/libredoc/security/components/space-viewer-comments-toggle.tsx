// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { ISpace } from "@/features/space/types/space.types.ts";
import { Feature } from "@/libredoc/features";
import SpaceSettingSwitch from "./space-setting-switch";

export default function SpaceViewerCommentsToggle({ space }: { space: ISpace }) {
  return (
    <SpaceSettingSwitch
      space={space}
      feature={Feature.VIEWER_COMMENTS}
      field="allowViewerComments"
      value={space?.settings?.comments?.allowViewerComments === true}
      title="Allow viewers to comment"
      description="Members who can only read pages in this space may still write comments."
    />
  );
}
