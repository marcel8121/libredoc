// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
export type BaseTemplate = "table" | "kanban" | "calendar" | "form" | "timeline" | "timetable" | "roster";

export type PropertyType =
  | "text"
  | "longText"
  | "number"
  | "select"
  | "status"
  | "multiSelect"
  | "date"
  | "person"
  | "checkbox"
  | "url"
  | "email"
  | "createdAt"
  | "updatedAt"
  | "lastEditedBy"
  | "formula";

export const PROPERTY_TYPES: PropertyType[] = [
  "text",
  "longText",
  "number",
  "select",
  "status",
  "multiSelect",
  "date",
  "person",
  "checkbox",
  "url",
  "email",
  "createdAt",
  "updatedAt",
  "lastEditedBy",
  "formula",
];

export type OptionCategory = "todo" | "inProgress" | "complete";
export type NumberFormat = "plain" | "separators" | "currency" | "percent";

export interface IPerson {
  id: string;
  name: string | null;
  avatarUrl: string | null;
  deleted: boolean;
  deactivated: boolean;
}

export type ViewType = "table" | "kanban" | "calendar";

export const OPTION_COLORS = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "violet",
  "pink",
] as const;

export interface ISelectOption {
  id: string;
  name: string;
  color: string;
  category?: OptionCategory;
}

export interface IBaseProperty {
  id: string;
  name: string;
  type: PropertyType;
  position: string;
  typeOptions: {
    options?: ISelectOption[];
    includeTime?: boolean;
    multiple?: boolean;
    decimals?: number;
    format?: NumberFormat;
    currency?: string;
    source?: string;
    volatile?: "now" | "today" | null;
    resultFormat?: { decimals?: number; format?: NumberFormat; currency?: string } | null;
  } | null;
  isPrimary: boolean;
}

export interface IViewSort {
  propertyId: string;
  direction: "asc" | "desc";
}

export type FilterOperator =
  | "contains"
  | "is"
  | "isNot"
  | "isEmpty"
  | "isNotEmpty"
  | "checked"
  | "unchecked";

export interface IViewFilter {
  propertyId: string;
  operator: FilterOperator;
  value?: string;
}

export interface IViewConfig {
  sorts?: IViewSort[];
  filters?: IViewFilter[];
  hiddenPropertyIds?: string[];
  propertyWidths?: Record<string, number>;
  groupByPropertyId?: string;
  datePropertyId?: string;
  hiddenGroups?: string[];
}

export interface IBaseView {
  id: string;
  name: string;
  type: ViewType;
  position: string;
  config: IViewConfig;
}

export interface IBase {
  id: string;
  slugId: string;
  title: string | null;
  icon: string | null;
  spaceId: string;
  properties: IBaseProperty[];
  views: IBaseView[];
  permissions: { canEdit: boolean; canComment?: boolean };
}

export interface IFormulaError {
  err: string;
}

export type CellValue =
  | string
  | number
  | boolean
  | string[]
  | IDateValue
  | IFormulaError
  | undefined;

export interface IDateValue {
  start: string;
  end?: string;
}

export interface IBaseRow {
  id: string;
  cells: Record<string, CellValue>;
  position: string;
  createdAt: string;
  updatedAt: string;
  creatorId: string | null;
  lastUpdatedById: string | null;
}
