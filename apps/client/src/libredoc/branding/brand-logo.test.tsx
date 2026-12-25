import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandLogo, DEFAULT_LOGO, logoSrc, useBrandFavicon } from "./brand-logo";
import { renderHook } from "@testing-library/react";

describe("Logo", () => {
  it("uses the default icon without a logo", () => {
    expect(logoSrc(null)).toBe(DEFAULT_LOGO);
    expect(logoSrc("")).toBe(DEFAULT_LOGO);
  });

  it("builds the address of the workspace logo", () => {
    expect(logoSrc("abc.png")).toContain("/attachments/img/workspace-icon/abc.png");
  });

  it("shows an image with alt text", () => {
    const { container } = render(<BrandLogo logo="abc.png" size={30} />);
    const img = container.querySelector("img")!;
    expect(img.alt).toBe("LibreDoc");
    expect(img.src).toContain("abc.png");
  });
});

describe("useBrandFavicon", () => {
  it("sets the favicon and restores it afterwards", () => {
    document.head.innerHTML = '<link rel="icon" type="image/png" href="/icons/favicon-32x32.png">';
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!;
    const { unmount } = renderHook(() => useBrandFavicon("abc.png"));
    expect(link.href).toContain("workspace-icon/abc.png");
    unmount();
    expect(link.href).toContain("/icons/favicon-32x32.png");
    expect(link.type).toBe("image/png");
  });

  it("leaves everything unchanged without a logo", () => {
    document.head.innerHTML = '<link rel="icon" href="/icons/favicon-32x32.png">';
    renderHook(() => useBrandFavicon(null));
    expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href).toContain("/icons/favicon-32x32.png");
  });
});
