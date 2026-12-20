// LibreDoc (AGPL-3.0).
import { Navigate, useParams } from "react-router-dom";
import { Skeleton } from "@mantine/core";
import { usePageQuery } from "@/features/page/queries/page-query.ts";
import { buildPageUrl } from "@/features/page/page.utils.ts";
import { Error404 } from "@/components/ui/error-404.tsx";

export default function BasePage() {
  const { pageId } = useParams();
  const { data: page, isError, isLoading } = usePageQuery({ pageId });

  if (isError) return <Error404 />;
  if (isLoading || !page) return <Skeleton height={24} width={200} m="md" />;
  return (
    <Navigate
      to={buildPageUrl(page.space?.slug, page.slugId, page.title)}
      replace
    />
  );
}
