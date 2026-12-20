import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandLogo, DEFAULT_LOGO, logoSrc, useBrandFavicon } from "./brand-logo";
import { renderHook } from "@testing-library/react";

describe("Logo", () => {
  it("nimmt ohne Logo das Standard-Symbol", () => {
    expect(logoSrc(null)).toBe(DEFAULT_LOGO);
    expect(logoSrc("")).toBe(DEFAULT_LOGO);
  });

  it("baut die Adresse des Arbeitsbereich-Logos", () => {
    expect(logoSrc("abc.png")).toContain("/attachments/img/workspace-icon/abc.png");
  });

  it("zeigt ein Bild mit Alternativtext", () => {
    const { container } = render(<BrandLogo logo="abc.png" size={30} />);
    const img = container.querySelector("img")!;
    expect(img.alt).toBe("LibreDoc");
    expect(img.src).toContain("abc.png");
  });
});

describe("useBrandFavicon", () => {
  it("setzt das Favicon und stellt es danach wieder her", () => {
    document.head.innerHTML = '<link rel="icon" type="image/png" href="/icons/favicon-32x32.png">';
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')!;
    const { unmount } = renderHook(() => useBrandFavicon("abc.png"));
    expect(link.href).toContain("workspace-icon/abc.png");
    unmount();
    expect(link.href).toContain("/icons/favicon-32x32.png");
    expect(link.type).toBe("image/png");
  });

  it("laesst ohne Logo alles unveraendert", () => {
    document.head.innerHTML = '<link rel="icon" href="/icons/favicon-32x32.png">';
    renderHook(() => useBrandFavicon(null));
    expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')!.href).toContain("/icons/favicon-32x32.png");
  });
});
