export const APP_NAME = "LibreDoc";
export const UPSTREAM_NAME = "Docmost";
export const UPSTREAM_URL = "https://github.com/docmost/docmost";

export const LIBREDOC_VERSION = "1.1.80";

/** "edge-<commit>" in a development build, otherwise empty */
export const edgeBuild = (): string => {
  const build: string = import.meta.env.VITE_BUILD_VERSION ?? "";
  return build.startsWith("edge") ? build : "";
};

export const UPSTREAM_VERSION = "0.98.2";

export const AUTHOR_NAME = "marcel8121";
export const AUTHOR_URL = "https://github.com/marcel8121";
export const PROJECT_URL = "https://github.com/marcel8121/libredoc";
export const LICENSE_NAME = "AGPL-3.0";
export const LICENSE_URL = "https://www.gnu.org/licenses/agpl-3.0.html";
