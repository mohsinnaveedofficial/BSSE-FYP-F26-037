export type GithubRepoSummary = {
  id: string;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  language: string | null;
  pushed_at: string | null;
};

export type GithubRepoListItem = GithubRepoSummary & {
  connected: boolean;
};
