// LibreDoc (AGPL-3.0).
import { Anchor } from "@mantine/core";
import { IconExternalLink } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";

export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Anchor href={href} target="_blank" rel="noopener noreferrer" size="sm" underline="always">
      {children}
      <IconExternalLink size={13} style={{ marginLeft: 4, verticalAlign: "-1px" }} aria-hidden />
      <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        {" "}
        ({t("opens in a new tab")})
      </span>
    </Anchor>
  );
}
