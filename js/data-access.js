// PATs are stored in IndexedDB under a separate key for each data repository.
export {
  credentialKey,
  deleteGitHubPAT,
  getGitHubPAT,
  normalizeGitHubPAT,
  setGitHubPAT
} from './sharing/idb.js';
