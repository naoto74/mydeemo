import { PRIVATE_DATA_REPO } from '../config.js';

const REPO_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]{1,255}$/;

/**
 * Resolve the private data repository from the current page URL.
 *
 * Supported forms:
 *   (no query)                         -> naoto74/mydeemo_data@main
 *   ?mydeemo_data                      -> default repository alias
 *   ?sample_data                       -> naoto74/sample_data@main
 *   ?repo=sample_data&branch=main      -> naoto74/sample_data@main
 *   ?repo=naoto74/sample_data.git      -> naoto74/sample_data@main
 */
export function resolveDataRepository(urlLike = 'https://naoto74.github.io/mydeemo/') {
  const url = urlLike instanceof URL ? urlLike : new URL(String(urlLike), 'https://naoto74.github.io');
  const params = url.searchParams;
  let repoValue = params.get('repo');
  let usedDefault = repoValue === null;

  if (repoValue === null) {
    const bareParameter = [...params.entries()].find(([key, value]) => value === '' && key !== 'branch');
    if (bareParameter) {
      repoValue = bareParameter[0];
      usedDefault = repoValue === 'mydeemo_data';
    }
  }

  if (repoValue === null || repoValue === '') repoValue = PRIVATE_DATA_REPO.repo;
  let owner = PRIVATE_DATA_REPO.owner;
  let repo = String(repoValue).trim();
  if (repo.endsWith('.git')) repo = repo.slice(0, -4);

  if (repo.includes('/')) {
    const parts = repo.split('/');
    if (parts.length !== 2 || parts[0] !== PRIVATE_DATA_REPO.owner) {
      throw new Error(`データリポジトリは ${PRIVATE_DATA_REPO.owner}/ 配下だけ指定できます。`);
    }
    [owner, repo] = parts;
  }
  if (!REPO_NAME_PATTERN.test(repo) || repo === '.' || repo === '..' || repo.startsWith('.')) {
    throw new Error('URLのrepoパラメーターが正しくありません。例：?repo=naoto74/mydeemo_data&branch=main');
  }

  const branch = params.get('branch') || PRIVATE_DATA_REPO.branch;
  if (!BRANCH_PATTERN.test(branch) || branch.startsWith('/') || branch.endsWith('/') || branch.includes('..') || branch.includes('//') || branch.includes('@{') || branch.endsWith('.lock')) {
    throw new Error('URLのbranchパラメーターが正しくありません。');
  }

  return Object.freeze({ owner, repo, branch, key: `${owner}/${repo}`, label: `${owner}/${repo}@${branch}`, isDefault: usedDefault && repo === PRIVATE_DATA_REPO.repo && branch === PRIVATE_DATA_REPO.branch });
}

/** Stable short identifier for per-repository cache and metadata names. */
export function dataRepositoryCacheId(repository) {
  const input = `${repository.owner}/${repository.repo}@${repository.branch}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function dataRepositoryLabel(repository) {
  return `${repository.owner}/${repository.repo} (${repository.branch})`;
}
