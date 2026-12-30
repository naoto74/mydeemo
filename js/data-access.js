// Persistent private-repository credential storage. The PAT is never written to localStorage or Cache API.
export { getGitHubPAT, setGitHubPAT, deleteGitHubPAT } from './sharing/idb.js';
