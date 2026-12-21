import { AsyncLocalStorage } from "node:async_hooks";
export const context = new AsyncLocalStorage();
export const headers = async () => context.getStore().req.headers;
export const cookies = async () => {
  const { req, jar } = context.getStore();
  return {
    get: (k) => req.cookies.get(k),
    set: (k, v, o) => jar.push([k, v, o]),
    delete: (k) => jar.push([k, "", { maxAge: 0, path: "/" }]),
  };
};
