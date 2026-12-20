// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import {
  IconAlignJustified,
  IconAlignLeft,
  IconCalendar,
  IconCircleChevronDown,
  IconClockEdit,
  IconClockPlus,
  IconHash,
  IconLink,
  IconList,
  IconMail,
  IconMathFunction,
  IconProgressCheck,
  IconSquareCheck,
  IconUser,
  IconUserEdit,
} from "@tabler/icons-react";
import { PropertyType } from "../../types/base.types";

export const PROPERTY_LABELS: Record<PropertyType, string> = {
  text: "Text",
  longText: "Long text",
  number: "Number",
  select: "Select",
  status: "Status",
  multiSelect: "Multi-select",
  date: "Date",
  person: "Person",
  checkbox: "Checkbox",
  url: "URL",
  email: "Email",
  createdAt: "Created at",
  updatedAt: "Last edited at",
  lastEditedBy: "Last edited by",
  formula: "Formula",
};

export function PropertyIcon({ type, size = 14 }: { type: PropertyType; size?: number }) {
  const props = { size, stroke: 1.7 };
  switch (type) {
    case "number":
      return <IconHash {...props} />;
    case "select":
      return <IconCircleChevronDown {...props} />;
    case "multiSelect":
      return <IconList {...props} />;
    case "date":
      return <IconCalendar {...props} />;
    case "checkbox":
      return <IconSquareCheck {...props} />;
    case "url":
      return <IconLink {...props} />;
    case "longText":
      return <IconAlignJustified {...props} />;
    case "status":
      return <IconProgressCheck {...props} />;
    case "person":
      return <IconUser {...props} />;
    case "email":
      return <IconMail {...props} />;
    case "formula":
      return <IconMathFunction {...props} />;
    case "createdAt":
      return <IconClockPlus {...props} />;
    case "updatedAt":
      return <IconClockEdit {...props} />;
    case "lastEditedBy":
      return <IconUserEdit {...props} />;
    default:
      return <IconAlignLeft {...props} />;
  }
}
