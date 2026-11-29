export const SITE = {
  name: "Archetype",
  repo: "System-Design-100",
  /** Repo-relative path of the study playbook. */
  playbookPath: "System Design Interview Playbook 100 Questions (HLD + LLD).md",
  /** Branch the playbook link points at. */
  branch: "main",
  /**
   * Optional GitHub owner. Set NEXT_PUBLIC_REPO_OWNER at build time to pin it;
   * otherwise it is derived at runtime from an `<owner>.github.io` hostname.
   */
  owner: process.env.NEXT_PUBLIC_REPO_OWNER ?? "",
} as const;

/** Link to the playbook on GitHub; falls back to the repo-relative path when the owner is unknown. */
export function playbookUrl(hostname?: string): string {
  const rel = SITE.playbookPath.split("/").map(encodeURIComponent).join("/");
  let owner: string = SITE.owner;
  if (!owner && hostname && hostname.endsWith(".github.io")) owner = hostname.split(".")[0];
  if (!owner) return `https://github.com/search?q=${encodeURIComponent(SITE.repo)}&type=repositories`;
  return `https://github.com/${owner}/${SITE.repo}/blob/${SITE.branch}/${rel}`;
}
