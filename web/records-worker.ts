import { execute } from "./records";
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({
      results: await execute(data.db, data.plans, data.metrics),
    });
  } catch (e: any) {
    self.postMessage({ error: e.message });
  }
};
