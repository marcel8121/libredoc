// LibreDoc (AGPL-3.0).
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getWorkspacePublicData } from "@/features/workspace/services/workspace-service.ts";
import { getAvatarUrl } from "@/lib/config.ts";
import { AvatarIconType } from "@/features/attachments/types/attachment.types.ts";
import { APP_NAME } from "./brand.ts";

export const DEFAULT_LOGO = "/icons/logo-128.png";

export function logoSrc(logo?: string | null): string {
  return (logo && getAvatarUrl(logo, AvatarIconType.WORKSPACE_ICON)) || DEFAULT_LOGO;
}

export function useBrandLogo(): string | undefined {
  const { data } = useQuery({
    queryKey: ["workspace-public"],
    queryFn: () => getWorkspacePublicData(),
    retry: false,
    retryOnMount: false,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return data?.logo ?? undefined;
}

export function useBrandFavicon(logo?: string | null) {
  useEffect(() => {
    if (!logo) return;
    const href = logoSrc(logo);
    const links = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'),
    );
    const previous = links.map((l) => [l, l.href, l.type] as const);
    for (const l of links) {
      l.href = href;
      l.removeAttribute("type");
    }
    return () => {
      for (const [l, h, type] of previous) {
        l.href = h;
        if (type) l.type = type;
      }
    };
  }, [logo]);
}

export function BrandLogo({
  logo,
  size = 22,
}: {
  logo?: string | null;
  size?: number;
}) {
  return (
    <img
      src={logoSrc(logo)}
      alt={APP_NAME}
      height={size}
      style={{ height: size, width: "auto", maxWidth: size * 4, objectFit: "contain" }}
    />
  );
}
