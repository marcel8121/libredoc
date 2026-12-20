import { Anchor } from "@mantine/core";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import classes from "@/components/settings/settings.module.css";
import { APP_NAME, LIBREDOC_VERSION } from "@/libredoc/branding/brand.ts";

export default function AppVersion() {
  const { t } = useTranslation();
  return (
    <div className={classes.text}>
      <Anchor
        component={Link}
        to="/settings/about"
        size="sm"
        c="dimmed"
        title={t("About {{name}}", { name: APP_NAME })}
      >
        {APP_NAME} v{LIBREDOC_VERSION}
      </Anchor>
    </div>
  );
}
