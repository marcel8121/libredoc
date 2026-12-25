import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({ default: {} }));
vi.mock("@/i18n.ts", () => ({ default: { t: (k: string) => k } }));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));
vi.mock("blueimp-load-image", () => ({ default: vi.fn() }));

import { uploadErrorText } from "./attachment-service";

describe("uploadErrorText", () => {
  it("names files that are too large, memory problems and everything else clearly", () => {
    expect(uploadErrorText({ response: { status: 413 } })).toBe("The image is too large.");
    expect(uploadErrorText({ response: { status: 400 } })).toMatch(/storage folder/);
    expect(uploadErrorText(new Error("Netz weg"))).toBe("The image could not be uploaded. Please try again.");
  });
});
