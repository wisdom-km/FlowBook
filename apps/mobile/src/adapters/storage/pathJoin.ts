export function parentPath(file: string): string {
  const index = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  if (index <= 0) {
    return ".";
  }
  return file.slice(0, index);
}

export function joinPath(root: string, rel: string): string {
  const slash = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  const base = root.endsWith("/") || root.endsWith("\\") ? root.slice(0, -1) : root;
  if (rel.length === 0) {
    return base;
  }
  return `${base}${slash}${rel.split("/").join(slash)}`;
}
