// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import { Badge } from "@mantine/core";
import { ISelectOption } from "../../types/base.types";

export function OptionBadge({ option, size = "sm" }: { option: ISelectOption; size?: "xs" | "sm" | "md" }) {
  return (
    <Badge
      color={option.color}
      variant="light"
      size={size}
      radius="sm"
      tt="none"
      fw={500}
      style={{ maxWidth: "100%" }}
    >
      {option.name}
    </Badge>
  );
}
