import { expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ default: { post } }));
import { getSsoProviders } from "./security-service";

it("preloads the stored sign-in providers for the security page", async () => {
  const list = { items: [{ id: "1", name: "Authelia" }] };
  post.mockResolvedValue({ data: list });
  await expect(getSsoProviders()).resolves.toEqual(list);
  expect(post).toHaveBeenCalledWith("/sso/providers", undefined);
});
