// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";
import {
  BaseTemplate,
  CellValue,
  IBase,
  IBaseProperty,
  IBaseRow,
  IBaseView,
  IViewConfig,
  PropertyType,
  ViewType,
} from "../types/base.types";

async function post<T>(url: string, body?: unknown): Promise<T> {
  const req = await api.post<T>(url, body);
  return req.data;
}

export const getBase = (pageId: string) => post<IBase>("/bases/info", { pageId });
export const getBaseRows = (pageId: string) =>
  post<{ items: IBaseRow[] }>("/bases/rows", { pageId });

export const convertPageToBase = (pageId: string, template?: BaseTemplate) =>
  post<{ id: string; slugId: string }>("/bases/convert", { pageId, template });

export const createProperty = (data: {
  pageId: string;
  name: string;
  type: PropertyType;
  typeOptions?: IBaseProperty["typeOptions"];
  afterPropertyId?: string;
}) => post<IBaseProperty>("/bases/properties/create", data);

export const updateProperty = (data: {
  pageId: string;
  propertyId: string;
  name?: string;
  type?: PropertyType;
  typeOptions?: IBaseProperty["typeOptions"];
}) => post<IBaseProperty>("/bases/properties/update", data);

export type OptionChange =
  | { op: "add"; name: string; color?: string }
  | { op: "rename"; optionId: string; name: string }
  | { op: "move"; optionId: string; direction: -1 | 1 }
  | { op: "remove"; optionId: string };
export const changeOptions = (pageId: string, propertyId: string, change: OptionChange) =>
  post<IBaseProperty>("/bases/properties/options", { pageId, propertyId, ...change });

export const deleteProperty = (pageId: string, propertyId: string) =>
  post<void>("/bases/properties/delete", { pageId, propertyId });

export const moveProperty = (pageId: string, propertyId: string, afterPropertyId: string | null) =>
  post<void>("/bases/properties/move", { pageId, propertyId, afterPropertyId });

export const createRow = (data: {
  pageId: string;
  cells?: Record<string, CellValue | null>;
  afterRowId?: string;
  atStart?: boolean;
}) => post<IBaseRow>("/bases/rows/create", data);

export const updateRow = (pageId: string, rowId: string, cells: Record<string, CellValue | null>) =>
  post<IBaseRow>("/bases/rows/update", { pageId, rowId, cells });

export const deleteRows = (pageId: string, rowIds: string[]) =>
  post<void>("/bases/rows/delete", { pageId, rowIds });

export const moveRow = (
  pageId: string,
  rowId: string,
  opts: { beforeRowId?: string | null; afterRowId?: string | null },
) => post<{ position: string }>("/bases/rows/move", { pageId, rowId, ...opts });

export const createView = (data: {
  pageId: string;
  name: string;
  type: ViewType;
  config?: IViewConfig;
}) => post<IBaseView>("/bases/views/create", data);

export const updateView = (data: {
  pageId: string;
  viewId: string;
  name?: string;
  config?: IViewConfig;
}) => post<IBaseView>("/bases/views/update", data);

export const deleteView = (pageId: string, viewId: string) =>
  post<void>("/bases/views/delete", { pageId, viewId });

export const getBaseInfo = getBase;

export interface ICardComment {
  id: string;
  rowId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  author: { id: string; name: string; avatarUrl: string | null } | null;
}
export interface ICardSummary {
  comments: number;
  checklistDone: number;
  checklistTotal: number;
  files: number;
}
export interface IChecklistItem {
  id: string;
  text: string;
  done: boolean;
}
export interface IChecklist {
  id: string;
  rowId: string;
  title: string;
  items: IChecklistItem[];
}
export interface IChecklistChange {
  title?: string;
  addItem?: { text: string };
  updateItem?: { id: string; text?: string; done?: boolean };
  deleteItemId?: string;
}

export const getCardSummary = (pageId: string) =>
  post<{ items: Record<string, ICardSummary> }>("/bases/cards/summary", { pageId });
export const getCardComments = (pageId: string, rowId: string) =>
  post<{ items: ICardComment[] }>("/bases/cards/comments", { pageId, rowId });
export const createCardComment = (pageId: string, rowId: string, content: string) =>
  post<ICardComment>("/bases/cards/comments/create", { pageId, rowId, content });
export const updateCardComment = (pageId: string, commentId: string, content: string) =>
  post<ICardComment>("/bases/cards/comments/update", { pageId, commentId, content });
export const deleteCardComment = (pageId: string, commentId: string) =>
  post<{ deleted: number }>("/bases/cards/comments/delete", { pageId, commentId });

export const getCardChecklists = (pageId: string, rowId: string) =>
  post<{ items: IChecklist[] }>("/bases/cards/checklists", { pageId, rowId });
export const createCardChecklist = (pageId: string, rowId: string, title?: string) =>
  post<IChecklist>("/bases/cards/checklists/create", { pageId, rowId, title });
export const updateCardChecklist = (pageId: string, checklistId: string, change: IChecklistChange) =>
  post<IChecklist>("/bases/cards/checklists/update", { pageId, checklistId, ...change });
export const deleteCardChecklist = (pageId: string, checklistId: string) =>
  post<{ deleted: number }>("/bases/cards/checklists/delete", { pageId, checklistId });

export interface ICardFile {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string | null;
  fileExt: string;
  createdAt: string;
  creator: { id: string; name: string } | null;
  url: string;
}

export const getCardFiles = (pageId: string, rowId: string) =>
  post<{ items: ICardFile[] }>("/bases/cards/files", { pageId, rowId });
export const uploadCardFile = async (pageId: string, rowId: string, file: File): Promise<ICardFile> => {
  const form = new FormData();
  form.append("pageId", pageId);
  form.append("rowId", rowId);
  form.append("file", file);
  const req = await api.post<ICardFile>("/bases/cards/files/upload", form, { headers: { "Content-Type": "multipart/form-data" } });
  return req.data;
};
export const deleteCardFile = (pageId: string, attachmentId: string) =>
  post<{ deleted: number }>("/bases/cards/files/delete", { pageId, attachmentId });
