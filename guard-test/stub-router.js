// ESM stub for 'next/navigation' — records router.replace calls for assertions.
export function useRouter() {
  return {
    replace: (url) => {
      (globalThis.__redirects = globalThis.__redirects || []).push(String(url));
    },
    push: (url) => {
      (globalThis.__redirects = globalThis.__redirects || []).push(String(url));
    },
    back: () => {},
    forward: () => {},
    refresh: () => {},
    prefetch: () => {},
  };
}
export const useParams = () => ({});
export const usePathname = () => '/meetings';
export const useSearchParams = () => new URLSearchParams();
