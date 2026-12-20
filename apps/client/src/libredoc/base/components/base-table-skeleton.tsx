// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Skeleton, Stack } from "@mantine/core";

export function BaseTableSkeleton({
  rows = 3,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <Stack gap={6}>
      {Array.from({ length: rows + 1 }).map((_, i) => (
        <Skeleton key={i} height={28} />
      ))}
    </Stack>
  );
}
