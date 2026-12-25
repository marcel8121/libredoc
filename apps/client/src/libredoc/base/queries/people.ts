import { createContext, useContext, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/lib/api-client";
import { IPerson } from "../types/base.types";

export const PeopleContext = createContext<Map<string, IPerson>>(new Map());
export const usePeople = () => useContext(PeopleContext);

const CHUNK = 200;

export async function fetchPeople(pageId: string, ids: string[]): Promise<IPerson[]> {
  const out: IPerson[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const req = await api.post<{ items: IPerson[] }>("/bases/people", { pageId, ids: ids.slice(i, i + CHUNK) });
    out.push(...req.data.items);
  }
  return out;
}

export function useBasePeople(pageId: string, ids: string[]): Map<string, IPerson> {
  const key = [...new Set(ids)].sort();
  const { data } = useQuery({
    queryKey: ["libredoc-base-people", pageId, key.join(",")],
    queryFn: () => fetchPeople(pageId, key),
    enabled: !!pageId && key.length > 0,
    staleTime: 60_000,
  });
  return useMemo(() => new Map((data ?? []).map((p) => [p.id, p])), [data]);
}

export function personName(p: IPerson | undefined, fallback: string): string {
  return p?.name?.trim() || fallback;
}
