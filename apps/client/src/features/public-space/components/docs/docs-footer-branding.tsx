import clsx from "clsx";
import styles from "./docs.module.css";
import { APP_NAME, UPSTREAM_NAME, UPSTREAM_URL } from "@/libredoc/branding/brand.ts";

export default function DocsFooterBranding({
  className,
  refSource = "public-space",
}: {
  className?: string;
  refSource?: string;
}) {
  return (
    <footer className={clsx(styles.footer, className)}>
      <a
        className={styles.footerBranding}
        href={UPSTREAM_URL}
        target="_blank"
        rel="noreferrer"
      >
        Powered by {APP_NAME}, based on {UPSTREAM_NAME}
      </a>
    </footer>
  );
}
