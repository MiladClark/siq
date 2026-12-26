// Navigation within the guest workspace never opens a real account or external URL.
const reset = () => location.reload();
const router = { push: reset, refresh: reset, replace: reset };
export const useRouter = () => router;
