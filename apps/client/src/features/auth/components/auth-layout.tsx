import React from "react";
import { Group, Text } from "@mantine/core";
import { MAIN_CONTENT_ID } from "@/components/ui/skip-to-main.tsx";
import AnnouncementBanners from "@/ee/announcement/components/announcement-banners.tsx";
import classes from "./auth.module.css";
import { APP_NAME } from "@/libredoc/branding/brand.ts";
import { BrandLogo, useBrandFavicon, useBrandLogo } from "@/libredoc/branding/brand-logo.tsx";

type AuthLayoutProps = {
  children: React.ReactNode;
};

export function AuthLayout({ children }: AuthLayoutProps) {
  const logo = useBrandLogo();
  useBrandFavicon(logo);
  return (
    <>
      <AnnouncementBanners surface="public" />
      <Group justify="center" gap={8} className={classes.logo}>
        <BrandLogo logo={logo} size={logo ? 40 : 22} />
        <Text size="28px" fw={700} style={{ userSelect: "none" }}>
          {APP_NAME}
        </Text>
      </Group>
      <main id={MAIN_CONTENT_ID} tabIndex={-1}>{children}</main>
    </>
  );
}
