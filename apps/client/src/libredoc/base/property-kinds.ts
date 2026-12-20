// LibreDoc (AGPL-3.0).
import { PropertyType } from "./types/base.types";

export const COMPUTED_TYPES: PropertyType[] = ["createdAt", "updatedAt", "lastEditedBy"];
export const isComputedType = (t: PropertyType) => COMPUTED_TYPES.includes(t);
export const isFixedType = (t: PropertyType) => t === "person" || t === "formula" || isComputedType(t);
export const isSingleChoice = (t: PropertyType) => t === "select" || t === "status";
export const isChoiceType = (t: PropertyType) => isSingleChoice(t) || t === "multiSelect";
export const isPersonLike = (t: PropertyType) => t === "person" || t === "lastEditedBy";
